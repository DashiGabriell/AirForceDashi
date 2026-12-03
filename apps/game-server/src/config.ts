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
  };
}
