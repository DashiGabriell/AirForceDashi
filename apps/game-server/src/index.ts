import { apiAuthenticator, devAuthenticator } from "./auth";
import { loadConfig } from "./config";
import { apiMatchReporter } from "./rewards";
import { startGameServer } from "./server";

const cfg = loadConfig();
const log = (event: string, data: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...data }));

// Rewards need real accounts (api auth) and the secret the API checks.
const rewards = cfg.authMode === "api" && cfg.gameServerSecret.length >= 16;
if (cfg.authMode === "api" && !rewards) {
  log("rewards_off", { why: "GAME_SERVER_SECRET missing or shorter than 16 characters" });
}

const server = await startGameServer({
  port: cfg.port,
  auth: cfg.authMode === "api" ? apiAuthenticator(cfg.apiUrl) : devAuthenticator(),
  minPlayers: cfg.minPlayers,
  spawnMode: cfg.spawnMode,
  killLimit: cfg.killLimit,
  timeLimitSec: cfg.timeLimitSec,
  allowedOrigins: cfg.allowedOrigins,
  reconnectSec: cfg.reconnectSec,
  ...(rewards ? { reportMatch: apiMatchReporter(cfg.apiUrl, cfg.gameServerSecret, { log }) } : {}),
  log,
});
log("config", { auth: cfg.authMode, api: cfg.apiUrl, minPlayers: cfg.minPlayers, spawn: cfg.spawnMode, killLimit: cfg.killLimit, matchSec: cfg.timeLimitSec, reconnectSec: cfg.reconnectSec, rewards });

const shutdown = async (signal: string) => {
  log("shutdown", { signal });
  await server.close();
  process.exit(0);
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
