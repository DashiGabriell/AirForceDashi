/**
 * Pacotes de skins e cosméticos (comprados só com Dashi Coins).
 *
 * Um pacote reúne de 2 a 8 peças publicadas no banco (skins e cosméticos).
 * O id do pacote nunca entra no inventário: comprar debita o preço uma vez e
 * entrega cada peça que o jogador ainda não tem. Tabelas: afd_bundles e
 * afd_bundle_items (20261209190000_afd_bundles.sql).
 */
import { readPng } from "./cosmetics";
import type { ItemRarity } from "./schemas";
import { isSkinUrl } from "./skins";

type Row = Record<string, unknown>;

/**
 * Capa do pacote: PNG 16:9 que aparece no topo do card na loja.
 * Mesmas regras no painel (antes de enviar) e aqui (o servidor não confia no painel).
 */
export const BUNDLE_COVER = {
  width: 1280,
  height: 720,
  minWidth: 640,
  minHeight: 360,
  maxWidth: 1920,
  maxHeight: 1080,
  aspectTolerance: 0.01,
  maxFileBytes: 2 * 1024 * 1024,
} as const;

/** Motivo da recusa da capa (ou null se a imagem serve). */
export type BundleCoverProblem = "too_large" | "not_png" | "aspect" | "too_small" | "too_big";

export function checkBundleCover(bytes: Uint8Array): BundleCoverProblem | null {
  if (bytes.length > BUNDLE_COVER.maxFileBytes) return "too_large";
  const png = readPng(bytes);
  if (!png) return "not_png";
  if (Math.abs(png.width / png.height - BUNDLE_COVER.width / BUNDLE_COVER.height) > BUNDLE_COVER.aspectTolerance) {
    return "aspect";
  }
  if (png.width < BUNDLE_COVER.minWidth || png.height < BUNDLE_COVER.minHeight) return "too_small";
  if (png.width > BUNDLE_COVER.maxWidth || png.height > BUNDLE_COVER.maxHeight) return "too_big";
  return null;
}

export const BUNDLE_ID_RE = /^kit_[a-z0-9][a-z0-9_-]{1,47}$/;
export const BUNDLE_RARITIES: ItemRarity[] = ["common", "rare", "epic", "legendary"];
export const BUNDLE_NAME_MIN = 2;
export const BUNDLE_NAME_MAX = 40;
export const BUNDLE_MIN_ITEMS = 2;
export const BUNDLE_MAX_ITEMS = 8;
export const BUNDLE_MAX_PRICE = 100_000;

export interface PublishedBundleDef {
  id: string;
  name: string;
  rarity: ItemRarity;
  costDashiCoins: number;
  /** Ids das peças publicadas, na ordem de exibição na loja. */
  items: string[];
  active: boolean;
  /** Capa publicada (ausente = sem capa; o card mostra só as peças). */
  coverUrl?: string;
  createdAt?: string;
}

/**
 * Linhas válidas → definições do jogo (inválidas vão para `rejected`).
 * Se uma peça não existe mais entre `publishedIds`, o pacote é rejeitado para
 * não vender conjunto incompleto.
 */
export function bundlesFromRows(
  bundleRows: Row[],
  itemRows: Row[],
  publishedIds: ReadonlySet<string>,
): { bundles: PublishedBundleDef[]; rejected: string[] } {
  const byBundle = new Map<string, { itemId: string; position: number }[]>();
  for (const r of itemRows) {
    const bundleId = String(r.bundle_id ?? "");
    const itemId = String(r.item_id ?? "").trim();
    const pos = Number(r.position);
    if (!bundleId || !itemId || !Number.isInteger(pos) || pos < 0) continue;
    const list = byBundle.get(bundleId) ?? [];
    list.push({ itemId, position: pos });
    byBundle.set(bundleId, list);
  }

  const bundles: PublishedBundleDef[] = [];
  const rejected: string[] = [];

  for (const r of bundleRows) {
    const active = r.active !== false;
    const id = String(r.id ?? "");
    const cost = Number(r.cost_dc);
    const pieces = (byBundle.get(id) ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((x) => x.itemId);
    const unique = new Set(pieces);
    const ok =
      BUNDLE_ID_RE.test(id) &&
      typeof r.name === "string" &&
      r.name.trim().length >= BUNDLE_NAME_MIN &&
      r.name.trim().length <= BUNDLE_NAME_MAX &&
      BUNDLE_RARITIES.includes(r.rarity as ItemRarity) &&
      Number.isInteger(cost) &&
      cost >= 1 &&
      cost <= BUNDLE_MAX_PRICE &&
      pieces.length >= BUNDLE_MIN_ITEMS &&
      pieces.length <= BUNDLE_MAX_ITEMS &&
      unique.size === pieces.length &&
      pieces.every((pid) => publishedIds.has(pid));

    if (!ok) {
      if (active) rejected.push(`bundle:${id || "?"}`);
      continue;
    }
    bundles.push({
      id,
      name: String(r.name).trim(),
      rarity: r.rarity as ItemRarity,
      costDashiCoins: cost,
      items: pieces,
      active,
      ...(isSkinUrl(r.cover_url) ? { coverUrl: r.cover_url } : {}),
      ...(typeof r.created_at === "string" && Number.isFinite(Date.parse(r.created_at)) ? { createdAt: r.created_at } : {}),
    });
  }

  bundles.sort((a, b) => a.name.localeCompare(b.name, "pt"));
  return { bundles, rejected };
}
