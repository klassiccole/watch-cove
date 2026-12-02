export const apps = [
  {
    name: "shard1",
    script: "./server/server.ts",
    log_date_format: "YYYY-MM-DD HH:mm:ss Z",
    interpreter: "node",
    env: {
      SHARD: 1,
      PORT: 3001,
    },
  },
  {
    name: "shard2",
    script: "./server/server.ts",
    log_date_format: "YYYY-MM-DD HH:mm:ss Z",
    interpreter: "node",
    env: {
      SHARD: 2,
      PORT: 3002,
    },
  },
];
