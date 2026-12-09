/**
 * Formato do que a loja cobra em reais. O catálogo em si não fica aqui:
 * pacotes de Dashi Coin e o passe premium são linhas de afd_shop_items.
 */

export interface DcPack {
  id: string;
  name: string;
  dashiCoins: number;
  priceBrl: number;
  /** Oferta de uma vez por conta. */
  oneTime?: boolean;
}

export interface PassOffer {
  id: string;
  name: string;
  priceBrl: number;
  /** Mesmo passe pago em Dashi Coins. */
  priceDc: number;
}

/** Níveis do passe e XP por nível: o mesmo XP da carreira enche o passe. */
export const SEASON_LEVELS = 40;
export const SEASON_XP_PER_LEVEL = 700;
export const SEASON_WEEKS = 8;
/** Marco dourado a cada N níveis (título, emblema ou pintura). */
export const PASS_MILESTONE_EVERY = 5;
/** Gotejamento grátis de DC por temporada: níveis e quantia de cada um. */
export const PASS_FREE_DC_LEVELS: readonly number[] = [20, 40];
export const PASS_FREE_DC_AMOUNT = 50;

export type PassTrack = "free" | "premium";

export interface PassRewardDef {
  level: number;
  track: PassTrack;
  /** "credits" só em trilhas antigas vindas do banco; as novas não pagam crédito. */
  kind: "credits" | "cosmetic" | "dc";
  amount?: number;
  itemId?: string;
  label: string;
  /** Marco dourado (a cada PASS_MILESTONE_EVERY níveis). */
  milestone?: boolean;
}

const FREE_LOOKS = ["Decalque", "Emblema", "Moldura"] as const;
const PREMIUM_LOOKS = ["Pintura", "Rastro", "Emblema", "Decalque", "Moldura"] as const;
const MILESTONE_FREE = ["Emblema", "Título", "Moldura"] as const;
const MILESTONE_PREMIUM = ["Pintura", "Título", "Rastro", "Pintura"] as const;

/**
 * Trilha gerada da temporada: só visual e um pouco de DC grátis.
 * - grátis: um item a cada 2 níveis, marco dourado a cada 5 e 50 DC nos
 *   níveis 20 e 40 (100 DC por temporada: ensina a loja, não paga o passe);
 * - premium: um item por nível, marcos dourados e a recompensa final.
 */
export function buildSeasonRewards(
  seasonId: string,
  levels = SEASON_LEVELS,
): PassRewardDef[] {
  const out: PassRewardDef[] = [];
  const item = (track: PassTrack, level: number) => `bp_${seasonId}_${track}_${level}`;
  for (let level = 1; level <= levels; level++) {
    const milestone = level % PASS_MILESTONE_EVERY === 0;
    const m = Math.floor(level / PASS_MILESTONE_EVERY);
    if (PASS_FREE_DC_LEVELS.includes(level)) {
      out.push({
        level,
        track: "free",
        kind: "dc",
        amount: PASS_FREE_DC_AMOUNT,
        label: `${PASS_FREE_DC_AMOUNT} Dashi Coins`,
        ...(milestone ? { milestone: true } : {}),
      });
    } else if (milestone) {
      out.push({
        level,
        track: "free",
        kind: "cosmetic",
        itemId: item("free", level),
        label: `${MILESTONE_FREE[m % MILESTONE_FREE.length]} de marco · Nv ${level}`,
        milestone: true,
      });
    } else if (level % 2 === 0) {
      out.push({
        level,
        track: "free",
        kind: "cosmetic",
        itemId: item("free", level),
        label: `${FREE_LOOKS[(level / 2) % FREE_LOOKS.length]} · Nv ${level}`,
      });
    }

    const last = level === levels;
    out.push({
      level,
      track: "premium",
      kind: "cosmetic",
      itemId: last ? `bp_${seasonId}_finale` : item("premium", level),
      label: last
        ? "Pintura final da temporada"
        : milestone
          ? `${MILESTONE_PREMIUM[m % MILESTONE_PREMIUM.length]} de marco · Nv ${level}`
          : `${PREMIUM_LOOKS[level % PREMIUM_LOOKS.length]} premium · Nv ${level}`,
      ...(milestone || last ? { milestone: true } : {}),
    });
  }
  return out;
}

export interface PremiumCosmetic {
  id: string;
  name: string;
  rarity: "epic" | "legendary";
  costDashiCoins: number;
  combatEffect: false;
}

export const PREMIUM_CATALOG: PremiumCosmetic[] = [
  {
    id: "fx_smoke_gold",
    name: "Fumaça Dourada",
    rarity: "epic",
    costDashiCoins: 100,
    combatEffect: false,
  },
  {
    id: "fx_entry_flare",
    name: "Entrada Flare",
    rarity: "epic",
    costDashiCoins: 150,
    combatEffect: false,
  },
  {
    id: "frame_obsidian",
    name: "Moldura Obsidiana",
    rarity: "epic",
    costDashiCoins: 75,
    combatEffect: false,
  },
  {
    id: "skin_midnight",
    name: "Skin Meia-Noite",
    rarity: "legendary",
    costDashiCoins: 400,
    combatEffect: false,
  },
  {
    id: "skin_aurora",
    name: "Skin Aurora",
    rarity: "legendary",
    costDashiCoins: 500,
    combatEffect: false,
  },
  {
    id: "pack_identity",
    name: "Pacote Identidade",
    rarity: "epic",
    costDashiCoins: 250,
    combatEffect: false,
  },
];

/** @deprecated o fim vem da temporada (SeasonDef.endsAt em liveops.ts). */
export function seasonEndsAt(from = new Date()): string {
  const d = new Date(from.getTime());
  d.setUTCDate(d.getUTCDate() + SEASON_WEEKS * 7);
  return d.toISOString();
}

export function seasonLevelFromXp(
  xp: number,
  levels = SEASON_LEVELS,
  xpPerLevel = SEASON_XP_PER_LEVEL,
): number {
  // Nível N = N níveis completos (0 no começo da temporada; 40 × 700 = 28.000 XP).
  return Math.min(levels, Math.max(0, Math.floor(Math.max(0, xp) / Math.max(1, xpPerLevel))));
}
