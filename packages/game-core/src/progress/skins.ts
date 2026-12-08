import { Aircraft } from "@afd/shared-types";

/**
 * Livreas do slot Paint.
 * - Tinta: o albedo do modelo é multiplicado por `tint` (serve em qualquer aeronave).
 * - Textura: troca o albedo inteiro por `texture` (só na aeronave `aircraft`).
 *   Geradas pela skill `skin-textura` em `apps/web/public/models/skins/`.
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
  /** Albedo completo, servido de `apps/web/public`. */
  texture?: string;
  /** Miniatura para o seletor do hangar. */
  thumb?: string;
}

export const JET_SKINS: readonly JetSkin[] = [
  { id: "factory", label: "FACTORY", tint: 0xffffff, metalness: 0.4, roughness: 0.48 },
  { id: "ghost", label: "GHOST", tint: 0xd5e2ea, metalness: 0.72, roughness: 0.22 },
  { id: "night", label: "NIGHT", tint: 0x243040, metalness: 0.55, roughness: 0.5 },
  { id: "desert", label: "DESERT", tint: 0xc6a15a, metalness: 0.32, roughness: 0.58 },
  { id: "crimson", label: "CRIMSON", tint: 0xc42832, metalness: 0.38, roughness: 0.4 },
  // --- skins de textura (skill skin-textura) ---
  {
    id: "f22-teste",
    label: "Teste",
    tint: 0xffffff,
    aircraft: Aircraft.F22_RAPTOR,
    texture: "/models/skins/f22_teste.webp",
    thumb: "/models/skins/f22_teste_thumb.webp",
  },
];

export type JetSkinId = string;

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
