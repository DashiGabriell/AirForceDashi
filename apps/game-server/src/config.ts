import { DEFAULT_TURN_TTL_SEC, type TurnConfig } from "./turn";

export interface ServerConfig {
  port: number;
  /** "api": validate tokens against the economy API. "dev": accept anyone. */
  authMode: "api" | "dev";
  apiUrl: string;
  minPlayers: number;
  spawnMode: "versus" | "formation";
  /** First team to this many kills wins (KILL_LIMIT). */
  killLimit: number;
  /** Match length in seconds (MATCH_SECONDS). */
  timeLimitSec: number;
  /** Browser origins allowed to open a socket. */
  allowedOrigins: RegExp;
  /** Seconds a dropped player keeps the slot mid-match (RECONNECT_SECONDS, 0..120). */
  reconnectSec: number;
  /**
   * Shared with the API (GAME_SERVER_SECRET) to report match results. Empty =
   * no rewards. Ignored in dev auth (dev players are not real accounts).
   */
  gameServerSecret: string;
  /** On SIGTERM, seconds to wait for matches under way to end (DRAIN_SECONDS, 0..900). */
  drainSec: number;
  /** Open sockets per client IP (MAX_CONNS_PER_IP). */
  maxConnsPerIp: number;
  /** Open sockets in total (MAX_CONNS). */
  maxConns: number;
  /** Client IP from X-Forwarded-For (TRUST_PROXY; on by default in production, behind Caddy). */
  trustProxy: boolean;
  /** Seconds between `stats` log lines (STATS_SECONDS, 0 = off). */
  statsSec: number;
  /** TURN for voice (TURN_SECRET + TURN_URLS); null = clients fall back to public STUN. */
  turn: TurnConfig | null;
}

/** Default stop wait; compose.yml's stop_grace_period must be longer. */
export const DEFAULT_DRAIN_SEC = 300;

/** Integer env var clamped to [min, max]; `fallback` when unset or not a number. */
function intEnv(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Browser origins that may open a socket: localhost on any port, the production
 * site, and this project's Vercel previews only (no generic *.vercel.app, which
 * would let any Vercel site on the internet connect). Overridable with
 * ALLOWED_ORIGINS in the VPS .env.
 */
export const DEFAULT_ORIGINS =
  "^https?://(localhost|127\\.0\\.0\\.1)(:\\d+)?$" +
  "|^https://airforcedashi\\.vercel\\.app$" +
  "|^https://airforcedashi-[a-z0-9-]+-gabriells-projects-e500fc5c\\.vercel\\.app$";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const production = env.NODE_ENV === "production";
  const authMode = env.AUTH_MODE === "dev" || env.AUTH_MODE === "api"
    ? env.AUTH_MODE
    : production
      ? "api"
      : "dev";
  if (production && authMode === "dev") {
    throw new Error("AUTH_MODE=dev is not allowed with NODE_ENV=production");
  }
  return {
    port: Number(env.PORT) || 2567,
    authMode,
    apiUrl: env.AFD_API_URL || "http://localhost:8787",
    minPlayers: Math.max(1, Number(env.MIN_PLAYERS) || 2),
    spawnMode:
      env.SPAWN_MODE === "formation" || process.argv.includes("--formation")
        ? "formation"
        : "versus",
    killLimit: Math.max(1, Math.floor(Number(env.KILL_LIMIT)) || 10),
    timeLimitSec: Math.max(30, Math.floor(Number(env.MATCH_SECONDS)) || 600),
    allowedOrigins: new RegExp(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS, "i"),
    reconnectSec:
      env.RECONNECT_SECONDS !== undefined && env.RECONNECT_SECONDS !== ""
        ? Math.min(120, Math.max(0, Math.floor(Number(env.RECONNECT_SECONDS)) || 0))
        : 20,
    gameServerSecret: (env.GAME_SERVER_SECRET ?? "").trim(),
    drainSec: intEnv(env.DRAIN_SECONDS, DEFAULT_DRAIN_SEC, 0, 900),
    maxConnsPerIp: intEnv(env.MAX_CONNS_PER_IP, 12, 1, 1000),
    maxConns: intEnv(env.MAX_CONNS, 500, 1, 100_000),
    trustProxy:
      env.TRUST_PROXY === "1" || env.TRUST_PROXY === "true"
        ? true
        : env.TRUST_PROXY === "0" || env.TRUST_PROXY === "false"
          ? false
          : production,
    statsSec: intEnv(env.STATS_SECONDS, 600, 0, 86_400),
    turn: turnConfig(env),
  };
}

/** TURN needs both a secret (16+ chars, same as coturn) and at least one turn: URL. */
function turnConfig(env: NodeJS.ProcessEnv): TurnConfig | null {
  const secret = (env.TURN_SECRET ?? "").trim();
  const urls = (env.TURN_URLS ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => /^turns?:/.test(u));
  if (secret.length < 16 || urls.length === 0) return null;
  return { secret, urls, ttlSec: intEnv(env.TURN_TTL_SECONDS, DEFAULT_TURN_TTL_SEC, 300, 7 * 86_400) };
}
