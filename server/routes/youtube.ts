import { Router } from "express";
import {
  searchYoutube,
  searchYoutubePage, // self-host patch: paged search for the tile-grid results screen (issue #6)
  youtubePlaylist,
  fetchYoutubeVideo,
  getYoutubeVideoID, // self-host patch: resolveTitle endpoint
} from "../utils/youtube.ts";
import { redisCount } from "../utils/redis.ts";

export const youtubeRouter = Router();

youtubeRouter.get("/youtube", async (req, res) => {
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
youtubeRouter.get("/youtubeSearchPage", async (req, res) => {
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

youtubeRouter.get("/youtubePlaylist/:playlistId", async (req, res) => {
  try {
    const items = await youtubePlaylist(req.params.playlistId);
    res.json(items);
  } catch {
    res.status(500).json({ error: "youtube error" });
  }
});

// ─── WP: YouTube title resolution ────────────────────────────────────
// self-host patch: for direct-hosted YouTube links not in the playlist
youtubeRouter.get("/resolveTitle", async (req, res) => {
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
