import { loadEnvFile } from "node:process";

try {
  loadEnvFile();
} catch (e) {
  console.log(e);
}

const defaults = {
  REDIS_URL: "", // Optional, for metrics and clientId/session spoof protection
  YOUTUBE_API_KEY: "", // Optional, provide one to enable searching YouTube
  GATE_PASSWORD: "", // self-host patch: site-wide password gate (empty = gate disabled)
  NOTIFY_URL: "", // self-host patch: ntfy topic URL for arrival notifications (empty = off)
  NODE_ENV: "", // Usually, you should let process.env.NODE_ENV override this
  SSL_KEY_FILE: "", // Optional, Filename of SSL key (to use https)
  SSL_CRT_FILE: "", // Optional, Filename of SSL cert (to use https)
  PORT: 8080, // Port to use for server
  HOST: "0.0.0.0", // Host interface to bind server to
  CUSTOM_SETTINGS_HOSTNAME: "", // Hostname to send different config settings to client
  STREAM_PATH: "", // Path of server that supports additional video streams
  MEDIASOUP_SERVER: "", // Optional, URL of the MediaSoup server to broadcast to for larger screen/file shares
  TWITCH_PROXY_PATH: "", // Optional, URL of the server that can proxy twitch HLS stream playlists and segments
  OPENSUBTITLES_KEY: "", // Optional, key to OpenSubtitles API
  BUILD_DIRECTORY: "build", // Name of the directory where the built React UI is served from
  SHARD: undefined, // Shard ID of the web server (configure in ecosystem.config.js)
};

export default {
  ...defaults,
  ...process.env,
};
