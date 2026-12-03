import { Router } from "express";
import crypto from "node:crypto";
import { gzipSync } from "node:zlib";
import config from "../config.ts";
import { redis, redisCount } from "../utils/redis.ts";

// Subtitle storage + OpenSubtitles proxying. Mounted BEFORE the compression
// middleware: /subtitle/:hash serves pre-gzipped data (sets Content-Encoding
// itself), which compression must not double-compress.
export const subtitlesRouter = Router();

subtitlesRouter.get("/subtitle/:hash", async (req, res) => {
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

subtitlesRouter.post("/subtitle", async (req, res) => {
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

subtitlesRouter.get("/downloadSubtitles", async (req, res) => {
  // Request the URL from OS
  try {
    const urlResp = await fetch("https://api.opensubtitles.com/api/v1/download", {
      method: "POST",
      headers: {
        "User-Agent": "watchparty v1",
        "Api-Key": config.OPENSUBTITLES_KEY,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        file_id: req.query.file_id,
        // sub_format: 'srt',
      }),
    });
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

subtitlesRouter.get("/searchSubtitles", async (req, res) => {
  let result: unknown = [];
  try {
    const title =
      typeof req.query.title === "string" ? req.query.title.slice(0, 200) : "";
    let params: URLSearchParams | undefined = undefined;
    if (title) {
      params = new URLSearchParams({ languages: "en", query: title });
    }
    if (params) {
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
