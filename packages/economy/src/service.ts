import { DEFAULT_SITE_BANNER, type SiteBanner } from "./banner";
import { DEFAULT_FEEDBACK_FORM, type FeedbackForm } from "./feedback";
import {
  AD_LEVEL_COUNT,
  AIRCRAFT_ENUM_BY_ID,
  aircraftSupportsDecalSlot,
  antidroneBounds,
  CP_LEVEL_COUNT,
  checkpointBoardKey,
  checkpointBounds,
  checkpointScore,
  isCheckpointRouteId,
  parseCheckpointBoardKey,
  type CheckpointCourseRef,
} from "@afd/shared-types";
import { AIRCRAFT_CATALOG, ITEM_CATALOG, isAircraftId, matchXp } from "./catalog";
import {
  AVATAR_MAX,
  isValidCallsign,
  isValidEmail,
  isLegacyGuestCallsign,
  normalizeCallsign,
  normalizeEmail,
} from "./credentials";
import {
  eventBoostFor,
  eventIsLive,
  eventPeriodKey,
  type EventDef,
} from "./events";
import {
  DEFAULT_DAILY_CONFIG,
  FREE_REROLLS_PER_DAY,
  LOGIN_CYCLE_ITEM_ID,
  emptyDailyState,
  type PlayerDailyState,
} from "./daily";
import {
  STARTER_CHOICES,
  applyChallengeMatch,
  challengeBadgeId,
  challengeFor,
  challengeViews,
  emptyChallengeState,
  type ChallengeMatchResult,
  type PlayerChallengeState,
} from "./challenges";
import { defaultFlags } from "./flags";
import { buildRotation, type RotationOffer } from "./shop";
import { overrideMap } from "./shopItems";
import {
  mailRewardLabel,
  mailVisibleTo,
  sanitizeMailReward,
  type MailDef,
  type MailKind,
  type MailReward,
  type PlayerMailState,
} from "./mail";
import { sanitizeSettings, type PlayerSettingsBlob } from "./settings";
import {
  PREMIUM_CATALOG,
  buildSeasonRewards,
  seasonLevelFromXp,
  type PassRewardDef,
} from "./monetization";
import {
  DEFAULT_LIVEOPS_CATALOG,
  activeSeason,
  pickSwapOperation,
  poolOperation,
  rollOperations,
  type LiveOpsCatalog,
  type RolledOperation,
  type SeasonDef,
} from "./liveops";
import {
  MASTERY_XP_CAP,
  masteryLevelFromXp,
  masteryRewardsFor,
  nextResetIso,
  periodKeyFor,
} from "./retention";
import type {
  AircraftId,
  EconomyFlags,
  ItemCatalogEntry,
  LeaderboardEntry,
  MatchMode,
  PlayerAccount,
  OperationMetric,
  PlayerOperationProgress,
  PlayerWallet,
} from "./schemas";
import {
  appendSortie,
  emptyRecord,
  type PlayerRecord,
  type SortieInput,
} from "./record";
import { skinShopItem, type PublishedSkinDef } from "./skins";
import {
  cosmeticShopItem,
  isCosmeticKind,
  isCosmeticSellable,
  isDecalSlotId,
  type DecalSlotId,
  type PublishedCosmeticDef,
} from "./cosmetics";
import { EconomyStore, type DecalLoadout } from "./store";
import { MEDAL_CATALOG, medalMailId, medalsFromDailyDays, medalsFromMatch, medalsFromState } from "./medals";
import { CREDITS_TO_XP_RATE, PIONEER_ITEM_ID, PIONEER_MEDAL_ID, rankFromLevel, xpProgress } from "./xp";

export interface GrantMatchInput {
  matchId: string;
  mode: MatchMode;
  won: boolean;
  abandoned?: boolean;
  /** Performance bonus before cap (0..n). */
  performanceBonus?: number;
  kills?: number;
  timeLeftSec?: number;
  aircraftId?: AircraftId;
  /** Score for solo leaderboard (higher = better). */
  score?: number;
  /** Authored course map (e.g. "metropolitan" for its CheckPoint). */
  mapId?: string;
  /** Mission level played (CheckPoint: picks the course its time is checked against). */
  level?: number;
  /**
   * The result came from the game server (shared secret), not from the client.
   * TvT is only paid this way: a client could claim any victory.
   */
  trusted?: boolean;
  /** 0..1: share of the normal credits and XP (TvT against bots pays less). */
  rewardScale?: number;
  /** Mísseis disparados nesta partida (o histórico corta no teto). */
  missiles?: number;
  /** Segundos realmente no ar. O histórico não aceita mais do que o relógio permite. */
  durationSec?: number;
  /** Quedas no TvT. Não entra na recompensa. */
  deaths?: number;
  /** TvT empatado. Não entra na recompensa. */
  draw?: boolean;
  /**
   * Abates que o perfil mostra. Ausente = `kills`. No TvT a recompensa tira os
   * bots, mas o histórico conta o abate mesmo assim.
   */
  logKills?: number;
  /** Mapa do voo, quando `mapId` é o circuito (CheckPoint) e não o mundo. */
  worldId?: string;
}

/** Frame timing and rounding a real clear may carry past its bound (s). */
export const CHECKPOINT_TIME_TOLERANCE_SEC = 0.5;

/** Why a CheckPoint result stays off the ranking. */
export type CheckpointRejection =
  | "unknown_course"
  | "invalid_time"
  | "implausible_time"
  /** Nível que o servidor ainda não viu o jogador liberar. */
  | "locked_level";

export interface CheckpointRunCheck {
  /** Ranking the run belongs to; null when the course is unknown. */
  board: string | null;
  /** Time left the server accepts; null pays no time bonus and ranks nothing. */
  timeLeftSec: number | null;
  rejected: CheckpointRejection | null;
}

/** Why an Anti-Drone result stays off the ranking. */
export type AntidroneRejection =
  /** Sem nível válido: os abates ficam presos ao teto do nível 1. */
  | "unknown_level"
  /** Vitória com menos abates do que o nível permite vencer. */
  | "implausible_win";

export interface AntidroneRunCheck {
  level: number | null;
  /** Abates aceitos: nunca mais que os drones do nível. */
  kills: number;
  /** Pontos do ranking (só vitória plausível); null não ranqueia. */
  score: number | null;
  rejected: AntidroneRejection | null;
}

/** Ranking único do Anti-Drone: o nível vencido pesa mais que os abates. */
export function antidroneScore(level: number, kills: number): number {
  return level * 1000 + kills * 10;
}

/**
 * Confere uma partida de Anti-Drone contra o nível: o cliente não pode somar
 * mais abates do que drones existem, e vitória exige abater quase todos (cada
 * drone vivo chega à base, e o limite de vazamentos falha a missão).
 */
export function checkAntidroneRun(input: {
  won: boolean;
  kills?: number;
  level?: number;
}): AntidroneRunCheck {
  const lv = input.level;
  const level =
    lv != null && Number.isInteger(lv) && lv >= 1 && lv <= AD_LEVEL_COUNT ? lv : null;
  const b = antidroneBounds(level ?? 1);
  const raw = Math.floor(Number(input.kills ?? 0));
  const kills = Number.isFinite(raw) ? Math.max(0, Math.min(b.total, raw)) : 0;
  if (level == null) return { level, kills, score: null, rejected: "unknown_level" };
  if (!input.won) return { level, kills, score: null, rejected: null };
  if (kills < b.minWinKills) return { level, kills, score: null, rejected: "implausible_win" };
  return { level, kills, score: antidroneScore(level, kills), rejected: null };
}

/**
 * Checks a reported CheckPoint run against its course: the Metropolitan route,
 * a Pacific route (`mapId` = its id) or a procedural level. A clear can have at most the time limit less the
 * fastest possible flight of that course left; more than that is not a real run.
 */
export function checkCheckpointRun(input: {
  won: boolean;
  timeLeftSec?: number;
  mapId?: string;
  level?: number;
}): CheckpointRunCheck {
  let course: CheckpointCourseRef | null = null;
  if (input.mapId === "metropolitan") course = { kind: "metropolitan" };
  else if (input.mapId != null && isCheckpointRouteId(input.mapId)) {
    course = { kind: "route", route: input.mapId };
  } else if (
    input.mapId == null &&
    Number.isInteger(input.level) &&
    input.level! >= 1 &&
    input.level! <= CP_LEVEL_COUNT
  ) {
    course = { kind: "level", level: input.level! };
  }
  if (!course) return { board: null, timeLeftSec: null, rejected: "unknown_course" };
  const board = checkpointBoardKey(course);
  // A run that ran out of time has nothing to check.
  if (!input.won) return { board, timeLeftSec: 0, rejected: null };
  const t = input.timeLeftSec;
  if (t == null || !Number.isFinite(t) || t < 0) {
    return { board, timeLeftSec: null, rejected: "invalid_time" };
  }
  const { maxTimeLeft } = checkpointBounds(course);
  if (t > maxTimeLeft + CHECKPOINT_TIME_TOLERANCE_SEC) {
    return { board, timeLeftSec: null, rejected: "implausible_time" };
  }
  return { board, timeLeftSec: Math.min(t, maxTimeLeft), rejected: null };
}

/**
 * @deprecated Economia ideal: abandonar vale zero (sem XP, sem desafio), sem
 * multa em crédito. Mantido para o cliente antigo que ainda lê o valor.
 */
export const TVT_ABANDON_PENALTY = 0;
/**
 * A forfeit this early (a team left within the first minute) pays only
 * participation: two friends cannot farm wins by having one leave at once.
 */
export const TVT_MIN_FORFEIT_WIN_SEC = 60;
/** A TvT match full of bots pays at most this share (anti-farm, docs/bots-ia-v1.md). */
export const TVT_BOT_MATCH_MAX_SCALE = 0.5;
/** …and never less than this share. */
export const TVT_BOT_MATCH_MIN_SCALE = 0.1;

/**
 * Share of the normal TvT reward for a match with `bots` AI pilots: half at
 * most, then by how many of the pilots were people. No bots = full pay.
 */
export function botMatchScale(humans: number, bots: number): number {
  if (bots <= 0) return 1;
  const share = humans / Math.max(1, humans + bots);
  return Math.min(
    TVT_BOT_MATCH_MAX_SCALE,
    Math.max(TVT_BOT_MATCH_MIN_SCALE, TVT_BOT_MATCH_MAX_SCALE * share),
  );
}

/** Time window of a ranking: this week (UTC, ISO), this season, or all time. */
export type LeaderboardPeriod = "week" | "season" | "all";
export const LEADERBOARD_PERIODS: readonly LeaderboardPeriod[] = ["week", "season", "all"];
export function isLeaderboardPeriod(v: unknown): v is LeaderboardPeriod {
  return v === "week" || v === "season" || v === "all";
}

/** TvT ranking points: a win and each person shot down (bots never count). */
export const TVT_BOARD_POINTS = { win: 100, kill: 25 } as const;
/** Most entries one ranking request returns. */
export const LEADERBOARD_MAX_LIMIT = 100;

/** One row of a ranking as the screen shows it. */
export interface LeaderboardRow extends LeaderboardEntry {
  rank: number;
  level: number;
  /** Career rank name (patente). */
  rankName: string;
  avatarId: number;
}

export interface LeaderboardView {
  board: string;
  period: LeaderboardPeriod;
  /** Players on this ranking (not only the rows returned). */
  total: number;
  entries: LeaderboardRow[];
  /** The asking player's row, even when it is below the rows returned. */
  me: LeaderboardRow | null;
}

/** One finished TvT match as the game server reports it. */
export interface ServerMatchReport {
  /** Unique per match (the game server makes it). */
  matchId: string;
  winner: 0 | 1 | null;
  reason: "kills" | "time" | "forfeit";
  durationSec: number;
  /** AI pilots in the match (they are not in `players`). */
  bots?: number;
  players: {
    playerId: string;
    team: 0 | 1;
    kills: number;
    deaths: number;
    abandoned: boolean;
    /** Of `kills`, how many were bots (they do not count for bonuses). */
    botKills?: number;
    /** Mísseis que saíram do trilho. O perfil soma; a recompensa ignora. */
    missiles?: number;
    aircraftId?: AircraftId;
  }[];
}

export interface ServerMatchOutcome {
  playerId: string;
  /** paid: reward (or abandon penalty) applied · repeat: this match was already applied · unknown: no such player. */
  status: "paid" | "repeat" | "unknown";
  won: boolean;
  credited: number;
  xp: number;
  penalty: number;
  /** Credits after the grant (null for an unknown player). */
  balance: number | null;
  /** Desafio de aeronave que andou nesta partida. */
  challenge?: ChallengeMatchResult;
}

/** Resultado de uma partida paga (ou repetida / abandonada). */
export interface GrantMatchResult {
  idempotent: boolean;
  wallet: PlayerWallet;
  credited: number;
  xp: number;
  penalty: number;
  masteryXp: number;
  seasonXp: number;
  medalsUnlocked: string[];
  operationsUpdated: number;
  note?: string;
  /** Multiplicadores de evento aplicados (ausente = nenhum). */
  eventBoost?: { eventIds: string[]; credits: number; xp: number; seasonXp: number };
  /** The result entered (or kept) a ranking. */
  ranked?: boolean;
  /** Why a CheckPoint result was left out of the ranking, if it was. */
  rankRejected?: CheckpointRejection | AntidroneRejection;
  /** Níveis liberados segundo o servidor. */
  unlocks?: { checkpoint: number };
  /** Bônus da primeira vitória do dia, quando esta partida o levou. */
  firstWin?: { credits: number; xp: number };
  /** Desafio de aeronave que andou nesta partida (ausente = nenhum). */
  challenge?: ChallengeMatchResult;
}

export class EconomyService {
  readonly store = new EconomyStore();
  flags: EconomyFlags = defaultFlags();
  /** Temporadas + pool de missões (LiveOps). A API troca pelo do Supabase. */
  liveOps: LiveOpsCatalog = DEFAULT_LIVEOPS_CATALOG;
  /** Relógio injetável (testes de virada de período/temporada). */
  now: () => Date = () => new Date();

  /** Cartas para todos (afd_mail com player_id null). A API troca pelas do banco. */
  mailBroadcasts: MailDef[] = [];

  setMailBroadcasts(mail: MailDef[]): void {
    this.mailBroadcasts = mail.filter((m) => m.playerId === null);
  }

  setLiveOpsCatalog(catalog: LiveOpsCatalog): void {
    this.liveOps = catalog;
    this.rewardsCache.clear();
  }

  /** Temporada em vigor agora. */
  currentSeason(): SeasonDef {
    return activeSeason(this.liveOps, this.now());
  }

  private readonly rewardsCache = new Map<string, PassRewardDef[]>();

  private seasonDef(seasonId: string): SeasonDef {
    return (
      this.liveOps.seasons.find((s) => s.id === seasonId) ?? this.currentSeason()
    );
  }

  private seasonRewards(def: SeasonDef): PassRewardDef[] {
    if (def.rewards?.length) return def.rewards;
    let cached = this.rewardsCache.get(def.id);
    if (!cached) {
      cached = buildSeasonRewards(def.id, def.levels);
      this.rewardsCache.set(def.id, cached);
    }
    return cached;
  }

  /** Missões sorteadas do dia e da semana correntes. */
  private currentOperations(): { defs: RolledOperation[]; dayKey: string; weekKey: string } {
    const now = this.now();
    const dayKey = periodKeyFor("daily", now);
    const weekKey = periodKeyFor("weekly", now);
    return {
      defs: [
        ...rollOperations(this.liveOps, "daily", dayKey, now),
        ...rollOperations(this.liveOps, "weekly", weekKey, now),
      ],
      dayKey,
      weekKey,
    };
  }

  /**
   * Missões do jogador agora: o sorteio do período com as trocas de semanal
   * que ele fez nesta semana aplicadas (o selo passa a exigir a missão nova).
   */
  private operationsFor(playerId: string): {
    defs: RolledOperation[];
    dayKey: string;
    weekKey: string;
  } {
    const cur = this.currentOperations();
    const swaps = this.store.daily.get(playerId)?.swaps.filter((w) => w.periodKey === cur.weekKey);
    if (!swaps?.length) return cur;
    const next = new Map(swaps.map((w) => [w.from, w.to]));
    // Segue a cadeia de trocas da semana até a missão em vigor.
    const resolve = (id: string): RolledOperation | null => {
      let at = id;
      for (let i = 0; i <= swaps.length && next.has(at); i++) at = next.get(at)!;
      if (at === id) return null;
      const def = poolOperation(this.liveOps, at);
      return def && def.kind === "weekly" ? def : null;
    };
    const defs = cur.defs.map((d) => {
      if (d.kind !== "weekly") return d;
      if (d.isBonus && d.requires) {
        return { ...d, requires: d.requires.map((id) => resolve(id)?.id ?? id) };
      }
      return resolve(d.id) ?? d;
    });
    return { ...cur, defs };
  }

  authGuest(callsign?: string): {
    token: string;
    playerId: string;
    callsign: string;
    wallet: PlayerWallet;
  } {
    const chosen = callsign?.trim() ?? "";
    const usable =
      chosen && !isLegacyGuestCallsign(chosen) && !this.store.accountByCallsign(chosen)
        ? chosen
        : undefined;
    // Sem nome, padrão antigo, ou nome já em uso: o próximo P-000001 desta instância.
    const { account, wallet } = this.store.createGuest(usable);
    return {
      token: account.token,
      playerId: account.playerId,
      callsign: account.callsign,
      wallet,
    };
  }

  /**
   * Cadastro e-mail + senha (sem confirmação de e-mail por enquanto).
   * Com `upgradePlayerId` promove o guest atual, preservando wallet/progresso.
   * O hash da senha é calculado pela API (node:crypto) — aqui só se guarda.
   */
  registerAccount(input: {
    email: string;
    passwordHash: string;
    callsign?: string;
    upgradePlayerId?: string | null;
  }): {
    token: string;
    playerId: string;
    callsign: string;
    email: string;
    wallet: PlayerWallet;
    created: boolean;
    /** Callsign anterior — usado para desfazer se a persistência falhar. */
    prevCallsign: string;
  } {
    const email = normalizeEmail(input.email);
    if (!isValidEmail(email)) throw new EconomyError("invalid_email", 400);
    if (this.store.accountByEmail(email)) throw new EconomyError("email_taken", 409);

    const wanted = normalizeCallsign(input.callsign);
    if (wanted && !isValidCallsign(wanted)) {
      throw new EconomyError("invalid_callsign", 400);
    }

    const upgrade = input.upgradePlayerId
      ? this.store.accounts.get(input.upgradePlayerId)
      : undefined;
    if (upgrade?.email) throw new EconomyError("already_registered", 409);
    if (!upgrade && !wanted) throw new EconomyError("invalid_callsign", 400);
    if (wanted && this.store.accountByCallsign(wanted, upgrade?.playerId)) {
      throw new EconomyError("callsign_taken", 409);
    }

    let account = upgrade;
    const created = !account;
    if (!account) account = this.store.createGuest(wanted).account;
    const prevCallsign = account.callsign;
    this.store.setCredentials(
      account.playerId,
      email,
      input.passwordHash,
      wanted || undefined,
    );
    const wallet = this.store.getWallet(account.playerId)!;
    return {
      token: account.token,
      playerId: account.playerId,
      callsign: account.callsign,
      email,
      wallet,
      created,
      prevCallsign,
    };
  }

  accountByEmail(email: string) {
    return this.store.accountByEmail(normalizeEmail(email));
  }

  requirePlayer(token: string): string {
    const id = this.store.playerIdFromToken(token);
    if (!id) throw new EconomyError("unauthorized", 401);
    return id;
  }

  getSnapshot(playerId: string) {
    const wallet = this.store.getWallet(playerId);
    const account = this.store.accounts.get(playerId);
    const progression = this.store.progression.get(playerId);
    if (!wallet || !account || !progression) {
      throw new EconomyError("not_found", 404);
    }
    const xp = xpProgress(progression.xp);
    return {
      playerId,
      callsign: account.callsign,
      avatarId: account.avatarId ?? 0,
      wallet,
      progression: { ...progression, ...xp },
      aircraft: this.store.aircraft.get(playerId) ?? [],
      inventory: this.store.inventory.get(playerId) ?? [],
      decalLoadout: this.getDecalLoadout(playerId),
      mastery: this.store.mastery.get(playerId) ?? [],
      medals: this.listMedals(playerId),
      operations: this.listOperations(playerId),
      season: this.getSeasonSnapshot(playerId),
      mail: (({ unread, claimable }) => ({ unread, claimable }))(this.listMail(playerId)),
      unlocks: { checkpoint: this.checkpointUnlocked(playerId) },
      daily: this.getDaily(playerId),
      challenges: this.getChallenges(playerId),
      events: this.liveEvents().map((e) => ({
        id: e.id,
        name: e.name,
        endsAt: e.endsAt,
        multipliers: e.multipliers,
      })),
      settings: this.store.settings.get(playerId) ?? {},
      flags: this.flags,
    };
  }

  /**
   * Troca o callsign (mesmas regras do cadastro) e o nome nas entradas de
   * ranking em memória. Devolve o anterior para desfazer se a gravação falhar.
   */
  setCallsign(playerId: string, raw: unknown): { callsign: string; prevCallsign: string } {
    const account = this.store.accounts.get(playerId);
    if (!account) throw new EconomyError("not_found", 404);
    const callsign = normalizeCallsign(raw);
    if (!isValidCallsign(callsign)) throw new EconomyError("invalid_callsign", 400);
    if (this.store.accountByCallsign(callsign, playerId)) {
      throw new EconomyError("callsign_taken", 409);
    }
    const prevCallsign = account.callsign;
    this.renameEverywhere(playerId, callsign);
    return { callsign, prevCallsign };
  }

  /** Desfaz setCallsign (usado quando a persistência falha). */
  revertCallsign(playerId: string, prevCallsign: string): void {
    if (this.store.accounts.has(playerId)) this.renameEverywhere(playerId, prevCallsign);
  }

  private renameEverywhere(playerId: string, callsign: string): void {
    this.store.accounts.get(playerId)!.callsign = callsign;
    for (const entries of this.store.leaderboards.values()) {
      for (const e of entries) if (e.playerId === playerId) e.callsign = callsign;
    }
  }

  /** Escolhe o retrato do piloto (0..AVATAR_MAX). Devolve o anterior para desfazer. */
  setAvatar(playerId: string, raw: unknown): { avatarId: number; prevAvatarId: number } {
    const account = this.store.accounts.get(playerId);
    if (!account) throw new EconomyError("not_found", 404);
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0 || raw > AVATAR_MAX) {
      throw new EconomyError("invalid_avatar", 400);
    }
    const prevAvatarId = account.avatarId ?? 0;
    account.avatarId = raw;
    return { avatarId: raw, prevAvatarId };
  }

  /** Substitui as configurações do jogador (a tela manda o objeto inteiro). */
  setSettings(playerId: string, raw: unknown): PlayerSettingsBlob {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    const settings = sanitizeSettings(raw);
    if (!settings) throw new EconomyError("invalid_settings", 400);
    this.store.settings.set(playerId, settings);
    return settings;
  }

  /**
   * Pays every player of a TvT match the game server reported. Each player is
   * keyed on (matchId, playerId), so a resent report never pays twice.
   */
  grantServerMatch(report: ServerMatchReport): ServerMatchOutcome[] {
    const earlyForfeit =
      report.reason === "forfeit" && report.durationSec < TVT_MIN_FORFEIT_WIN_SEC;
    const scale = botMatchScale(report.players.length, report.bots ?? 0);
    return report.players.map((p) => {
      const won =
        !p.abandoned && !earlyForfeit && report.winner !== null && p.team === report.winner;
      if (!this.store.accounts.has(p.playerId) || !this.store.getWallet(p.playerId)) {
        return { playerId: p.playerId, status: "unknown", won, credited: 0, xp: 0, penalty: 0, balance: null };
      }
      const r = this.grantMatchReward(p.playerId, {
        matchId: `tvt:${report.matchId}:${p.playerId}`,
        mode: "tvt",
        won,
        abandoned: p.abandoned,
        // Only people shot down count for the kill bonus, operations and medals.
        kills: Math.max(0, p.kills - (p.botKills ?? 0)),
        // O perfil conta o abate do bot; a recompensa, acima, não.
        logKills: Math.max(0, p.kills),
        deaths: Math.max(0, p.deaths),
        missiles: p.missiles ?? 0,
        durationSec: report.durationSec,
        draw: !p.abandoned && !earlyForfeit && report.winner === null,
        trusted: true,
        ...(scale < 1 ? { rewardScale: scale } : {}),
        ...(p.aircraftId ? { aircraftId: p.aircraftId } : {}),
      });
      // The TvT ranking only takes matches between people: a match with bots
      // would turn the ranking into a farm.
      if (!r.idempotent && !p.abandoned && scale >= 1) {
        this.addTvtBoardResult(p.playerId, {
          won,
          kills: Math.max(0, p.kills - (p.botKills ?? 0)),
          deaths: Math.max(0, p.deaths),
          matchId: `tvt:${report.matchId}`,
        });
      }
      return {
        playerId: p.playerId,
        status: r.idempotent ? "repeat" : "paid",
        won,
        // O que o jogador levou na partida, com o bônus da 1ª vitória do dia.
        credited: r.credited + (r.firstWin?.credits ?? 0),
        xp: r.xp + (r.firstWin?.xp ?? 0),
        penalty: r.penalty,
        balance: r.wallet.credits,
        ...(r.challenge ? { challenge: r.challenge } : {}),
      };
    });
  }

  grantMatchReward(playerId: string, input: GrantMatchInput): GrantMatchResult {
    if (input.mode === "tvt" && !input.trusted) {
      // Only the game server knows who won a TvT match.
      throw new EconomyError("tvt_server_only", 403);
    }
    if (this.store.grantIds.has(input.matchId)) {
      return {
        idempotent: true as const,
        wallet: this.store.getWallet(playerId)!,
        credited: 0,
        xp: 0,
        penalty: 0,
        masteryXp: 0,
        seasonXp: 0,
        medalsUnlocked: [] as string[],
        operationsUpdated: 0,
      };
    }

    if (input.abandoned) {
      this.store.grantIds.add(input.matchId);
      // Abandono vale zero: nem XP, nem desafio, nem diária (sem multa em
      // crédito: partidas não pagam mais créditos). A partida ainda entra no
      // histórico — o piloto saiu, e isso também é um registro.
      const logged = input.mode === "antidrone" ? checkAntidroneRun(input).kills : undefined;
      this.noteSortie(playerId, logged != null ? { ...input, kills: logged } : input, 0);
      const penalty = 0;
      return {
        idempotent: false as const,
        wallet: this.store.getWallet(playerId)!,
        credited: 0,
        xp: 0,
        penalty,
        masteryXp: 0,
        seasonXp: 0,
        medalsUnlocked: [] as string[],
        operationsUpdated: 0,
        note: "abandoned",
      };
    }

    let cp = input.mode === "checkpoint" ? checkCheckpointRun(input) : null;
    // Anti-Drone: abates limitados ao nível antes de chegar a desafios,
    // operações, medalhas e ranking.
    const ad = input.mode === "antidrone" ? checkAntidroneRun(input) : null;
    if (ad) input = { ...input, kills: ad.kills };
    // Níveis procedurais só contam se o servidor viu o jogador liberá-los:
    // o progresso do navegador não vale (um cliente adulterado mandaria
    // uma corrida plausível de um nível que nunca abriu).
    const cpLevel =
      cp && cp.board && input.mapId == null && input.level != null ? input.level : null;
    if (cp && cpLevel != null && cpLevel > this.checkpointUnlocked(playerId)) {
      cp = { board: null, timeLeftSec: null, rejected: "locked_level" };
    }
    const timeLeftSec = cp ? cp.timeLeftSec : input.timeLeftSec;

    // Economia ideal: uma partida paga um número de XP, sem crédito e sem
    // pilha de bônus. O desempenho conta no desafio do caça, não no XP.
    const credits = 0;
    let xp = matchXp(input.mode, input.won);
    const scale = Math.min(1, Math.max(0, input.rewardScale ?? 1));
    if (scale < 1) xp = Math.round(xp * scale);

    // Evento ao vivo no modo. O multiplicador de XP vale para a carreira e para
    // o passe. O de temporada só aumenta o passe, e pode ser maior que o da carreira.
    const boost = eventBoostFor(this.liveOps.events, input.mode, this.now());
    const passMult = Math.max(boost.xp, boost.seasonXp);
    const passXp = passMult > 1 ? Math.round(xp * passMult) : xp;
    if (boost.xp > 1) xp = Math.round(xp * boost.xp);

    if (xp > 0) this.store.addXp(playerId, xp);
    const seasonXp = this.addSeasonXp(playerId, passXp);
    this.store.grantIds.add(input.matchId);
    this.store.telemetry.matchesRewarded += 1;

    // Primeira vitória do dia: bônus fixo, uma vez por dia UTC. Partida com
    // pagamento reduzido (TvT contra bots) não conta: o bônus fica para depois.
    const firstWin = input.won && scale >= 1 ? this.payFirstWin(playerId) : null;

    const aircraftId = input.aircraftId ?? "f22";
    const masteryXp =
      input.mode === "tvt"
        ? 0
        : this.addMasteryXp(playerId, aircraftId, this.computeMasteryXp(input));
    const operationsUpdated = this.progressOperationsFromMatch(playerId, {
      mode: input.mode,
      kills: input.kills ?? 0,
      aircraftId,
      won: input.won,
    });
    const challenge = this.progressChallenge(playerId, input);
    // Vitória verificada (tempo plausível, nível liberado) abre o próximo nível.
    if (cp && cpLevel != null && input.won && !cp.rejected) {
      this.unlockCheckpointAfter(playerId, cpLevel);
    }

    let ranked = false;
    if (cp) {
      // CheckPoint ranks only a clear the server could check, on its own
      // course; the score is always the server's, never the client's.
      if (input.won && cp.board && cp.timeLeftSec != null) {
        ranked = this.submitSoloScore(
          playerId,
          input.mode,
          cp.board,
          checkpointScore(cp.timeLeftSec),
          input.matchId,
        );
      }
    } else if (ad) {
      // Pontos do servidor, nunca os do cliente; só vitória plausível.
      if (ad.score != null) {
        ranked = this.submitSoloScore(playerId, input.mode, input.mode, ad.score, input.matchId);
      }
    } else if (input.mode !== "tvt" && (input.score != null || input.won)) {
      ranked = this.submitSoloScore(
        playerId,
        input.mode,
        input.mode,
        input.score ??
          this.defaultScore({
            ...input,
            ...(timeLeftSec != null ? { timeLeftSec } : {}),
          }),
        input.matchId,
      );
    }

    this.noteSortie(playerId, input, xp + (firstWin?.xp ?? 0));

    // Depois da carreira gravada. Medalha de fase só com a vitória conferida:
    // CheckPoint exige o nível liberado (circuito fixo não tem fase) e
    // Anti-Drone, uma corrida plausível.
    const medalLevel = cp
      ? cp.rejected
        ? null
        : cpLevel
      : ad?.rejected
        ? null
        : (input.level ?? null);
    const medalsUnlocked = [
      ...medalsFromMatch({
        mode: input.mode,
        won: input.won,
        kills: input.kills ?? 0,
        deaths: input.deaths,
        level: medalLevel,
      }).filter((id) => this.unlockMedal(playerId, id)),
      ...this.syncMedals(playerId),
    ];

    return {
      idempotent: false as const,
      wallet: this.store.getWallet(playerId)!,
      credited: credits,
      xp,
      penalty: 0,
      masteryXp,
      // XP que entrou no passe (0 fora da janela da temporada).
      seasonXp,
      medalsUnlocked,
      operationsUpdated,
      /** Multiplicadores de evento aplicados (ausente = nenhum). */
      ...(boost.eventIds.length
        ? {
            eventBoost: {
              eventIds: boost.eventIds,
              credits: boost.credits,
              xp: boost.xp,
              seasonXp: boost.seasonXp,
            },
          }
        : {}),
      /** The result entered (or kept) a ranking. */
      ranked,
      /** Why a CheckPoint result was left out of the ranking, if it was. */
      ...(cp?.rejected ? { rankRejected: cp.rejected } : {}),
      ...(ad?.rejected ? { rankRejected: ad.rejected } : {}),
      /** Níveis liberados segundo o servidor (o cliente logado segue este valor). */
      unlocks: { checkpoint: this.checkpointUnlocked(playerId) },
      ...(firstWin ? { firstWin } : {}),
      ...(challenge ? { challenge } : {}),
    };
  }

  /** Carreira e histórico de voo. Conta sem partidas devolve zeros. */
  getRecord(playerId: string): PlayerRecord {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    return this.store.records.get(playerId) ?? emptyRecord();
  }

  /**
   * Um voo livre que terminou. Não paga XP: só entra na carreira e no histórico
   * quando durou o bastante e cabe no tempo desde a partida anterior.
   */
  recordFreeFlight(
    playerId: string,
    input: {
      matchId: string;
      durationSec?: number;
      missiles?: number;
      aircraftId?: AircraftId;
      mapId?: string;
    },
  ): { recorded: boolean; idempotent: boolean } {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(input.matchId)) throw new EconomyError("invalid_body", 400);
    if (this.store.grantIds.has(input.matchId)) return { recorded: false, idempotent: true };
    const next = appendSortie(
      this.store.records.get(playerId) ?? emptyRecord(),
      {
        matchId: input.matchId,
        mode: "freeflight",
        won: false,
        ...(input.durationSec != null ? { durationSec: input.durationSec } : {}),
        ...(input.missiles != null ? { missiles: input.missiles } : {}),
        ...(input.aircraftId ? { aircraftId: input.aircraftId } : {}),
        ...(input.mapId ? { mapId: input.mapId } : {}),
      },
      0,
      this.now(),
    );
    if (!next) return { recorded: false, idempotent: false };
    this.store.grantIds.add(input.matchId);
    this.store.records.set(playerId, next);
    return { recorded: true, idempotent: false };
  }

  /** Grava a partida na carreira. Repetir o mesmo id não soma de novo. */
  private noteSortie(playerId: string, input: GrantMatchInput, xp: number): void {
    if (!this.store.accounts.has(playerId)) return;
    const kills = input.logKills ?? input.kills;
    const mapId = input.mapId ?? input.worldId;
    const sortie: SortieInput = {
      matchId: input.matchId,
      mode: input.mode,
      won: input.won,
      ...(input.abandoned ? { abandoned: true } : {}),
      ...(input.draw ? { draw: true } : {}),
      ...(kills != null ? { kills } : {}),
      ...(input.deaths != null ? { deaths: input.deaths } : {}),
      ...(input.missiles != null ? { missiles: input.missiles } : {}),
      ...(input.durationSec != null ? { durationSec: input.durationSec } : {}),
      ...(input.aircraftId ? { aircraftId: input.aircraftId } : {}),
      ...(input.level != null ? { level: input.level } : {}),
      ...(mapId ? { mapId } : {}),
    };
    const next = appendSortie(this.store.records.get(playerId) ?? emptyRecord(), sortie, xp, this.now());
    if (next) this.store.records.set(playerId, next);
  }

  /**
   * Maior nível de CheckPoint liberado (1..CP_LEVEL_COUNT). Contas anteriores a
   * este controle começam pelo que o servidor já verificou: a melhor vitória
   * ranqueada de cada nível libera o seguinte.
   */
  checkpointUnlocked(playerId: string): number {
    const known = this.store.cpUnlocked.get(playerId);
    if (known != null) return known;
    let unlocked = 1;
    for (const [board, entries] of this.store.leaderboards) {
      const course = parseCheckpointBoardKey(board);
      if (course?.kind !== "level") continue;
      if (entries.some((e) => e.playerId === playerId)) {
        unlocked = Math.max(unlocked, Math.min(CP_LEVEL_COUNT, course.level + 1));
      }
    }
    this.store.cpUnlocked.set(playerId, unlocked);
    return unlocked;
  }

  private unlockCheckpointAfter(playerId: string, level: number): void {
    const next = Math.min(CP_LEVEL_COUNT, level + 1);
    if (next > this.checkpointUnlocked(playerId)) this.store.cpUnlocked.set(playerId, next);
  }

  listOperations(playerId: string) {
    const rows = this.ensureOperationRows(playerId);
    const { defs, dayKey, weekKey } = this.operationsFor(playerId);
    const swapsLeft = this.swapsLeft(playerId, dayKey);
    const now = this.now();
    const rowFor = (id: string, key: string) =>
      rows.find((r) => r.defId === id && r.periodKey === key);
    return defs.map((def) => {
      const key = def.kind === "daily" ? dayKey : weekKey;
      const row = rowFor(def.id, key);
      const progress = row?.progress ?? 0;
      const claimed = row?.claimed ?? false;
      let complete = progress >= def.target;
      if (def.isBonus && def.requires) {
        complete = def.requires.every((id) => {
          const sibDef = defs.find((d) => d.id === id && d.kind === def.kind);
          return !!sibDef && (rowFor(id, key)?.progress ?? 0) >= sibDef.target;
        });
      }
      return {
        ...def,
        rewardCredits: 0, // missão paga só XP: a tela nunca mostra crédito
        periodKey: key,
        progress: def.isBonus ? (complete ? 1 : 0) : progress,
        target: def.target,
        complete,
        claimed,
        claimable: complete && !claimed,
        /** Pode ser trocada agora (semanal normal, em andamento, com troca sobrando hoje). */
        swappable: def.kind === "weekly" && !def.isBonus && !complete && !claimed && swapsLeft > 0,
        resetsAt: nextResetIso(def.kind, now),
      };
    });
  }

  claimOperation(playerId: string, defId: string) {
    const ops = this.listOperations(playerId);
    const op = ops.find((o) => o.id === defId);
    if (!op) throw new EconomyError("unknown_operation", 404);
    if (!op.claimable) throw new EconomyError("not_claimable", 400);
    const refId = `op_${defId}_${op.periodKey}_${playerId}`;
    if (this.store.grantIds.has(refId)) {
      throw new EconomyError("already_claimed", 409);
    }
    // Missões pagam só XP (economia ideal §7); crédito de linha antiga é ignorado.
    this.grantXp(playerId, op.rewardXp);
    this.store.grantIds.add(refId);
    const rows = this.store.operations.get(playerId) ?? [];
    let row = rows.find((r) => r.defId === defId && r.periodKey === op.periodKey);
    if (!row) {
      row = { defId, periodKey: op.periodKey, progress: op.progress, claimed: true };
      rows.push(row);
    } else {
      row.claimed = true;
    }
    this.store.operations.set(playerId, rows);
    // Diária fechada (o bônus, quando o painel ainda usa o quadro de três).
    const dailyHasBonus = ops.some((o) => o.kind === "daily" && o.isBonus);
    if (op.kind === "daily" && (op.isBonus || !dailyHasBonus)) {
      // As linhas de missão nunca são apagadas: dão os dias já fechados.
      const days = new Set(
        rows
          .filter((r) => r.claimed && /^\d{4}-\d{2}-\d{2}$/.test(r.periodKey))
          .filter((r) => !dailyHasBonus || r.defId === op.id)
          .map((r) => r.periodKey),
      ).size;
      for (const id of medalsFromDailyDays(days)) this.unlockMedal(playerId, id);
    }
    // Fechar as semanais dá o selo da semana (cosmético de inventário).
    const seal = op.isBonus && op.kind === "weekly" ? weeklySealId(op.periodKey) : null;
    if (seal) {
      this.addInventoryItem(playerId, seal);
      this.unlockMedal(playerId, "weekly_done");
    }
    return {
      ok: true as const,
      credited: 0,
      xp: op.rewardXp,
      ...(seal ? { itemId: seal } : {}),
      wallet: this.store.getWallet(playerId)!,
      operations: this.listOperations(playerId),
    };
  }

  getMastery(playerId: string) {
    return (this.store.mastery.get(playerId) ?? []).map((row) => {
      const rewards = masteryRewardsFor(row.aircraftId);
      const next = rewards.find((r) => r.level > row.level);
      return {
        ...row,
        rewards,
        nextReward: next ?? null,
        combatBuff: false as const,
      };
    });
  }

  listMedals(playerId: string) {
    const owned = this.store.medals.get(playerId) ?? [];
    return MEDAL_CATALOG.map((m) => {
      const hit = owned.find((o) => o.medalId === m.id);
      return {
        ...m,
        unlocked: Boolean(hit),
        unlockedAt: hit?.unlockedAt ?? null,
      };
    });
  }

  /** Conta com e-mail. Convidado (sem e-mail) não entra no ranking. */
  private ranks(playerId: string): boolean {
    const account = this.store.accounts.get(playerId);
    // Sem a conta na memória, a linha veio do banco já filtrada.
    if (!account) return true;
    return Boolean(account.email);
  }

  /** `board` is a mode, or a CheckPoint course key (see checkpointBoardKey). */
  getLeaderboard(board: string, limit = 20) {
    const list = [...(this.store.leaderboards.get(board) ?? [])].filter((e) => this.ranks(e.playerId));
    list.sort(compareBoardEntries);
    return list.slice(0, limit).map((e, i) => ({ rank: i + 1, ...e }));
  }

  /** Store key of `board` in a period: the board itself for all time. */
  periodBoardKey(board: string, period: LeaderboardPeriod): string {
    if (period === "all") return board;
    if (period === "week") return `${board}@w:${periodKeyFor("weekly", this.now())}`;
    return `${board}@s:${this.currentSeason().id}`;
  }

  /**
   * A ranking as the screen shows it: the top rows with each pilot's patente
   * and portrait, how many pilots it has, and the asking player's own row.
   */
  leaderboardView(
    board: string,
    period: LeaderboardPeriod = "all",
    playerId: string | null = null,
    limit = 50,
  ): LeaderboardView {
    const key = this.periodBoardKey(board, period);
    const list = [...(this.store.leaderboards.get(key) ?? [])]
      .filter((e) => this.ranks(e.playerId))
      .sort(compareBoardEntries);
    const row = (e: LeaderboardEntry, i: number): LeaderboardRow => {
      const prog = this.store.progression.get(e.playerId);
      const level = prog?.level ?? 1;
      return {
        ...e,
        rank: i + 1,
        level,
        rankName: rankFromLevel(level),
        avatarId: this.store.accounts.get(e.playerId)?.avatarId ?? 0,
      };
    };
    const n = Math.max(1, Math.min(LEADERBOARD_MAX_LIMIT, Math.floor(limit)));
    const meIdx = playerId ? list.findIndex((e) => e.playerId === playerId) : -1;
    return {
      board,
      period,
      total: list.length,
      entries: list.slice(0, n).map(row),
      me: meIdx >= 0 ? row(list[meIdx]!, meIdx) : null,
    };
  }

  /** Adds one TvT match to the player's totals on every period of the TvT ranking. */
  private addTvtBoardResult(
    playerId: string,
    r: { won: boolean; kills: number; deaths: number; matchId: string },
  ): void {
    const account = this.store.accounts.get(playerId);
    if (!account?.email) return;
    const now = this.now().toISOString();
    for (const period of LEADERBOARD_PERIODS) {
      const key = this.periodBoardKey("tvt", period);
      const list = this.store.leaderboards.get(key) ?? [];
      let e = list.find((x) => x.playerId === playerId);
      if (!e) {
        e = {
          playerId,
          callsign: account.callsign,
          mode: "tvt",
          board: key,
          score: 0,
          matchId: r.matchId,
          updatedAt: now,
          stats: { matches: 0, wins: 0, kills: 0, deaths: 0 },
        };
        list.push(e);
      }
      const st = (e.stats ??= { matches: 0, wins: 0, kills: 0, deaths: 0 });
      st.matches += 1;
      if (r.won) st.wins += 1;
      st.kills += r.kills;
      st.deaths += r.deaths;
      e.score = st.wins * TVT_BOARD_POINTS.win + st.kills * TVT_BOARD_POINTS.kill;
      e.callsign = account.callsign;
      e.matchId = r.matchId;
      e.updatedAt = now;
      this.store.leaderboards.set(key, list);
    }
  }

  /**
   * Caças não se compram mais: cada um abre pelo próprio desafio. Mantido só
   * para responder clientes antigos com um erro claro.
   */
  purchaseAircraft(playerId: string, aircraftId: AircraftId): never {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    if (!AIRCRAFT_CATALOG.some((a) => a.id === aircraftId)) {
      throw new EconomyError("unknown_aircraft", 404);
    }
    if (this.store.ownsAircraft(playerId, aircraftId)) {
      throw new EconomyError("already_owned", 409);
    }
    throw new EconomyError("aircraft_by_challenge", 410);
  }

  // ── Desafios de aeronave ─────────────────────────────────────────

  private challengeStateOf(playerId: string): PlayerChallengeState {
    let st = this.store.challenges.get(playerId);
    if (!st) {
      st = emptyChallengeState();
      this.store.challenges.set(playerId, st);
    }
    return st;
  }

  private ownedAircraftIds(playerId: string): AircraftId[] {
    return (this.store.aircraft.get(playerId) ?? []).map((a) => a.aircraftId);
  }

  /** Todos os caças com desafio, progresso e o desafio em vigor. */
  getChallenges(playerId: string) {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    const st = this.store.challenges.get(playerId) ?? emptyChallengeState();
    const owned = this.ownedAircraftIds(playerId);
    return {
      ...challengeViews(st, owned),
      /** Ainda dá para trocar o caça inicial (F-22 ↔ F-15). */
      starterSwappable: this.canSwapStarter(playerId),
    };
  }

  /** Marca o desafio que avança nas próximas partidas (progresso de outros fica). */
  setActiveChallenge(playerId: string, aircraftId: AircraftId) {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    if (!challengeFor(aircraftId)) throw new EconomyError("unknown_aircraft", 404);
    if (this.store.ownsAircraft(playerId, aircraftId)) {
      throw new EconomyError("already_owned", 409);
    }
    const st = this.challengeStateOf(playerId);
    st.active = aircraftId;
    return { ok: true as const, ...this.getChallenges(playerId) };
  }

  private canSwapStarter(playerId: string): boolean {
    const st = this.store.challenges.get(playerId);
    if (st?.starterLocked) return false;
    const owned = this.ownedAircraftIds(playerId);
    if (owned.length !== 1 || !STARTER_CHOICES.includes(owned[0]!)) return false;
    return (this.store.progression.get(playerId)?.xp ?? 0) === 0;
  }

  /**
   * Primeira sessão: troca o caça inicial (F-22 ↔ F-15) antes de voar. O que
   * ficar de fora vira um desafio curto como os outros.
   */
  chooseStarter(playerId: string, aircraftId: AircraftId) {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    if (!STARTER_CHOICES.includes(aircraftId)) throw new EconomyError("invalid_starter", 400);
    if (this.store.ownsAircraft(playerId, aircraftId)) {
      return { ok: true as const, removed: null, ...this.getChallenges(playerId) };
    }
    if (!this.canSwapStarter(playerId)) throw new EconomyError("starter_locked", 409);
    const removed = this.ownedAircraftIds(playerId)[0]!;
    this.store.aircraft.set(playerId, []);
    this.store.unlockAircraft(playerId, aircraftId);
    const pending = this.store.removedAircraft.get(playerId) ?? new Set<AircraftId>();
    pending.add(removed);
    pending.delete(aircraftId);
    this.store.removedAircraft.set(playerId, pending);
    const masteryRows = (this.store.mastery.get(playerId) ?? []).filter(
      (m) => m.aircraftId !== removed,
    );
    this.store.mastery.set(playerId, masteryRows);
    this.ensureMasteryRow(playerId, aircraftId);
    const st = this.challengeStateOf(playerId);
    st.active = null;
    return { ok: true as const, removed, ...this.getChallenges(playerId) };
  }

  /** Partida concluída: avança o desafio em vigor e libera o caça ao fechar. */
  private progressChallenge(playerId: string, input: GrantMatchInput): ChallengeMatchResult | null {
    const st = this.challengeStateOf(playerId);
    const { state, result } = applyChallengeMatch(st, this.ownedAircraftIds(playerId), {
      mode: input.mode,
      ...(input.kills != null ? { kills: input.kills } : {}),
      ...(input.abandoned ? { abandoned: true } : {}),
    });
    this.store.challenges.set(playerId, state);
    if (!result?.unlocked) return result;
    this.store.unlockAircraft(playerId, result.aircraftId);
    this.ensureMasteryRow(playerId, result.aircraftId);
    this.unlockMedal(playerId, "second_jet");
    const badge = challengeBadgeId(result.aircraftId);
    const inv = this.store.inventory.get(playerId) ?? [];
    if (!inv.some((i) => i.itemId === badge)) {
      inv.push({ playerId, itemId: badge, equipped: false, acquiredAt: this.now().toISOString() });
      this.store.inventory.set(playerId, inv);
    }
    return result;
  }

  /** Skins de textura publicadas no painel (vazio sem LiveOps carregado). */
  publishedSkins(): PublishedSkinDef[] {
    return this.liveOps.skins ?? [];
  }

  /** Faixa de aviso dos menus (desligada enquanto o painel não publicar uma). */
  siteBanner(): SiteBanner {
    return this.liveOps.banner ?? DEFAULT_SITE_BANNER;
  }

  /** Formulário de feedback (fechado enquanto o painel não publicar um). */
  feedbackForm(): FeedbackForm {
    return this.liveOps.feedbackForm ?? DEFAULT_FEEDBACK_FORM;
  }

  /** Molduras/emblemas/decalques publicados no painel e à venda (vazio sem LiveOps). */
  publishedCosmetics(): PublishedCosmeticDef[] {
    return (this.liveOps.cosmetics ?? []).filter((c) => c.active !== false && isCosmeticSellable(c.kind));
  }

  /**
   * Todos os cosméticos válidos (ativos e inativos), para o jogo continuar
   * desenhando itens que o piloto já comprou mesmo após saírem da loja.
   */
  allPublishedCosmetics(): PublishedCosmeticDef[] {
    return (this.liveOps.cosmetics ?? []).filter((c) => isCosmeticSellable(c.kind));
  }

  /** Cosméticos à venda: catálogo do código + skins e molduras publicadas. */
  itemCatalog(): (ItemCatalogEntry & { aircraft?: number; thumb?: string; texture?: string; createdAt?: string })[] {
    return [...ITEM_CATALOG, ...this.publishedSkins().map(skinShopItem), ...this.publishedCosmetics().map(cosmeticShopItem)];
  }

  /** Cosméticos da loja, sempre em Dashi Coin. */
  /** Catálogo de cosméticos; com jogador, marca o que ele já possui. */
  listShop(playerId?: string) {
    const inv = playerId ? (this.store.inventory.get(playerId) ?? []) : [];
    const ov = overrideMap(this.liveOps.shopItems);
    return this.itemCatalog().flatMap((item) => {
      const o = ov.get(item.id);
      const owned = inv.some((i) => i.itemId === item.id);
      // Fora da loja (painel): some da vitrine, mas quem já tem continua vendo.
      if (o?.active === false && !owned) return [];
      return [
        {
          ...item,
          name: o?.name ?? item.name,
          rarity: o?.rarity ?? item.rarity,
          costDashiCoins: this.itemPrice(item.id, item.costDashiCoins),
          owned,
        },
      ];
    });
  }

  /** Preço em DC de um cosmético: painel (Itens da loja) > flags > código. */
  private itemPrice(itemId: string, fallback: number): number {
    return overrideMap(this.liveOps.shopItems).get(itemId)?.costDashiCoins ?? this.flags.prices[itemId] ?? fallback;
  }

  /** Item tirado da loja no painel. */
  private itemHidden(itemId: string): boolean {
    return overrideMap(this.liveOps.shopItems).get(itemId)?.active === false;
  }

  /** Pacote de DC gravado no banco. Sem a linha, ou com ela incompleta, não vende. */
  private dcPack(packId: string) {
    const o = overrideMap(this.liveOps.shopItems).get(packId);
    if (o?.product !== "pack" || o.name == null || o.dashiCoins == null || o.priceBrl == null) return undefined;
    return {
      id: packId,
      name: o.name,
      dashiCoins: o.dashiCoins,
      priceBrl: o.priceBrl,
      ...(o.oneTime ? { oneTime: true as const } : {}),
      hidden: o.active === false,
    };
  }

  /** Passe premium gravado no banco (undefined se a linha não existe). */
  private passOffer(offerId: string) {
    const o = overrideMap(this.liveOps.shopItems).get(offerId);
    if (o?.product !== "pass" || o.name == null || o.priceBrl == null || o.costDashiCoins == null) return undefined;
    return {
      id: offerId,
      name: o.name,
      priceBrl: o.priceBrl,
      priceDc: o.costDashiCoins,
      hidden: o.active === false,
    };
  }

  purchaseItem(playerId: string, itemId: string) {
    if (!this.flags.shopEnabled) throw new EconomyError("shop_disabled", 403);
    const item = this.itemCatalog().find((i) => i.id === itemId);
    if (!item) throw new EconomyError("unknown_item", 404);
    if (item.combatEffect !== false) {
      throw new EconomyError("combat_item_forbidden", 400);
    }
    if (this.itemHidden(itemId)) throw new EconomyError("item_unavailable", 410);
    const inv = this.store.inventory.get(playerId) ?? [];
    if (inv.some((i) => i.itemId === itemId)) {
      throw new EconomyError("already_owned", 409);
    }
    const cost = this.itemPrice(itemId, item.costDashiCoins);
    const refId = `buy_item_${itemId}_${playerId}`;
    try {
      this.store.appendTx(playerId, 0, "shop_purchase", refId, -cost);
    } catch {
      throw new EconomyError("insufficient_dc", 402);
    }
    inv.push({
      playerId,
      itemId,
      equipped: false,
      acquiredAt: new Date().toISOString(),
    });
    this.store.inventory.set(playerId, inv);
    this.store.telemetry.purchases += 1;
    return { ok: true, cost, wallet: this.store.getWallet(playerId)!, inventory: inv };
  }

  /** Pacotes de skins e cosméticos à venda na loja (sempre em Dashi Coin). */
  listBundles(playerId?: string) {
    const inv = playerId ? (this.store.inventory.get(playerId) ?? []) : [];
    const catalog = new Map(this.itemCatalog().map((i) => [i.id, i]));
    const ov = overrideMap(this.liveOps.shopItems);
    return (this.liveOps.bundles ?? []).flatMap((b) => {
      if (!b.active) return [];
      const pieces = b.items.map((id) => catalog.get(id));
      if (pieces.some((p) => !p)) return [];
      const items = pieces.map((p) => {
        const item = p!;
        const o = ov.get(item.id);
        return {
          id: item.id,
          name: o?.name ?? item.name,
          kind: item.kind,
          rarity: o?.rarity ?? item.rarity,
          costDashiCoins: this.itemPrice(item.id, item.costDashiCoins),
          ...(item.thumb ? { thumb: item.thumb } : {}),
          ...(item.aircraft !== undefined ? { aircraft: item.aircraft } : {}),
          owned: inv.some((i) => i.itemId === item.id),
        };
      });
      const totalDc = items.reduce((s, i) => s + i.costDashiCoins, 0);
      return [
        {
          id: b.id,
          name: b.name,
          rarity: b.rarity,
          costDashiCoins: b.costDashiCoins,
          totalDc,
          owned: items.every((i) => i.owned),
          items,
          ...(b.coverUrl ? { coverUrl: b.coverUrl } : {}),
          ...(b.createdAt ? { createdAt: b.createdAt } : {}),
        },
      ];
    });
  }

  /** Compra um pacote com Dashi Coins: debita uma vez e entrega as peças que faltam. */
  purchaseBundle(playerId: string, bundleId: string) {
    if (!this.flags.shopEnabled) throw new EconomyError("shop_disabled", 403);
    const bundle = (this.liveOps.bundles ?? []).find((b) => b.id === bundleId);
    if (!bundle) throw new EconomyError("unknown_bundle", 404);
    if (!bundle.active) throw new EconomyError("item_unavailable", 410);
    const catalog = new Map(this.itemCatalog().map((i) => [i.id, i]));
    if (bundle.items.some((id) => !catalog.has(id))) {
      throw new EconomyError("item_unavailable", 410);
    }
    const inv = this.store.inventory.get(playerId) ?? [];
    const missing = bundle.items.filter((id) => !inv.some((i) => i.itemId === id));
    if (missing.length === 0) throw new EconomyError("already_owned", 409);
    const refId = `buy_bundle_${bundle.id}_${playerId}`;
    if (this.store.grantIds.has(refId)) throw new EconomyError("already_owned", 409);
    try {
      this.store.appendTx(playerId, 0, "bundle_purchase", refId, -bundle.costDashiCoins);
    } catch {
      throw new EconomyError("insufficient_dc", 402);
    }
    this.store.grantIds.add(refId);
    const nowIso = new Date().toISOString();
    for (const itemId of missing) {
      inv.push({ playerId, itemId, equipped: false, acquiredAt: nowIso });
    }
    this.store.inventory.set(playerId, inv);
    this.store.telemetry.purchases += 1;
    return {
      ok: true as const,
      bundleId: bundle.id,
      cost: bundle.costDashiCoins,
      granted: missing,
      wallet: this.store.getWallet(playerId)!,
      inventory: inv,
    };
  }

  // ── Vitrine do dia (loja rotativa) ───────────────────────────────

  /** Ofertas da vitrine agora (mesmas para todos). */
  shopRotation(): RotationOffer[] {
    const now = this.now();
    const extraItems = [
      ...this.publishedSkins().map((s) => ({
        id: s.id,
        name: s.name,
        kind: "skin" as const,
        rarity: s.rarity,
        currency: "dc" as const,
        basePrice: s.costDashiCoins,
      })),
      ...this.publishedCosmetics().map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind === "frame" ? ("frame" as const) : c.kind === "decal" ? ("decal" as const) : ("emblem" as const),
        rarity: c.rarity,
        currency: "dc" as const,
        basePrice: c.costDashiCoins,
      })),
    ];
    return buildRotation({
      dayKey: periodKeyFor("daily", now),
      now,
      dayEndsAt: nextResetIso("daily", now),
      scheduled: this.liveOps.shopOffers,
      prices: this.flags.prices,
      ...(this.liveOps.shopItems ? { overrides: this.liveOps.shopItems } : {}),
      extraItems,
    });
  }

  /** Vitrine com o que o jogador já tem marcado (sem conta: nada marcado). */
  listShopRotation(playerId?: string) {
    const inv = playerId ? (this.store.inventory.get(playerId) ?? []) : [];
    const offers = this.shopRotation().map((o) => ({
      ...o,
      owned: inv.some((i) => i.itemId === o.itemId),
    }));
    const now = this.now();
    return {
      offers,
      /** Próxima troca da vitrine (a oferta agendada pode durar mais). */
      refreshesAt: nextResetIso("daily", now),
    };
  }

  /** Compra pela vitrine: o preço é o da oferta em vigor, recalculado aqui. */
  purchaseRotationOffer(playerId: string, offerId: string) {
    if (!this.flags.shopEnabled) throw new EconomyError("shop_disabled", 403);
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    const offer = this.shopRotation().find((o) => o.offerId === offerId);
    if (!offer) throw new EconomyError("offer_expired", 410);
    const inv = this.store.inventory.get(playerId) ?? [];
    if (inv.some((i) => i.itemId === offer.itemId)) {
      throw new EconomyError("already_owned", 409);
    }
    const refId = `buy_rot_${offer.itemId}_${playerId}`;
    try {
      if (offer.currency === "cr") {
        this.store.appendTx(playerId, -offer.price, "shop_rotation", refId);
      } else {
        this.store.appendTx(playerId, 0, "shop_rotation", refId, -offer.price);
      }
    } catch {
      throw new EconomyError(offer.currency === "cr" ? "insufficient_credits" : "insufficient_dc", 402);
    }
    inv.push({
      playerId,
      itemId: offer.itemId,
      equipped: false,
      acquiredAt: this.now().toISOString(),
    });
    this.store.inventory.set(playerId, inv);
    this.store.telemetry.purchases += 1;
    return {
      ok: true as const,
      offerId,
      itemId: offer.itemId,
      currency: offer.currency,
      price: offer.price,
      wallet: this.store.getWallet(playerId)!,
      ...this.listShopRotation(playerId),
    };
  }

  equipItem(playerId: string, itemId: string) {
    const inv = this.store.inventory.get(playerId) ?? [];
    const row = inv.find((i) => i.itemId === itemId);
    if (!row) throw new EconomyError("not_owned", 404);
    const all = this.itemCatalog();
    const cat = all.find((i) => i.id === itemId);
    for (const i of inv) {
      if (!cat) {
        i.equipped = false;
        continue;
      }
      const c = all.find((x) => x.id === i.itemId);
      // Skin de textura é por aeronave: só troca a equipada da mesma aeronave.
      if (c && c.kind === cat.kind && c.aircraft === cat.aircraft) i.equipped = false;
    }
    row.equipped = true;
    return inv;
  }

  /** Tira o cosmético equipado de um tipo sem aeronave (ex.: moldura). */
  unequipKind(playerId: string, kind: unknown) {
    if (!isCosmeticKind(kind)) throw new EconomyError("invalid_kind", 400);
    const inv = this.store.inventory.get(playerId) ?? [];
    const all = this.itemCatalog();
    for (const i of inv) {
      const c = all.find((x) => x.id === i.itemId);
      if (c && c.kind === kind && c.aircraft == null) i.equipped = false;
    }
    return inv;
  }

  /** Decalques equipados pelo piloto por aeronave e ponto. */
  getDecalLoadout(playerId: string): DecalLoadout {
    const raw = this.store.decals.get(playerId) ?? {};
    const out: DecalLoadout = {};
    for (const [ac, slots] of Object.entries(raw)) {
      if (!slots) continue;
      const clean = { ...slots };
      if (Object.keys(clean).length) out[ac as AircraftId] = clean;
    }
    return out;
  }

  /**
   * Equipa ou remove (itemId = null) um decalque em (aircraftId, slot).
   * Valida aeronave, ponto suportado pela aeronave, posse e compatibilidade do ponto.
   */
  setDecal(playerId: string, aircraftId: unknown, slot: unknown, itemId: string | null): DecalLoadout {
    if (!isAircraftId(aircraftId)) throw new EconomyError("invalid_aircraft", 400);
    if (!isDecalSlotId(slot)) throw new EconomyError("invalid_slot", 400);
    const acEnum = AIRCRAFT_ENUM_BY_ID[aircraftId];
    if (!aircraftSupportsDecalSlot(acEnum, slot)) {
      throw new EconomyError("slot_unsupported", 400);
    }

    const loadout: DecalLoadout = this.store.decals.get(playerId) ?? {};
    this.store.decals.set(playerId, loadout);

    if (itemId == null || itemId === "") {
      const bySlot = loadout[aircraftId];
      if (bySlot) {
        delete bySlot[slot];
        if (!Object.keys(bySlot).length) delete loadout[aircraftId];
      }
      return this.getDecalLoadout(playerId);
    }

    const inv = this.store.inventory.get(playerId) ?? [];
    if (!inv.some((i) => i.itemId === itemId)) {
      throw new EconomyError("not_owned", 404);
    }
    const def = this.allPublishedCosmetics().find((c) => c.id === itemId);
    if (!def || def.kind !== "decal" || def.slot !== slot) {
      throw new EconomyError("wrong_slot", 400);
    }

    const bySlot: Partial<Record<DecalSlotId, string>> = loadout[aircraftId] ?? {};
    bySlot[slot] = itemId;
    loadout[aircraftId] = bySlot;
    return this.getDecalLoadout(playerId);
  }

  telemetrySummary() {
    const t = this.store.telemetry;
    return {
      ...t,
      avgWallet:
        t.walletSamples > 0 ? Math.round(t.walletSum / t.walletSamples) : 0,
    };
  }

  patchFlags(partial: Partial<EconomyFlags>) {
    this.flags = {
      ...this.flags,
      ...partial,
      prices: { ...this.flags.prices, ...partial.prices },
    };
    return this.flags;
  }

  getAccount(playerId: string): PlayerAccount | undefined {
    return this.store.accounts.get(playerId);
  }

  /** Mastery never alters combat — exposed for tests / UI. */
  masteryAffectsCombat(): false {
    return false;
  }

  listDcPacks(playerId?: string) {
    const season = playerId ? this.store.getSeason(playerId) : null;
    const listed = (packId: string) => {
      const p = this.dcPack(packId);
      if (!p || p.hidden) return [];
      const { hidden: _h, ...pack } = p;
      return [
        {
          ...pack,
          owned: pack.oneTime ? Boolean(season?.starterPackOwned) : false,
          available: !(pack.oneTime && season?.starterPackOwned),
        },
      ];
    };
    return (this.liveOps.shopItems ?? [])
      .filter((o) => o.product === "pack")
      .slice()
      .sort((a, b) => (a.priceBrl ?? 0) - (b.priceBrl ?? 0) || (a.dashiCoins ?? 0) - (b.dashiCoins ?? 0) || a.id.localeCompare(b.id))
      .flatMap((o) => listed(o.id));
  }

  listPremiumShop() {
    const ov = overrideMap(this.liveOps.shopItems);
    return PREMIUM_CATALOG.filter((i) => ov.get(i.id)?.active !== false).map((item) => {
      const o = ov.get(item.id);
      return { ...item, name: o?.name ?? item.name, rarity: o?.rarity ?? item.rarity, costDashiCoins: o?.costDashiCoins ?? item.costDashiCoins };
    });
  }

  listPassOffers() {
    return (this.liveOps.shopItems ?? [])
      .filter((o) => o.product === "pass")
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .flatMap((raw) => {
        const offer = this.passOffer(raw.id);
        if (!offer || offer.hidden) return [];
        const { hidden: _h, ...rest } = offer;
        return [rest];
      });
  }

  /** Preço em reais de um pacote ou do passe, antes de abrir o checkout. */
  quoteBrlCheckout(playerId: string, kind: "dc_pack" | "pass", productId: string) {
    if (!this.flags.shopEnabled) throw new EconomyError("shop_disabled", 403);
    if (kind === "dc_pack") {
      const pack = this.dcPack(productId);
      if (!pack) throw new EconomyError("unknown_pack", 404);
      if (pack.hidden) throw new EconomyError("item_unavailable", 410);
      const season = this.ensureSeason(playerId);
      if (pack.oneTime && season.starterPackOwned) throw new EconomyError("starter_owned", 409);
      return {
        kind,
        productId,
        description: `${pack.dashiCoins.toLocaleString("pt-BR")} Dashi Coins`,
        priceBrl: pack.priceBrl,
        dashiCoins: pack.dashiCoins,
      };
    }
    const offer = this.passOffer(productId);
    if (!offer) throw new EconomyError("unknown_offer", 404);
    if (offer.hidden) throw new EconomyError("item_unavailable", 410);
    const season = this.ensureSeason(playerId);
    if (season.hasPremium) throw new EconomyError("already_premium", 409);
    return {
      kind,
      productId,
      description: offer.name,
      priceBrl: offer.priceBrl,
      dashiCoins: 0,
    };
  }

  /** Stub checkout — no real payment provider. */
  stubCheckoutDc(playerId: string, packId: string) {
    const pack = this.dcPack(packId);
    if (!pack) throw new EconomyError("unknown_pack", 404);
    if (pack.hidden) throw new EconomyError("item_unavailable", 410);
    const season = this.ensureSeason(playerId);
    if (pack.oneTime && season.starterPackOwned) {
      throw new EconomyError("starter_owned", 409);
    }
    const refId = `stub_dc_${packId}_${playerId}_${Date.now()}`;
    this.store.appendTx(playerId, 0, "stub_dc_purchase", refId, pack.dashiCoins);
    if (pack.oneTime) {
      season.starterPackOwned = true;
      this.store.telemetry.starterPackClaims += 1;
    }
    this.store.telemetry.stubCheckouts += 1;
    return {
      ok: true as const,
      stub: true as const,
      packId,
      creditedDc: pack.dashiCoins,
      priceBrl: pack.priceBrl,
      wallet: this.store.getWallet(playerId)!,
    };
  }

  purchasePremiumItem(playerId: string, itemId: string) {
    const item = PREMIUM_CATALOG.find((i) => i.id === itemId);
    if (!item) throw new EconomyError("unknown_item", 404);
    if (item.combatEffect !== false) {
      throw new EconomyError("combat_item_forbidden", 400);
    }
    if (this.itemHidden(itemId)) throw new EconomyError("item_unavailable", 410);
    const premiumCost = overrideMap(this.liveOps.shopItems).get(itemId)?.costDashiCoins ?? item.costDashiCoins;
    const inv = this.store.inventory.get(playerId) ?? [];
    if (inv.some((i) => i.itemId === itemId)) {
      throw new EconomyError("already_owned", 409);
    }
    const refId = `buy_dc_${itemId}_${playerId}`;
    try {
      this.store.appendTx(playerId, 0, "premium_purchase", refId, -premiumCost);
    } catch {
      throw new EconomyError("insufficient_dc", 402);
    }
    inv.push({
      playerId,
      itemId,
      equipped: false,
      acquiredAt: new Date().toISOString(),
    });
    this.store.inventory.set(playerId, inv);
    this.store.telemetry.purchases += 1;
    return {
      ok: true as const,
      costDc: premiumCost,
      wallet: this.store.getWallet(playerId)!,
      inventory: inv,
    };
  }

  getSeasonSnapshot(playerId: string) {
    const season = this.ensureSeason(playerId);
    const def = this.seasonDef(season.seasonId);
    const rewards = this.seasonRewards(def);
    return {
      ...season,
      seasonName: def.name,
      startsAt: def.startsAt,
      endsAt: def.endsAt,
      maxLevel: def.levels,
      xpPerLevel: def.xpPerLevel,
      rewards: rewards.map((r) => ({
        ...r,
        claimable:
          season.level >= r.level &&
          (r.track === "free"
            ? !season.claimedFree.includes(r.level)
            : season.hasPremium && !season.claimedPremium.includes(r.level)),
        claimed:
          r.track === "free"
            ? season.claimedFree.includes(r.level)
            : season.claimedPremium.includes(r.level),
      })),
      offers: this.listPassOffers(),
    };
  }

  stubBuyPass(playerId: string, offerId: string) {
    const offer = this.passOffer(offerId);
    if (!offer) throw new EconomyError("unknown_offer", 404);
    if (offer.hidden) throw new EconomyError("item_unavailable", 410);
    const season = this.ensureSeason(playerId);
    if (season.hasPremium) throw new EconomyError("already_premium", 409);
    season.hasPremium = true;
    this.store.telemetry.passPurchases += 1;
    this.store.telemetry.stubCheckouts += 1;
    return {
      ok: true as const,
      stub: true as const,
      offerId,
      priceBrl: offer.priceBrl,
      season: this.getSeasonSnapshot(playerId),
    };
  }

  private paidRef(orderNsu: string, refund = false) {
    return refund ? `ipay_refund_${orderNsu}` : `ipay_${orderNsu}`;
  }

  private refApplied(playerId: string, refId: string) {
    return (
      this.store.grantIds.has(refId) ||
      this.store.txs.some((t) => t.playerId === playerId && t.refId === refId)
    );
  }

  /**
   * Entrega um pagamento já confirmado. Idempotente pelo orderNsu.
   * Credita o valor gravado no pedido, não o preço atual do catálogo.
   */
  fulfillPaidCheckout(
    playerId: string,
    order: { orderNsu: string; kind: "dc_pack" | "pass"; productId: string; dashiCoins: number },
  ) {
    const refId = this.paidRef(order.orderNsu);
    const wallet = () => this.store.getWallet(playerId)!;
    const season = () => this.getSeasonSnapshot(playerId);
    if (this.refApplied(playerId, refId)) {
      return {
        ok: true as const,
        already: true as const,
        delivered: true as const,
        creditedDc: order.kind === "dc_pack" ? order.dashiCoins : 0,
        wallet: wallet(),
        season: season(),
      };
    }
    if (order.kind === "dc_pack") {
      const pack = this.dcPack(order.productId);
      const progress = this.ensureSeason(playerId);
      if (pack?.oneTime && progress.starterPackOwned) {
        this.store.grantIds.add(refId);
        return {
          ok: true as const,
          already: false as const,
          delivered: false as const,
          creditedDc: 0,
          wallet: wallet(),
          season: season(),
        };
      }
      const coins = Math.max(0, Math.floor(order.dashiCoins));
      this.store.appendTx(playerId, 0, "dc_purchase", refId, coins);
      this.store.grantIds.add(refId);
      if (pack?.oneTime) {
        progress.starterPackOwned = true;
        this.store.telemetry.starterPackClaims += 1;
      }
      return {
        ok: true as const,
        already: false as const,
        delivered: coins > 0,
        creditedDc: coins,
        wallet: wallet(),
        season: season(),
      };
    }
    const progress = this.ensureSeason(playerId);
    if (progress.hasPremium) {
      this.store.grantIds.add(refId);
      return {
        ok: true as const,
        already: false as const,
        delivered: false as const,
        creditedDc: 0,
        wallet: wallet(),
        season: season(),
      };
    }
    progress.hasPremium = true;
    this.store.grantIds.add(refId);
    this.store.telemetry.passPurchases += 1;
    return {
      ok: true as const,
      already: false as const,
      delivered: true as const,
      creditedDc: 0,
      wallet: wallet(),
      season: season(),
    };
  }

  /**
   * Desfaz a entrega quando a InfinitePay não considera mais o pagamento pago.
   * Moedas só saem se o saldo ainda cobre o pacote inteiro.
   */
  reversePaidCheckout(
    playerId: string,
    order: { orderNsu: string; kind: "dc_pack" | "pass"; dashiCoins: number },
  ) {
    const refId = this.paidRef(order.orderNsu, true);
    const wallet = () => this.store.getWallet(playerId)!;
    if (this.refApplied(playerId, refId)) {
      return { ok: true as const, already: true as const, reversed: true as const, wallet: wallet() };
    }
    if (order.kind === "dc_pack") {
      const coins = Math.max(0, Math.floor(order.dashiCoins));
      try {
        this.store.appendTx(playerId, 0, "dc_refund", refId, -coins);
      } catch {
        return { ok: true as const, already: false as const, reversed: false as const, wallet: wallet() };
      }
      this.store.grantIds.add(refId);
      return { ok: true as const, already: false as const, reversed: true as const, wallet: wallet() };
    }
    const progress = this.ensureSeason(playerId);
    if (progress.hasPremium && progress.claimedPremium.length === 0) {
      progress.hasPremium = false;
      this.store.grantIds.add(refId);
      return { ok: true as const, already: false as const, reversed: true as const, wallet: wallet() };
    }
    return { ok: true as const, already: false as const, reversed: false as const, wallet: wallet() };
  }

  /** Passe premium pago com Dashi Coins (mesmo passe, sem nível de brinde). */
  buyPassWithDc(playerId: string, offerId: string) {
    const offer = this.passOffer(offerId);
    if (!offer) throw new EconomyError("unknown_offer", 404);
    if (offer.hidden) throw new EconomyError("item_unavailable", 410);
    const season = this.ensureSeason(playerId);
    if (season.hasPremium) throw new EconomyError("already_premium", 409);
    const wallet = this.store.getWallet(playerId);
    if (!wallet) throw new EconomyError("not_found", 404);
    if (wallet.dashiCoins < offer.priceDc) throw new EconomyError("insufficient_dc", 402);
    const refId = `pass_dc_${season.seasonId}_${playerId}`;
    if (this.store.grantIds.has(refId)) throw new EconomyError("already_premium", 409);
    this.store.appendTx(playerId, 0, "pass_dc", refId, -offer.priceDc);
    this.store.grantIds.add(refId);
    season.hasPremium = true;
    this.store.telemetry.passPurchases += 1;
    return {
      ok: true as const,
      offerId,
      priceDc: offer.priceDc,
      wallet: this.store.getWallet(playerId)!,
      season: this.getSeasonSnapshot(playerId),
    };
  }

  claimPassReward(playerId: string, level: number, track: "free" | "premium") {
    const season = this.ensureSeason(playerId);
    const def = this.seasonDef(season.seasonId);
    if (level < 1 || level > def.levels) {
      throw new EconomyError("invalid_level", 400);
    }
    if (season.level < level) throw new EconomyError("level_locked", 400);
    if (track === "premium" && !season.hasPremium) {
      throw new EconomyError("premium_required", 403);
    }
    const claimed =
      track === "free" ? season.claimedFree : season.claimedPremium;
    if (claimed.includes(level)) throw new EconomyError("already_claimed", 409);

    const reward = this.seasonRewards(def).find(
      (r) => r.level === level && r.track === track,
    );
    if (!reward) throw new EconomyError("unknown_reward", 404);

    const refId = `bp_${season.seasonId}_${track}_${level}_${playerId}`;
    if (this.store.grantIds.has(refId)) {
      throw new EconomyError("already_claimed", 409);
    }

    if (reward.kind === "credits" && reward.amount) {
      this.store.appendTx(playerId, reward.amount, "battle_pass", refId);
    } else if (reward.kind === "dc" && reward.amount) {
      this.store.appendTx(playerId, 0, "battle_pass_dc", refId, reward.amount);
    } else if (reward.kind === "cosmetic" && reward.itemId) {
      // Trilha gerada usa ids que não existem no catálogo. O resgate marca o
      // nível, mas não cria item morto no inventário.
      if (this.cosmeticIsReal(reward.itemId)) {
        const inv = this.store.inventory.get(playerId) ?? [];
        if (!inv.some((i) => i.itemId === reward.itemId)) {
          inv.push({
            playerId,
            itemId: reward.itemId,
            equipped: false,
            acquiredAt: new Date().toISOString(),
          });
          this.store.inventory.set(playerId, inv);
        }
      }
      this.store.grantIds.add(refId);
    }
    if (reward.kind !== "cosmetic") this.store.grantIds.add(refId);
    claimed.push(level);

    return {
      ok: true as const,
      reward,
      wallet: this.store.getWallet(playerId)!,
      season: this.getSeasonSnapshot(playerId),
    };
  }

  // ── Eventos ──────────────────────────────────────────────────────

  /** Eventos ao vivo agora. */
  liveEvents(): EventDef[] {
    const now = this.now();
    return this.liveOps.events.filter((e) => eventIsLive(e, now));
  }

  /** Eventos ao vivo (com progresso) e os que começam nos próximos 7 dias. */
  listEvents(playerId: string) {
    const rows = this.ensureOperationRows(playerId);
    const st = this.mailStateOf(playerId);
    const now = this.now();
    const soon = now.getTime() + 7 * 86_400_000;
    const view = (e: EventDef) => {
      const key = eventPeriodKey(e.id);
      const live = eventIsLive(e, now);
      const missions = e.missions.map((m) => {
        const row = rows.find((r) => r.defId === m.id && r.periodKey === key);
        const progress = live ? (row?.progress ?? 0) : 0;
        const claimed = row?.claimed ?? false;
        const complete = progress >= m.target;
        return { ...m, rewardCredits: 0, progress, complete, claimed, claimable: live && complete && !claimed };
      });
      const finalMailId = eventFinalMailId(e.id, playerId);
      return {
        id: e.id,
        name: e.name,
        description: e.description,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        live,
        multipliers: e.multipliers,
        ...(e.modes ? { modes: e.modes } : {}),
        missions,
        finalRewards: e.finalRewards.map((r) => ({ ...r, label: mailRewardLabel(r) })),
        /** Prêmio final já foi para a caixa de correio. */
        finalSent: this.hasPersonalMail(playerId, finalMailId) || st.claimed.includes(finalMailId),
      };
    };
    const upcoming = this.liveOps.events.filter(
      (e) => !eventIsLive(e, now) && Date.parse(e.startsAt) > now.getTime() && Date.parse(e.startsAt) <= soon,
    );
    return {
      live: this.liveEvents().map(view),
      upcoming: upcoming.map(view),
    };
  }

  claimEventMission(playerId: string, eventId: string, missionId: string) {
    const event = this.liveEvents().find((e) => e.id === eventId);
    if (!event) throw new EconomyError("event_not_live", 404);
    const mission = event.missions.find((m) => m.id === missionId);
    if (!mission) throw new EconomyError("unknown_mission", 404);
    const key = eventPeriodKey(eventId);
    const rows = this.ensureOperationRows(playerId);
    const row = rows.find((r) => r.defId === missionId && r.periodKey === key);
    if (!row || row.progress < mission.target) throw new EconomyError("not_claimable", 400);
    const refId = `evt_${eventId}_${missionId}_${playerId}`;
    if (row.claimed || this.store.grantIds.has(refId)) {
      throw new EconomyError("already_claimed", 409);
    }
    // Evento paga XP e visual, nunca crédito (economia ideal: sem moeda de evento).
    if (mission.rewardXp) this.grantXp(playerId, mission.rewardXp);
    this.store.grantIds.add(refId);
    row.claimed = true;

    // Todas resgatadas → prêmio final pela caixa de correio (id fixo: não duplica).
    let finalMail: string | null = null;
    const allClaimed = event.missions.every(
      (m) => rows.find((r) => r.defId === m.id && r.periodKey === key)?.claimed,
    );
    if (allClaimed && event.finalRewards.length) {
      const mail = this.sendMail(playerId, {
        id: eventFinalMailId(eventId, playerId),
        kind: "event",
        title: event.finalTitle ?? `Prêmio do evento: ${event.name}`,
        body: `Você completou todas as missões de ${event.name}. Obrigado por voar com a gente!`,
        rewards: event.finalRewards,
        // Fica 30 dias na caixa depois do fim do evento.
        expiresAt: new Date(Date.parse(event.endsAt) + 30 * 86_400_000).toISOString(),
      });
      finalMail = mail.id;
    }
    return {
      ok: true as const,
      credited: 0,
      xp: mission.rewardXp,
      finalMail,
      wallet: this.store.getWallet(playerId)!,
      events: this.listEvents(playerId),
    };
  }

  private hasPersonalMail(playerId: string, mailId: string): boolean {
    return (this.store.personalMail.get(playerId) ?? []).some((m) => m.id === mailId);
  }

  // ── Retorno diário: login, primeira vitória, troca de missão ─────

  private dailyStateOf(playerId: string): PlayerDailyState {
    let st = this.store.daily.get(playerId);
    if (!st) {
      st = emptyDailyState();
      this.store.daily.set(playerId, st);
    }
    return st;
  }

  private today(): string {
    return periodKeyFor("daily", this.now());
  }

  /** Calendário de login e bônus da 1ª vitória em vigor (painel ou padrão). */
  dailyConfig() {
    return this.liveOps.daily ?? DEFAULT_DAILY_CONFIG;
  }

  /** Trocas de semanal que ainda restam hoje (o limite é por dia UTC). */
  private swapsLeft(playerId: string, dayKey: string): number {
    const used = this.store.daily.get(playerId)?.swaps.filter((w) => w.day === dayKey).length ?? 0;
    return Math.max(0, FREE_REROLLS_PER_DAY - used);
  }

  /** O que o menu precisa: casa do login, se dá para resgatar, 1ª vitória e trocas. */
  getDaily(playerId: string) {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    const st = this.store.daily.get(playerId) ?? emptyDailyState();
    const today = this.today();
    const claimedToday = st.loginDay === today;
    const { calendar, firstWin } = this.dailyConfig();
    // Casa de hoje: a já resgatada hoje ou a próxima do ciclo.
    const index = Math.max(0, claimedToday ? st.loginCount - 1 : st.loginCount) % calendar.length;
    return {
      login: {
        /** 0..6: casa de hoje no ciclo. */
        day: index,
        claimable: !claimedToday,
        claimedToday,
        calendar: calendar.map((rewards) => rewards.map((r) => ({ ...r, label: mailRewardLabel(r) }))),
      },
      firstWin: { available: st.firstWinDay !== today, ...firstWin },
      swapsLeft: this.swapsLeft(playerId, today),
      resetsAt: nextResetIso("daily", this.now()),
    };
  }

  /** Resgata o prêmio de login de hoje (uma vez por dia UTC). */
  claimDailyLogin(playerId: string) {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    const st = this.dailyStateOf(playerId);
    const today = this.today();
    const refId = `login_${today}_${playerId}`;
    if (st.loginDay === today || this.store.grantIds.has(refId)) {
      throw new EconomyError("already_claimed", 409);
    }
    const { calendar } = this.dailyConfig();
    const index = st.loginCount % calendar.length;
    const granted = this.grantMailRewards(playerId, [...calendar[index]!], refId, "daily_login");
    this.store.grantIds.add(refId);
    st.loginDay = today;
    st.loginCount += 1;
    return {
      ok: true as const,
      day: index,
      granted,
      wallet: this.store.getWallet(playerId)!,
      daily: this.getDaily(playerId),
    };
  }

  /** Paga o bônus da primeira vitória se ainda não saiu hoje. */
  private payFirstWin(playerId: string): { credits: number; xp: number } | null {
    const st = this.dailyStateOf(playerId);
    const today = this.today();
    const refId = `fw_${today}_${playerId}`;
    if (st.firstWinDay === today || this.store.grantIds.has(refId)) return null;
    const bonus = this.dailyConfig().firstWin;
    if (bonus.credits) this.store.appendTx(playerId, bonus.credits, "first_win", refId);
    if (bonus.xp) this.grantXp(playerId, bonus.xp);
    this.store.grantIds.add(refId);
    st.firstWinDay = today;
    return { credits: bonus.credits, xp: bonus.xp };
  }

  /**
   * Troca uma missão semanal em andamento por outra do pool (grátis, uma por
   * dia). A nova começa do zero; o selo da semana passa a exigi-la.
   */
  swapOperation(playerId: string, defId: string) {
    const op = this.listOperations(playerId).find((o) => o.id === defId);
    if (!op) throw new EconomyError("unknown_operation", 404);
    if (op.kind !== "weekly" || op.isBonus) throw new EconomyError("not_swappable", 400);
    if (op.claimed || op.complete) throw new EconomyError("not_swappable", 400);
    const { defs, dayKey, weekKey } = this.operationsFor(playerId);
    if (this.swapsLeft(playerId, dayKey) <= 0) throw new EconomyError("no_swaps_left", 409);
    const st = this.dailyStateOf(playerId);
    // Nem a atual, nem as outras da semana, nem as que já saíram nesta semana.
    const exclude = [
      ...defs.filter((d) => d.kind === "weekly").map((d) => d.id),
      ...st.swaps.filter((w) => w.periodKey === weekKey).flatMap((w) => [w.from, w.to]),
    ];
    const next = pickSwapOperation(
      this.liveOps,
      "weekly",
      exclude,
      `${playerId}:${weekKey}:${dayKey}:${defId}`,
      this.now(),
    );
    if (!next) throw new EconomyError("no_alternative", 409);
    // Trocas de semanas anteriores saem; as desta semana formam uma cadeia (A→B, B→C).
    st.swaps = st.swaps.filter((w) => w.periodKey === weekKey);
    st.swaps.push({ periodKey: weekKey, from: defId, to: next.id, day: dayKey });
    return {
      ok: true as const,
      from: defId,
      to: next.id,
      operations: this.listOperations(playerId),
      daily: this.getDaily(playerId),
    };
  }

  // ── Caixa de correio ─────────────────────────────────────────────

  private mailStateOf(playerId: string): PlayerMailState {
    let st = this.store.mailState.get(playerId);
    if (!st) {
      st = { read: [], claimed: [] };
      this.store.mailState.set(playerId, st);
    }
    return st;
  }

  /** Cartas visíveis agora, mais novas primeiro. */
  private visibleMail(playerId: string): MailDef[] {
    const account = this.store.accounts.get(playerId);
    if (!account) throw new EconomyError("not_found", 404);
    const now = this.now();
    const all = [...this.mailBroadcasts, ...(this.store.personalMail.get(playerId) ?? [])];
    const seen = new Set<string>();
    return all
      .filter((m) => {
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return mailVisibleTo(m, account, now);
      })
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  }

  listMail(playerId: string) {
    const st = this.mailStateOf(playerId);
    const mail = this.visibleMail(playerId).map((m) => {
      const claimed = st.claimed.includes(m.id);
      return {
        ...m,
        rewards: m.rewards.map((r) => ({ ...r, label: mailRewardLabel(r) })),
        read: claimed || st.read.includes(m.id),
        claimed,
        claimable: m.rewards.length > 0 && !claimed,
      };
    });
    return {
      mail,
      unread: mail.filter((m) => !m.read).length,
      claimable: mail.filter((m) => m.claimable).length,
    };
  }

  readMail(playerId: string, mailId: string) {
    if (!this.visibleMail(playerId).some((m) => m.id === mailId)) {
      throw new EconomyError("unknown_mail", 404);
    }
    const st = this.mailStateOf(playerId);
    if (!st.read.includes(mailId)) st.read.push(mailId);
    return this.listMail(playerId);
  }

  claimMail(playerId: string, mailId: string) {
    const mail = this.visibleMail(playerId).find((m) => m.id === mailId);
    if (!mail) throw new EconomyError("unknown_mail", 404);
    if (!mail.rewards.length) throw new EconomyError("not_claimable", 400);
    const st = this.mailStateOf(playerId);
    const refId = `mail_${mailId}_${playerId}`;
    if (st.claimed.includes(mailId) || this.store.grantIds.has(refId)) {
      throw new EconomyError("already_claimed", 409);
    }
    const granted = this.grantMailRewards(playerId, mail.rewards, refId);
    this.store.grantIds.add(refId);
    st.claimed.push(mailId);
    if (!st.read.includes(mailId)) st.read.push(mailId);
    return {
      ok: true as const,
      granted,
      wallet: this.store.getWallet(playerId)!,
      ...this.listMail(playerId),
    };
  }

  /** Resgata tudo o que estiver disponível (pula as já resgatadas). */
  claimAllMail(playerId: string) {
    const granted: { mailId: string; rewards: string[] }[] = [];
    for (const m of this.listMail(playerId).mail) {
      if (!m.claimable) continue;
      const res = this.claimMail(playerId, m.id);
      granted.push({ mailId: m.id, rewards: res.granted });
    }
    return {
      ok: true as const,
      granted,
      wallet: this.store.getWallet(playerId)!,
      ...this.listMail(playerId),
    };
  }

  /**
   * Envia uma carta só para um jogador (compensação pontual, recompensa de
   * evento). A API grava em afd_mail no afterWrite.
   */
  sendMail(
    playerId: string,
    input: {
      title: string;
      body?: string;
      kind?: MailKind;
      rewards?: MailReward[];
      expiresAt?: string | null;
      id?: string;
    },
  ): MailDef {
    if (!this.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
    const rewards = (input.rewards ?? []).map(sanitizeMailReward);
    if (rewards.some((r) => r === null)) throw new EconomyError("invalid_reward", 400);
    const title = input.title.trim().slice(0, 80);
    if (!title) throw new EconomyError("invalid_title", 400);
    const list = this.store.personalMail.get(playerId) ?? [];
    const id = input.id ?? `m_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    // Idempotente por id: reenviar a mesma recompensa de evento não duplica.
    const existing = list.find((m) => m.id === id);
    if (existing) return existing;
    const mail: MailDef = {
      id,
      playerId,
      kind: input.kind ?? "system",
      title,
      body: (input.body ?? "").slice(0, 1000),
      rewards: rewards as MailReward[],
      startsAt: this.now().toISOString(),
      expiresAt: input.expiresAt ?? null,
      includeNewPlayers: false,
    };
    list.push(mail);
    this.store.personalMail.set(playerId, list);
    this.store.pendingMailIds.add(id);
    return mail;
  }

  private grantMailRewards(
    playerId: string,
    rewards: MailReward[],
    refId: string,
    reason = "mail",
  ): string[] {
    let credits = 0;
    let dc = 0;
    const labels: string[] = [];
    for (const r of rewards) {
      labels.push(mailRewardLabel(r));
      const amount = r.amount ?? 0;
      if (r.kind === "credits") credits += amount;
      else if (r.kind === "dc") dc += amount;
      else if (r.kind === "xp") this.grantXp(playerId, amount);
      else if (r.kind === "season_xp") this.addSeasonXp(playerId, amount);
      else if (r.kind === "cosmetic" && r.itemId) {
        const inv = this.store.inventory.get(playerId) ?? [];
        if (!inv.some((i) => i.itemId === r.itemId)) {
          inv.push({
            playerId,
            itemId: r.itemId,
            equipped: false,
            acquiredAt: this.now().toISOString(),
          });
          this.store.inventory.set(playerId, inv);
        }
      }
    }
    // Uma transação por carta (a tabela tem unique (player_id, ref_id)).
    if (credits || dc) this.store.appendTx(playerId, credits, reason, refId, dc);
    return labels;
  }

  /** Local TvT lobby stub — no netcode. */
  createLobby(playerId: string, callsign: string) {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    return {
      code,
      hostId: playerId,
      hostCallsign: callsign,
      slots: [
        { seat: 1, playerId, callsign, ready: false },
        { seat: 2, playerId: null, callsign: null, ready: false },
      ],
      status: "open" as const,
      note: "stub — sem matchmaking / netcode",
    };
  }

  /**
   * Progresso do jogador na temporada em vigor. Quando a temporada vira, o
   * registro recomeça (XP, premium e resgates são por temporada); o que já foi
   * resgatado continua no inventário/carteira.
   */
  private ensureSeason(playerId: string) {
    const current = this.currentSeason();
    let season = this.store.getSeason(playerId);
    if (!season || season.seasonId !== current.id) {
      season = {
        playerId,
        seasonId: current.id,
        xp: 0,
        level: 0,
        hasPremium: false,
        claimedFree: [],
        claimedPremium: [],
        // Starter pack é compra única da conta, não da temporada.
        starterPackOwned: season?.starterPackOwned ?? false,
      };
      this.store.seasons.set(playerId, season);
    }
    // A curva pode mudar no painel (níveis, XP por nível): o nível sai sempre do XP.
    season.level = seasonLevelFromXp(season.xp, current.levels, current.xpPerLevel);
    return season;
  }

  /** Coloca um item no inventário (sem duplicar). */
  private addInventoryItem(playerId: string, itemId: string): void {
    const inv = this.store.inventory.get(playerId) ?? [];
    if (inv.some((i) => i.itemId === itemId)) return;
    inv.push({ playerId, itemId, equipped: false, acquiredAt: this.now().toISOString() });
    this.store.inventory.set(playerId, inv);
  }

  /**
   * Fim dos créditos (Fase 5): converte o saldo de créditos em XP de carreira
   * (1 crédito = 1 XP), dá o emblema e a medalha "Pioneiro" e avisa pelo
   * correio. Idempotente: com saldo 0 não faz nada. Devolve o XP convertido.
   */
  retireCredits(playerId: string): number {
    const wallet = this.store.getWallet(playerId);
    if (!wallet || wallet.credits <= 0) return 0;
    const credits = Math.floor(wallet.credits);
    const xp = credits * CREDITS_TO_XP_RATE;
    const n = this.store.txs.filter((t) => t.playerId === playerId && t.reason === "credits_to_xp").length;
    this.store.appendTx(playerId, -credits, "credits_to_xp", `cr2xp_${playerId}_${n + 1}`);
    this.store.addXp(playerId, xp); // só carreira: o passe não recebe XP convertido
    this.addInventoryItem(playerId, PIONEER_ITEM_ID);
    this.unlockMedal(playerId, PIONEER_MEDAL_ID);
    if (this.store.accounts.has(playerId)) {
      this.sendMail(playerId, {
        id: `m_cr2xp_${playerId}_${n + 1}`,
        kind: "system",
        title: "Seus créditos viraram XP",
        body:
          `A economia mudou: o jogo agora tem uma moeda só, a Dashi Coin, e as partidas pagam XP. ` +
          `Seus ${credits.toLocaleString("pt-BR")} créditos viraram ${xp.toLocaleString("pt-BR")} XP de carreira ` +
          `e você ganhou o emblema e a medalha Pioneiro. Obrigado por voar com a gente desde o começo!`,
      });
    }
    return xp;
  }

  /** XP único (economia ideal): soma na carreira e no passe da temporada. */
  private grantXp(playerId: string, amount: number): number {
    const gain = Math.max(0, Math.floor(amount));
    if (!gain) return 0;
    this.store.addXp(playerId, gain);
    this.addSeasonXp(playerId, gain);
    return gain;
  }

  /** Item que o jogo sabe vestir (loja, publicado, premium ou emblema de login). */
  private cosmeticIsReal(itemId: string): boolean {
    if (itemId === LOGIN_CYCLE_ITEM_ID) return true;
    if (PREMIUM_CATALOG.some((i) => i.id === itemId)) return true;
    return this.itemCatalog().some((i) => i.id === itemId);
  }

  private addSeasonXp(playerId: string, amount: number): number {
    const season = this.ensureSeason(playerId);
    const def = this.seasonDef(season.seasonId);
    const t = this.now().getTime();
    // Fora da janela o passe continua visível, mas não acumula.
    if (!(Date.parse(def.startsAt) <= t && t < Date.parse(def.endsAt))) return 0;
    const gain = Math.max(0, Math.floor(amount));
    if (!gain) return 0;
    season.xp += gain;
    season.level = seasonLevelFromXp(season.xp, def.levels, def.xpPerLevel);
    return gain;
  }

  private computeMasteryXp(input: GrantMatchInput): number {
    let xp = 100; // participate
    if (input.won) xp += 50;
    if (input.kills) xp += Math.min(50, input.kills * 5);
    return Math.min(MASTERY_XP_CAP, xp);
  }

  private defaultScore(input: GrantMatchInput): number {
    if (input.mode === "attack") {
      return (input.kills ?? 0) * 200 + (input.won ? 800 : 0) + Math.floor((input.timeLeftSec ?? 0) * 5);
    }
    if (input.mode === "targetpractice") {
      return (input.kills ?? 0) * 120 + (input.won ? 600 : 0) + Math.floor((input.timeLeftSec ?? 0) * 4);
    }
    return 100;
  }

  private addMasteryXp(playerId: string, aircraftId: AircraftId, amount: number): number {
    const row = this.ensureMasteryRow(playerId, aircraftId);
    const gain = Math.min(MASTERY_XP_CAP, Math.max(0, amount));
    row.xp += gain;
    const prev = row.level;
    row.level = masteryLevelFromXp(row.xp);
    if (row.level > prev) {
      this.applyMasteryLevelRewards(playerId, aircraftId, prev + 1, row.level);
    }
    if (row.level >= 5) this.unlockMedal(playerId, "mastery_5");
    return gain;
  }

  private applyMasteryLevelRewards(
    playerId: string,
    aircraftId: AircraftId,
    fromLevel: number,
    toLevel: number,
  ) {
    const row = this.ensureMasteryRow(playerId, aircraftId);
    for (const reward of masteryRewardsFor(aircraftId)) {
      if (reward.level < fromLevel || reward.level > toLevel) continue;
      if (row.claimedLevels.includes(reward.level)) continue;
      row.claimedLevels.push(reward.level);
      if (reward.kind === "credits" && reward.credits) {
        this.store.appendTx(
          playerId,
          reward.credits,
          "mastery_reward",
          `mastery_${aircraftId}_L${reward.level}`,
        );
      }
      if (reward.kind === "cosmetic" && reward.itemId) {
        const inv = this.store.inventory.get(playerId) ?? [];
        if (!inv.some((i) => i.itemId === reward.itemId)) {
          inv.push({
            playerId,
            itemId: reward.itemId,
            equipped: false,
            acquiredAt: new Date().toISOString(),
          });
          this.store.inventory.set(playerId, inv);
        }
      }
    }
  }

  private ensureMasteryRow(playerId: string, aircraftId: AircraftId) {
    const list = this.store.mastery.get(playerId) ?? [];
    let row = list.find((r) => r.aircraftId === aircraftId);
    if (!row) {
      row = {
        playerId,
        aircraftId,
        xp: 0,
        level: 1,
        claimedLevels: [],
      };
      list.push(row);
      this.store.mastery.set(playerId, list);
    }
    return row;
  }

  /**
   * Tudo o que avança com partidas agora: diárias/semanais sorteadas e as
   * missões dos eventos ao vivo, cada uma com a chave do seu período.
   */
  private trackedOperations(playerId: string): {
    id: string;
    key: string;
    metric: OperationMetric;
    target: number;
    modes?: MatchMode[];
    isBonus?: boolean;
  }[] {
    const { defs, dayKey, weekKey } = this.operationsFor(playerId);
    const out: ReturnType<EconomyService["trackedOperations"]> = defs.map((d) => ({
      id: d.id,
      key: d.kind === "daily" ? dayKey : weekKey,
      metric: d.metric,
      target: d.target,
      ...(d.modes ? { modes: d.modes } : {}),
      ...(d.isBonus ? { isBonus: true } : {}),
    }));
    for (const e of this.liveEvents()) {
      for (const m of e.missions) {
        const modes = m.modes ?? e.modes;
        out.push({
          id: m.id,
          key: eventPeriodKey(e.id),
          metric: m.metric,
          target: m.target,
          ...(modes ? { modes } : {}),
        });
      }
    }
    return out;
  }

  /**
   * Garante uma linha por missão em andamento e descarta as de períodos e
   * eventos encerrados (o blob do jogador não cresce para sempre).
   */
  private ensureOperationRows(playerId: string): PlayerOperationProgress[] {
    const tracked = this.trackedOperations(playerId);
    const keys = new Set(tracked.map((t) => t.key));
    const { dayKey, weekKey } = this.currentOperations();
    keys.add(dayKey).add(weekKey);
    const rows = (this.store.operations.get(playerId) ?? []).filter((r) => keys.has(r.periodKey));
    for (const t of tracked) {
      if (!rows.some((r) => r.defId === t.id && r.periodKey === t.key)) {
        rows.push({ defId: t.id, periodKey: t.key, progress: 0, claimed: false });
      }
    }
    this.store.operations.set(playerId, rows);
    return rows;
  }

  /** Avança cada missão em andamento pela sua métrica (e filtro de modo). */
  private progressOperationsFromMatch(
    playerId: string,
    stats: {
      mode: MatchMode;
      kills: number;
      aircraftId: AircraftId;
      won: boolean;
    },
  ): number {
    const rows = this.ensureOperationRows(playerId);

    let updated = 0;
    for (const def of this.trackedOperations(playerId)) {
      if (def.isBonus) continue;
      if (def.modes && !def.modes.includes(stats.mode)) continue;
      const row = rows.find((r) => r.defId === def.id && r.periodKey === def.key);
      if (!row || row.claimed) continue;

      let next = row.progress;
      switch (def.metric) {
        case "matches":
          next += 1;
          break;
        case "wins":
          if (stats.won) next += 1;
          break;
        case "kills":
          next += Math.max(0, stats.kills);
          break;
        // Mesmo critério de antes: objetivo especial = partida vencida.
        case "special_objectives":
          if (stats.won) next += 1;
          break;
        case "distinct_aircraft":
        case "distinct_modes": {
          const value = def.metric === "distinct_aircraft" ? stats.aircraftId : stats.mode;
          const seen = new Set(row.seen ?? []);
          seen.add(value);
          row.seen = [...seen];
          next = seen.size;
          break;
        }
      }
      next = Math.min(def.target, next);
      if (next !== row.progress) {
        row.progress = next;
        updated += 1;
      }
    }

    this.store.operations.set(playerId, rows);
    return updated;
  }

  /** Records a score on one board; true when the player is on it afterwards. */
  private submitSoloScore(
    playerId: string,
    mode: MatchMode,
    board: string,
    score: number,
    matchId: string,
  ): boolean {
    if (!this.store.grantIds.has(matchId)) return false;
    const account = this.store.accounts.get(playerId);
    if (!account?.email) return false;
    // The best result counts on the all-time ranking and on this week's and
    // this season's.
    for (const period of LEADERBOARD_PERIODS) {
      const key = this.periodBoardKey(board, period);
      const list = this.store.leaderboards.get(key) ?? [];
      const existing = list.find((e) => e.playerId === playerId);
      if (existing) {
        if (score > existing.score) {
          existing.score = score;
          existing.matchId = matchId;
          existing.updatedAt = new Date().toISOString();
          existing.callsign = account.callsign;
        }
      } else {
        list.push({
          playerId,
          callsign: account.callsign,
          mode,
          board: key,
          score,
          matchId,
          updatedAt: new Date().toISOString(),
        });
      }
      this.store.leaderboards.set(key, list);
    }
    return true;
  }

  /**
   * Entrega o que a conta já fez por merecer (carreira, frota, maestria,
   * patente). Repetir não duplica. Devolve só as liberadas agora.
   */
  syncMedals(playerId: string): string[] {
    if (!this.store.accounts.has(playerId)) return [];
    const record = this.store.records.get(playerId) ?? emptyRecord();
    const mastery = this.store.mastery.get(playerId) ?? [];
    const flown = new Set<string>([
      ...mastery.filter((r) => r.xp > 0).map((r) => r.aircraftId),
      ...record.history.flatMap((h) => (h.aircraftId ? [h.aircraftId] : [])),
    ]);
    return medalsFromState({
      career: record.career,
      aircraftOwned: this.store.aircraft.get(playerId)?.length ?? 0,
      fleetSize: AIRCRAFT_CATALOG.length,
      aircraftFlown: flown.size,
      masteryLevels: mastery.map((r) => r.level),
      careerLevel: xpProgress(this.store.progression.get(playerId)?.xp ?? 0).level,
      // Só lê: checkpointUnlocked() guardaria um valor antes da hora.
      checkpointCleared: (this.store.cpUnlocked.get(playerId) ?? 1) - 1,
      weeklySeals: (this.store.inventory.get(playerId) ?? []).filter((i) => i.itemId.startsWith("seal_")).length,
    }).filter((id) => this.unlockMedal(playerId, id));
  }

  /** Medalhas liberadas desde a última chamada, para o jogo animar. */
  takeMedalNews(playerId: string): string[] {
    const news = this.store.medalNews.get(playerId) ?? [];
    this.store.medalNews.delete(playerId);
    return news;
  }

  /** Ponto único de entrega: grava, anuncia e avisa pelo correio. */
  private unlockMedal(playerId: string, medalId: string): boolean {
    const def = MEDAL_CATALOG.find((m) => m.id === medalId);
    if (!def) return false;
    const list = this.store.medals.get(playerId) ?? [];
    if (list.some((m) => m.medalId === medalId)) return false;
    list.push({ medalId, unlockedAt: new Date().toISOString() });
    this.store.medals.set(playerId, list);
    this.store.medalNews.set(playerId, [...(this.store.medalNews.get(playerId) ?? []), medalId]);
    if (this.store.accounts.has(playerId)) {
      this.sendMail(playerId, {
        id: medalMailId(medalId, playerId),
        kind: "system",
        title: `Medalha conquistada: ${def.name}`,
        body:
          `Parabéns, piloto! Você conquistou a medalha ${def.name}.\n\n` +
          `Requisito cumprido: ${def.description}.\n\nEla já está na sua coleção de medalhas.`,
      });
    }
    return true;
  }
}

/** Id da carta com o prêmio final de um evento (um por jogador). */
/** Selo de uma semana (fechar as semanais): item `seal_<semana>`. */
export function weeklySealId(weekKey: string): string {
  return `seal_${weekKey}`;
}

export function eventFinalMailId(eventId: string, playerId: string): string {
  return `evt_${eventId}_final_${playerId}`;
}

export class EconomyError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
    this.name = "EconomyError";
  }
}

/** Higher score first; on a TvT tie, the better K/D, then fewer matches. */
function compareBoardEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (b.score !== a.score) return b.score - a.score;
  if (a.stats && b.stats) {
    const kd = (s: NonNullable<LeaderboardEntry["stats"]>) => s.kills / Math.max(1, s.deaths);
    const d = kd(b.stats) - kd(a.stats);
    if (d !== 0) return d;
    return a.stats.matches - b.stats.matches;
  }
  return 0;
}
