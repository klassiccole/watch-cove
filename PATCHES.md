# WatchCove — Fork Patch Inventory

Every intentional deviation from upstream `howardchung/watchparty`. All code changes are
marked with `self-host patch` comments in-source — `grep -rn "self-host patch" src server`
is the searchable index. Banners read `─── WP: <feature> ───`.

## Rebuild

```bash
cd ~/watchparty && sudo docker compose up -d --build
```
Always **hard-refresh (Ctrl+Shift+R)** afterwards — stale cached HTML/JS causes most "bugs".

## Updating from upstream

```bash
cd ~/watchparty/src && git pull
```
Local edits live in these files (expect conflicts; re-apply from the patch markers):
`Dockerfile`, `index.html`, `src/index.tsx`, `src/App.tsx`-ish areas of
`src/components/App/App.tsx`, `src/components/App/{App.module.css,HTML.ts}`,
`src/components/TopBar/{TopBar.tsx,TopBar.module.css}`,
`src/components/Controls/{Controls.tsx,Controls.module.css}`,
`src/components/Chat/Chat.tsx`, `src/components/{Archive/ArchiveModal.tsx (new file),
ComboBox/ComboBox.tsx,InviteButton/InviteButton.tsx}`, `src/utils/{utils.ts,examples.ts}`,
`src/server/server.ts`.
Known upstream bug: their `package-lock.json` is out of sync with `package.json`, so the
Dockerfile uses `npm install` instead of `npm ci` (do not "fix" this back).

## Configuration (env / files)

| Setting | Where | Notes |
|---|---|---|
| `GIPHY_API_KEY` | docker-compose.yml | GIF search; server-side only |
| `YOUTUBE_API_KEY` | docker-compose.yml | required for YouTube search + title resolution |
| `ARCHIVE_DIR` | docker-compose.yml | defaults `/archive` (mount: `/mnt/Omega/VIDEO/MOVIES:/archive:ro`) |
| `NOTIFY_URL` | `.env` (0600, not compose) | ntfy topic URL for arrival notifications; empty = off. The topic is a credential |
| Color palettes | `src/utils/themes.tsx` | 5 palettes, default **Emerald** (matches recollective, the companion app); Mantine ramps `blue`/`green` → palette primary, `red`/`yellow` → palette secondary, so error/warning/success popups follow the theme; constants in `utils.ts` (`WP_VOLUME_DEFAULT`, `WP_VOLUME_STEP`, `WP_SEEK_STEP`) |
| Numbered rooms cap | `server/server.ts` | `MAX_NUMBERED_ROOMS = 6` |
| Custom avatars | `src/utils/utils.ts` | `customAvatars` map, images in `src/public/avatars/` |

## Feature patches (grouped)

### Rooms
- Per-tab viewer identity: clientId/sessionId moved to sessionStorage (was
  localStorage) — two tabs of the same room used to evict each other's
  connection (server duplicate-identity kick) and ping-pong
  "disconnected / retrying"; each tab is now its own viewer
- Landing page `/` redirects to `/watch/room1`
- New Room button: numbered rooms `room1`–`room6`, server-owned counter
  (`/createNumberedRoom`), wraps after 6; rooms auto-recreate on join if dead
- New Room is a 36px square icon in the username row between Invite and Theme
  (desktop AND mobile); top-bar button hidden in rooms (`hideNewRoom`), kept on
  static pages and the home hero. Icon: `IconDeviceDesktopPlus` (screen with a
  plus at its edge; issue #14 — was a filled circle-plus)
- Clicking it opens a room picker dialog (`src/components/NewRoomButton/
  NewRoomModalButton.tsx`): all six numbered rooms, each with navigate /
  open-in-new-tab actions; current room marked "You're here". Rooms auto-recreate
  on join, so navigating straight to a number is equivalent to "new room"

### Archive (server file browser)
- Server endpoints: `/archive/list`, `/archive/search` (recursive, capped 25),
  `/archive/file` (Range-enabled streaming)
- Archive button + modal (browse folders, Queue, Play now); extension-filtered
  (mp4/m4v/webm/mov/ogv — no transcoding, mkv/avi won't play)
- Archive results mixed into the URL-bar dropdown; relevance rule: query covering
  ≥50% of a filename promotes Archive results above YouTube

### Playback sync
- YouTube live detection (final): the player's getVideoData() carries an
  undocumented isLive boolean — read it every second and drive isLiveStream
  from it directly (verified true on live cams, false on VODs). This replaces
  two failed duration heuristics: getDuration() is FROZEN at load time for
  lives (only currentTime advances), so growth detection could never work;
  and ad transitions fake growth, which false-positive'd VODs into live mode
- YouTube-only layout: the player controls flow BELOW the video instead of
  overlaying it (playerRow/playerContainer gain a flex-column variant; Controls
  gets an `inFlow` prop), so YouTube's floating buttons — the "Watch on
  YouTube" logo especially — are never covered by our controls bar. Fullscreen
  keeps the overlaid controls; the video area shrinks by the controls' height
  so everything stays on one page
- Tab-return resync without reload (issues #19/#20): a REC:host describing the
  media already playing no longer tears the player down (the old full reload —
  pauseVideo → stopVideo → clearState → reload — on every REC:host made
  returning-from-another-tab restart the video and glitch pause/keep-audio).
  Same-media REC:host now: seeks to the room position, resumes the local player
  if the browser auto-paused it in the background, and clears the spinner.
  Play/pause/seek/rate/loop still arrive via their dedicated events
- Captions off by default: `cc_load_policy=0` on the YT embed; YT `onApiChange` handler
  forces captions off whenever the captions module (re)loads (covers VOD and live streams
  even when the browser has a remembered captions-on preference); HTML5 videos hide any
  track the browser auto-enables on `loadedmetadata` unless the user explicitly turned
  captions on (`userEnabledCaptions` flag in `HTML.ts`, set by `setSubtitleMode`)
- Mobile backgrounding: player state changes while `document.hidden` are not broadcast;
  on return, `CMD:askHost` resyncs the returning viewer
- Unmute overlay uses the remembered volume (was hard-coded max)

### Volume
- Mobile: the wrapped controls bar puts the volume controls on their own line —
  the slider stretches to fill the line (desktop keeps the fixed 100px)
- Perceptual curve (position²), default 50%, remembered per browser, scroll wheel ±5%
- Position lives in App state (survives Controls remounts); never call `refreshControls`
  during a slider drag

### Timeline
- Controls bar: symmetric right padding (10px, was left-only) — the volume slider
  otherwise touches the flush-adjacent chat column (issue #15)
- Scroll wheel on the seek bar = ±5s for the whole room (uses fresh time via ref)
- Live streams (YouTube live, Twitch, Kick — anything detected as `isLiveStream`):
  the timeline is non-interactive (no click-seek, no wheel-seek, no hover timestamp,
  default cursor), rendered as a solid full-width bar with no buffer chunks, and both
  wall-clock timers are hidden — the red LIVE badge is the only marker. The Sync
  button (jump room to live edge) is unchanged. VOD behavior untouched

### Media/queue
- YouTube Shorts: `YOUTUBE_VIDEO_ID_REGEX` matches `/shorts/<id>` — resolveTitle
  (top-bar title) 400'd on Shorts links before, and Shorts IDs were invisible to
  every other regex consumer (playlist dedup)- URL bar inputs: `autoComplete="off"` (the browser otherwise offered
  previously-pasted page URLs; field is for media URLs only)
- Magnifier button ALWAYS opens the YouTube browse/search window (typed text
  searches, empty opens browse) — it previously replayed the current video or
  played a pasted URL directly, making the button unreliable (user feedback;
  supersedes an earlier session's "replay current media" behavior)
- Token-leak fix: the URL bar showed RAW proxied media URLs on focus (the old
  isHttp preference) — proxied kick/twitch URLs carry signed playback tokens,
  and the input's hover tooltip exposed the whole thing. The bar now always
  shows the friendly display name; Enter on the untouched field replays the
  current media, and the magnifier treats it as browse (not a search)
- Direct "Play now" while the queue has items asks for confirmation
  (Play Now / Add to Queue / Cancel)
- YouTube tile-grid results screen (issue #6): a green square Search button sits
  left of the URL bar (uniform with the other square buttons). It opens the tile
  modal — with a typed query it searches right away; empty it opens as a Browse
  window with its own search box. Typing in the URL bar keeps the quick scrolling
  dropdown (YouTube + Archive results); the link icon in the form disappears with
  the placeholder while typing. Tiles: lazy thumbnails, click = play, + = queue.
  Infinite scroll via `/youtubeSearchPage` (`searchYoutubePage` in
  `server/utils/youtube.ts`): 50/page with nextPageToken, one API call per page
- Ctrl/Cmd + ←/→ steps the room playback rate through the speed-menu presets
  (0.25x–3x, Auto counts as 1x) — slow motion / fast forward, room-wide like the
  menu (issue #7; request replaced "vertical arrow keys" with this)
- Transcode toggle button always visible; in browsers without WebCodecs encoders
  (e.g. Firefox) it stays grey and explains why on click/tooltip instead of hiding
  (`isClientTranscodeSupported()` in `src/utils/clientTranscode.ts`)

### Twitch + Kick streams (self-host patch, 2026-12-03)
- **Twitch was fully broken**: Twitch's playlist URLs are now extensionless token URLs
  (`https://useNN.playlist.ttvnw.net/v1/playlist/<token>`, a direct media playlist with
  CORS-open segments), so (a) `isHls()` (`.m3u8` substring check) missed them and clients
  fell through to the native player → "It doesn't look like this is a media file!", and
  (b) `routes/proxy.ts` routes on the `.m3u8` extension → 404. Additionally
  `startHosting` crashed (`new URL("")`) because `TWITCH_PROXY_PATH` was never set in the
  compose files, silently hosting the raw twitch.tv page URL
- Fixes: `startHosting` builds the proxy base from `TWITCH_PROXY_PATH` or the Host header
  the client actually used (+ `x-forwarded-proto`, works direct-LAN, through the tunnel,
  and in dev); proxy route also passes through extensionless `/playlist/` URLs;
  `isHls()` treats anything under `/proxy` as HLS
- **Kick streams added** (`kick.com/{slug}`): server resolves the live playback m3u8 via
  Kick's unofficial channel API (`server/utils/kick.ts`, 30s cache; Kick runs AWS IVS so
  this mirrors the Twitch flow). Only the master playlist is proxied — variants and
  segments are CORS-open on the CDN. `isDirectVideoUrl` excludes `kick.com` like
  reddit/twitch. Offline channels post a system chat message instead of hosting junk
- NOT included: Kick chat. Kick killed their old Pusher websocket (all third-party chat
  libs broken) and WAF-blocks the auth endpoints of the new one; abandoned deliberately
- Note: kick.com's security policy 403s known browser UA strings from non-browser
  requests; the default Node/undici UA works (documented in `server/utils/kick.ts`)

### Chat
- Video chat HIDDEN (issue #21), not removed: the Join button, Leave button,
  and camera/mic toggles in the People panel are gated behind
  `ENABLE_VIDEO_CHAT = false` in `src/components/VideoChat/VideoChat.tsx`.
  All plumbing (mediasoup, server handlers, screenshare/file share) is
  untouched — flip the flag to true to re-enable. Screenshare and file share
  are unaffected- Link preview cards (issue #16, + #24/#25 follow-ups): links in chat render as
  compact cards instead of raw strings; media notices ("changed the video") now
  show ONLY the card + a tiny caption (the raw URL text is gone, #25), and
  playable cards (YouTube/Kick/Twitch/archive/media files) get a green PLAY
  button that hosts that link in the room (#24)
- Link preview cards (issue #16): links in chat render as compact cards instead
  of raw strings — YouTube links get a thumbnail + resolved title (server
  /resolveTitle, cached client-side; also handles Shorts); Kick channel links
  get the channel banner + name (+ live/viewer count when live, via the new
  /api/kick/channel/:slug route); Twitch channel links get avatar/name
  (+ live/viewer count when live, via /api/twitch/channel/:login — Twitch's
  public web GraphQL endpoint, unofficial like Kick's API); any other link
  gets a hostname chip with a friendly label (media display name for
  "changed the video"-type notices). A message that is only a link renders
  as the card; text+link messages keep the text with the card below. Image
  (GIF) messages keep rendering as images. Proxied "changed the video to"
  URLs preview their underlying media URL (the displayName param)
- Live-stream chat notices: live positions are stored as negative offsets from
  the live edge; chat was printing them raw ("paused the video at -36:37",
  "@ -36:37" tags). Now: VOD messages keep the position, live ones read
  "paused the video (live)" / "started the video (live)" / "jumped around on
  the live stream", and the per-message position tag is omitted for lives
- Unread badge (issue #5): red indicator with the count on the chat toggle
  (desktop) when messages arrive while the panel is closed or the browser tab
  is in the background; count shows 9+ past nine, resets when the panel is
  opened or on returning to the tab with the chat visible. Playback notices
  (paused/jumped/changed video — `cmd`-tagged chat entries) don't count- Chat column never clips on narrow windows: `.leftColumn` got `min-width: 0` so the
  player column shrinks (video letterboxes via object-fit) instead of the flex row
  overflowing and cutting the chat column (400px wide) offscreen (horizontal
  scrollbar; chat briefly narrowed to 350, reverted to 400 by user preference —
  the fluid panels below make the width non-critical).
  Previous attempt had fixed the video sizing inside its column but not the column's
  flex min-width — that was the actual culprit
- Follow-up: with the column shrinkable, the buttons row's right end (Transcode,
  which had flexShrink: 0, then the chat-toggle arrow) got clipped instead —
  `.buttonsRow` now wraps (`flex-wrap: wrap`; `.shareButton` min-width keeps wrapped
  rows neat) and Transcode lost its flexShrink: 0. Arrow to close chat always reachable
- Follow-up 2: the arrow then wrapped onto its own line at some widths — moved it
  out of the buttons row entirely; it's pinned to the right end of the URL row
  (desktop-only, after the input's clear button), flush against the chat column edge
- Mobile (issue #8): the chat column kept its fixed 400px width on phones (384px
  viewport → 24px side-to-side scroll). On mobile it now stacks full-width below
  the video (`width/maxWidth: 100%` when `isMobile()`); vertical scrolling is the
  intended stacked layout
- Mobile gutters: symmetric 8px margins (wrapper width pairs with its margins;
  rows stretch full-width — the old `calc(100% - 8px)` double-shrink left 8px
  gutter on the left only and a gap right of the URL bar's ✕)
- Mobile volume slider: on the wrapped controls bar the volume line stretches
  full-width (desktop keeps the fixed 100px)
- Tap-to-pause for YouTube: a transparent capture layer over the iframe routes
  taps to roomTogglePlay (same handler as the native video/space key/pause
  button) — YouTube's mobile embed ate taps unreliably; Unmute overlay z-indexed
  above the capture layer so its button stays clickable. The layer clips out the
  bottom-right corner so YouTube's "Watch on YouTube" logo link stays clickable
  (issue #18). Also: YouTube's shouldPlay() now treats UNSTARTED/CUED as "should
  play" — a phone that blocks the autoplay attempt leaves the player stuck in
  those states (not PAUSED), which made every tap emit "pause" and the video
  could never be started
- YouTube live quality (#18): the dynamic playback-rate nudge loop excluded
  YouTube — the isLiveStream flag never detects YT live, so the loop rate-nudged
  live YT players (1.05–1.1x), pushing them behind/buffering until YouTube
  degraded quality to 240p. YT embeds manage their own live edge and quality
- Emoji picker loads the full bundled emoji set (`init({ data })`, no CDN)
- Emoji picker + GIF panel are fluid-width (100% of the chat column) — fixed widths
  (emoji-mart default, GIF 380px) bled past the column edge when the column was
  narrower than the panel
- GIF search panel (Giphy proxy), GIF button left of emoji, sends inline images;
  image-only messages hide the raw URL text

### Branding / UI
- Hovering the video shows the media title: native tooltip on the native
  player; for YouTube a custom gradient title overlay fades in on hover
  (pure CSS, pointer-events none) — the capture layer blocks mousemove from
  reaching the iframe so YouTube's own hover-title never triggers, and pausing
  was the only way to reveal it (issue #23 reopened + refixed). Also covers
  fullscreen, where the top bar is hidden
- Project name: **WatchCove** (formerly WatchPirate); repo `klassiccole/watch-cove`
- WatchPirate/WatchCove logo (rounded), favicon, tab title `WatchCove`
- Top-bar wordmark: **WATCHCOVE** two-tone, no space (WATCH in palette primary, COVE in
  palette secondary; follows the selected theme)

### Link previews + icons
- `public/og.png` — 1200×630 link-preview image (film-reel logo on solid Emerald
  green, WATCHCOVE wordmark below); regenerate: `magick -size 1200x630 xc:'#34D399' \
  ( favicon_circle.png -resize 420x420 ) -gravity center -geometry +0-40 -composite \
  ( -background none -fill '#1B1917' -font DejaVu-Sans-Bold -pointsize 72 label:WATCHCOVE \
  -gravity center -geometry +0+215 -composite og.png` (run in `public/`)
- `index.html` meta: `og:title/description/url/image` + `twitter:card` (summary_large_image)
  with absolute URLs to `https://watch.coled.cc/og.png`; description text mirrors
  "watch videos together…"; company meta replaced Gravitech with WatchCove
- Full icon chain: `favicon.ico`, 192/512 PNG icons, `apple-touch-icon.png` (180),
  `site.webmanifest` (name/icons/theme colors) — declared in `index.html`; iOS/Android
  home-screen bookmarks and PWA installs show the WatchCove logo
- Color scheme: logo palette — gold primary accent, crimson reserved accents
- Removed: Discord/GitHub/Sign-in/Settings/VBrowser buttons, demo link suggestions
- Header spacing; mobile: icon-only centered buttons, rows reordered above the URL bar
  via CSS `order`, pinch-zoom disabled, now-playing title desktop-only (marquee when long)
- Custom avatars per username (see config table)

### Feedback ("Found a problem?" → GitHub issues)
- Square bug-report ActionIcon (36px) between the theme and invite buttons
  (`src/components/FeedbackButton/`)
- Modal mirrors recollective's "Found a problem?" box: category pills
  (Bug / Something looks wrong / Feature idea), short summary, details,
  optional diagnostics (page, viewport, user agent, theme); panel/chip box
  styling follows recollective's design, accents from the active theme palette
- Server `POST /feedback` (`server/server.ts`) files an issue (`[feedback] <category>: <title>`)
  to `GITHUB_FEEDBACK_REPO` using `GITHUB_FEEDBACK_TOKEN` (fine-grained PAT,
  Issues read/write on watch-cove only) — token stays server-side
- Per-IP 30s rate limit; returns `{status:"filed", issue_number}`; no local
  queue fallback (WatchCove has no DB — GitHub failure shows a retry error)
- Env vars live in docker-compose (live + test), outside the repo, never committed

### Server (misc)
- Site-wide password gate (phase 1 of the auth plan): GATE_PASSWORD env → a
  gate page at /gate; success sets an HttpOnly HMAC-signed cookie (30-day
  session, signed with the gate password so rotating it kills all sessions).
  The gate covers room pages, the API, static files, the SPA fallback AND the
  socket.io handshake (via allowRequest — io.use() middleware does NOT cover
  dynamic room namespaces). Per-IP rate limit: 10 wrong attempts / 15 min.
  Gate disabled entirely when GATE_PASSWORD is empty. Cookie is host-scoped
  (cole-pc and watch.coled.cc each prompt once). Everything funnels through
  isAuthenticated() in server/utils/gate.ts — that's the seam where the
  watch-accounts session check lands in phase 2 (logged-in users bypass the
  password page)
- Unread badge (issue #5):
- `/resolveTitle` — YouTube title for direct-hosted links
- Socket transport `polling` fallback + relaxed ping timeouts (mobile join reliability)

## Phase 2, step 2: server routes split into modules (2026-12-02)

`server.ts` (652 lines) is now pure bootstrap: HTTP/HTTPS + socket.io setup,
rooms map, intervals, global middleware, /ping, static/SPA fallback, and the
unloadRooms/minuteMetrics jobs. All HTTP routes moved to `server/routes/` as
Express routers (pure moves, mount order preserved):

- `subtitles.ts` — /subtitle/:hash, /subtitle, /downloadSubtitles, /searchSubtitles
  (mounted BEFORE compression — it serves pre-gzipped data)
- `youtube.ts` — /youtube, /youtubeSearchPage, /youtubePlaylist, /resolveTitle
- `rooms.ts` — /createNumberedRoom, /resolveShard, /generateName
  (factory function taking (io, rooms) — creating rooms needs both)
- `feedback.ts`, `giphy.ts`, `archive.ts`, `proxy.ts` — as named

Phase 2 paused here by decision: step 3 (room.ts extraction) deferred
indefinitely — room.ts (890 lines) stays as one orchestrator class; revisit
if/when the account service needs ownership work. Steps 4 (constants/caching)
and 5 (HMAC clientIds, then Redis removal) also parked.

## Phase 2, step 1: postgres persistence deleted (2026-12-02)

Rooms are ephemeral by design and the deployment never ran a database — every
persisted path was already dead ("Database is not available" errors or
silently-skipped branches). Deleted:

- `server/utils/postgres.ts`, `pg`/`@types/pg` deps, `sql/` schema folder,
  `DATABASE_URL` config, `.env.example` line
- room.ts: `serialize`/`deserialize`/`saveRoom`, constructor `roomData` param,
  socket-middleware password/capacity checks, `getRoomState`/`setRoomState`/
  `setRoomOwner`, `validateOwner`, `isSub`, `isChatDisabled`, `creator`
- server.ts: `io.engine.use` persisted-room loader, `/resolveRoom`, `/roomData`,
  `saveRooms` interval → `unloadRooms` (still frees empty rooms from memory,
  minus the no-op DB save)
- config: `ROOM_CAPACITY`/`ROOM_CAPACITY_SUB`/`FREE_ROOM_LIMIT`/
  `SUBSCRIBER_ROOM_LIMIT` (capacity was only enforced in the postgres branch)
- client: Permanent Room admin settings (were `owner && user?.uid`-gated, never
  rendered), `PermanentRoomModal`, `/r/:vanity` route + `vanity` prop +
  `/resolveRoom` fetch, `REC:getRoomState` listener, dead state fields
  (vanity/password/mediaPath/roomTitle/roomDescription/roomTitleColor/inviteLink/
  isChatDisabled), ComboBox `mediaPath` + `getMediaPathResults`
- `Lock Room` kept (server-side lock is the account-service seam; currently
  honestly reports "requires login"). Kick/delete-chat-messages now run without
  the (always-true without DB) owner check — same behavior as production today;
  ownership returns with the account service.

## Phase 1.5: hosted-service feature removal (2026-12-02)

Upstream features that only made sense for their hosted service are **deleted**, not
just hidden. Rationale: watch-cove has no accounts, no billing, and screenshare
replaces the virtual browser. If a future feature needs one of these, port the idea
from upstream rather than reverting.

Deleted client-side:
- `VBrowser` components (`src/components/VBrowser/*`, `VBrowserModal`), `/create`
  page, `Home` (already orphaned), `Discord` auth page, `LoginModal`, `ProfileModal`,
  `SubscribeButton`, `SubscribeModal`, firebase init in `src/index.tsx` and
  `src/config.ts`, `getUserImage`/`isVBrowser`/`MD5` in `src/utils`
- `MetadataContext.user` retyped as plain `{uid, displayName?, photoURL?}` — a future
  account service can populate it. `isSubscriber` is always true (no tiers).

Deleted server-side:
- `server/vm/*` (VM providers + pool logic), `vmWorker.ts`, vbrowser assignment /
  queue / controller logic in `room.ts`, `CMD:startVBrowser`/`stopVBrowser`/
  `changeController`/`CMD:uid` handlers, `REC:changeController`
- `utils/firebase.ts`, `utils/stripe.ts`, `utils/getStats.ts`, `timeSeries.ts`,
  `cleanup.ts`, `syncSubs.ts`, `discordBot.ts`
- Endpoints: `/createRoom`, `/checkoutSub`, `/subSuccess`, `/manageSub`,
  `/updateEmail`, `/deleteAccount`, `/metadata`, `/listRooms`, `/deleteRoom`,
  `/linkAccount` (all), `/stats`, `/health/:metric`, `/timeSeries`; dev-only
  `vmWorker` import; `release()` interval (vbrowser-only)
- Config defaults for VBROWSER_*/VM_*/DO_/HETZNER_/SCW_/DOCKER_VM_*, STRIPE_,
  DISCORD_*, FIREBASE_*, STATS_KEY, BETA_USER_EMAILS
- package.json deps: `stripe`, `firebase-admin`, `discord.js`, `node-ssh`, `firebase`

Kept intentionally (still wired to optional DATABASE_URL):
- postgres room persistence, `setRoomOwner`/`setRoomState`, `/resolveRoom`,
  `/roomData`, `socket.isSub` (always false), `ROOM_CAPACITY_SUB`,
  `FREE_ROOM_LIMIT`/`SUBSCRIBER_ROOM_LIMIT` — revisit in Phase 2; `sql/` still
  holds the schema (vbrowser/subscriber tables there are now unused)

## Phase 1 audit notes (2026-12-02)

Code-cleanup decisions, so future sessions don't re-litigate them:

- **Naming**: package.json name is `watch-cove`; root component is `WatchCove`
  (`src/index.tsx`). In-source patch banners stay `─── WP: <feature> ───` — short and
  grep-friendly (`grep -rn "self-host patch" src server` is still the index). Don't
  rename the banners; the marker text is load-bearing for the update-from-upstream workflow.
- **Kept as-is (intentional)**: `localStorage` keys `watchparty-clientid`,
  `watchparty-sessionid`, `watchparty-passwords`, `watchparty-setting`, and
  `watchpirate-theme` — renaming them would silently wipe existing users' saved
  settings. Also `window.watchparty.*` globals and `watchPartyYTPlayer` (broad,
  zero-user-value rename — revisit only in a dedicated pass).
- **Console log triage (2026-12-02)**: removed client-side per-message spam —
  mediasoup `PUBLISH:`/`SUBSCRIBE:` info logs in `App.tsx` (~20), WebRTC signaling
  `recv`/`send` dumps in `VideoChat.tsx`, `[DATA]` dump in `VBrowser/client.ts`,
  raw Stripe session dump in `SubscribeButton.tsx`. Kept all `console.error`/
  `console.warn` and all server-side logs (those are operational: VM lifecycle,
  room load/release, feedback failures — useful in `pm2`/`journalctl`).
  Remaining client `console.log`s are rare-path diagnostics (torrent init, YT
  ready/retry, DASH/HLS live detection) — acceptable.
- **Upstream TODOs (inherited, not ours)** — port candidates if ever relevant:
  `room.ts` reverse-proxy IP (X-Real-IP), mediasoup permission check,
  mediasoup user limits, owner-only password sends (×2), `server.ts` query-param
  refactor (×2), `postgres.ts` compound conditions, `vm/*` provider edge cases.
  All are upstream-hosted-service concerns; watch-cove's single-shard docker
  deployment makes most of them moot. Do not delete — they document upstream intent.

## Backups

- Full patched source + compose: `/mnt/Omega/PROGRAMS/MY PROGRAMS/WatchPirate`
- Refresh after major changes: copy `~/watchparty/src` (excluding `.git`) + `docker-compose.yml`
- Emergency source recovery: `sudo docker cp watchparty:/usr/src/src/components/<file>` —
  the container holds the source as of the last build

### Mobile chat (top entry, newest-first)
- Mobile only (≤600px; desktop untouched — all CSS rules inside the media query)
- Chat entry box (with emoji + GIF buttons) moved to the top of the chat panel,
  directly under the video; reply banner stays attached above the input
- Message list rendered newest-first (`[...chat].reverse()` in `Chat.tsx`), so
  incoming messages arrive at the top
- Scroll logic flipped to match: "latest" = top (`scrollToLatest`, `isChatNearLatest`);
  jump button reads "Jump to latest" and pins to the top
- Emoji/GIF floating panels re-anchored just below the relocated input
  (`.chatRoot` gets `position: relative` on mobile only)
- Files: `src/components/Chat/{Chat.tsx,Chat.module.css}`

### Now-playing title boundary
- The centered marquee title area has 16px horizontal padding (hard boundary),
  so a clipped title can never visually touch the logo, announcement, or the
  New Room button regardless of title length
- File: `src/components/TopBar/TopBar.tsx`

### Arrival notifications (ntfy, 2026-12-12)
- `server/utils/notify.ts` — fire-and-forget POST to `NOTIFY_URL` (an ntfy topic
  URL) with a 4s abort; every failure is swallowed, so a notification can never
  slow down or break a room. `shouldNotify(key, window)` dedupes per key
- **Site unlock**: `POST /gate` success → "WatchCove: new visitor", with
  IP / country / browser. Deduped 10 min per address. Rare by nature: the gate
  cookie lasts 30 days, so this fires for genuinely new browsers
- **Room arrival**: the `io.of(roomId).on("connection")` handler in `room.ts`.
  Title is `WatchCove: Room N`; body line 1 is `now occupied · N watching` for
  the first person in the room and just `N watching` for later joins, line 2 is
  the arrival. Deduped 10 min per (room, clientId) so a
  phone hopping wifi↔cellular stays quiet; 1.5s delay so the display name from
  `CMD:name` is included when it arrives, and the send is skipped if the socket
  has already left
- **Where "who" comes from**: `cf-connecting-ip` / `cf-ipcountry` / `user-agent`
  headers, not `req.ip`. `trust proxy` is deliberately unset (see the gate
  notes — per-IP rate limiting would make the 4-character gate password
  guessable), so behind the tunnel every visitor looks like the cloudflared
  container. Direct LAN/dev requests fall back to the socket address
- Not included on purpose: "last one left" messages, per-message noise, and
  anything in the chat stream — this is an arrival bell, not an audit log
