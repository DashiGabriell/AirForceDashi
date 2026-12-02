import { randomUUID } from "node:crypto";

export interface Identity {
  playerId: string;
  callsign: string;
}

/** Resolves the `hello` token to a player, or null to refuse the connection. */
export type Authenticator = (token: string | null, callsign: string) => Promise<Identity | null>;

const AUTH_TIMEOUT_MS = 4000;

/**
 * Production: the economy API is the source of truth. Its tokens are opaque
 * (issued by /auth/guest and persisted in Supabase), so the server asks the API
 * who the token belongs to with the same call the web client makes: GET /me.
 */
export function apiAuthenticator(apiUrl: string, fetchImpl: typeof fetch = fetch): Authenticator {
  const base = apiUrl.replace(/\/+$/, "");
  return async (token) => {
    if (!token) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), AUTH_TIMEOUT_MS);
    try {
      const res = await fetchImpl(`${base}/me`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: ctrl.signal,
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { playerId?: unknown; callsign?: unknown };
      if (typeof body.playerId !== "string" || !body.playerId) return null;
      return {
        playerId: body.playerId,
        callsign: typeof body.callsign === "string" ? body.callsign : "PILOT",
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Local development: anyone gets in as a throwaway guest. Never use in production. */
export function devAuthenticator(): Authenticator {
  return async (_token, callsign) => ({
    playerId: `dev-${randomUUID().slice(0, 8)}`,
    callsign: callsign || "DEV",
  });
}
