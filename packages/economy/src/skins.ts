/**
 * Skins de textura publicadas pelo painel Ops (aba Skins).
 *
 * Cada skin é um cosmético da loja (kind "skin") preso a uma aeronave: comprar
 * coloca o id no inventário; o jogo só mostra no hangar a skin que o jogador tem.
 * As imagens (textura WebP + miniatura) ficam no Storage (Supabase) ou na memória
 * da API em dev. Tabela: afd_skins (20261208200000_afd_skins.sql).
 */
import type { ItemCatalogEntry, ItemRarity } from "./schemas";

type Row = Record<string, unknown>;

export const SKIN_ID_RE = /^skin_[a-z0-9][a-z0-9_-]{1,47}$/;
export const SKIN_RARITIES: ItemRarity[] = ["common", "rare", "epic", "legendary"];
/** Valores do enum Aircraft (packages/shared-types): 0..20. */
export const SKIN_AIRCRAFT_MAX = 20;
export const SKIN_MAX_PRICE = 100_000;
/** Acabamento da pintura (o jogo traduz em metal/rugosidade). */
export const SKIN_FINISHES = ["matte", "satin", "gloss", "metallic"] as const;
export type SkinFinishId = (typeof SKIN_FINISHES)[number];
export const isSkinFinishId = (v: unknown): v is SkinFinishId =>
  typeof v === "string" && (SKIN_FINISHES as readonly string[]).includes(v);
/** Textura 2048 em WebP fica bem abaixo disso. */
export const SKIN_MAX_FILE_BYTES = 6 * 1024 * 1024;

export interface PublishedSkinDef {
  id: string;
  /** Valor do enum Aircraft. */
  aircraft: number;
  name: string;
  rarity: ItemRarity;
  costDashiCoins: number;
  texture: string;
  thumb: string;
  /** Ausente: o jogo mantém o metal/rugosidade do modelo. */
  finish?: SkinFinishId;
  /** Data de publicação no banco (ISO). */
  createdAt?: string;
}

/** Item de loja de uma skin publicada (o resto da loja já entende kind "skin"). */
export type SkinShopItem = ItemCatalogEntry & { aircraft: number; thumb: string; texture: string; createdAt?: string };

export function skinShopItem(s: PublishedSkinDef): SkinShopItem {
  return {
    id: s.id,
    name: s.name,
    kind: "skin",
    rarity: s.rarity,
    costCredits: 0,
    costDashiCoins: s.costDashiCoins,
    combatEffect: false,
    aircraft: s.aircraft,
    thumb: s.thumb,
    texture: s.texture,
    ...(s.createdAt ? { createdAt: s.createdAt } : {}),
  };
}

export function isSkinUrl(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 600 && (v.startsWith("/") || /^https:\/\//.test(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(v));
}

/** Linhas ativas e válidas → definições do jogo (inválidas vão para `rejected`). */
export function skinsFromRows(rows: Row[]): { skins: PublishedSkinDef[]; rejected: string[] } {
  const skins: PublishedSkinDef[] = [];
  const rejected: string[] = [];
  for (const r of rows) {
    if (r.active === false) continue;
    const id = String(r.id ?? "");
    const aircraft = Number(r.aircraft);
    const cost = Number(r.cost_dc);
    const ok =
      SKIN_ID_RE.test(id) &&
      Number.isInteger(aircraft) &&
      aircraft >= 0 &&
      aircraft <= SKIN_AIRCRAFT_MAX &&
      typeof r.name === "string" &&
      r.name.trim().length > 0 &&
      SKIN_RARITIES.includes(r.rarity as ItemRarity) &&
      Number.isInteger(cost) &&
      cost >= 0 &&
      cost <= SKIN_MAX_PRICE &&
      isSkinUrl(r.texture_url) &&
      isSkinUrl(r.thumb_url);
    if (!ok) {
      rejected.push(`skin:${id || "?"}`);
      continue;
    }
    skins.push({
      id,
      aircraft,
      name: String(r.name).trim(),
      rarity: r.rarity as ItemRarity,
      costDashiCoins: cost,
      texture: String(r.texture_url),
      thumb: String(r.thumb_url),
      ...(isSkinFinishId(r.finish) ? { finish: r.finish } : {}),
      ...(typeof r.created_at === "string" && Number.isFinite(Date.parse(r.created_at)) ? { createdAt: r.created_at } : {}),
    });
  }
  skins.sort((a, b) => a.aircraft - b.aircraft || a.name.localeCompare(b.name));
  return { skins, rejected };
}

/** WebP de verdade ("RIFF....WEBP") e dentro do limite. */
export function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || bytes.length > SKIN_MAX_FILE_BYTES) return false;
  const tag = (o: number) => String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
  return tag(0) === "RIFF" && tag(8) === "WEBP";
}
