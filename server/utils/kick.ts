// self-host patch: Kick live stream resolver
// Kick has no official public API for playback; this uses the same unofficial
// endpoint Kick's own web player uses (api/v2/channels/{slug}). It has been
// stable for years but is unofficial — expect it to break occasionally.
// Playback URLs are AWS IVS m3u8 playlists (CORS-open for variants/segments,
// the master playlist is proxied through /proxy in routes/proxy.ts).
import { safeFetch } from "./ssrf.ts";

const KICK_API_BASE = "https://kick.com/api/v2/channels";
// Note: do NOT send a browser-like User-Agent here — kick.com's security
// policy 403s known bot UA strings from non-browser requests, while the
// default Node/undici UA is allowed (verified 2026-12). If it starts
// failing, re-probe which header set kick.com accepts.

export interface KickChannelInfo {
  id?: number;
  slug?: string;
  playback_url?: string;
  banner_image?: string | { url?: string }; // self-host patch (#16): chat link preview cards (API returns an object)
  user?: { username?: string; profile_pic?: string };
  livestream?: {
    is_live?: boolean;
    viewer_count?: number;
    session_title?: string;
  };
  chatroom?: { id?: number }; // present in the API response, unused for video
}

// Small TTL cache so joining multiple clients doesn't hammer kick.com.
// Playback URLs expire/rotate quickly (stream start, quality changes) so keep it short.
const PLAYBACK_CACHE_TTL_MS = 30 * 1000;

const playbackCache = new Map<string, { at: number; info: KickChannelInfo }>();

export const getKickChannel = async (
  slug: string,
  opts: { maxAgeMs?: number } = {},
): Promise<KickChannelInfo | null> => {
  const cached = playbackCache.get(slug);
  const maxAgeMs = opts.maxAgeMs ?? PLAYBACK_CACHE_TTL_MS;
  if (cached && Date.now() - cached.at < maxAgeMs) {
    return cached.info;
  }
  const resp = await safeFetch(`${KICK_API_BASE}/${encodeURIComponent(slug)}`);
  if (!resp.ok) {
    return null;
  }
  const info = (await resp.json()) as KickChannelInfo;
  playbackCache.set(slug, { at: Date.now(), info });
  return info;
};
