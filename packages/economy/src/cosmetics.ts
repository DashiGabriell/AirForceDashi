/**
 * Cosméticos de imagem publicados pelo painel Ops (página Cosméticos):
 * molduras do retrato do piloto, emblemas (montados em camadas no painel) e
 * decalques da aeronave.
 *
 * Mesma família das skins: cada um é um item da loja (kind "frame" | "emblem" | "decal"),
 * com raridade, preço em DC e versão. As imagens (PNG com transparência +
 * miniatura) ficam no Storage, com nome versionado — editar nunca apaga o
 * arquivo que um jogo aberto ainda usa. Tabela: afd_cosmetics
 * (20261209120000_afd_cosmetics.sql).
 *
 * As especificações (tamanho, proporção, margem) ficam aqui para o painel
 * orientar e conferir a imagem e a API recusar o que fugir delas.
 */
import type { ItemCatalogEntry, ItemRarity } from "./schemas";

type Row = Record<string, unknown>;

export const COSMETIC_KINDS = ["frame", "emblem", "decal"] as const;
export type CosmeticKind = (typeof COSMETIC_KINDS)[number];
export const isCosmeticKind = (v: unknown): v is CosmeticKind =>
  typeof v === "string" && (COSMETIC_KINDS as readonly string[]).includes(v);

/**
 * Prefixo do id por tipo (não colide com frame_/decal_ do catálogo do código).
 * Emblema usa emb_, o mesmo dos emblemas do código: o painel recusa id que já
 * exista no catálogo (emb_star, emb_pioneer…).
 */
export const COSMETIC_ID_PREFIX: Record<CosmeticKind, string> = { frame: "frm_", emblem: "emb_", decal: "dcl_" };
export const COSMETIC_ID_RE = /^(frm|emb|dcl)_[a-z0-9][a-z0-9_-]{1,47}$/;
export const COSMETIC_RARITIES: ItemRarity[] = ["common", "rare", "epic", "legendary"];
export const COSMETIC_MAX_PRICE = 100_000;
/**
 * Teto do PNG enviado (o corpo da API na Vercel aceita ~4,5 MB, e base64
 * aumenta 1/3). Arte de cores chapadas fica bem abaixo disso.
 */
export const COSMETIC_MAX_FILE_BYTES = 3 * 1024 * 1024;
export const COSMETIC_THUMB_SIZE = 256;

// ── Especificações das imagens ──────────────────────────────────────

/**
 * Moldura: PNG quadrado com o miolo transparente. O retrato do piloto fica na
 * abertura central; a moldura é desenhada por cima, sem esticar nada.
 */
export const FRAME_SPEC = {
  /** Tamanho ideal (e o que é enviado: o painel reduz o que vier maior). */
  size: 1024,
  /** Menor lado aceito. */
  minSize: 512,
  /** Abertura (fração do lado) onde o retrato aparece. */
  opening: { min: 0.4, max: 0.9, default: 0.72 },
} as const;

/**
 * Emblema: arte quadrada montada em camadas no painel (formas, texto, imagem),
 * exportada como PNG transparente. Aparece no cartão do piloto e na lateral da
 * cauda (prévia 3D do Hangar).
 */
export const EMBLEM_SPEC = {
  size: 1024,
  minSize: 512,
  /** Camadas guardadas para reeditar. */
  maxLayers: 24,
  /** Tamanho máximo das camadas guardadas (JSON, com as imagens próprias). */
  maxLayersChars: 900_000,
} as const;

/** Formato do furo: o retrato é recortado nele (redondo não deixa cantos para fora). */
export const FRAME_SHAPES = ["round", "square"] as const;
export type FrameShape = (typeof FRAME_SHAPES)[number];
export const isFrameShape = (v: unknown): v is FrameShape => v === "round" || v === "square";

/**
 * Decalque: PNG reto (sem perspectiva), fundo transparente, ~5% de margem.
 * Uma imagem só serve aos dois lados; o jogo corrige texto espelhado.
 */
export const DECAL_SLOTS = [
  { id: "tail", label: "Cauda (E/D)", width: 1024, height: 1024, bothSides: true },
  { id: "nose", label: "Nariz", width: 1024, height: 1024, bothSides: false },
  { id: "fuselage", label: "Fuselagem lateral (E/D)", width: 2048, height: 1024, bothSides: true },
  { id: "wing_wide", label: "Asa — faixa (2:1)", width: 2048, height: 1024, bothSides: false },
  { id: "wing_square", label: "Asa — quadrado (1:1)", width: 1024, height: 1024, bothSides: false },
] as const;
export type DecalSlotId = (typeof DECAL_SLOTS)[number]["id"];
export const isDecalSlotId = (v: unknown): v is DecalSlotId => DECAL_SLOTS.some((s) => s.id === v);
export const decalSlot = (id: DecalSlotId) => DECAL_SLOTS.find((s) => s.id === id)!;

export const DECAL_SPEC = {
  /** Menor lado aceito. */
  minShortSide: 512,
  /** Borda transparente pedida (fração do lado). */
  margin: 0.05,
  /** Traço mínimo e altura mínima de texto, em px numa imagem de 1024. */
  minStrokePx: 8,
  minTextPx: 80,
} as const;

/** Proporção esperada (largura/altura) e tamanho ideal de cada tipo/ponto. */
export function cosmeticTarget(kind: CosmeticKind, slot?: DecalSlotId): { width: number; height: number; minShort: number } {
  if (kind === "frame") return { width: FRAME_SPEC.size, height: FRAME_SPEC.size, minShort: FRAME_SPEC.minSize };
  if (kind === "emblem") return { width: EMBLEM_SPEC.size, height: EMBLEM_SPEC.size, minShort: EMBLEM_SPEC.minSize };
  const s = decalSlot(slot ?? "tail");
  return { width: s.width, height: s.height, minShort: DECAL_SPEC.minShortSide };
}

// ── Definições publicadas ───────────────────────────────────────────

export interface PublishedCosmeticDef {
  id: string;
  kind: CosmeticKind;
  name: string;
  rarity: ItemRarity;
  costDashiCoins: number;
  image: string;
  thumb: string;
  /** Sobe a cada imagem nova (o jogador que comprou recebe a atualização). */
  version: number;
  /** Moldura: abertura do retrato (fração do lado). */
  opening?: number;
  /** Moldura: formato do furo. */
  shape?: FrameShape;
  /** Decalque: ponto de aplicação. */
  slot?: DecalSlotId;
  /** Decalque: arte em tons de cinza, tingida pelo jogo. */
  tintable?: boolean;
  /** False quando tirado da loja (mantido para quem já comprou). */
  active?: boolean;
  /** Data de publicação no banco (ISO). */
  createdAt?: string;
}

export type CosmeticShopItem = ItemCatalogEntry & { thumb: string; createdAt?: string };

export function cosmeticShopItem(c: PublishedCosmeticDef): CosmeticShopItem {
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    rarity: c.rarity,
    costCredits: 0,
    costDashiCoins: c.costDashiCoins,
    combatEffect: false,
    thumb: c.thumb,
    ...(c.createdAt ? { createdAt: c.createdAt } : {}),
  };
}

/** Decalques liberados para venda na loja e aplicação nas aeronaves. */
export const DECALS_FOR_SALE = true;
export const isCosmeticSellable = (kind: CosmeticKind): boolean => kind !== "decal" || DECALS_FOR_SALE;

export function isCosmeticUrl(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length > 0 &&
    v.length <= 600 &&
    (v.startsWith("/") || /^https:\/\//.test(v) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(v))
  );
}

function metaOf(r: Row): Row {
  const m = r.meta;
  return m && typeof m === "object" && !Array.isArray(m) ? (m as Row) : {};
}

export const isFrameOpening = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= FRAME_SPEC.opening.min && v <= FRAME_SPEC.opening.max;

/**
 * Linhas válidas → definições do jogo (inválidas vão para `rejected`).
 * Linhas com `active === false` também entram marcadas com `active: false`
 * para que itens tirados da loja continuem desenhando em quem já comprou;
 * a vitrine da loja filtra por `active !== false`.
 */
export function cosmeticsFromRows(rows: Row[]): { cosmetics: PublishedCosmeticDef[]; rejected: string[] } {
  const cosmetics: PublishedCosmeticDef[] = [];
  const rejected: string[] = [];
  for (const r of rows) {
    const active = r.active !== false;
    const id = String(r.id ?? "");
    const kind = r.kind;
    const cost = Number(r.cost_dc);
    const version = Number(r.version ?? 1);
    const meta = metaOf(r);
    const ok =
      COSMETIC_ID_RE.test(id) &&
      isCosmeticKind(kind) &&
      id.startsWith(COSMETIC_ID_PREFIX[kind]) &&
      isCosmeticSellable(kind) &&
      typeof r.name === "string" &&
      r.name.trim().length > 0 &&
      COSMETIC_RARITIES.includes(r.rarity as ItemRarity) &&
      Number.isInteger(cost) &&
      cost >= 0 &&
      cost <= COSMETIC_MAX_PRICE &&
      Number.isInteger(version) &&
      version >= 1 &&
      isCosmeticUrl(r.image_url) &&
      isCosmeticUrl(r.thumb_url) &&
      (kind !== "frame" || isFrameOpening(meta.opening)) &&
      (kind !== "decal" || isDecalSlotId(meta.slot));
    if (!ok) {
      if (active) rejected.push(`cosmetic:${id || "?"}`);
      continue;
    }
    cosmetics.push({
      id,
      kind,
      name: String(r.name).trim(),
      rarity: r.rarity as ItemRarity,
      costDashiCoins: cost,
      image: String(r.image_url),
      thumb: String(r.thumb_url),
      version,
      active,
      ...(typeof r.created_at === "string" && Number.isFinite(Date.parse(r.created_at)) ? { createdAt: r.created_at } : {}),
      ...(kind === "frame" ? { opening: meta.opening as number, shape: meta.shape === "square" ? "square" : "round" } : {}),
      ...(kind === "decal" ? { slot: meta.slot as DecalSlotId, tintable: meta.tintable === true } : {}),
    });
  }
  cosmetics.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  return { cosmetics, rejected };
}

// ── Conferência do arquivo (o servidor não confia no painel) ────────

export interface PngInfo {
  width: number;
  height: number;
  /** Tipo de cor do IHDR: 6 = RGBA (o que o painel sempre gera). */
  colorType: number;
}

/** Lê o cabeçalho de um PNG; null se não for PNG ou passar do limite. */
export function readPng(bytes: Uint8Array): PngInfo | null {
  if (bytes.length < 33 || bytes.length > COSMETIC_MAX_FILE_BYTES) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => bytes[i] === b)) return null;
  const tag = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (tag !== "IHDR") return null;
  const u32 = (o: number) => ((bytes[o]! << 24) | (bytes[o + 1]! << 16) | (bytes[o + 2]! << 8) | bytes[o + 3]!) >>> 0;
  const width = u32(16);
  const height = u32(20);
  if (!width || !height) return null;
  return { width, height, colorType: bytes[25]! };
}

/**
 * Imagem principal dentro da especificação: PNG RGBA, proporção do tipo/ponto
 * (±1%), menor lado ≥ mínimo e nunca maior que o tamanho ideal.
 * Devolve o motivo da recusa ou null.
 */
export function checkCosmeticImage(bytes: Uint8Array, kind: CosmeticKind, slot?: DecalSlotId): string | null {
  const png = readPng(bytes);
  if (!png) return "not_png";
  if (png.colorType !== 6) return "no_alpha";
  const t = cosmeticTarget(kind, slot);
  if (Math.abs(png.width / png.height - t.width / t.height) > 0.01) return "aspect";
  if (Math.min(png.width, png.height) < t.minShort) return "too_small";
  if (png.width > t.width || png.height > t.height) return "too_big";
  return null;
}

export function checkCosmeticThumb(bytes: Uint8Array): string | null {
  const png = readPng(bytes);
  if (!png) return "not_png";
  if (png.width > COSMETIC_THUMB_SIZE * 2 || png.height > COSMETIC_THUMB_SIZE * 2) return "too_big";
  return null;
}
