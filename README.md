# WatchCove

A website for watching videos together — synchronized playback with live chat for
YouTube, your own video files, streams, and more.

WatchCove is a self-hosted fork of [howardchung/watchparty](https://github.com/howardchung/watchparty)
(MIT licensed; the upstream LICENSE is retained). The customizations — branding, themes,
archive browser, join-retry hardening, and more — are inventoried in [PATCHES.md](PATCHES.md)
and marked in-source with `self-host patch` comments (`grep -rn "self-host patch" src server`).

## Highlights

- **Numbered rooms (`room1`–`room6`)**: the landing page drops you straight into
  `room1`; a square **＋** button next to Invite opens a room picker (jump to any
  room in this tab or a new tab — rooms auto-recreate on join)
- **YouTube search, two levels**:
  - typing in the URL bar shows a quick dropdown (YouTube + local Archive matches)
  - the green **🔍** button (or Enter) opens a tile-grid window with its own search
    box, 50 results per page and infinite scroll; failures (e.g. the daily API
    quota) are reported honestly instead of looking like "no results"
- **Client-side transcoding** for file share / direct URLs (WebCodecs) — the
  Transcode button is always visible and explains itself on unsupported browsers
- **Theming**: five color palettes, switchable live; all accents, popups and
  toasts follow the selected palette
- **Local movie archive**: browse and play files from a server-side media folder
- **Feedback button**: files GitHub issues directly to this repo

## Description

- Synchronizes the video being watched with the current room
- Plays, pauses, and seeks are synced to all watchers
- Supports:
  - Screen sharing (full screen, browser tab or application)
  - Stream-your-own-file (optionally converted in your browser via WebCodecs, for formats browsers can't play)
  - Video files on the Internet (anything accessible via HTTP)
  - YouTube videos
  - Magnet links (via WebTorrent)
  - .m3u8 streams (HLS)
- Create separate rooms for users on demand
- Text chat
- Video chat

Note: no accounts/subscriptions and no hosted virtual browsers — those hosted-service
features of upstream were removed (see PATCHES.md, "Phase 1.5").

## Quick Start

- Clone this repo via `git clone git@github.com:klassiccole/watch-cove.git`
- Install npm dependencies for the project via `npm install`
- Start the server via `npm run dev`
  - Defaults to port 8080, customize with `PORT` env var
  - Set `SSL_KEY_FILE` and `SSL_CRT_FILE` for HTTPS.
- Start the React application in a separate shell and port via `npm run ui`
  - Point to server using `VITE_SERVER_HOST` env var if you customized it above
  - Set `SSL_KEY_FILE` and `SSL_CRT_FILE` for HTTPS.
  - HTTPS is required by the browser for some WebRTC features (camera, etc.)
- Duplicate the `.env.example` file
- Rename it to `.env`
- Add config for the features you want as described in the advanced setup

## Advanced Setup (optional)

All of these are optional and the application should work without them. Some functionality may be missing.

### YouTube API (video search)

This project uses the YouTube API for video search, which requires an API key. You can get one from Google [here](https://console.developers.google.com).

Without an API key you won't be able to search for videos via the searchbox.

After creating a **YouTube Data API V3** access, you can create an API key which you can add to your environment variables by copying the `.env.example`, renaming it to `.env` and adding the key to the YOUTUBE_API_KEY variable.

After that restart your server to enable the YouTube API access on your server.

### Room Persistence

- Configure Postgres by adding DATABASE_URL to your .env file and then setting up the database schema
- This allows rooms to persist between server restarts

## Tech

- React
- TypeScript
- Node.js
- Redis (optional)
- PostgreSQL (optional)
- Docker
