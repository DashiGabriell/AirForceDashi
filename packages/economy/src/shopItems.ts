/**
 * Itens da loja no painel Ops.
 *
 * Cosméticos e premium continuam no código (ITEM_CATALOG, PREMIUM_CATALOG).
 * O painel grava só o que mudou em afd_shop_items: nome, raridade, preço e
 * se o item está à venda. Sem linha = valores do código. Apagar a linha
 * restaura o padrão.
 *
 * Pacote de Dashi Coin e o passe premium são o produto inteiro: a linha do
 * banco é a única fonte. Sem linha, a loja não vende. Apagar remove o produto.
 * Skins publicadas têm a própria tabela (afd_skins, aba Skins).
 */
import { ITEM_CATALOG } from "./catalog";
import { PREMIUM_CATALOG } from "./monetization";
import type { ItemRarity } from "./schemas";

type Row = Record<string, unknown>;

/** Onde o item aparece na loja do jogo. */
export type ShopItemSection = "cosmetic" | "premium" | "pack" | "pass";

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
  /** Produto vendido em reais. Ausente = ajuste de um item do código. */
  product?: "pack" | "pass";
  /** Pacote: uma compra por conta. */
  oneTime?: boolean;
  createdAt?: string;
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
  ];
}

export function shopItemDefault(id: string): ShopItemDefault | undefined {
  return shopItemDefaults().find((d) => d.id === id);
}

const isInt = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Preço em reais com no máximo 2 casas. `min` em reais (pacote novo: R$ 1, o mínimo da InfinitePay). */
const isBrl = (v: unknown, min = SHOP_PACK_MIN_BRL) => {
  if (typeof v !== "number" || !Number.isFinite(v)) return false;
  const cents = Math.round(v * 100);
  if (Math.abs(v * 100 - cents) > 1e-6) return false;
  const brl = cents / 100;
  return brl >= min && brl <= SHOP_PACK_MAX_BRL;
};

const brlAmount = (v: number) => Math.round(v * 100) / 100;

/** Id de um produto do banco: não pode ser um item que já existe no código. */
const MONEY_PRODUCT_ID = /^[a-z][a-z0-9_]{1,58}$/;

export function isMoneyProductId(id: string): boolean {
  return MONEY_PRODUCT_ID.test(id) && !shopItemDefault(id);
}

/**
 * Valida uma linha do painel. Devolve o campo inválido (para `invalid:<campo>`)
 * ou a linha normalizada: campos iguais ao padrão viram null (seguem o código).
 */
function moneyKind(input: Row): "pack" | "pass" | null {
  if (input.kind === "pack" || input.kind === "pass") return input.kind;
  const hasCoins = input.dashi_coins != null && input.dashi_coins !== "";
  const hasCost = input.cost_dc != null && input.cost_dc !== "";
  if (hasCoins && !hasCost) return "pack";
  if (hasCost && !hasCoins) return "pass";
  return null;
}

/** Pacote ou passe gravado por inteiro. Não há valor de código para herdar. */
function normalizeMoneyProduct(input: Row, id: string): { row: Row } | { bad: string } {
  if (!isMoneyProductId(id)) return { bad: "id" };
  const kind = moneyKind(input);
  if (!kind) return { bad: "kind" };
  if (typeof input.name !== "string") return { bad: "name" };
  const name = input.name.trim();
  if (name.length < SHOP_ITEM_NAME_MIN || name.length > SHOP_ITEM_NAME_MAX) return { bad: "name" };
  if (input.active !== undefined && typeof input.active !== "boolean") return { bad: "active" };
  if (input.rarity != null && input.rarity !== "") return { bad: "rarity" };
  if (input.one_time !== undefined && typeof input.one_time !== "boolean") return { bad: "one_time" };
  const num = (v: unknown) => (v === "" || v == null ? null : Number(v));
  const rawBrl = num(input.price_brl);
  if (rawBrl === null || !isBrl(rawBrl, 1)) return { bad: "price_brl" };
  const row: Row = {
    id,
    name,
    rarity: null,
    kind,
    cost_dc: null,
    dashi_coins: null,
    price_brl: brlAmount(rawBrl),
    one_time: false,
    active: input.active ?? true,
  };
  if (kind === "pack") {
    if (input.cost_dc != null && input.cost_dc !== "") return { bad: "cost_dc" };
    const dc = num(input.dashi_coins);
    if (dc === null || !isInt(dc, 1, SHOP_PACK_MAX_DC)) return { bad: "dashi_coins" };
    row.dashi_coins = dc;
    row.one_time = input.one_time === true;
  } else {
    if (input.one_time === true) return { bad: "one_time" };
    if (input.dashi_coins != null && input.dashi_coins !== "") return { bad: "dashi_coins" };
    const dc = num(input.cost_dc);
    if (dc === null || !isInt(dc, 1, SHOP_ITEM_MAX_PRICE)) return { bad: "cost_dc" };
    row.cost_dc = dc;
  }
  return { row };
}

export function normalizeShopItemRow(input: Row): { row: Row } | { bad: string } {
  const id = String(input.id ?? "").trim();
  const def = shopItemDefault(id);
  if (input.create === true && def) return { bad: "id" };
  if (!def) return normalizeMoneyProduct(input, id);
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

  if (def.section === "pack" || def.section === "pass") {
    const rawBrl = num(input.price_brl);
    if (rawBrl !== null && !isBrl(rawBrl)) return { bad: "price_brl" };
    const brl = rawBrl === null ? null : brlAmount(rawBrl);
    if (input.rarity != null && input.rarity !== "") return { bad: "rarity" };
    row.price_brl = brl === def.priceBrl ? null : brl;
    if (def.section === "pack") {
      const dc = num(input.dashi_coins);
      if (dc !== null && !isInt(dc, 1, SHOP_PACK_MAX_DC)) return { bad: "dashi_coins" };
      if (input.cost_dc != null && input.cost_dc !== "") return { bad: "cost_dc" };
      row.dashi_coins = dc === def.dashiCoins ? null : dc;
    } else {
      const dc = num(input.cost_dc);
      if (dc !== null && !isInt(dc, 1, SHOP_ITEM_MAX_PRICE)) return { bad: "cost_dc" };
      if (input.dashi_coins != null && input.dashi_coins !== "") return { bad: "dashi_coins" };
      row.cost_dc = dc === def.costDashiCoins ? null : dc;
    }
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
    const id = String(n.id);
    if (!shopItemDefault(id)) {
      const product = n.kind === "pack" || n.kind === "pass" ? n.kind : null;
      if (!product || n.name == null || n.price_brl == null) {
        rejected.push(`shop_item:${id}`);
        continue;
      }
      overrides.push({
        id,
        name: String(n.name),
        priceBrl: Number(n.price_brl),
        active: n.active !== false,
        product,
        ...(product === "pack"
          ? {
              dashiCoins: Number(n.dashi_coins),
              ...(n.one_time === true ? { oneTime: true } : {}),
            }
          : { costDashiCoins: Number(n.cost_dc) }),
        ...(typeof r.created_at === "string" ? { createdAt: r.created_at } : {}),
      });
      continue;
    }
    overrides.push({
      id,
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
  /** true = pacote criado no painel (apagar remove; não há preço de código). */
  custom?: boolean;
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
  const parsed = shopItemsFromRows(rows);
  const ov = overrideMap(parsed.overrides);
  const defaults = shopItemDefaults().map((d) => {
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
  const money = parsed.overrides
    .filter((o) => (o.product === "pack" || o.product === "pass") && o.name != null && o.priceBrl != null)
    .slice()
    .sort((a, b) => {
      if (a.product !== b.product) return a.product === "pack" ? -1 : 1;
      return (a.priceBrl ?? 0) - (b.priceBrl ?? 0) || a.id.localeCompare(b.id);
    })
    .map((o): AdminShopItem => {
      const name = o.name ?? o.id;
      const price = o.priceBrl != null ? { priceBrl: o.priceBrl } : {};
      if (o.product === "pass") {
        const cost = o.costDashiCoins != null ? { costDashiCoins: o.costDashiCoins } : {};
        return {
          id: o.id,
          section: "pass",
          kind: "pass",
          name,
          ...cost,
          ...price,
          override: byId.get(o.id) ?? null,
          effective: { name, active: o.active, ...cost, ...price },
        };
      }
      const coins = o.dashiCoins != null ? { dashiCoins: o.dashiCoins } : {};
      return {
        id: o.id,
        section: "pack",
        kind: "pack",
        name,
        ...coins,
        ...price,
        ...(o.oneTime ? { oneTime: true } : {}),
        override: byId.get(o.id) ?? null,
        effective: { name, active: o.active, ...coins, ...price },
      };
    });
  return [...defaults, ...money];
}
