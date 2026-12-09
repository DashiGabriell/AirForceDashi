import { Aircraft } from "./aircraft";

export const DECAL_SLOT_IDS = [
  "tail",
  "nose",
  "fuselage",
  "wing_wide",
  "wing_square",
] as const;

export type DecalSlotId = (typeof DECAL_SLOT_IDS)[number];

export interface DecalAnchor {
  /** Centro da caixa projetora, no espaço do modelo alinhado (nariz -Z, comp. 9 m). */
  position: [number, number, number];
  /** Normal apontando PARA FORA da superfície (em direção ao observador). */
  normal: [number, number, number];
  /** Rotação do decalque em volta da normal (graus), para alinhar com o avião. */
  roll: number;
  /** Tamanho máximo: largura × altura (m) — proporção do ponto (1:1 ou 2:1). */
  size: [number, number];
  /** Profundidade da caixa (m): grande o bastante para pegar a curva, pequena para não vazar. */
  depth: number;
}

/** Mapa de `AircraftId` (economia) para o enum `Aircraft` (jogo). */
export const AIRCRAFT_ENUM_BY_ID = {
  f22: Aircraft.F22_RAPTOR,
  f15: Aircraft.F15_EAGLE,
  f16: Aircraft.F16_FALCON,
  fa18: Aircraft.FA18_SUPER_HORNET,
  typhoon: Aircraft.TYPHOON,
  rafale: Aircraft.RAFALE,
  su35: Aircraft.SU35,
  f35: Aircraft.F35_LIGHTNING,
  f14: Aircraft.F14_TOMCAT,
  gripen: Aircraft.GRIPEN,
  mirage2000: Aircraft.MIRAGE_2000,
  f2: Aircraft.F2,
  mig29: Aircraft.MIG29,
  mig35: Aircraft.MIG35,
  su57: Aircraft.SU57,
  yf23: Aircraft.YF23,
  f4: Aircraft.F4_PHANTOM,
  su34: Aircraft.SU34,
  a10: Aircraft.A10,
  b2: Aircraft.B2,
  u2: Aircraft.U2,
} as const;

export type DecalAircraftId = keyof typeof AIRCRAFT_ENUM_BY_ID;

export const AIRCRAFT_ID_BY_ENUM: Record<Aircraft, DecalAircraftId> = {
  [Aircraft.F22_RAPTOR]: "f22",
  [Aircraft.F15_EAGLE]: "f15",
  [Aircraft.F16_FALCON]: "f16",
  [Aircraft.FA18_SUPER_HORNET]: "fa18",
  [Aircraft.TYPHOON]: "typhoon",
  [Aircraft.RAFALE]: "rafale",
  [Aircraft.SU35]: "su35",
  [Aircraft.F35_LIGHTNING]: "f35",
  [Aircraft.F14_TOMCAT]: "f14",
  [Aircraft.GRIPEN]: "gripen",
  [Aircraft.MIRAGE_2000]: "mirage2000",
  [Aircraft.F2]: "f2",
  [Aircraft.MIG29]: "mig29",
  [Aircraft.MIG35]: "mig35",
  [Aircraft.SU57]: "su57",
  [Aircraft.YF23]: "yf23",
  [Aircraft.F4_PHANTOM]: "f4",
  [Aircraft.SU34]: "su34",
  [Aircraft.A10]: "a10",
  [Aircraft.B2]: "b2",
  [Aircraft.U2]: "u2",
};

/** Espelha uma âncora lateral esquerda (-X) para a direita (+X). */
function mirrorX(a: DecalAnchor): DecalAnchor {
  return {
    position: [-a.position[0], a.position[1], a.position[2]],
    normal: [-a.normal[0], a.normal[1], a.normal[2]],
    roll: -a.roll,
    size: [a.size[0], a.size[1]],
    depth: a.depth,
  };
}

function bothSides(left: DecalAnchor): [DecalAnchor, DecalAnchor] {
  return [left, mirrorX(left)];
}

interface JetCoords {
  wing: [number, number, number];
  tail?: [number, number, number];
  tailNormal?: [number, number, number];
  noseY: number;
  fuse?: [number, number, number];
  wingSize?: number;
}

/** Constrói as âncoras a partir das coordenadas reais medidas no GLB alinhado. */
function makeJetAnchors(c: JetCoords): Partial<Record<DecalSlotId, DecalAnchor[]>> {
  const ws = c.wingSize ?? 1.25;
  const out: Partial<Record<DecalSlotId, DecalAnchor[]>> = {
    nose: [
      {
        position: [0, c.noseY, -3.05],
        normal: [0, 0.96, -0.28],
        roll: 0,
        size: [0.8, 0.8],
        depth: 0.9,
      },
    ],
    wing_wide: [
      {
        position: c.wing,
        normal: [0, 1, 0],
        roll: 0,
        size: [ws * 1.65, ws * 0.825],
        depth: 0.9,
      },
    ],
    wing_square: [
      {
        position: c.wing,
        normal: [0, 1, 0],
        roll: 0,
        size: [ws, ws],
        depth: 0.9,
      },
    ],
  };

  if (c.tail) {
    const isCenter = Math.abs(c.tail[0]) < 0.15;
    out.tail = bothSides({
      position: isCenter ? [-0.08, c.tail[1], c.tail[2]] : c.tail,
      normal: c.tailNormal ?? [-1, 0, 0],
      roll: 0,
      size: [0.95, 0.95],
      depth: isCenter ? 0.6 : 0.9,
    });
  }

  if (c.fuse) {
    out.fuselage = bothSides({
      position: c.fuse,
      normal: [-1, 0, 0],
      roll: 0,
      size: [1.55, 0.78],
      depth: 1.0,
    });
  }

  return out;
}

/**
 * Pontos de aplicação de decalques por aeronave (coordenadas medidas dos GLBs
 * após `alignAirframe`: nariz em -Z, comprimento 9 m, centro na origem).
 * Use `?dev=decals` para calibrar visualmente qualquer aeronave.
 */
export const DECAL_ANCHORS: Partial<
  Record<Aircraft, Partial<Record<DecalSlotId, DecalAnchor[]>>>
> = {
  [Aircraft.F22_RAPTOR]: makeJetAnchors({
    wing: [-2.02, -0.44, 1.55],
    tail: [-1.25, 0.72, 2.93],
    tailNormal: [-0.92, 0.38, 0],
    noseY: 0.24,
    fuse: [-0.72, -0.45, -1.3],
    wingSize: 1.35,
  }),
  [Aircraft.F15_EAGLE]: makeJetAnchors({
    wing: [-1.45, -0.52, 0.74],
    tail: [-0.79, 1.03, 3.83],
    noseY: 0.19,
    fuse: [-0.69, -0.77, -1.3],
    wingSize: 1.3,
  }),
  [Aircraft.F16_FALCON]: makeJetAnchors({
    wing: [-2.07, -0.54, 1.77],
    tail: [0, 1.18, 4.12],
    noseY: -0.22,
    fuse: [-0.58, -0.6, -1.3],
  }),
  [Aircraft.FA18_SUPER_HORNET]: makeJetAnchors({
    wing: [-2.12, -0.4, 1.39],
    tail: [-0.84, 0.81, 3.16],
    tailNormal: [-0.94, 0.34, 0],
    noseY: -0.17,
    fuse: [-0.66, -0.32, -1.3],
  }),
  [Aircraft.TYPHOON]: makeJetAnchors({
    wing: [-1.85, -0.9, 1.46],
    tail: [0, 1.1, 4.38],
    noseY: 0.07,
    fuse: [-0.79, -0.9, -1.3],
  }),
  [Aircraft.RAFALE]: makeJetAnchors({
    wing: [-1.95, -0.93, 1.49],
    tail: [0, 1.05, 4.03],
    noseY: -0.14,
    fuse: [-1.04, -0.9, -1.3],
  }),
  [Aircraft.SU35]: makeJetAnchors({
    wing: [-1.78, -0.39, 1.06],
    tail: [-0.88, 0.62, 3.04],
    noseY: 0.19,
    fuse: [-0.54, -0.32, -1.3],
  }),
  [Aircraft.F35_LIGHTNING]: makeJetAnchors({
    wing: [-2.63, -0.43, 1.63],
    tail: [-1.35, 1.14, 3.84],
    tailNormal: [-0.92, 0.38, 0],
    noseY: -0.1,
    fuse: [-0.77, -0.79, -1.3],
  }),
  [Aircraft.F14_TOMCAT]: makeJetAnchors({
    wing: [-2.76, -0.1, 1.59],
    tail: [-0.78, 0.99, 4.23],
    noseY: 0.29,
    fuse: [-0.81, -0.2, -1.3],
  }),
  [Aircraft.GRIPEN]: makeJetAnchors({
    wing: [-1.51, -0.72, 1.5],
    tail: [0, 0.65, 3.18],
    noseY: -0.39,
    fuse: [-0.6, -0.59, -1.3],
  }),
  [Aircraft.MIRAGE_2000]: makeJetAnchors({
    wing: [-1.61, -1.05, 1.7],
    tail: [0, 0.92, 3.75],
    noseY: -0.35,
    fuse: [-0.57, -0.83, -1.3],
  }),
  [Aircraft.F2]: makeJetAnchors({
    wing: [-2.37, -0.57, 0.88],
    tail: [0, 1.11, 4.08],
    noseY: -0.24,
    fuse: [-0.66, -0.62, -1.3],
  }),
  [Aircraft.MIG29]: makeJetAnchors({
    wing: [-1.91, -0.51, 1.76],
    tail: [-0.98, 0.63, 3.64],
    noseY: -0.03,
    fuse: [-0.58, -0.37, -1.3],
  }),
  [Aircraft.MIG35]: makeJetAnchors({
    wing: [-1.98, -0.4, 1.97],
    tail: [-0.99, 0.62, 3.68],
    noseY: 0.05,
    fuse: [-0.57, -0.33, -1.3],
  }),
  [Aircraft.SU57]: makeJetAnchors({
    wing: [-1.93, -0.3, 2.4],
    tail: [-1.43, 0.45, 3.29],
    tailNormal: [-0.9, 0.43, 0],
    noseY: 0.32,
    fuse: [-0.99, -0.33, -1.3],
  }),
  [Aircraft.YF23]: makeJetAnchors({
    wing: [-1.82, -0.31, 1.31],
    tail: [-2.21, 0.67, 3.72],
    tailNormal: [-0.82, 0.57, 0],
    noseY: 0.22,
    fuse: [-0.93, -0.41, -1.3],
  }),
  [Aircraft.F4_PHANTOM]: makeJetAnchors({
    wing: [-1.57, -0.67, 0.46],
    tail: [0, 0.73, 3.81],
    noseY: -0.08,
    fuse: [-0.85, -0.58, -1.3],
  }),
  [Aircraft.SU34]: makeJetAnchors({
    wing: [-1.67, -0.42, 1.34],
    tail: [-0.79, 0.57, 2.69],
    noseY: -0.06,
    fuse: [-0.88, -0.25, -1.3],
  }),
  [Aircraft.A10]: makeJetAnchors({
    wing: [-3.05, -0.5, 0.09],
    tail: [-1.44, 0.73, 3.5],
    noseY: 0.47,
    fuse: [-2.58, -0.65, -1.3],
    wingSize: 1.4,
  }),
  // B-2 Spirit é asa voadora: sem estabilizador vertical (tail) nem fuselagem lateral.
  [Aircraft.B2]: makeJetAnchors({
    wing: [-6.67, -0.1, 2.01],
    noseY: 0.7,
    wingSize: 1.6,
  }),
  [Aircraft.U2]: makeJetAnchors({
    wing: [-4.41, -0.61, 0.78],
    tail: [0, 1.07, 4.13],
    noseY: -0.19,
    fuse: [-1.63, -0.58, -1.3],
    wingSize: 1.4,
  }),
};

export function aircraftDecalAnchors(
  aircraft: Aircraft,
  slot: DecalSlotId,
): readonly DecalAnchor[] {
  return DECAL_ANCHORS[aircraft]?.[slot] ?? [];
}

export function aircraftSupportsDecalSlot(
  aircraft: Aircraft,
  slot: DecalSlotId,
): boolean {
  return aircraftDecalAnchors(aircraft, slot).length > 0;
}

export function aircraftDecalSlots(aircraft: Aircraft): DecalSlotId[] {
  const entry = DECAL_ANCHORS[aircraft];
  if (!entry) return [];
  return DECAL_SLOT_IDS.filter((s) => (entry[s]?.length ?? 0) > 0);
}

export function aircraftForDecalSlot(slot: DecalSlotId): Aircraft[] {
  const out: Aircraft[] = [];
  for (const id of Object.keys(DECAL_ANCHORS)) {
    const aircraft = Number(id) as Aircraft;
    if ((DECAL_ANCHORS[aircraft]?.[slot]?.length ?? 0) > 0) out.push(aircraft);
  }
  return out;
}
