import config from "./config.ts";
import fs from "node:fs";
import express from "express";
import compression from "compression";
import cors from "cors";
import https from "node:https";
import http from "node:http";
import path from "node:path";
import { Server } from "socket.io";
import { Room } from "./room.ts";
import { redis } from "./utils/redis.ts";
import { subtitlesRouter } from "./routes/subtitles.ts";
import { youtubeRouter } from "./routes/youtube.ts";
import { roomsRouter } from "./routes/rooms.ts";
import { feedbackRouter } from "./routes/feedback.ts";
import { giphyRouter } from "./routes/giphy.ts";
import { archiveRouter } from "./routes/archive.ts";
import { proxyRouter } from "./routes/proxy.ts";
import { kickRouter } from "./routes/kick.ts"; // self-host patch: Kick channel preview
import { twitchRouter } from "./routes/twitch.ts"; // self-host patch: Twitch channel preview
import {
  gateGuard,
  gateRouter,
  ioGate,
  isAuthenticated,
} from "./utils/gate.ts"; // self-host patch: site-wide password gate

// self-host patch: fail closed. An empty GATE_PASSWORD used to leave the whole
// site open without a word — one rebuild with the env var missing and the gate
// was silently gone. Now the server refuses to start unless the operator opts
// out deliberately (GATE_DISABLED=1, for local dev only).
if (!config.GATE_PASSWORD && process.env.GATE_DISABLED !== "1") {
  console.error(
    "[gate] GATE_PASSWORD is empty: refusing to start with the site-wide " +
      "password gate disabled. Set GATE_PASSWORD, or GATE_DISABLED=1 for local dev.",
  );
  process.exit(1);
}
if (!config.GATE_PASSWORD) {
  console.warn("[gate] GATE_DISABLED=1: the site-wide password gate is OFF");
}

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
  // self-host patch: gate the socket.io HTTP handshake — io.use() middleware only
  // covers the main namespace, but rooms are DYNAMIC namespaces that don't inherit
  // it; allowRequest runs on every connection's HTTP handshake regardless of
  // namespace (defense in depth alongside the room-level auth)
  allowRequest: (req, callback) => {
    callback(null, isAuthenticated(req));
  },
});
const rooms = new Map<string, Room>();
// Following functions iterate over in-memory rooms
safeInterval("minuteMetrics", minuteMetrics, 60 * 1000);
safeInterval("unloadRooms", unloadRooms, 1000);

app.use(cors());
app.use(express.json());
app.use(express.raw({ type: "text/plain", limit: 1000000 }));
// self-host patch: form body for the site-wide gate password POST
app.use(express.urlencoded({ extended: false }));
// self-host patch: socket.io connections require the gate session too
io.use(ioGate);

app.get("/ping", (_req, res) => {
  res.json("pong");
});

// self-host patch: site-wide password gate — the gate page itself is reachable,
// everything else (pages, API, static, SPA fallback) requires the session
app.use(gateRouter);
app.use(gateGuard);

// Data's already compressed so go before the compression middleware
app.use(subtitlesRouter);

app.use(compression());

app.use(youtubeRouter);
app.use(roomsRouter(io, rooms));
app.use(feedbackRouter);
app.use(giphyRouter);
app.use(archiveRouter);
app.use(proxyRouter);
app.use(kickRouter); // self-host patch: Kick channel preview
app.use(twitchRouter); // self-host patch: Twitch channel preview

app.use(express.static(config.BUILD_DIRECTORY));
// Send index.html for all other requests (SPA)
app.use("/*splat", (_req, res) => {
  res.sendFile(
    path.resolve(
      import.meta.dirname + `/../${config.BUILD_DIRECTORY}/index.html`,
    ),
  );
});

async function unloadRooms() {
  // Unload rooms that are empty and idle
  // Frees up some JS memory space when the process is long-running
  // Rooms are ephemeral: on reconnect the numbered-room flow recreates them
  let freedCount = 0;
  const start = Date.now();
  for (const [key, room] of rooms.entries()) {
    if (
      room.roster.length === 0 &&
      Number(room.lastUpdateTime) < Date.now() - 8 * 60 * 60 * 1000
    ) {
      console.log("freeing room %s from memory on shard %s", key, config.SHARD);
      room.destroy();
      rooms.delete(key);
      freedCount += 1;
    } else if (room.roster.length) {
      room.lastUpdateTime = new Date();
    }
  }
  if (freedCount) {
    console.log("[UNLOADROOMS] %s freed in %sms", freedCount, Date.now() - start);
  }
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
