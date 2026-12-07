import type {
  AircraftCatalogEntry,
  AircraftId,
  GameRewardConfig,
  ItemCatalogEntry,
} from "./schemas";

export const AIRCRAFT_CATALOG: AircraftCatalogEntry[] = [
  { id: "f22", name: "F-22 Raptor", category: "starter", costCredits: 0 },
  { id: "f15", name: "F-15 Eagle", category: "starter", costCredits: 8000 },
  { id: "f16", name: "F-16 Fighting Falcon", category: "entry", costCredits: 18000 },
  { id: "fa18", name: "F/A-18F Super Hornet", category: "mid", costCredits: 32000 },
  { id: "typhoon", name: "Eurofighter Typhoon", category: "advanced", costCredits: 50000 },
  { id: "rafale", name: "Rafale M", category: "advanced", costCredits: 50000 },
  { id: "su35", name: "Su-35", category: "special", costCredits: 75000 },
  { id: "f35", name: "F-35 Lightning II", category: "special", costCredits: 75000 },
  { id: "f14", name: "F-14 Tomcat", category: "mid", costCredits: 28000 },
  { id: "gripen", name: "JAS 39 Gripen", category: "entry", costCredits: 22000 },
  { id: "mirage2000", name: "Mirage 2000", category: "mid", costCredits: 26000 },
  { id: "f2", name: "Mitsubishi F-2", category: "mid", costCredits: 32000 },
  { id: "mig29", name: "MiG-29", category: "mid", costCredits: 30000 },
  { id: "mig35", name: "MiG-35", category: "advanced", costCredits: 45000 },
  { id: "su57", name: "Su-57 Felon", category: "elite", costCredits: 90000 },
  { id: "yf23", name: "YF-23 Black Widow II", category: "elite", costCredits: 85000 },
  { id: "f4", name: "F-4 Phantom II", category: "entry", costCredits: 15000 },
  { id: "su34", name: "Su-34 Fullback", category: "special", costCredits: 70000 },
  { id: "a10", name: "A-10 Thunderbolt II", category: "special", costCredits: 55000 },
  { id: "b2", name: "B-2 Spirit", category: "elite", costCredits: 120000 },
  { id: "u2", name: "U-2 Dragon Lady", category: "special", costCredits: 65000 },
];

export function isAircraftId(value: unknown): value is AircraftId {
  return (
    typeof value === "string" &&
    AIRCRAFT_CATALOG.some((entry) => entry.id === value)
  );
}

/**
 * Cosméticos comuns/raros da loja. Economia ideal (§11): a loja vende só em
 * Dashi Coin; `costCredits` é o preço antigo, mantido só para histórico.
 */
export const ITEM_CATALOG: ItemCatalogEntry[] = [
  { id: "emb_star", name: "Emblema Estrela", kind: "emblem", rarity: "common", costCredits: 500, costDashiCoins: 50, combatEffect: false },
  { id: "emb_lake", name: "Emblema Lago", kind: "emblem", rarity: "common", costCredits: 750, costDashiCoins: 60, combatEffect: false },
  { id: "emb_wing", name: "Emblema Asa", kind: "emblem", rarity: "rare", costCredits: 2000, costDashiCoins: 150, combatEffect: false },
  { id: "paint_grey", name: "Pintura Cinza", kind: "skin", rarity: "common", costCredits: 1000, costDashiCoins: 80, combatEffect: false },
  { id: "paint_dusk", name: "Pintura Entardecer", kind: "skin", rarity: "common", costCredits: 1500, costDashiCoins: 100, combatEffect: false },
  { id: "paint_camo", name: "Camuflagem Vale", kind: "skin", rarity: "rare", costCredits: 3500, costDashiCoins: 250, combatEffect: false },
  { id: "paint_stripe", name: "Faixa SP", kind: "skin", rarity: "rare", costCredits: 4000, costDashiCoins: 280, combatEffect: false },
  { id: "decal_num", name: "Decalque Número", kind: "decal", rarity: "common", costCredits: 600, costDashiCoins: 50, combatEffect: false },
  { id: "decal_kill", name: "Decalque Marcas", kind: "decal", rarity: "rare", costCredits: 2500, costDashiCoins: 180, combatEffect: false },
  { id: "frame_steel", name: "Moldura Aço", kind: "frame", rarity: "common", costCredits: 1200, costDashiCoins: 90, combatEffect: false },
  { id: "frame_red", name: "Moldura Vermelha", kind: "frame", rarity: "rare", costCredits: 2000, costDashiCoins: 150, combatEffect: false },
  { id: "pack_starter_look", name: "Pacote Visual Básico", kind: "skin", rarity: "rare", costCredits: 5000, costDashiCoins: 350, combatEffect: false },
];

/**
 * XP por partida (economia ideal §6): um número, sem pilha de bônus. O
 * desempenho conta no desafio do caça, não no XP. Voo livre é treino: 0.
 */
export const REWARD_TABLE: GameRewardConfig[] = [
  { mode: "checkpoint", baseCredits: 0, baseXp: 100, lossXp: 40, bonusCap: 50 },
  { mode: "targetpractice", baseCredits: 0, baseXp: 100, lossXp: 40, bonusCap: 45 },
  { mode: "antidrone", baseCredits: 0, baseXp: 120, lossXp: 40, bonusCap: 50 },
  { mode: "attack", baseCredits: 0, baseXp: 120, lossXp: 40, bonusCap: 50 },
  { mode: "tvt", baseCredits: 0, baseXp: 120, lossXp: 50, bonusCap: 30 },
  { mode: "freeflight", baseCredits: 0, baseXp: 0, lossXp: 0, bonusCap: 0 },
];

/** XP de uma partida concluída (antes de escala de bots e eventos). */
export function matchXp(mode: GameRewardConfig["mode"], won: boolean): number {
  const r = rewardFor(mode);
  return won ? r.baseXp : r.lossXp;
}

export function rewardFor(mode: GameRewardConfig["mode"]): GameRewardConfig {
  return REWARD_TABLE.find((r) => r.mode === mode) ?? REWARD_TABLE[2]!;
}
