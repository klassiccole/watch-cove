import config from "./config.ts";
import fs from "node:fs";
import express, { type Response } from "express";
import compression from "compression";
import cors from "cors";
import https from "node:https";
import http from "node:http";
import { Server } from "socket.io";
import {
  searchYoutube,
  searchYoutubePage, // self-host patch: paged search for the tile-grid results screen (issue #6)
  youtubePlaylist,
  fetchYoutubeVideo,
  getYoutubeVideoID, // self-host patch: resolveTitle endpoint
} from "./utils/youtube.ts";
import { Room } from "./room.ts";
import { redis, redisCount } from "./utils/redis.ts";
import path from "node:path";
import { postgres } from "./utils/postgres.ts";
import crypto from "node:crypto";
import { gzipSync } from "node:zlib";
import { resolveShard } from "./utils/resolveShard.ts";
import { makeRoomName, makeUserName } from "./utils/moniker.ts";
import { assertPublicUrl, safeFetch } from "./utils/ssrf.ts";

// Last-resort safety net: a stray rejected promise shouldn't take down every room on this shard.
// Socket handlers are individually guarded in room.ts, this catches anything we missed.
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason);
});

// Run an async job on an interval without overlapping runs or unhandled rejections
function safeInterval(name: string, fn: () => Promise<void>, ms: number) {
  let running = false;
  return setInterval(async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      await fn();
    } catch (e) {
      console.warn("[%s] failed:", name, e);
    } finally {
      running = false;
    }
  }, ms);
}

const app = express();
let server = null as https.Server | http.Server | null;
if (config.SSL_KEY_FILE && config.SSL_CRT_FILE) {
  const key = fs.readFileSync(config.SSL_KEY_FILE);
  const cert = fs.readFileSync(config.SSL_CRT_FILE);
  server = https.createServer({ key: key, cert: cert }, app);
} else {
  server = new http.Server(app);
}
server?.listen(config.PORT, config.HOST);

const io = new Server(server, {
  cors: {},
  // self-host patch: allow long-polling fallback + relaxed timeouts — mobile networks
  // (cellular/CGNAT/flaky relays) can fail WebSocket-only handshakes, leaving users
  // "disconnected from the server" until repeated refreshes
  transports: ["websocket", "polling"],
  pingInterval: 25000,
  pingTimeout: 60000,
});
io.engine.use(async (req: any, res: Response, next: () => void) => {
  const roomId = req._query.roomId;
  if (!roomId) {
    return next();
  }
  try {
    // Attempt to ensure the room being connected to is loaded in memory
    // If it doesn't exist, we may fail later with "invalid namespace"
    const shard = resolveShard(roomId);
    const key = "/" + roomId;
    // Check to make sure this shard should load this room
    const isCorrectShard = !config.SHARD || shard === Number(config.SHARD);
    if (isCorrectShard && !rooms.has(key)) {
      // Get the room data from postgres
      const persistedRoom = (
        await postgres?.query<PersistentRoom>(
          `SELECT * from room where "roomId" = $1`,
          [key],
        )
      )?.rows?.[0];
      // Re-check after the await in case a concurrent request already loaded the room
      if (!rooms.has(key)) {
        const data = persistedRoom?.data
          ? JSON.stringify(persistedRoom.data)
          : undefined;
        if (data) {
          const room = new Room(io, key, data);
          rooms.set(key, room);
          console.log(
            "loading room %s into memory on shard %s",
            roomId,
            config.SHARD,
          );
        }
      }
    }
  } catch (e) {
    // Fall through, the connection will fail later with "invalid namespace" if the room isn't loaded
    console.warn("failed to load room %s:", roomId, e);
  }
  next();
});

const rooms = new Map<string, Room>();
// Following functions iterate over in-memory rooms
safeInterval("minuteMetrics", minuteMetrics, 60 * 1000);
safeInterval("saveRooms", saveRooms, 1000);

app.use(cors());
app.use(express.json());
app.use(express.raw({ type: "text/plain", limit: 1000000 }));

app.get("/ping", (_req, res) => {
  res.json("pong");
});

// Data's already compressed so go before the compression middleware
app.get("/subtitle/:hash", async (req, res) => {
  if (!/^[0-9a-f]{64}$/.test(req.params.hash)) {
    res.status(404).end("not found");
    return;
  }
  const key = "subtitle:" + req.params.hash;
  const buf = await redis?.getBuffer(key);
  if (!buf) {
    res.status(404).end("not found");
    return;
  }
  await redis?.expire(key, 24 * 60 * 60);
  // User-uploaded content served from our origin: make sure it can never be rendered as HTML
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
  res.setHeader("Content-Encoding", "gzip");
  res.end(buf);
});

app.use(compression());

app.post("/subtitle", async (req, res) => {
  if (!redis) {
    res.status(503).json({ error: "subtitle storage is not available" });
    return;
  }
  const data = req.body;
  // body-parser only produces a Buffer for text/plain bodies
  if (!Buffer.isBuffer(data) || data.length === 0) {
    res.status(400).json({ error: "expected a non-empty text/plain body" });
    return;
  }
  // calculate hash, gzip and save to redis
  const hash = crypto
    .createHash("sha256")
    .update(data)
    .digest()
    .toString("hex");
  let gzipData = gzipSync(data);
  await redis.setex("subtitle:" + hash, 24 * 60 * 60, gzipData);
  redisCount("subUploads");
  res.json({ hash });
});

app.get("/downloadSubtitles", async (req, res) => {
  // Request the URL from OS
  try {
    const urlResp = await fetch(
      "https://api.opensubtitles.com/api/v1/download",
      {
        method: "POST",
        headers: {
          "User-Agent": "watchparty v1",
          "Api-Key": config.OPENSUBTITLES_KEY,
          Accept: "application/json",
          "Content-Type": "application/json",
          // 'Authorization': 'Bearer ' + config.OPENSUBTITLES_KEY,
        },
        body: JSON.stringify({
          file_id: req.query.file_id,
          // sub_format: 'srt',
        }),
      },
    );
    if (!urlResp.ok) {
      throw new Error(`OpenSubtitles download failed: ${urlResp.status}`);
    }
    const urlData: { link: string } = await urlResp.json();
    redisCount("subDownloadsOS");
    if (!redis) {
      // Return the direct link to the user, will work for about 3 hours
      res.json(urlData);
      return;
    }
    // Cache the contents in Redis (longer retention)
    const subResp = await fetch(urlData.link);
    if (!subResp.ok) {
      throw new Error(`Subtitle file fetch failed: ${subResp.status}`);
    }
    const data = Buffer.from(await subResp.arrayBuffer());
    const hash = crypto
      .createHash("sha256")
      .update(data)
      .digest()
      .toString("hex");
    let gzipData = gzipSync(data);
    await redis.setex("subtitle:" + hash, 24 * 60 * 60, gzipData);
    res.json({ link: "/subtitle/" + hash });
  } catch (e) {
    console.log(e);
    throw e;
  }
});

app.get("/searchSubtitles", async (req, res) => {
  let result: unknown = [];
  try {
    const title =
      typeof req.query.title === "string" ? req.query.title.slice(0, 200) : "";
    let params: URLSearchParams | undefined = undefined;
    if (title) {
      params = new URLSearchParams({ languages: "en", query: title });
    }
    if (params) {
      // Alternative, web client calls this to get back some JS with the download URL embedded
      // https://www.opensubtitles.com/nocache/download/7585196/subreq.js?file_name=Borgen.S04E01.en&locale=en&np=true&sub_frmt=srt&subtitle_id=6615808&ext_installed=false
      // Up to 10 downloads per IP per day, but proxyable and doesn't require key
      const response = await fetch(
        // URLSearchParams URL-encodes these, so titles like "Law & Order" survive intact
        `https://api.opensubtitles.com/api/v1/subtitles?${params}`,
        {
          headers: {
            "User-Agent": "watchparty v1",
            "Api-Key": config.OPENSUBTITLES_KEY,
          },
        },
      );
      if (!response.ok) {
        throw new Error(`OpenSubtitles search failed: ${response.status}`);
      }
      const data = await response.json();
      result = data.data;
    }
  } catch (e: any) {
    console.error(e.message);
    result = [];
  }
  res.json(result ?? []);
  redisCount("subSearchesOS");
});

app.get("/youtube", async (req, res) => {
  if (typeof req.query.q === "string") {
    try {
      redisCount("youtubeSearch");
      const items = await searchYoutube(req.query.q);
      res.json(items);
    } catch {
      res.status(500).json({ error: "youtube error" });
    }
  } else {
    res.status(500).json({ error: "query must be a string" });
  }
});

// ─── WP: paged YouTube search for the tile-grid results screen ───
// self-host patch (issue #6): returns { items, nextPageToken } so the client
// grid can fetch the next page when the user scrolls near the bottom.
app.get("/youtubeSearchPage", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  if (!q) {
    res.status(400).json({ error: "query must be a string" });
    return;
  }
  const pageToken =
    typeof req.query.pageToken === "string" ? req.query.pageToken : undefined;
  const maxResults =
    typeof req.query.maxResults === "string"
      ? Number(req.query.maxResults)
      : 50;
  try {
    redisCount("youtubeSearch");
    res.json(await searchYoutubePage(q, pageToken, maxResults));
  } catch (e) {
    // self-host patch: actually log it — the silent catch hid real failures
    console.error("youtubeSearchPage error:", e);
    res.status(500).json({ error: "youtube error" });
  }
});

app.get("/youtubePlaylist/:playlistId", async (req, res) => {
  try {
    const items = await youtubePlaylist(req.params.playlistId);
    res.json(items);
  } catch {
    res.status(500).json({ error: "youtube error" });
  }
});

// ─── WP: numbered rooms (room1-room6) ─────────────────────────────────────
// self-host patch: fixed-name rooms, no auth, no DB. The server owns the counter —
// single source of truth so every device gets the same sequence.
const MAX_NUMBERED_ROOMS = 6;
let numberedRoomCounter = 0;
app.post("/createNumberedRoom", async (req, res) => {
  const n = (numberedRoomCounter % MAX_NUMBERED_ROOMS) + 1;
  numberedRoomCounter += 1;
  const candidate = "/room" + n;
  if (!rooms.has(candidate)) {
    const newRoom = new Room(io, candidate);
    rooms.set(candidate, newRoom);
    console.log("createNumberedRoom: ", candidate);
  }
  res.json({ name: candidate });
});

// ─── WP: feedback → GitHub issues ─────────────────────────────────────
// self-host patch: files user reports from the "Found a problem?" modal as
// GitHub issues using a server-side token (never exposed to clients).
// Mirrors recollective's feedback router: same categories, same issue format.
const GITHUB_FEEDBACK_REPO = process.env.GITHUB_FEEDBACK_REPO || "";
const GITHUB_FEEDBACK_TOKEN = process.env.GITHUB_FEEDBACK_TOKEN || "";
const FEEDBACK_CATEGORIES = new Set(["bug", "visual", "feature"]);

// Crude per-IP rate limit (no DB here): one submission per IP per 30s
const feedbackLastSeen = new Map<string, number>();
const FEEDBACK_COOLDOWN_MS = 30_000;

function buildFeedbackBody(
  details: string,
  diagnostics: Record<string, unknown> | undefined,
): string {
  const parts = [details.trim() || "(no details provided)"];
  if (diagnostics && Object.keys(diagnostics).length > 0) {
    const lines = Object.entries(diagnostics)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => `- \`${key}\`: ${value}`)
      .join("\n");
    parts.push(`**Diagnostics**\n${lines}`);
  }
  parts.push("_Submitted from the WatchCove feedback form_");
  return parts.join("\n\n");
}

app.post("/feedback", async (req, res) => {
  if (!GITHUB_FEEDBACK_REPO || !GITHUB_FEEDBACK_TOKEN) {
    res.status(503).json({ error: "feedback not configured" });
    return;
  }
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const last = feedbackLastSeen.get(ip) ?? 0;
  if (now - last < FEEDBACK_COOLDOWN_MS) {
    res.status(429).json({ error: "please wait a moment before submitting again" });
    return;
  }
  const category = String(req.body?.category ?? "");
  if (!FEEDBACK_CATEGORIES.has(category)) {
    res.status(400).json({ error: "unknown feedback category" });
    return;
  }
  const title = String(req.body?.title ?? "").trim().slice(0, 120);
  if (!title) {
    res.status(400).json({ error: "a short summary is required" });
    return;
  }
  const details = String(req.body?.details ?? "").slice(0, 5000);
  const diagnostics =
    req.body?.diagnostics && typeof req.body.diagnostics === "object"
      ? (req.body.diagnostics as Record<string, unknown>)
      : undefined;
  feedbackLastSeen.set(ip, now);
  try {
    const response = await fetch(`https://api.github.com/repos/${GITHUB_FEEDBACK_REPO}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GITHUB_FEEDBACK_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: `[feedback] ${category}: ${title}`,
        body: buildFeedbackBody(details, diagnostics),
      }),
    });
    if (!response.ok) {
      console.log(`feedback filing failed: ${response.status} ${await response.text()}`);
      res.status(502).json({ error: "could not file the report, please try again" });
      return;
    }
    const data = (await response.json()) as { number?: number };
    res.json({ status: "filed", issue_number: data.number });
  } catch (e) {
    console.log(`feedback filing error: ${e}`);
    res.status(502).json({ error: "could not file the report, please try again" });
  }
});

// ─── WP: Giphy GIF search (chat) ──────────────────────────────────────
// self-host patch: proxies api.giphy.com so the API key stays server-side
const GIPHY_API_KEY = process.env.GIPHY_API_KEY || "";
app.get("/giphy/search", async (req, res) => {
  if (!GIPHY_API_KEY) {
    res.status(404).json({ error: "giphy not configured" });
    return;
  }
  const q = String(req.query.q ?? "").trim();
  if (!q) {
    res.json({ results: [] });
    return;
  }
  try {
    const giphyUrl =
      "https://api.giphy.com/v1/gifs/search?api_key=" +
      encodeURIComponent(GIPHY_API_KEY) +
      "&q=" +
      encodeURIComponent(q) +
      "&limit=24&rating=pg-13";
    const giphyResp = await fetch(giphyUrl);
    if (!giphyResp.ok) {
      res.status(500).json({ error: "giphy request failed" });
      return;
    }
    const data = await giphyResp.json();
    const results = (data.data ?? [])
      .map((g: any) => ({
        url: g.images?.fixed_width?.url ?? g.images?.original?.url ?? "",
        preview: g.images?.fixed_width_downsampled?.url ?? g.images?.fixed_width?.url ?? "",
        title: g.title ?? "",
      }))
      .filter((r: any) => r.url);
    res.json({ results });
  } catch (e) {
    res.status(500).json({ error: "failed" });
  }
});

// ─── WP: YouTube title resolution ────────────────────────────────────
// self-host patch: for direct-hosted YouTube links not in the playlist
app.get("/resolveTitle", async (req, res) => {
  const url = String(req.query.url ?? "");
  const id = getYoutubeVideoID(url);
  if (!id) {
    res.status(400).json({ error: "not a youtube url" });
    return;
  }
  try {
    const video = await fetchYoutubeVideo(id);
    res.json({ name: video?.name ?? "" });
  } catch (e) {
    res.status(500).json({ error: "failed" });
  }
});

// ─── WP: Archive (file browse/stream) ────────────────────────────────
// self-host patch: read-only listing + Range-enabled streaming under ARCHIVE_DIR
const ARCHIVE_DIR = process.env.ARCHIVE_DIR || "/archive";
const ARCHIVE_VIDEO_EXTS = [".mp4", ".m4v", ".webm", ".mov", ".ogv", ".ogg"];

function safeArchivePath(relPath: string): string | null {
  const base = path.resolve(ARCHIVE_DIR);
  const abs = path.resolve(base, relPath.replace(/^(\/|\\)+/, ""));
  if (abs !== base && !abs.startsWith(base + path.sep)) {
    return null;
  }
  return abs;
}

app.get("/archive/list", async (req, res) => {
  const rel = String(req.query.path ?? "");
  const abs = safeArchivePath(rel);
  if (!abs) {
    res.status(400).json({ error: "bad path" });
    return;
  }
  let entries;
  try {
    entries = await fs.promises.readdir(abs, { withFileTypes: true });
  } catch (e) {
    res.status(400).json({ error: "bad path" });
    return;
  }
  const folders: string[] = [];
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) {
      folders.push(entry.name);
    } else if (ARCHIVE_VIDEO_EXTS.includes(path.extname(entry.name).toLowerCase())) {
      files.push(entry.name);
    }
  }
  folders.sort();
  files.sort();
  res.json({ path: rel, folders, files });
});

// self-host patch: recursive filename search over ARCHIVE_DIR for the URL-bar dropdown
app.get("/archive/search", async (req, res) => {
  const q = String(req.query.q ?? "").toLowerCase();
  const results: { path: string; name: string }[] = [];
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (depth > 5 || results.length >= 25) {
      return;
    }
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const entry of entries) {
      if (results.length >= 25) {
        return;
      }
      if (entry.name.startsWith(".")) continue;
      const relChild = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), relChild, depth + 1);
      } else if (
        ARCHIVE_VIDEO_EXTS.includes(path.extname(entry.name).toLowerCase())
      ) {
        if (!q || entry.name.toLowerCase().includes(q)) {
          results.push({ path: relChild, name: relChild });
        }
      }
    }
  };
  await walk(ARCHIVE_DIR, "", 0);
  res.json({ results });
});

app.get("/archive/file", (req, res) => {
  const rel = String(req.query.path ?? "");
  const abs = safeArchivePath(rel);
  if (!abs) {
    res.status(400).json({ error: "bad path" });
    return;
  }
  // sendFile honors Range headers, which the HTML5 player needs for seeking
  res.sendFile(abs, { dotfiles: "deny" }, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: "not found" });
    }
  });
});

app.get("/resolveRoom/:vanity", async (req, res) => {
  const vanity = req.params.vanity;
  const result = await postgres?.query(
    `SELECT "roomId", vanity from room WHERE LOWER(vanity) = $1`,
    [vanity?.toLowerCase() ?? ""],
  );
  // console.log(vanity, result.rows);
  // We also use this for checking name availability, so just return null if it doesn't exist (http 200)
  res.json(result?.rows[0] ?? null);
});

app.get("/roomData/:roomId", async (req, res) => {
  // Returns the room data given a room ID
  // Only return data if the room doesn't have a password
  // If it does, we could accept it as a URL parameter but for now just don't support
  const result = await postgres?.query(
    `SELECT data from room WHERE "roomId" = $1 and password IS NULL`,
    ["/" + req.params.roomId],
  );
  res.json(result?.rows[0]?.data);
});

app.get("/resolveShard/:roomId", async (req, res) => {
  const shardNum = resolveShard(req.params.roomId);
  res.send(String(config.SHARD ? shardNum : ""));
});

app.get("/generateName", async (req, res) => {
  res.send(makeUserName());
});

// Proxy video segments
// Hostname only: no scheme, port, userinfo or path, so it can't be used to redirect the request elsewhere
const PROXY_HOST_RE =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i;
app.get("/proxy/*splat", async (req, res) => {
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
    } else if (pathname.endsWith(".m3u8")) {
      // Stream
      // https://video-weaver.sea02.hls.ttvnw.net/v1/playlist/<token>.m3u8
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
    // console.log(e);
    console.log("proxy failed: %s", req.url);
    // Always answer, otherwise the client hangs until it times out
    if (!res.headersSent) {
      res.status(502).end();
    } else {
      res.end();
    }
  }
});

app.use(express.static(config.BUILD_DIRECTORY));
// Send index.html for all other requests (SPA)
app.use("/*splat", (_req, res) => {
  res.sendFile(
    path.resolve(
      import.meta.dirname + `/../${config.BUILD_DIRECTORY}/index.html`,
    ),
  );
});

async function saveRooms() {
  // Unload rooms that are empty and idle
  // Frees up some JS memory space when process is long-running
  // On reconnect, we'll attempt to reload the room
  let saveCount = 0;
  let skipCount = 0;
  const start = Date.now();
  await Promise.all(
    Array.from(rooms.entries()).map(async ([key, room]) => {
      if (
        room.roster.length === 0 &&
        Number(room.lastUpdateTime) < Date.now() - 8 * 60 * 60 * 1000
      ) {
        console.log(
          "freeing room %s from memory on shard %s",
          key,
          config.SHARD,
        );
        await room.saveRoom();
        room.destroy();
        rooms.delete(key);
        saveCount += 1;
        // Unregister the namespace to avoid dupes on reload
        io._nsps.delete(key);
      } else if (room.roster.length) {
        room.lastUpdateTime = new Date();
        await room.saveRoom();
        saveCount += 1;
      } else {
        skipCount += 1;
      }
    }),
  );
  const end = Date.now();
  console.log(
    "[SAVEROOMS] %s saved in %sms, %s skipped",
    saveCount,
    end - start,
    skipCount,
  );
}

async function minuteMetrics() {
  const roomArr = Array.from(rooms.values());
  for (let room of roomArr) {
    try {
      const users = room.roster.length;
      if (users) {
        await redis?.setex(`roomCounts:${room.roomId}`, 120, users);
        await redis?.setex(
          `roomRosters:${room.roomId}`,
          120,
          JSON.stringify(room.getRosterForStats()),
        );
      }
    } catch (e) {
      // One room's failure shouldn't stop metrics for the rest
      console.warn("[minuteMetrics] room %s failed:", room.roomId, e);
    }
  }
  // Report shard metrics
  const obj: ShardMetric = {
    uptime: process.uptime(),
    mem: process.memoryUsage().rss,
    roomCount: rooms.size,
    users: io.engine.clientsCount,
  };
  await redis?.setex(
    `shardMetrics:${config.SHARD ?? 0}`,
    120,
    JSON.stringify(obj),
  );
}
