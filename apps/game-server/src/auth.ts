import { randomUUID } from "node:crypto";
import { aircraftFromId } from "@afd/game-core";
import { Aircraft } from "@afd/shared-types";

export interface Identity {
  playerId: string;
  callsign: string;
  /** `Aircraft` values the player owns (the server checks `hello` against this). */
  aircraft: number[];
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
      const body = (await res.json()) as {
        playerId?: unknown;
        callsign?: unknown;
        aircraft?: unknown;
      };
      if (typeof body.playerId !== "string" || !body.playerId) return null;
      return {
        playerId: body.playerId,
        callsign: typeof body.callsign === "string" ? body.callsign : "PILOT",
        aircraft: parseOwnedAircraft(body.aircraft),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

/** `/me` returns `aircraft: [{ aircraftId: "f22" }, …]`; unknown ids are dropped. */
export function parseOwnedAircraft(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const owned = new Set<number>();
  for (const row of raw) {
    const id = (row as { aircraftId?: unknown } | null)?.aircraftId;
    if (typeof id !== "string") continue;
    const aircraft = aircraftFromId(id);
    if (aircraft !== null) owned.add(aircraft);
  }
  return [...owned];
}

/** Local development: anyone gets in as a throwaway guest who owns the whole fleet. Never use in production. */
export function devAuthenticator(): Authenticator {
  return async (_token, callsign) => ({
    playerId: `dev-${randomUUID().slice(0, 8)}`,
    callsign: callsign || "DEV",
    aircraft: Object.values(Aircraft).filter((v): v is number => typeof v === "number"),
  });
}
