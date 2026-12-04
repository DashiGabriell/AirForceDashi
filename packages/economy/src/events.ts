/**
 * Motor de eventos — janelas de tempo com multiplicadores e missões próprias.
 * Fonte: afd_events + afd_event_missions
 * (supabase/migrations/20261204160000_afd_events.sql), carregados junto com o
 * catálogo LiveOps. O prêmio final de um evento chega pela caixa de correio.
 */
import { sanitizeMailReward, type MailReward } from "./mail";
import type { MatchMode, OperationMetric } from "./schemas";

/** Teto de qualquer multiplicador (um 30 no lugar de 3,0 não quebra a economia). */
export const EVENT_MULT_CAP = 3;

export interface EventMultipliers {
  credits: number;
  xp: number;
  seasonXp: number;
}

export interface EventMissionDef {
  id: string;
  title: string;
  metric: OperationMetric;
  target: number;
  rewardCredits: number;
  rewardXp: number;
  /** Só conta partidas destes modos (ausente = os modos do evento). */
  modes?: MatchMode[];
}

export interface EventDef {
  id: string;
  name: string;
  description: string;
  startsAt: string;
  endsAt: string;
  multipliers: EventMultipliers;
  /** Modos em que o evento vale (ausente = todos). */
  modes?: MatchMode[];
  missions: EventMissionDef[];
  /** Enviado pela caixa de correio ao resgatar todas as missões. */
  finalRewards: MailReward[];
  finalTitle?: string;
}

const METRICS: OperationMetric[] = [
  "matches",
  "wins",
  "kills",
  "distinct_aircraft",
  "distinct_modes",
  "special_objectives",
];
const MODES: MatchMode[] = ["checkpoint", "antidrone", "freeflight", "attack", "targetpractice", "tvt"];

export const NO_BOOST: EventMultipliers = { credits: 1, xp: 1, seasonXp: 1 };

/** Chave de progresso das missões de um evento (coluna periodKey). */
export function eventPeriodKey(eventId: string): string {
  return `evt:${eventId}`;
}

export function eventIsLive(e: EventDef, now: Date): boolean {
  const t = now.getTime();
  return Date.parse(e.startsAt) <= t && t < Date.parse(e.endsAt);
}

/** O evento vale para este modo? */
export function eventCoversMode(e: { modes?: MatchMode[] }, mode: MatchMode): boolean {
  return !e.modes?.length || e.modes.includes(mode);
}

/**
 * Multiplicadores de uma partida: o MAIOR de cada tipo entre os eventos ao
 * vivo que cobrem o modo (eventos simultâneos não se multiplicam entre si).
 */
export function eventBoostFor(
  events: EventDef[],
  mode: MatchMode,
  now: Date,
): EventMultipliers & { eventIds: string[] } {
  const out = { ...NO_BOOST, eventIds: [] as string[] };
  for (const e of events) {
    if (!eventIsLive(e, now) || !eventCoversMode(e, mode)) continue;
    const m = e.multipliers;
    if (m.credits > 1 || m.xp > 1 || m.seasonXp > 1) out.eventIds.push(e.id);
    out.credits = Math.max(out.credits, m.credits);
    out.xp = Math.max(out.xp, m.xp);
    out.seasonXp = Math.max(out.seasonXp, m.seasonXp);
  }
  return out;
}

const mult = (v: unknown) => {
  const n = Number(v ?? 1);
  return Number.isFinite(n) ? Math.min(EVENT_MULT_CAP, Math.max(1, n)) : 1;
};

const modesOf = (v: unknown): MatchMode[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const ok = v.filter((m): m is MatchMode => MODES.includes(m as MatchMode));
  return ok.length ? ok : undefined;
};

/**
 * Linhas do banco → EventDef. Evento inválido (datas, recompensa final
 * inválida) é descartado inteiro; missão inválida só ela.
 */
export function sanitizeEvents(
  rows: Record<string, unknown>[],
  missionRows: Record<string, unknown>[],
): { events: EventDef[]; rejected: string[] } {
  const rejected: string[] = [];
  const missionsByEvent = new Map<string, EventMissionDef[]>();
  const sorted = [...missionRows].sort(
    (a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0) || String(a.id).localeCompare(String(b.id)),
  );
  for (const r of sorted) {
    const id = String(r.id ?? "");
    const metric = r.metric as OperationMetric;
    const target = Math.floor(Number(r.target));
    const credits = Math.floor(Number(r.reward_credits ?? 0));
    const xp = Math.floor(Number(r.reward_xp ?? 0));
    if (!id || !METRICS.includes(metric) || !(target > 0) || credits < 0 || xp < 0 || !r.title) {
      rejected.push(`event_mission:${id}`);
      continue;
    }
    const modes = modesOf(r.modes);
    const list = missionsByEvent.get(String(r.event_id)) ?? [];
    list.push({
      id,
      title: String(r.title).slice(0, 80),
      metric,
      target,
      rewardCredits: credits,
      rewardXp: xp,
      ...(modes ? { modes } : {}),
    });
    missionsByEvent.set(String(r.event_id), list);
  }

  const events: EventDef[] = [];
  for (const r of rows) {
    const id = String(r.id ?? "");
    const startsAt = Date.parse(String(r.starts_at ?? ""));
    const endsAt = Date.parse(String(r.ends_at ?? ""));
    const rawFinal = Array.isArray(r.final_rewards) ? r.final_rewards : [];
    const finalRewards = rawFinal.map(sanitizeMailReward);
    if (
      !id ||
      !r.name ||
      !Number.isFinite(startsAt) ||
      !Number.isFinite(endsAt) ||
      startsAt >= endsAt ||
      finalRewards.some((x) => x === null)
    ) {
      rejected.push(`event:${id}`);
      continue;
    }
    const modes = modesOf(r.modes);
    events.push({
      id,
      name: String(r.name).slice(0, 60),
      description: String(r.description ?? "").slice(0, 500),
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      multipliers: {
        credits: mult(r.credits_mult),
        xp: mult(r.xp_mult),
        seasonXp: mult(r.season_xp_mult),
      },
      ...(modes ? { modes } : {}),
      missions: missionsByEvent.get(id) ?? [],
      finalRewards: finalRewards as MailReward[],
      ...(r.final_title ? { finalTitle: String(r.final_title).slice(0, 80) } : {}),
    });
  }
  return { events, rejected };
}
