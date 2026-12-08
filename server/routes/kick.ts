// self-host patch (issue #16): Kick channel preview for chat link cards.
// The client can't call kick.com directly (no CORS headers), so channel
// metadata for the chat preview cards is served here (getKickChannel caches).
import { Router } from "express";
import { getKickChannel } from "../utils/kick.ts";

export const kickRouter = Router();

kickRouter.get("/api/kick/channel/:slug", async (req, res) => {
  const slug = String(req.params.slug);
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(slug)) {
    res.status(400).end();
    return;
  }
  try {
    const channel = await getKickChannel(slug);
    if (!channel) {
      res.status(502).json({ error: "kick.com lookup failed" });
      return;
    }
    const user = channel.user as { username?: string; profile_pic?: string } | undefined;
    const bannerRaw = channel.banner_image;
    res.json({
      slug: channel.slug ?? slug,
      name: user?.username ?? slug,
      avatar: user?.profile_pic,
      banner: typeof bannerRaw === "string" ? bannerRaw : bannerRaw?.url,
      isLive: Boolean(channel.livestream?.is_live),
      viewers: channel.livestream?.viewer_count,
      title: channel.livestream?.session_title,
    });
  } catch (e) {
    console.warn("kick channel preview failed", e);
    res.status(502).json({ error: "kick.com lookup failed" });
  }
});
