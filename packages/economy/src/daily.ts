/**
 * Retorno diário — prêmio de login (ciclo de 7 dias), bônus da primeira
 * vitória do dia e troca de missão diária. Estado por jogador em
 * afd_player_blob.daily (supabase/migrations/20261204170000_afd_player_daily.sql).
 *
 * O ciclo de login não pune quem falta: cada dia resgatado avança uma casa,
 * pulando dias ou não. O dia é o dia UTC (mesmo relógio das missões).
 */
import type { MailReward } from "./mail";

/** Prêmios do ciclo, casa 1..7 (o 7º é o grande). */
export const LOGIN_CALENDAR: readonly MailReward[][] = [
  [{ kind: "credits", amount: 100 }],
  [{ kind: "credits", amount: 150 }],
  [{ kind: "xp", amount: 150 }],
  [{ kind: "credits", amount: 200 }],
  [{ kind: "season_xp", amount: 300 }],
  [{ kind: "credits", amount: 300 }],
  [
    { kind: "dc", amount: 20 },
    { kind: "credits", amount: 300 },
  ],
];

/** Pago junto da primeira partida vencida no dia (fora dos multiplicadores). */
export const FIRST_WIN_BONUS = { credits: 150, xp: 100 } as const;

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

/** Trocas grátis de missão diária por dia. */
export const FREE_REROLLS_PER_DAY = 1;

export interface MissionSwap {
  /** Período da troca (dia UTC das diárias). */
  periodKey: string;
  from: string;
  to: string;
}

export interface PlayerDailyState {
  /** Último dia (UTC) em que resgatou o prêmio de login. */
  loginDay: string | null;
  /** Quantos dias já resgatou no total (a casa do ciclo é count % 7). */
  loginCount: number;
  /** Último dia em que recebeu o bônus da primeira vitória. */
  firstWinDay: string | null;
  /** Trocas de missão do período corrente (as antigas são descartadas). */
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
    swaps: swaps.map(({ periodKey, from, to }) => ({ periodKey, from, to })),
  };
}
