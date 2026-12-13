// self-host patch: arrival notifications to the admin's phone (ntfy).
//
// Deliberately fire-and-forget: a notification must never be able to slow down
// or break a room, so every failure is swallowed and the fetch is aborted after
// a few seconds. NOTIFY_URL is an ntfy topic URL — the topic IS the credential,
// so it belongs in .env (mode 600), never in the repo.
import config from "../config.ts";

const TIMEOUT_MS = 4000;
let lastWarn = 0;

export const notifyEnabled = () => Boolean(config.NOTIFY_URL);

type Headers = Record<string, string | string[] | undefined>;

const pick = (headers: Headers, name: string) => {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : (value ?? "");
};

// "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ... Chrome/158" -> "Windows/Chrome"
const shortUa = (ua: string) => {
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  return [os, browser].filter(Boolean).join("/");
};

export const describeVisitor = (visitor: {
  ip: string;
  country: string;
  ua: string;
}) =>
  [
    visitor.ip || "unknown ip",
    visitor.country && visitor.country !== "XX" ? visitor.country : "",
    shortUa(visitor.ua),
  ]
    .filter(Boolean)
    .join(" · ");

// Behind the Cloudflare tunnel req.ip is the cloudflared container for every
// visitor (no `trust proxy` on purpose: see the gate notes), so the real address
// has to come from the header Cloudflare sets. Direct LAN/dev requests fall back
// to the socket address.
export const visitorOf = (headers: Headers, fallback = "") => ({
  ip:
    pick(headers, "cf-connecting-ip") ||
    pick(headers, "x-forwarded-for").split(",")[0].trim() ||
    fallback,
  country: pick(headers, "cf-ipcountry"),
  ua: pick(headers, "user-agent"),
});

export const notify = (
  title: string,
  body: string,
  tags = "film_projector",
  priority = "3",
) => {
  if (!notifyEnabled()) {
    return;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // ntfy reads these from headers; headers are ASCII-only by design here.
  fetch(config.NOTIFY_URL, {
    method: "POST",
    headers: { Title: title, Tags: tags, Priority: priority },
    body,
    signal: controller.signal,
  })
    .catch((e: unknown) => {
      // Never let a notification break a room, but do not fail silently either:
      // a wrong NOTIFY_URL would otherwise be invisible.
      const now = Date.now();
      if (now - lastWarn > 5 * 60 * 1000) {
        lastWarn = now;
        console.warn(
          "[notify] delivery failed:",
          (e as Error)?.message ?? String(e),
        );
      }
    })
    .finally(() => clearTimeout(timer));
};

// One notification per key per window: a phone hopping between wifi and
// cellular reconnects constantly, and the admin does not need to hear about it.
const seen = new Map<string, number>();

export const shouldNotify = (key: string, windowMs: number) => {
  const now = Date.now();
  const last = seen.get(key) ?? 0;
  if (now - last < windowMs) {
    return false;
  }
  seen.set(key, now);
  if (seen.size > 500) {
    for (const [k, t] of seen) {
      if (now - t > windowMs) {
        seen.delete(k);
      }
    }
  }
  return true;
};
