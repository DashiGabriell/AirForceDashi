/**
 * Retorno diário — prêmio de login (ciclo de 7 dias), bônus da primeira
 * vitória do dia e troca de missão diária. Estado por jogador em
 * afd_player_blob.daily (supabase/migrations/20261204170000_afd_player_daily.sql).
 *
 * O ciclo de login não pune quem falta: cada dia resgatado avança uma casa,
 * pulando dias ou não. O dia é o dia UTC (mesmo relógio das missões).
 */
import type { MailReward } from "./mail";

/** Cosmético do 7º dia do ciclo de login. */
export const LOGIN_CYCLE_ITEM_ID = "emb_login_cycle";

/**
 * Prêmios do ciclo, casa 1..7 (economia ideal §7): dias 1–6 pagam XP
 * crescente; o 7º dá o cosmético do ciclo (e um pouco de XP, para o ciclo
 * seguinte nunca vir vazio).
 */
export const LOGIN_CALENDAR: readonly MailReward[][] = [
  [{ kind: "xp", amount: 50 }],
  [{ kind: "xp", amount: 70 }],
  [{ kind: "xp", amount: 90 }],
  [{ kind: "xp", amount: 110 }],
  [{ kind: "xp", amount: 130 }],
  [{ kind: "xp", amount: 150 }],
  [
    { kind: "cosmetic", itemId: LOGIN_CYCLE_ITEM_ID, label: "Emblema Assíduo" },
    { kind: "xp", amount: 150 },
  ],
];

/** Pago junto da primeira partida vencida no dia (fora dos multiplicadores). */
export const FIRST_WIN_BONUS = { credits: 0, xp: 100 } as const;

/** Configuração editável pelo painel (afd_liveops_settings); ausente = os padrões acima. */
export interface DailyConfig {
  calendar: MailReward[][];
  firstWin: { credits: number; xp: number };
}

export const DEFAULT_DAILY_CONFIG: DailyConfig = {
  calendar: LOGIN_CALENDAR.map((day) => day.map((r) => ({ ...r }))),
  firstWin: { ...FIRST_WIN_BONUS },
};

/** Casas do ciclo de login (o painel sempre edita as 7). */
export const LOGIN_CYCLE_DAYS = 7;
/** Teto do bônus da 1ª vitória (créditos e XP). */
export const FIRST_WIN_CAP = 10_000;

/** Trocas grátis de missão semanal por dia (economia ideal: 1 por dia). */
export const FREE_REROLLS_PER_DAY = 1;

export interface MissionSwap {
  /** Período da missão trocada (semana UTC das semanais). */
  periodKey: string;
  from: string;
  to: string;
  /** Dia UTC da troca (o limite é por dia). */
  day?: string;
}

export interface PlayerDailyState {
  /** Último dia (UTC) em que resgatou o prêmio de login. */
  loginDay: string | null;
  /** Quantos dias já resgatou no total (a casa do ciclo é count % 7). */
  loginCount: number;
  /** Último dia em que recebeu o bônus da primeira vitória. */
  firstWinDay: string | null;
  /** Trocas de missão semanal da semana corrente (as antigas são descartadas). */
  swaps: MissionSwap[];
}

export function emptyDailyState(): PlayerDailyState {
  return { loginDay: null, loginCount: 0, firstWinDay: null, swaps: [] };
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Blob do banco → estado (campos inválidos viram o padrão). */
export function sanitizeDailyState(raw: unknown): PlayerDailyState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const day = (v: unknown) => (typeof v === "string" && DAY_RE.test(v) ? v : null);
  const count = Math.floor(Number(r.loginCount));
  const swaps = Array.isArray(r.swaps)
    ? r.swaps.filter(
        (s): s is MissionSwap =>
          !!s &&
          typeof s === "object" &&
          typeof (s as MissionSwap).periodKey === "string" &&
          typeof (s as MissionSwap).from === "string" &&
          typeof (s as MissionSwap).to === "string",
      )
    : [];
  return {
    loginDay: day(r.loginDay),
    loginCount: Number.isFinite(count) && count > 0 ? count : 0,
    firstWinDay: day(r.firstWinDay),
    swaps: swaps.map(({ periodKey, from, to, day: d }) => ({
      periodKey,
      from,
      to,
      ...(day(d) ? { day: day(d)! } : {}),
    })),
  };
}
