import type { Aircraft } from "@afd/shared-types";

/**
 * Livreas do slot Paint.
 * - Tinta: o albedo do modelo é multiplicado por `tint` (serve em qualquer aeronave).
 * - Textura: troca o albedo inteiro por `texture` (só na aeronave `aircraft`).
 *   Pintadas no estúdio (skins/, aba Skins do painel Ops), publicadas na loja e
 *   carregadas pelo jogo via GET /skins.
 */
export interface JetSkin {
  id: string;
  label: string;
  tint: number;
  /** Sem valor: mantém o metal/rugosidade do próprio modelo. */
  metalness?: number;
  roughness?: number;
  /** Só existe nesta aeronave (skins de textura). */
  aircraft?: Aircraft;
  /** Albedo completo (WebP): Storage em produção, /skin-files/ da API em dev. */
  texture?: string;
  /** Miniatura para o seletor do hangar. */
  thumb?: string;
}

/** Acabamento da pintura de uma skin de textura (escolhido no estúdio). */
export type SkinFinish = "matte" | "satin" | "gloss" | "metallic";
export const SKIN_FINISHES: readonly SkinFinish[] = ["matte", "satin", "gloss", "metallic"];
export const SKIN_FINISH_LABEL: Record<SkinFinish, string> = {
  matte: "Fosco",
  satin: "Acetinado",
  gloss: "Brilhante",
  metallic: "Metálico",
};
/** Metal e rugosidade de cada acabamento (PBR do three.js). */
export const SKIN_FINISH_PBR: Record<SkinFinish, { metalness: number; roughness: number }> = {
  matte: { metalness: 0.04, roughness: 0.92 },
  satin: { metalness: 0.3, roughness: 0.5 },
  gloss: { metalness: 0.12, roughness: 0.14 },
  metallic: { metalness: 0.92, roughness: 0.26 },
};

export function isSkinFinish(v: unknown): v is SkinFinish {
  return typeof v === "string" && (SKIN_FINISHES as readonly string[]).includes(v);
}

/** Metal/rugosidade do acabamento; sem acabamento (ou inválido) mantém o do modelo. */
export function skinFinishPbr(finish: unknown): { metalness?: number; roughness?: number } {
  return isSkinFinish(finish) ? { ...SKIN_FINISH_PBR[finish] } : {};
}

/** Tintas do código. As skins de textura chegam do servidor (`upsertJetSkins`). */
const BUILT_IN_SKINS: readonly JetSkin[] = [
  { id: "factory", label: "FACTORY", tint: 0xffffff, metalness: 0.4, roughness: 0.48 },
  { id: "ghost", label: "GHOST", tint: 0xd5e2ea, metalness: 0.72, roughness: 0.22 },
  { id: "night", label: "NIGHT", tint: 0x243040, metalness: 0.55, roughness: 0.5 },
  { id: "desert", label: "DESERT", tint: 0xc6a15a, metalness: 0.32, roughness: 0.58 },
  { id: "crimson", label: "CRIMSON", tint: 0xc42832, metalness: 0.38, roughness: 0.4 },
];

/** Registro vivo: tintas do código + skins de textura publicadas no painel Ops. */
export const JET_SKINS: JetSkin[] = [...BUILT_IN_SKINS];

const BUILT_IN_IDS = new Set(BUILT_IN_SKINS.map((s) => s.id));

const listeners = new Set<() => void>();

/** Avisa quando o registro muda (o avião já montado reaplica a pintura). Devolve o "desligar". */
export function onJetSkinsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function changed(): void {
  for (const cb of [...listeners]) cb();
}

/** Adiciona ou troca skins de textura (por id). Tintas do código não são sobrescritas. */
export function upsertJetSkins(list: readonly JetSkin[]): void {
  upsertQuiet(list);
  changed();
}

function upsertQuiet(list: readonly JetSkin[]): void {
  for (const skin of list) {
    if (!skin.id || BUILT_IN_IDS.has(skin.id)) continue;
    const i = JET_SKINS.findIndex((s) => s.id === skin.id);
    if (i >= 0) JET_SKINS[i] = skin;
    else JET_SKINS.push(skin);
  }
}

/** Remove skins registradas em tempo de execução que passem no filtro. */
export function removeJetSkins(match: (skin: JetSkin) => boolean): void {
  for (let i = JET_SKINS.length - 1; i >= 0; i--) {
    const skin = JET_SKINS[i]!;
    if (!BUILT_IN_IDS.has(skin.id) && match(skin)) JET_SKINS.splice(i, 1);
  }
  changed();
}

export type JetSkinId = string;

/** Id de skin publicada no painel (loja): `skin_` + letras, números, `_` ou `-`. */
export const PUBLISHED_SKIN_RE = /^skin_[a-z0-9][a-z0-9_-]{1,47}$/;

/**
 * Id que pode ficar salvo no progresso: tinta conhecida ou skin publicada (que
 * talvez ainda não tenha chegado do servidor). O resto vira "factory".
 */
export function normalizeSkinId(id: unknown): string {
  if (typeof id !== "string") return "factory";
  if (PUBLISHED_SKIN_RE.test(id)) return id;
  return jetSkinById(id).id;
}

export function jetSkinById(id: string | undefined | null): JetSkin {
  return JET_SKINS.find((skin) => skin.id === id) ?? JET_SKINS[0]!;
}

/** A skin que de fato vai na aeronave: textura de outra aeronave cai para a de fábrica. */
export function jetSkinFor(id: string | undefined | null, aircraft: Aircraft): JetSkin {
  const skin = jetSkinById(id);
  if (skin.aircraft !== undefined && skin.aircraft !== aircraft) return JET_SKINS[0]!;
  return skin;
}

/** Skins de textura feitas para esta aeronave. */
export function textureSkinsFor(aircraft: Aircraft): JetSkin[] {
  return JET_SKINS.filter((skin) => skin.texture && skin.aircraft === aircraft);
}

export function jetSkinSwatch(id: string): string {
  const tint = jetSkinById(id).tint;
  return `#${tint.toString(16).padStart(6, "0")}`;
}
