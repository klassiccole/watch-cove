import { Router } from "express";
import fs from "node:fs";
import path from "node:path";

// ─── WP: Archive (file browse/stream) ────────────────────────────────
// self-host patch: read-only listing + Range-enabled streaming under ARCHIVE_DIR
const ARCHIVE_DIR = process.env.ARCHIVE_DIR || "/archive";
const ARCHIVE_VIDEO_EXTS = [".mp4", ".m4v", ".webm", ".mov", ".ogv", ".ogg"];

function safeArchivePath(relPath: string): string | null {
  const base = path.resolve(ARCHIVE_DIR);
  const abs = path.resolve(base, relPath.replace(/^(\/|\\)+/, ""));
  if (abs !== base && !abs.startsWith(base + path.sep)) {
    return null;
  }
  return abs;
}

export const archiveRouter = Router();

archiveRouter.get("/archive/list", async (req, res) => {
  const rel = String(req.query.path ?? "");
  const abs = safeArchivePath(rel);
  if (!abs) {
    res.status(400).json({ error: "bad path" });
    return;
  }
  let entries;
  try {
    entries = await fs.promises.readdir(abs, { withFileTypes: true });
  } catch (e) {
    res.status(400).json({ error: "bad path" });
    return;
  }
  const folders: string[] = [];
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) {
      folders.push(entry.name);
    } else if (ARCHIVE_VIDEO_EXTS.includes(path.extname(entry.name).toLowerCase())) {
      files.push(entry.name);
    }
  }
  folders.sort();
  files.sort();
  res.json({ path: rel, folders, files });
});

// self-host patch: recursive filename search over ARCHIVE_DIR for the URL-bar dropdown
archiveRouter.get("/archive/search", async (req, res) => {
  const q = String(req.query.q ?? "").toLowerCase();
  const results: { path: string; name: string }[] = [];
  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (depth > 5 || results.length >= 25) {
      return;
    }
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const entry of entries) {
      if (results.length >= 25) {
        return;
      }
      if (entry.name.startsWith(".")) continue;
      const relChild = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(dir, entry.name), relChild, depth + 1);
      } else if (
        ARCHIVE_VIDEO_EXTS.includes(path.extname(entry.name).toLowerCase())
      ) {
        if (!q || entry.name.toLowerCase().includes(q)) {
          results.push({ path: relChild, name: relChild });
        }
      }
    }
  };
  await walk(ARCHIVE_DIR, "", 0);
  res.json({ results });
});

archiveRouter.get("/archive/file", (req, res) => {
  const rel = String(req.query.path ?? "");
  const abs = safeArchivePath(rel);
  if (!abs) {
    res.status(400).json({ error: "bad path" });
    return;
  }
  // sendFile honors Range headers, which the HTML5 player needs for seeking
  res.sendFile(abs, { dotfiles: "deny" }, (err) => {
    if (err && !res.headersSent) {
      res.status(404).json({ error: "not found" });
    }
  });
});
