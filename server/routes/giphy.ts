import { Router } from "express";

// ─── WP: Giphy GIF search (chat) ──────────────────────────────────────
// self-host patch: proxies api.giphy.com so the API key stays server-side
const GIPHY_API_KEY = process.env.GIPHY_API_KEY || "";

export const giphyRouter = Router();

giphyRouter.get("/giphy/search", async (req, res) => {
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
