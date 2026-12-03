import { apiAuthenticator, devAuthenticator } from "./auth";
import { loadConfig } from "./config";
import { apiMatchReporter } from "./rewards";
import { startGameServer } from "./server";

/** Commit of the VPS bundle, set by scripts/build.mjs ("dev" under tsx). */
declare const __AFD_VERSION__: string | undefined;
const version = typeof __AFD_VERSION__ === "string" ? __AFD_VERSION__ : "dev";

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
  version,
  maxConnsPerIp: cfg.maxConnsPerIp,
  maxConns: cfg.maxConns,
  trustProxy: cfg.trustProxy,
  statsIntervalSec: cfg.statsSec,
  turn: cfg.turn,
  ...(rewards ? { reportMatch: apiMatchReporter(cfg.apiUrl, cfg.gameServerSecret, { log }) } : {}),
  log,
});
log("config", {
  version,
  auth: cfg.authMode,
  api: cfg.apiUrl,
  minPlayers: cfg.minPlayers,
  spawn: cfg.spawnMode,
  killLimit: cfg.killLimit,
  matchSec: cfg.timeLimitSec,
  reconnectSec: cfg.reconnectSec,
  rewards,
  drainSec: cfg.drainSec,
  maxConnsPerIp: cfg.maxConnsPerIp,
  maxConns: cfg.maxConns,
  trustProxy: cfg.trustProxy,
  turn: cfg.turn ? cfg.turn.urls : "off",
});

// SIGTERM (docker stop / compose up after a new build): let the matches under
// way finish, up to DRAIN_SECONDS. A second signal, or Ctrl+C, stops at once.
let stopping = false;
const stop = async (signal: string, graceful: boolean) => {
  if (stopping) {
    log("shutdown_now", { signal });
    await server.close();
    process.exit(0);
  }
  stopping = true;
  log("shutdown", { signal, graceful });
  if (graceful && cfg.drainSec > 0) await server.drain(cfg.drainSec * 1000);
  else await server.close();
  process.exit(0);
};
process.on("SIGINT", () => void stop("SIGINT", false));
process.on("SIGTERM", () => void stop("SIGTERM", true));
