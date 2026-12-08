/**
 * Itens da loja editáveis no painel Ops (página "Itens da loja").
 *
 * O catálogo continua no código (ITEM_CATALOG, PREMIUM_CATALOG, DC_PACKS); o
 * painel grava só o que mudou em afd_shop_items (20261208210000_afd_shop_items.sql):
 * nome, raridade, preço, quantidade de DC / preço em R$ dos pacotes e se o item
 * está à venda. Sem linha = valores do código. Apagar a linha restaura o padrão.
 * Skins publicadas têm a própria tabela (afd_skins, aba Skins).
 */
import { ITEM_CATALOG } from "./catalog";
import { DC_PACKS, PREMIUM_CATALOG } from "./monetization";
import type { ItemRarity } from "./schemas";

type Row = Record<string, unknown>;

/** Onde o item aparece na loja do jogo. */
export type ShopItemSection = "cosmetic" | "premium" | "pack";

export const SHOP_ITEM_RARITIES: ItemRarity[] = ["common", "rare", "epic", "legendary"];
export const SHOP_ITEM_NAME_MIN = 2;
export const SHOP_ITEM_NAME_MAX = 40;
export const SHOP_ITEM_MAX_PRICE = 100_000;
export const SHOP_PACK_MAX_DC = 100_000;
export const SHOP_PACK_MIN_BRL = 0.5;
export const SHOP_PACK_MAX_BRL = 2_000;

/** Item como está no código (o "padrão" que o painel pode restaurar). */
export interface ShopItemDefault {
  id: string;
  section: ShopItemSection;
  /** emblem | skin | decal | frame | effect | pack */
  kind: string;
  name: string;
  rarity?: ItemRarity;
  /** Cosméticos: preço em Dashi Coin. */
  costDashiCoins?: number;
  /** Pacotes: DC entregues e preço em reais. */
  dashiCoins?: number;
  priceBrl?: number;
  oneTime?: boolean;
}

/** O que o painel mudou num item (ausente = valor do código). */
export interface ShopItemOverride {
  id: string;
  name?: string;
  rarity?: ItemRarity;
  costDashiCoins?: number;
  dashiCoins?: number;
  priceBrl?: number;
  /** false = fora da loja (quem já tem continua com o item). */
  active: boolean;
}

function premiumKind(id: string): string {
  if (id.startsWith("fx_")) return "effect";
  if (id.startsWith("frame_")) return "frame";
  if (id.startsWith("emb_")) return "emblem";
  if (id.startsWith("decal_")) return "decal";
  return "skin";
}

/** Todos os itens de loja do código, na ordem em que o painel lista. */
export function shopItemDefaults(): ShopItemDefault[] {
  return [
    ...ITEM_CATALOG.map((i) => ({
      id: i.id,
      section: "cosmetic" as const,
      kind: i.kind,
      name: i.name,
      rarity: i.rarity,
      costDashiCoins: i.costDashiCoins,
    })),
    ...PREMIUM_CATALOG.map((i) => ({
      id: i.id,
      section: "premium" as const,
      kind: premiumKind(i.id),
      name: i.name,
      rarity: i.rarity,
      costDashiCoins: i.costDashiCoins,
    })),
    ...DC_PACKS.map((p) => ({
      id: p.id,
      section: "pack" as const,
      kind: "pack",
      name: p.name,
      dashiCoins: p.dashiCoins,
      priceBrl: p.priceBrl,
      ...(p.oneTime ? { oneTime: true } : {}),
    })),
  ];
}

export function shopItemDefault(id: string): ShopItemDefault | undefined {
  return shopItemDefaults().find((d) => d.id === id);
}

const isInt = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isBrl = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= SHOP_PACK_MIN_BRL && v <= SHOP_PACK_MAX_BRL && Math.round(v * 100) === v * 100;

/**
 * Valida uma linha do painel. Devolve o campo inválido (para `invalid:<campo>`)
 * ou a linha normalizada: campos iguais ao padrão viram null (seguem o código).
 */
export function normalizeShopItemRow(input: Row): { row: Row } | { bad: string } {
  const id = String(input.id ?? "");
  const def = shopItemDefault(id);
  if (!def) return { bad: "id" };
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));

  let name: string | null = null;
  if (input.name != null && input.name !== "") {
    if (typeof input.name !== "string") return { bad: "name" };
    const n = input.name.trim();
    if (n.length < SHOP_ITEM_NAME_MIN || n.length > SHOP_ITEM_NAME_MAX) return { bad: "name" };
    name = n === def.name ? null : n;
  }
  if (input.active !== undefined && typeof input.active !== "boolean") return { bad: "active" };

  const row: Row = {
    id,
    name,
    rarity: null,
    cost_dc: null,
    dashi_coins: null,
    price_brl: null,
    active: input.active ?? true,
  };

  if (def.section === "pack") {
    const dc = num(input.dashi_coins);
    if (dc !== null && !isInt(dc, 1, SHOP_PACK_MAX_DC)) return { bad: "dashi_coins" };
    const brl = num(input.price_brl);
    if (brl !== null && !isBrl(brl)) return { bad: "price_brl" };
    if (input.rarity != null && input.rarity !== "") return { bad: "rarity" };
    if (input.cost_dc != null && input.cost_dc !== "") return { bad: "cost_dc" };
    row.dashi_coins = dc === def.dashiCoins ? null : dc;
    row.price_brl = brl === def.priceBrl ? null : brl;
  } else {
    if (input.rarity != null && input.rarity !== "") {
      if (!SHOP_ITEM_RARITIES.includes(input.rarity as ItemRarity)) return { bad: "rarity" };
      row.rarity = input.rarity === def.rarity ? null : input.rarity;
    }
    const cost = num(input.cost_dc);
    if (cost !== null && !isInt(cost, 0, SHOP_ITEM_MAX_PRICE)) return { bad: "cost_dc" };
    row.cost_dc = cost === def.costDashiCoins ? null : cost;
    if (input.dashi_coins != null && input.dashi_coins !== "") return { bad: "dashi_coins" };
    if (input.price_brl != null && input.price_brl !== "") return { bad: "price_brl" };
  }
  return { row };
}

/** Linhas de afd_shop_items → overrides (linha inválida vai para `rejected`). */
export function shopItemsFromRows(rows: Row[]): { overrides: ShopItemOverride[]; rejected: string[] } {
  const overrides: ShopItemOverride[] = [];
  const rejected: string[] = [];
  for (const r of rows) {
    const res = normalizeShopItemRow({
      ...r,
      // numeric do Postgres pode chegar como texto
      price_brl: r.price_brl == null ? null : Number(r.price_brl),
    });
    if ("bad" in res) {
      rejected.push(`shop_item:${String(r.id ?? "?")}`);
      continue;
    }
    const n = res.row;
    overrides.push({
      id: String(n.id),
      active: n.active !== false,
      ...(n.name != null ? { name: String(n.name) } : {}),
      ...(n.rarity != null ? { rarity: n.rarity as ItemRarity } : {}),
      ...(n.cost_dc != null ? { costDashiCoins: Number(n.cost_dc) } : {}),
      ...(n.dashi_coins != null ? { dashiCoins: Number(n.dashi_coins) } : {}),
      ...(n.price_brl != null ? { priceBrl: Number(n.price_brl) } : {}),
    });
  }
  return { overrides, rejected };
}

/** Busca rápida por id. */
export function overrideMap(list: ShopItemOverride[] | undefined): Map<string, ShopItemOverride> {
  return new Map((list ?? []).map((o) => [o.id, o]));
}

/** Item como o painel vê: padrão do código, o que mudou e o resultado. */
export interface AdminShopItem extends ShopItemDefault {
  /** Linha de afd_shop_items (null = tudo no padrão). */
  override: Row | null;
  effective: {
    name: string;
    rarity?: ItemRarity;
    costDashiCoins?: number;
    dashiCoins?: number;
    priceBrl?: number;
    active: boolean;
  };
}

export function adminShopItems(rows: Row[], prices: Record<string, number> = {}): AdminShopItem[] {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const ov = overrideMap(shopItemsFromRows(rows).overrides);
  return shopItemDefaults().map((d) => {
    const o = ov.get(d.id);
    const cost = d.costDashiCoins === undefined ? undefined : (o?.costDashiCoins ?? prices[d.id] ?? d.costDashiCoins);
    return {
      ...d,
      override: byId.get(d.id) ?? null,
      effective: {
        name: o?.name ?? d.name,
        ...(d.rarity ? { rarity: o?.rarity ?? d.rarity } : {}),
        ...(cost !== undefined ? { costDashiCoins: cost } : {}),
        ...(d.dashiCoins !== undefined ? { dashiCoins: o?.dashiCoins ?? d.dashiCoins } : {}),
        ...(d.priceBrl !== undefined ? { priceBrl: o?.priceBrl ?? d.priceBrl } : {}),
        active: o ? o.active : true,
      },
    };
  });
}
