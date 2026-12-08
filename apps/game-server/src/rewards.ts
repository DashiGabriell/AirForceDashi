import { aircraftIdOf, isKnownAircraft } from "@afd/game-core";
import type { MatchReward, PlayerId } from "@afd/net-protocol";
import type { RoomMatchReport } from "./room";

/**
 * Sends a finished match to the economy and returns what each player got, or
 * null when the API could not be reached. The API pays each player once per
 * match id, so a retry never pays twice.
 */
export type MatchReporter = (report: RoomMatchReport) => Promise<Map<PlayerId, MatchReward> | null>;

const REPORT_TIMEOUT_MS = 8000;
/** Waits before each retry (a cold serverless start can take a few seconds). */
const RETRY_DELAYS_MS = [1000, 4000, 15000];

/**
 * Body of `POST /server/match-result` (see apps/api parseMatchReport). Bots
 * have no account: they stay out of `players`; `bots` and each person's
 * `botKills` let the economy pay a match against bots less.
 */
export function reportBody(report: RoomMatchReport) {
  const { result, aircraft } = report;
  return {
    matchId: result.matchId,
    winner: result.winner,
    reason: result.reason,
    durationSec: result.durationSec,
    bots: report.bots,
    players: result.players
      .filter((p) => !p.bot)
      .map((p) => {
        const a = aircraft[p.id];
        const botKills = Math.min(p.kills, report.botKills[p.id] ?? 0);
        return {
          playerId: p.id,
          team: p.team,
          kills: p.kills,
          deaths: p.deaths,
          abandoned: p.abandoned,
          ...(p.missiles ? { missiles: p.missiles } : {}),
          ...(botKills > 0 ? { botKills } : {}),
          ...(a !== undefined && isKnownAircraft(a) ? { aircraftId: aircraftIdOf(a) } : {}),
        };
      }),
  };
}

interface Outcome {
  playerId?: unknown;
  status?: unknown;
  won?: unknown;
  credited?: unknown;
  xp?: unknown;
  penalty?: unknown;
  balance?: unknown;
}

export function apiMatchReporter(
  apiUrl: string,
  secret: string,
  opts: {
    fetchImpl?: typeof fetch;
    retryDelaysMs?: number[];
    log?: (event: string, data?: Record<string, unknown>) => void;
  } = {},
): MatchReporter {
  const base = apiUrl.replace(/\/+$/, "");
  const fetchImpl = opts.fetchImpl ?? fetch;
  const delays = opts.retryDelaysMs ?? RETRY_DELAYS_MS;
  const log = opts.log ?? (() => {});

  const post = async (body: string): Promise<{ status: number; json: unknown }> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REPORT_TIMEOUT_MS);
    try {
      const res = await fetchImpl(`${base}/server/match-result`, {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body,
        signal: ctrl.signal,
      });
      return { status: res.status, json: await res.json().catch(() => null) };
    } finally {
      clearTimeout(timer);
    }
  };

  return async (report) => {
    const body = JSON.stringify(reportBody(report));
    const matchId = report.result.matchId;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, delays[attempt - 1]));
      let status = 0;
      try {
        const res = await post(body);
        status = res.status;
        if (status === 200) return parseOutcomes(matchId, res.json);
      } catch (e) {
        log("reward_error", { matchId, attempt, error: String(e) });
      }
      // A bad secret or a refused body will not get better by retrying.
      if (status >= 400 && status < 500) {
        log("reward_refused", { matchId, status });
        return null;
      }
      if (status) log("reward_retry", { matchId, attempt, status });
    }
    log("reward_gave_up", { matchId });
    return null;
  };
}

function parseOutcomes(matchId: string, json: unknown): Map<PlayerId, MatchReward> {
  const out = new Map<PlayerId, MatchReward>();
  const players = (json as { players?: unknown } | null)?.players;
  if (!Array.isArray(players)) return out;
  for (const raw of players as Outcome[]) {
    // "repeat" (a retry after a lost answer) carries zeros: nothing new to show.
    if (typeof raw?.playerId !== "string" || raw.status !== "paid") continue;
    if (typeof raw.balance !== "number") continue;
    out.set(raw.playerId, {
      matchId,
      won: raw.won === true,
      credits: Number(raw.credited) || 0,
      xp: Number(raw.xp) || 0,
      penalty: Number(raw.penalty) || 0,
      balance: raw.balance,
    });
  }
  return out;
}
