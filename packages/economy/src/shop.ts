/**
 * Loja rotativa — a "vitrine do dia": ofertas com desconto que trocam todo
 * dia (UTC, mesmo relógio das missões).
 *
 * Ofertas agendadas no Supabase (afd_shop_offers, migration
 * 20261204180000_afd_shop_offers.sql) têm prioridade na janela delas; as vagas
 * que sobram são sorteadas do catálogo, de forma determinística por dia (todo
 * jogador e toda instância da API veem a mesma vitrine). O preço cobrado é
 * sempre recalculado no servidor.
 */
import { ITEM_CATALOG } from "./catalog";
import { PREMIUM_CATALOG } from "./monetization";
import { overrideMap, type ShopItemOverride } from "./shopItems";

/** Ofertas na vitrine por dia. */
export const ROTATION_SLOTS = 4;
/** Descontos do sorteio automático (a oferta em destaque leva o maior). */
export const ROTATION_DISCOUNTS = [15, 20, 25] as const;
export const FEATURED_DISCOUNT = 35;
/** Limites de um desconto agendado no banco. */
export const MIN_DISCOUNT = 5;
export const MAX_DISCOUNT = 80;

/** "cr" só existe em ofertas antigas; a vitrine nova sai sempre em "dc". */
export type ShopCurrency = "cr" | "dc";

/** Item que pode aparecer na vitrine (cosmético de créditos ou premium). */
export interface RotationItem {
  id: string;
  name: string;
  kind: string;
  rarity: string;
  currency: ShopCurrency;
  basePrice: number;
}

/** Oferta agendada (vem de afd_shop_offers). */
export interface ShopOfferDef {
  id: string;
  itemId: string;
  discountPct: number;
  startsAt: string;
  endsAt: string;
  featured?: boolean;
}

/** Oferta como sai na vitrine. */
export interface RotationOffer extends RotationItem {
  /** Chave da oferta (agendada: id do banco; sorteada: rot_<dia>_<item>). */
  offerId: string;
  itemId: string;
  price: number;
  discountPct: number;
  featured: boolean;
  /** Fim da oferta (ISO). */
  endsAt: string;
}

/** Tipo de um cosmético premium pelo prefixo do id. */
export function premiumItemKind(id: string): string {
  if (id.startsWith("fx_")) return "effect";
  if (id.startsWith("frame_")) return "frame";
  if (id.startsWith("emb_")) return "emblem";
  if (id.startsWith("decal_")) return "decal";
  return "skin";
}

/**
 * Tudo o que pode ir para a vitrine, com o preço cheio em Dashi Coin. Com
 * `overrides` (painel → Itens da loja): nome/raridade/preço editados e sem os
 * itens tirados da loja.
 */
export function rotationItems(
  prices: Record<string, number> = {},
  overrides?: ShopItemOverride[],
): RotationItem[] {
  const base: RotationItem[] = [
    // Economia ideal: tudo em Dashi Coin (`prices` são preços de DC do painel).
    ...ITEM_CATALOG.map((i) => ({
      id: i.id,
      name: i.name,
      kind: i.kind,
      rarity: i.rarity,
      currency: "dc" as const,
      basePrice: prices[i.id] ?? i.costDashiCoins,
    })),
    ...PREMIUM_CATALOG.map((i) => ({
      id: i.id,
      name: i.name,
      kind: premiumItemKind(i.id),
      rarity: i.rarity,
      currency: "dc" as const,
      basePrice: i.costDashiCoins,
    })),
  ];
  if (!overrides?.length) return base;
  const ov = overrideMap(overrides);
  return base
    .filter((i) => ov.get(i.id)?.active !== false)
    .map((i) => {
      const o = ov.get(i.id);
      if (!o) return i;
      return {
        ...i,
        name: o.name ?? i.name,
        rarity: o.rarity ?? i.rarity,
        basePrice: o.costDashiCoins ?? i.basePrice,
      };
    });
}

/** Preço com desconto, arredondado para baixo a um valor "redondo" (nunca abaixo de 1). */
export function discountedPrice(base: number, currency: ShopCurrency, pct: number): number {
  const raw = base * (1 - pct / 100);
  const step = currency === "cr" ? (raw >= 1000 ? 50 : 10) : 5;
  return Math.max(1, Math.floor(raw / step) * step || Math.floor(raw));
}

/** FNV-1a → mulberry32 (mesmo gerador do sorteio de missões). */
function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Vitrine em `now`: agendadas ao vivo primeiro (até ROTATION_SLOTS), depois o
 * sorteio do dia sem repetir item. Uma oferta em destaque: a agendada marcada
 * como tal ou, sem nenhuma, a primeira sorteada (com FEATURED_DISCOUNT).
 */
export function buildRotation(opts: {
  dayKey: string;
  now: Date;
  /** Próxima virada do dia (ISO): fim das ofertas sorteadas. */
  dayEndsAt: string;
  scheduled: ShopOfferDef[];
  prices?: Record<string, number>;
  overrides?: ShopItemOverride[];
  /** Itens publicados no banco (skins e cosméticos) que podem entrar em oferta agendada. */
  extraItems?: RotationItem[];
}): RotationOffer[] {
  const items = rotationItems(opts.prices, opts.overrides);
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const extra of opts.extraItems ?? []) byId.set(extra.id, extra);
  const t = opts.now.getTime();
  const out: RotationOffer[] = [];

  const live = opts.scheduled
    .filter((o) => Date.parse(o.startsAt) <= t && t < Date.parse(o.endsAt) && byId.has(o.itemId))
    .sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || a.id.localeCompare(b.id));
  for (const o of live) {
    if (out.length >= ROTATION_SLOTS || out.some((x) => x.itemId === o.itemId)) continue;
    const item = byId.get(o.itemId)!;
    out.push({
      ...item,
      offerId: o.id,
      itemId: item.id,
      discountPct: o.discountPct,
      price: discountedPrice(item.basePrice, item.currency, o.discountPct),
      featured: !!o.featured && !out.some((x) => x.featured),
      endsAt: o.endsAt,
    });
  }

  const rand = seededRandom(`shop:${opts.dayKey}`);
  const pool = items.filter((i) => !out.some((x) => x.itemId === i.id)).sort((a, b) => a.id.localeCompare(b.id));
  while (out.length < ROTATION_SLOTS && pool.length) {
    const item = pool.splice(Math.floor(rand() * pool.length), 1)[0]!;
    const featured = !out.some((x) => x.featured);
    const pct = featured
      ? FEATURED_DISCOUNT
      : ROTATION_DISCOUNTS[Math.floor(rand() * ROTATION_DISCOUNTS.length)]!;
    out.push({
      ...item,
      offerId: `rot_${opts.dayKey}_${item.id}`,
      itemId: item.id,
      discountPct: pct,
      price: discountedPrice(item.basePrice, item.currency, pct),
      featured,
      endsAt: opts.dayEndsAt,
    });
  }
  // Destaque primeiro.
  return out.sort((a, b) => Number(b.featured) - Number(a.featured));
}

/**
 * Linhas de afd_shop_offers → ShopOfferDef. Item inexistente, desconto fora
 * de [MIN_DISCOUNT, MAX_DISCOUNT] ou janela inválida descartam a linha.
 */
export function sanitizeShopOffers(
  rows: Record<string, unknown>[],
  extraIds?: ReadonlySet<string>,
): {
  offers: ShopOfferDef[];
  rejected: string[];
} {
  const known = new Set(rotationItems().map((i) => i.id));
  if (extraIds) for (const id of extraIds) known.add(id);
  const offers: ShopOfferDef[] = [];
  const rejected: string[] = [];
  for (const r of rows) {
    const id = String(r.id ?? "");
    const itemId = String(r.item_id ?? "");
    const pct = Math.round(Number(r.discount_pct));
    const startsAt = Date.parse(String(r.starts_at ?? ""));
    const endsAt = Date.parse(String(r.ends_at ?? ""));
    if (
      !id ||
      !known.has(itemId) ||
      !Number.isFinite(pct) ||
      pct < MIN_DISCOUNT ||
      pct > MAX_DISCOUNT ||
      !Number.isFinite(startsAt) ||
      !Number.isFinite(endsAt) ||
      startsAt >= endsAt
    ) {
      rejected.push(`shop_offer:${id}`);
      continue;
    }
    offers.push({
      id,
      itemId,
      discountPct: pct,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      ...(r.featured ? { featured: true } : {}),
    });
  }
  return { offers, rejected };
}
