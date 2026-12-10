/** Economy schemas — mirror of economia-v1.md tables (in-memory / API). */

export type AircraftId =
  | "f22"
  | "f15"
  | "f16"
  | "fa18"
  | "typhoon"
  | "rafale"
  | "su35"
  | "f35"
  | "f14"
  | "gripen"
  | "mirage2000"
  | "f2"
  | "mig29"
  | "mig35"
  | "su57"
  | "yf23"
  | "f4"
  | "su34"
  | "a10"
  | "b2"
  | "u2";
export type ItemRarity = "common" | "rare" | "epic" | "legendary";
export type ItemKind = "skin" | "emblem" | "frame" | "decal" | "fx";
export type MatchMode =
  | "checkpoint"
  | "antidrone"
  | "freeflight"
  | "attack"
  | "targetpractice"
  | "tvt";

export interface PlayerWallet {
  playerId: string;
  credits: number;
  dashiCoins: number;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  playerId: string;
  /** Positive = credit, negative = debit */
  deltaCredits: number;
  deltaDashiCoins: number;
  reason: string;
  refId: string;
  createdAt: string;
  balanceAfter: number;
}

export interface PlayerProgression {
  playerId: string;
  xp: number;
  level: number;
  rank: string;
}

export interface AircraftCatalogEntry {
  id: AircraftId;
  name: string;
  category: "starter" | "entry" | "mid" | "advanced" | "special" | "elite";
  costCredits: number;
}

export interface PlayerAircraft {
  playerId: string;
  aircraftId: AircraftId;
  unlockedAt: string;
}

export interface ItemCatalogEntry {
  id: string;
  name: string;
  kind: ItemKind;
  rarity: ItemRarity;
  /** @deprecated preço antigo em créditos (a loja vende só em Dashi Coin). */
  costCredits: number;
  costDashiCoins: number;
  combatEffect: false;
}

export interface PlayerSeason {
  playerId: string;
  seasonId: string;
  xp: number;
  level: number;
  hasPremium: boolean;
  claimedFree: number[];
  claimedPremium: number[];
  starterPackOwned: boolean;
}

export interface PlayerInventoryItem {
  playerId: string;
  itemId: string;
  equipped: boolean;
  acquiredAt: string;
}

export interface GameRewardConfig {
  mode: MatchMode;
  /** Partidas não pagam mais créditos (economia ideal): sempre 0. */
  baseCredits: number;
  /** XP de uma partida concluída. */
  baseXp: number;
  /** XP de uma derrota em que o jogador ficou até o fim. */
  lossXp: number;
  bonusCap: number;
}

export interface EconomyFlags {
  f15CostCredits: number;
  matchBonusCap: number;
  shopEnabled: boolean;
  prices: Record<string, number>;
}

export interface TelemetryCounters {
  creditsEarned: number;
  creditsSpent: number;
  matchesRewarded: number;
  purchases: number;
  walletSum: number;
  walletSamples: number;
  dcPurchased: number;
  dcSpent: number;
  stubCheckouts: number;
  passPurchases: number;
  starterPackClaims: number;
}

export interface PlayerAccount {
  playerId: string;
  token: string;
  callsign: string;
  /** Retrato do piloto, 0..AVATAR_MAX (ausente = 0). */
  avatarId?: number;
  createdAt: string;
  /** Presente só em contas registradas (guest puro não tem). Sempre minúsculo. */
  email?: string;
  /** scrypt — nunca sai da API (ver apps/api/src/auth/password.ts). */
  passwordHash?: string;
}

export type OperationKind = "daily" | "weekly";
export type OperationMetric =
  | "matches"
  | "wins"
  | "kills"
  | "distinct_aircraft"
  | "distinct_modes"
  | "special_objectives";

export interface OperationDef {
  id: string;
  kind: OperationKind;
  title: string;
  metric: OperationMetric;
  target: number;
  rewardCredits: number;
  rewardXp: number;
  /** Bonus mission that requires all siblings complete */
  isBonus?: boolean;
  requires?: string[];
  /** Só conta partidas destes modos (ausente = qualquer modo). */
  modes?: MatchMode[];
}

export interface PlayerOperationProgress {
  defId: string;
  periodKey: string;
  progress: number;
  claimed: boolean;
  /** Métricas "distinct_*": valores já contados neste período. */
  seen?: string[];
}

export interface AircraftMasteryRow {
  playerId: string;
  aircraftId: AircraftId;
  xp: number;
  level: number;
  claimedLevels: number[];
}

export interface MasteryLevelReward {
  level: number;
  kind: "credits" | "title" | "cosmetic";
  credits?: number;
  title?: string;
  itemId?: string;
  label: string;
}

export type MedalCategory = "missions" | "combat" | "career" | "fleet" | "routine";
export type MedalTier = "bronze" | "silver" | "gold";

export interface MedalDef {
  id: string;
  name: string;
  description: string;
  category: MedalCategory;
  /** PNG emprestado de outra medalha, enquanto esta não tem arte própria. */
  art?: string;
  /** Metal da arte emprestada, para distinguir os degraus de uma série. */
  tier?: MedalTier;
}

export interface PlayerMedal {
  medalId: string;
  unlockedAt: string;
}

export interface LeaderboardEntry {
  playerId: string;
  callsign: string;
  mode: MatchMode;
  /**
   * Which ranking the entry belongs to: the mode itself, or one CheckPoint
   * course (`checkpoint:lv7`, `checkpoint:metropolitan`).
   */
  board: string;
  score: number;
  matchId: string;
  updatedAt: string;
  /** TvT only: what the score adds up (the ranking shows each column). */
  stats?: TvtBoardStats;
}

/** Running TvT totals of one player on one board (period). */
export interface TvtBoardStats {
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
}
