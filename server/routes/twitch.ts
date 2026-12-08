// self-host patch (issue #16): Twitch channel preview for chat link cards.
import { Router } from "express";
import { getTwitchChannel } from "../utils/twitch.ts";

export const twitchRouter = Router();

twitchRouter.get("/api/twitch/channel/:login", async (req, res) => {
  const login = String(req.params.login).toLowerCase();
  if (!/^[a-z0-9_]{2,25}$/.test(login)) {
    res.status(400).end();
    return;
  }
  try {
    const channel = await getTwitchChannel(login);
    if (!channel) {
      res.status(404).json({ error: "channel not found" });
      return;
    }
    res.json({
      name: channel.name,
      avatar: channel.avatar,
      banner: channel.banner,
      isLive: channel.isLive,
      title: channel.title,
      viewers: channel.viewers,
    });
  } catch (e) {
    console.warn("twitch channel preview failed", e);
    res.status(502).json({ error: "twitch lookup failed" });
  }
});
