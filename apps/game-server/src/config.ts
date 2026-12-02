export interface ServerConfig {
  port: number;
  /** "api": validate tokens against the economy API. "dev": accept anyone. */
  authMode: "api" | "dev";
  apiUrl: string;
  minPlayers: number;
  spawnMode: "versus" | "formation";
  /** Browser origins allowed to open a socket. */
  allowedOrigins: RegExp;
}

/**
 * Same origins the VPS Caddy already allows for the n8n webhooks:
 * localhost / 127.0.0.1 on any port, and *.vercel.app over https.
 */
const DEFAULT_ORIGINS =
  "^https?://(localhost|127\\.0\\.0\\.1)(:\\d+)?$|^https://([a-z0-9-]+\\.)?vercel\\.app$";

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
    allowedOrigins: new RegExp(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS, "i"),
  };
}
