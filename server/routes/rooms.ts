import { Router } from "express";
import type { Server } from "socket.io";
import { Room } from "../room.ts";
import { resolveShard } from "../utils/resolveShard.ts";
import { makeUserName } from "../utils/moniker.ts";
import config from "../config.ts";

// Room-management HTTP routes. Needs the io server + rooms map, so it's a factory.
export function roomsRouter(io: Server, rooms: Map<string, Room>) {
  const router = Router();

  // ─── WP: numbered rooms (room1-room6) ─────────────────────────────────────
  // self-host patch: fixed-name rooms, no auth, no DB. The server owns the counter —
  // single source of truth so every device gets the same sequence.
  const MAX_NUMBERED_ROOMS = 6;
  let numberedRoomCounter = 0;
  router.post("/createNumberedRoom", async (req, res) => {
    const n = (numberedRoomCounter % MAX_NUMBERED_ROOMS) + 1;
    numberedRoomCounter += 1;
    const candidate = "/room" + n;
    if (!rooms.has(candidate)) {
      const newRoom = new Room(io, candidate);
      rooms.set(candidate, newRoom);
      console.log("createNumberedRoom: ", candidate);
    }
    res.json({ name: candidate });
  });

  router.get("/resolveShard/:roomId", async (req, res) => {
    const shardNum = resolveShard(req.params.roomId);
    res.send(String(config.SHARD ? shardNum : ""));
  });

  router.get("/generateName", async (req, res) => {
    res.send(makeUserName());
  });

  return router;
}
