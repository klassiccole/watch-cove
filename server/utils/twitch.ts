// self-host patch (#16): Twitch channel metadata for chat link preview cards.
// Uses Twitch's public web GraphQL endpoint with their public web client id —
// unofficial but the same mechanism third-party tools use; no OAuth needed.
// Cached like the Kick resolver (30s TTL).
interface TwitchChannelInfo {
  login: string;
  name: string;
  avatar?: string;
  banner?: string;
  isLive: boolean;
  title?: string;
  viewers?: number;
}

const TWITCH_GQL = "https://gql.twitch.tv/gql";
// Extracted from twitch.tv's own frontend bundle; public knowledge.
const TWITCH_WEB_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";

const cache = new Map<
  string,
  { at: number; info: TwitchChannelInfo | null }
>();
const CACHE_TTL_MS = 30 * 1000;

export const getTwitchChannel = async (
  login: string,
): Promise<TwitchChannelInfo | null> => {
  const cached = cache.get(login);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.info;
  }
  const resp = await fetch(TWITCH_GQL, {
    method: "POST",
    headers: {
      "Client-ID": TWITCH_WEB_CLIENT_ID,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query:
        '{ user(login: "' +
        login.replace(/"/g, "") +
        '") { displayName login profileImageURL(width: 300) bannerImageURL stream { title viewersCount type } } }',
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) {
    cache.set(login, { at: Date.now(), info: null });
    return null;
  }
  const body = (await resp.json()) as {
    data?: {
      user?: {
        displayName: string;
        login: string;
        profileImageURL?: string;
        bannerImageURL?: string;
        stream?: { title?: string; viewersCount?: number; type?: string } | null;
      } | null;
    };
  };
  const user = body.data?.user;
  const info: TwitchChannelInfo | null = user
    ? {
        login: user.login ?? login,
        name: user.displayName ?? login,
        avatar: user.profileImageURL,
        banner: user.bannerImageURL,
        isLive: Boolean(user.stream && user.stream.type === "live"),
        title: user.stream?.title,
        viewers: user.stream?.viewersCount,
      }
    : null;
  cache.set(login, { at: Date.now(), info });
  return info;
};
