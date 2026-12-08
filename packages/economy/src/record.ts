import { isAircraftId } from "./catalog";
import type { AircraftId, MatchMode } from "./schemas";

/** Partidas guardadas por conta (as mais novas primeiro). A carreira soma todas. */
export const HISTORY_KEEP = 40;
/** Abaixo disto um voo livre nem chegou a ser um voo. */
export const FREE_FLIGHT_MIN_SEC = 15;
/** Teto de uma partida: o cliente não escreve um dia de voo de uma vez. */
export const SORTIE_MAX_SEC = 3 * 3600;
export const SORTIE_MAX_MISSILES = 80;
export const SORTIE_MAX_KILLS = 400;
export const SORTIE_MAX_DEATHS = 80;

export const RECORD_MODES: readonly MatchMode[] = [
  "checkpoint",
  "antidrone",
  "attack",
  "targetpractice",
  "tvt",
  "freeflight",
];

export type SortieResult = "win" | "loss" | "draw" | "clear" | "fail" | "free" | "abandon";

export interface SortieRecord {
  matchId: string;
  mode: MatchMode;
  result: SortieResult;
  kills: number;
  deaths: number;
  missiles: number;
  durationSec: number;
  xp: number;
  aircraftId: AircraftId | null;
  level: number | null;
  mapId: string | null;
  at: string;
}

export interface ModeRecord {
  mode: MatchMode;
  matches: number;
  wins: number;
  kills: number;
  missiles: number;
  flightSec: number;
}

export interface CareerRecord {
  kills: number;
  missiles: number;
  flightSec: number;
  matches: number;
  wins: number;
  modes: ModeRecord[];
}

export interface PlayerRecord {
  career: CareerRecord;
  /** Mais nova primeiro. */
  history: SortieRecord[];
}

export interface SortieInput {
  matchId: string;
  mode: MatchMode;
  won: boolean;
  abandoned?: boolean;
  draw?: boolean;
  kills?: number;
  deaths?: number;
  missiles?: number;
  durationSec?: number;
  aircraftId?: AircraftId | null;
  level?: number | null;
  mapId?: string | null;
}

export function emptyRecord(): PlayerRecord {
  return {
    career: { kills: 0, missiles: 0, flightSec: 0, matches: 0, wins: 0, modes: [] },
    history: [],
  };
}

function count(n: unknown, max: number): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(max, v);
}

function resultOf(input: SortieInput): SortieResult {
  if (input.abandoned) return "abandon";
  if (input.mode === "freeflight") return "free";
  if (input.mode === "tvt") {
    if (input.draw) return "draw";
    return input.won ? "win" : "loss";
  }
  return input.won ? "clear" : "fail";
}

function isWin(result: SortieResult): boolean {
  return result === "win" || result === "clear";
}

/**
 * O tempo gravado nunca passa do que o relógio permite desde a partida anterior.
 * Sem isso, um cliente mintaria horas de voo mais rápido do que o tempo real.
 * A primeira partida da conta só encontra o teto absoluto.
 */
export function clampDuration(sec: unknown, now: Date, lastAt: string | null): number {
  let v = Number(sec);
  if (!Number.isFinite(v) || v < 0) v = 0;
  v = Math.min(SORTIE_MAX_SEC, Math.round(v));
  if (!lastAt) return v;
  const gap = (now.getTime() - new Date(lastAt).getTime()) / 1000;
  if (!Number.isFinite(gap) || gap < 0) return v;
  return Math.min(v, Math.max(0, Math.round(gap)));
}

const MAP_ID = /^[a-z0-9-]{1,40}$/;

function cleanMap(id: string | null | undefined): string | null {
  if (!id || !MAP_ID.test(id)) return null;
  return id;
}

function cleanLevel(level: number | null | undefined): number | null {
  if (level == null || !Number.isInteger(level) || level < 1 || level > 200) return null;
  return level;
}

/**
 * Soma uma partida na carreira e no histórico. `null` quando não deve gravar:
 * id repetido, ou voo livre curto demais para contar.
 */
export function appendSortie(
  prev: PlayerRecord,
  input: SortieInput,
  xp: number,
  now: Date,
): PlayerRecord | null {
  if (!input.matchId || prev.history.some((h) => h.matchId === input.matchId)) return null;
  const result = resultOf(input);
  const durationSec = clampDuration(input.durationSec, now, prev.history[0]?.at ?? null);
  if (result === "free" && durationSec < FREE_FLIGHT_MIN_SEC) return null;
  const sortie: SortieRecord = {
    matchId: input.matchId,
    mode: input.mode,
    result,
    kills: count(input.kills, SORTIE_MAX_KILLS),
    deaths: count(input.deaths, SORTIE_MAX_DEATHS),
    missiles: count(input.missiles, SORTIE_MAX_MISSILES),
    durationSec,
    xp: count(xp, 100_000),
    aircraftId: input.aircraftId && isAircraftId(input.aircraftId) ? input.aircraftId : null,
    level: cleanLevel(input.level),
    mapId: cleanMap(input.mapId),
    at: now.toISOString(),
  };
  const modes = RECORD_MODES.flatMap((mode) => {
    const cur = prev.career.modes.find((m) => m.mode === mode);
    if (mode !== sortie.mode) return cur && cur.matches > 0 ? [cur] : [];
    return [
      {
        mode,
        matches: (cur?.matches ?? 0) + 1,
        wins: (cur?.wins ?? 0) + (isWin(result) ? 1 : 0),
        kills: (cur?.kills ?? 0) + sortie.kills,
        missiles: (cur?.missiles ?? 0) + sortie.missiles,
        flightSec: (cur?.flightSec ?? 0) + sortie.durationSec,
      },
    ];
  });
  return {
    career: {
      kills: prev.career.kills + sortie.kills,
      missiles: prev.career.missiles + sortie.missiles,
      flightSec: prev.career.flightSec + sortie.durationSec,
      matches: prev.career.matches + 1,
      wins: prev.career.wins + (isWin(result) ? 1 : 0),
      modes,
    },
    history: [sortie, ...prev.history].slice(0, HISTORY_KEEP),
  };
}

const RESULTS = new Set<SortieResult>(["win", "loss", "draw", "clear", "fail", "free", "abandon"]);

function sanitizeSortie(raw: unknown): SortieRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.matchId !== "string" || !o.matchId || o.matchId.length > 160) return null;
  if (typeof o.mode !== "string" || !RECORD_MODES.includes(o.mode as MatchMode)) return null;
  if (typeof o.result !== "string" || !RESULTS.has(o.result as SortieResult)) return null;
  if (typeof o.at !== "string" || Number.isNaN(new Date(o.at).getTime())) return null;
  return {
    matchId: o.matchId,
    mode: o.mode as MatchMode,
    result: o.result as SortieResult,
    kills: count(o.kills, 1_000_000_000),
    deaths: count(o.deaths, 1_000_000_000),
    missiles: count(o.missiles, 1_000_000_000),
    durationSec: count(o.durationSec, 1_000_000_000),
    xp: count(o.xp, 1_000_000_000),
    aircraftId: isAircraftId(o.aircraftId) ? o.aircraftId : null,
    level: cleanLevel(typeof o.level === "number" ? o.level : null),
    mapId: cleanMap(typeof o.mapId === "string" ? o.mapId : null),
    at: new Date(o.at).toISOString(),
  };
}

/** Lê o blob gravado. Carreira e histórico são conferidos; lixo vira ausência. */
export function sanitizeRecord(raw: unknown): PlayerRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const careerRaw = o.career;
  if (!careerRaw || typeof careerRaw !== "object" || !Array.isArray(o.history)) return null;
  const c = careerRaw as Record<string, unknown>;
  const history: SortieRecord[] = [];
  for (const row of o.history) {
    const s = sanitizeSortie(row);
    if (s && !history.some((h) => h.matchId === s.matchId)) history.push(s);
    if (history.length >= HISTORY_KEEP) break;
  }
  const modes: ModeRecord[] = [];
  if (Array.isArray(c.modes)) {
    for (const mode of RECORD_MODES) {
      const m = (c.modes as unknown[]).find(
        (x) => !!x && typeof x === "object" && (x as { mode?: unknown }).mode === mode,
      ) as Record<string, unknown> | undefined;
      if (!m) continue;
      const matches = count(m.matches, 1_000_000);
      if (matches <= 0) continue;
      modes.push({
        mode,
        matches,
        wins: Math.min(matches, count(m.wins, matches)),
        kills: count(m.kills, 1_000_000_000),
        missiles: count(m.missiles, 1_000_000_000),
        flightSec: count(m.flightSec, 1_000_000_000),
      });
    }
  }
  const matches = count(c.matches, 1_000_000);
  if (matches === 0 && history.length === 0) return null;
  return {
    career: {
      kills: count(c.kills, 1_000_000_000),
      missiles: count(c.missiles, 1_000_000_000),
      flightSec: count(c.flightSec, 1_000_000_000),
      matches,
      wins: Math.min(matches, count(c.wins, matches)),
      modes,
    },
    history,
  };
}
