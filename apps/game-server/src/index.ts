import { apiAuthenticator, devAuthenticator } from "./auth";
import { loadConfig } from "./config";
import { startGameServer } from "./server";

const cfg = loadConfig();
const log = (event: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...data }));

const server = await startGameServer({
  port: cfg.port,
  auth: cfg.authMode === "api" ? apiAuthenticator(cfg.apiUrl) : devAuthenticator(),
  minPlayers: cfg.minPlayers,
  spawnMode: cfg.spawnMode,
  allowedOrigins: cfg.allowedOrigins,
  log,
});
log("config", { auth: cfg.authMode, api: cfg.apiUrl, minPlayers: cfg.minPlayers, spawn: cfg.spawnMode });

const shutdown = async (signal: string) => {
  log("shutdown", { signal });
  await server.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
