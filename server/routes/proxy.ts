import { Router } from "express";
import { redisCount } from "../utils/redis.ts";
import { assertPublicUrl, safeFetch } from "../utils/ssrf.ts";

// Proxy video segments (Twitch HLS etc.)
// Hostname only: no scheme, port, userinfo or path, so it can't be used to redirect the request elsewhere
const PROXY_HOST_RE =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;

export const proxyRouter = Router();

proxyRouter.get("/proxy/*splat", async (req, res) => {
  redisCount("proxyReqs");
  try {
    const parsed = new URL("http://localhost" + req.url);
    const pathname = parsed.pathname.slice("/proxy".length);
    const host = parsed.searchParams.get("host") ?? "";
    if (!PROXY_HOST_RE.test(host)) {
      res.status(400).end();
      return;
    }
    const upstream = new URL("https://" + host + pathname);
    if (upstream.hostname !== host.toLowerCase()) {
      res.status(400).end();
      return;
    }
    // self-host patch: forward the remaining query params upstream — Kick/IVS
    // playback tokens live in the query string and are required (403 without)
    for (const [key, value] of parsed.searchParams) {
      if (key !== "host" && key !== "displayName") {
        upstream.searchParams.set(key, value);
      }
    }
    // Refuse private/loopback addresses (hostnames are re-checked when connecting)
    assertPublicUrl(upstream);
    // Upstream content is untrusted, never let it be interpreted as HTML on our origin
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (pathname.endsWith("index-dvr.m3u8")) {
      // VOD
      // https://d2vjef5jvl6bfs.cloudfront.net/3012391a6c3e84c79ef6_gamesdonequick_41198403369_1681059003/chunked/index-dvr.m3u8
      const resp = await safeFetch(upstream);
      const data = await resp.text();
      const re2 = /(.*.ts)/g;
      let repl = String(data).replaceAll(re2, `$1?host=${host}`);
      // Mark this as a VOD
      repl += "#EXT-X-ENDLIST";
      res.type("application/vnd.apple.mpegurl").send(repl);
    } else if (
      pathname.endsWith(".m3u8") ||
      // self-host patch: new Twitch playlist URLs are extensionless token URLs
      // (https://use15.playlist.ttvnw.net/v1/playlist/<token>) serving a direct
      // media playlist; segments inside are absolute and CORS-open, so pass
      // the body through unchanged just like the .m3u8 case
      pathname.includes("/playlist/")
    ) {
      // Stream
      // https://video-weaver.sea02.hls.ttvnw.net/v1/playlist/<token>.m3u8
      // https://use15.playlist.ttvnw.net/v1/playlist/<token>  (new, extensionless)
      // https://<sub>.playback.live-video.net/api/video/v1/.../<id>.m3u8 (Kick/AWS IVS)
      // Extract the edge URL host and add it to URL so proxy can fetch
      const resp = await safeFetch(upstream);
      const data = await resp.text();
      res.type("application/vnd.apple.mpegurl").send(String(data));
    } else if (pathname.endsWith(".ts")) {
      // Segment
      const resp = await safeFetch(upstream);
      const data = Buffer.from(await resp.arrayBuffer());
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Accept-Ranges": "bytes",
        "Content-Length": data.length,
        "Transfer-Encoding": "chunked",
      });
      res.write(data);
      res.end();
    } else {
      res.status(404);
      res.end();
    }
  } catch (e) {
    // self-host patch: log the actual failure reason, not just the URL —
    // "502 from our own proxy" is undebuggable otherwise
    console.log("proxy failed: %s (%s)", req.url, e instanceof Error ? e.message : e);
    // Always answer, otherwise the client hangs until it times out
    if (!res.headersSent) {
      res.status(502).end();
    } else {
      res.end();
    }
  }
});
