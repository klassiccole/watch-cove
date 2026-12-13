// self-host patch: site-wide password gate (phase 1 of the auth plan).
//
// Guests: one shared password (GATE_PASSWORD env) → HttpOnly signed cookie,
// 30-day session. Phase 2: watch-accounts users bypass the gate entirely —
// all credential checks funnel through isAuthenticated(); when watch-accounts
// lands, verify its session inside that function and the rest is unchanged.
//
// Cookie details: value = "<expiryEpochMs>.<hmac>", signed with the gate
// password itself — rotating the password instantly invalidates every session.
// No Secure flag (the tailnet is plain HTTP; watch.coled.cc is HTTPS-terminated
// by the tunnel) — HttpOnly + SameSite=Lax still apply.
import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import crypto from "node:crypto";
import config from "../config.ts";
import { describeVisitor, notify, shouldNotify, visitorOf } from "./notify.ts";

const COOKIE_NAME = "watchcove-gate";
const SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export const gateEnabled = () => Boolean(config.GATE_PASSWORD);

const sign = (expiry: number) =>
  crypto
    .createHmac("sha256", config.GATE_PASSWORD)
    .update(String(expiry))
    .digest("hex");

const makeCookieValue = () => {
  const expiry = Date.now() + SESSION_MS;
  return `${expiry}.${sign(expiry)}`;
};

const parseCookies = (header: string | undefined) => {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(
        part.slice(idx + 1).trim(),
      );
    }
  }
  return out;
};

export const isAuthenticated = (req: {
  headers: { cookie?: string };
}): boolean => {
  if (!gateEnabled()) {
    return true;
  }
  const cookies = parseCookies(req.headers.cookie);
  const value = cookies[COOKIE_NAME] ?? "";
  const dot = value.lastIndexOf(".");
  if (dot <= 0) {
    return false;
  }
  const expiry = Number(value.slice(0, dot));
  const sig = value.slice(dot + 1);
  if (!Number.isFinite(expiry) || expiry < Date.now()) {
    return false;
  }
  const expected = Buffer.from(sign(expiry));
  const actual = Buffer.from(sig);
  return (
    expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  );
};

// ─── brute-force protection: failed attempts per IP ───
const attempts = new Map<string, number[]>();

const tooManyAttempts = (ip: string) => {
  const now = Date.now();
  // prune stale entries so the map can't grow unboundedly under IP spraying
  if (attempts.size > 500) {
    for (const [key, list] of attempts) {
      if (list.every((t) => now - t >= ATTEMPT_WINDOW_MS)) {
        attempts.delete(key);
      }
    }
  }
  const list = (attempts.get(ip) ?? []).filter(
    (t) => now - t < ATTEMPT_WINDOW_MS,
  );
  attempts.set(ip, list);
  return list.length >= MAX_ATTEMPTS;
};

const recordAttempt = (ip: string) => {
  const list = attempts.get(ip) ?? [];
  list.push(Date.now());
  attempts.set(ip, list);
};

const clearAttempts = (ip: string) => {
  attempts.delete(ip);
};

// ─── the gate page + password submission ───
const gatePage = (message: string) => {
  const msg = message
    ? `<div class="msg">${message}</div>`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>WatchCove</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center;
    justify-content: center; background: #1a1a1a; color: #e6e6e6;
    font-family: system-ui, sans-serif; }
  .card { background: #222; border: 1px solid #333; border-radius: 12px;
    padding: 32px; max-width: 360px; width: calc(100% - 32px); text-align: center; }
  h1 { font-size: 22px; letter-spacing: 1px; margin: 0 0 6px; }
  h1 span { color: #34d399; }
  p { color: #999; font-size: 13px; margin: 0 0 20px; }
  input { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 6px;
    border: 1px solid #444; background: #1a1a1a; color: #e6e6e6; font-size: 14px; }
  button { width: 100%; margin-top: 12px; padding: 10px 12px; border-radius: 6px;
    border: none; background: #34d399; color: #1a1a1a; font-weight: 700;
    font-size: 14px; cursor: pointer; }
  button:hover { filter: brightness(1.1); }
  .msg { color: #f87171; font-size: 13px; margin-bottom: 12px; }
</style>
</head>
<body>
  <div class="card">
    <h1>WATCH<span>COVE</span></h1>
    <p>This room is private. Enter the access password to continue.</p>
    ${msg}
    <form method="POST" action="/gate">
      <input type="password" name="password" placeholder="Access password" autofocus required />
      <button type="submit">Enter</button>
    </form>
  </div>
</body>
</html>`;
};

export const gateRouter = Router();

gateRouter.get("/gate", (req: Request, res: Response) => {
  if (!gateEnabled() || isAuthenticated(req)) {
    res.redirect("/");
    return;
  }
  const e = String(req.query.e ?? "");
  const message =
    e === "2"
      ? "Too many attempts — try again in a few minutes."
      : e === "1"
        ? "Wrong password — try again."
        : "";
  res.status(200).send(gatePage(message));
});

gateRouter.post("/gate", (req: Request, res: Response) => {
  if (!gateEnabled()) {
    res.redirect("/");
    return;
  }
  // self-host patch: per-IP limiting behind the Cloudflare tunnel — req.ip is
  // the tunnel container for EVERY visitor (one troll would lock the gate for
  // everyone), so key on CF-Connecting-IP (set by Cloudflare to the true client
  // IP, unspoofable through the tunnel) with req.ip as the direct-connect fallback
  const cfIp = req.headers["cf-connecting-ip"];
  const ip =
    (Array.isArray(cfIp) ? cfIp[0] : cfIp) ?? req.ip ?? "unknown";
  if (tooManyAttempts(ip)) {
    res.redirect("/gate?e=2");
    return;
  }
  const password = String((req.body as any)?.password ?? "");
  if (password !== config.GATE_PASSWORD) {
    recordAttempt(ip);
    res.redirect("/gate?e=1");
    return;
  }
  clearAttempts(ip);
  // self-host patch: tell the admin's phone that someone new got in. Deduped per
  // address, so a guest re-entering after clearing cookies does not spam.
  const visitor = visitorOf(req.headers, req.ip ?? "");
  if (shouldNotify(`gate:${visitor.ip}`, 10 * 60 * 1000)) {
    notify(
      "WatchCove: new visitor",
      `The gate was unlocked.\n${describeVisitor(visitor)}`,
      "bust_in_silhouette",
    );
  }
  res.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${makeCookieValue()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(
      SESSION_MS / 1000,
    )}`,
  );
  res.redirect("/");
});

// ─── the middleware: everything except /gate requires a session ───
export const gateGuard = (req: Request, res: Response, next: NextFunction) => {
  if (!gateEnabled() || req.path === "/gate") {
    next();
    return;
  }
  if (isAuthenticated(req)) {
    next();
    return;
  }
  // API/XHR callers get a clean 401; browser navigations get the gate page
  if (
    req.method === "GET" &&
    (req.headers.accept ?? "").includes("text/html")
  ) {
    res.redirect("/gate");
    return;
  }
  res.status(401).json({ error: "authentication required" });
};

// ─── socket.io handshake gate ───
export const ioGate = (
  socket: { handshake: { headers: { cookie?: string } } },
  next: (err?: Error) => void,
) => {
  if (!gateEnabled()) {
    next();
    return;
  }
  const cookies = parseCookies(socket.handshake.headers.cookie);
  if (isAuthenticated({ headers: { cookie: socket.handshake.headers.cookie } })) {
    next();
    return;
  }
  next(new Error("auth required"));
};
