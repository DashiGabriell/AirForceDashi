import type { PlaceOfInterest } from "./places";

/**
 * São Paulo, cidade real em escala 1:1 (docs/SaoPaulo/todo-sao-paulo.md, §3).
 * Fonte única das constantes: gerador (tools/sao-paulo) e jogo leem daqui.
 * Eixos: +X leste, +Z sul, +Y cima. Origem na Praça da Sé.
 */
export const SP_ORIGIN = { lat: -23.55052, lon: -46.63331 } as const;
export const SP_HALF = 20_000;
export const SP_GRID_N = 2049;
export const SP_STEP = (2 * SP_HALF) / (SP_GRID_N - 1); // 19.53125
export const SP_H_MAX = 1400;
export const SP_MARGIN = 1800;
export const SP_SPAWN = { x: 0, z: -5000, heading: Math.PI } as const;
export const SP_START_ALT = 1400;
export const SP_CLOUD_DECK = { min: 2300, max: 3500 } as const;
export const SP_MESH_STRIDE = { low: 4, medium: 2, high: 2, ultra: 2 } as const;
export const SP_APRON_OUTER = 60_000;
export const SP_MANIFEST_VERSION = 1;

/** Zona por nó (u8). Ordem de pintura: água > aeroporto > parque > urbano. */
export const SP_ZONE = { WATER: 0, PARK: 1, URBAN: 2, AIRPORT: 3 } as const;
/**
 * Cor do chão por zona (sRGB). Levemente fria de propósito: o sol do céu é
 * quente (0xffe6c8) e, somado ao hemisfério, ilumina com ~1,5× mais vermelho
 * que azul. Um cinza neutro aqui saía cáqui/marrom em voo; com este tom, o
 * urbano chega à tela como cinza neutro (~103,103,104).
 */
export const SP_GROUND_RGB: Readonly<Record<number, readonly [number, number, number]>> = {
  0: [38, 54, 60],
  1: [56, 116, 72],
  2: [104, 114, 128],
  3: [122, 132, 148],
};

// ---- Vias ----
export const SP_ROAD_KINDS = ["motorway", "trunk", "primary", "motorway_link", "trunk_link"] as const;
export type SpRoadKind = (typeof SP_ROAD_KINDS)[number];
export const SP_LANE_WIDTH = 3.5;
export const SP_SHOULDER = 0.75;
export const SP_DEFAULT_LANES = { motorway: 3, trunk: 3, primary_oneway: 2, primary_twoway: 4, link: 1 } as const;
export const SP_ROAD_LIFT = 0.25;
export const SP_ROAD_SKIRT = 2.5;
export const SP_ROAD_SAMPLE = { flat: 20, rough: 8, roughDelta: 1 } as const;
export const SP_ROAD_PROFILE_RADIUS = 15;
export const SP_JUNCTION_FADE = 1.5;
export const SP_ROAD_SECTOR = 8_000;

// ---- Pontes e viadutos ----
export const SP_BRIDGE_CLEAR_WATER = 8;
export const SP_BRIDGE_CLEAR_ROAD = 6;
export const SP_BRIDGE_MAX_GRADE = 0.06;
export const SP_DECK_THICKNESS = 1.6;
export const SP_PARAPET = { h: 1.1, w: 0.4 } as const;
export const SP_PIER = { w: 2.4, d: 2.4, spacing: 35, minHeight: 3 } as const;
export const SP_DECK_PIECE = 30;

// ---- Postes das vias expressas (B5) ----
/** Espaçamento ao longo da via, altura do mastro e comprimento do braço (m). */
export const SP_POLE = { spacing: 40, height: 11, arm: 3.2, offset: 1.2 } as const;

// ---- Água ----
export const SP_RIVER_WIDTH = { major: 90, other: 30 } as const;
export const SP_MAJOR_RIVERS = ["Tietê", "Pinheiros", "Tamanduateí"] as const;
export const SP_RIVER_BANK_DROP = 3;
export const SP_RIVER_BED_DEPTH = 4;
export const SP_WALL_TOP = 1.0;
export const SP_LAKE_BANK_DROP = 0.5;
export const SP_LAKE_BED_DEPTH = 3;
export const SP_WATER_EDGE_MAX = 60;
export const SP_LAKE_MIN_AREA = 20_000;

// ---- Cores (sRGB) ----
export const SP_ASPHALT_RGB = { highway: "#34373b", primary: "#45484c" } as const;
export const SP_MARK_WHITE = "#e8e6df";
export const SP_MARK_YELLOW = "#e2b23a";
export const SP_CONCRETE_RGB = "#9a978f";
export const SP_WATER_RGB = {
  river: { deep: "#33473d", shallow: "#566a55" },
  lake: { deep: "#22465c", shallow: "#3d6a80" },
} as const;

// ---- Prédios ----
export const SP_BUILDING_PALETTE = [0x8a95a5, 0x9aa3ad, 0x7c8796, 0xa6aeb8, 0x6f7a87] as const;
export const SP_BUILDING_MIN_SIDE = 12;
export const SP_BUILDING_MAX = 12_000;
export const SP_BUILDING_HEIGHT_LADDER = [18, 24, 36, 48] as const;
export const SP_BUILDING_HEIGHT_CAP = 240;
export const SP_LEVEL_HEIGHT = 3.2;

// ---- Projeção (equirretangular local) ----
export const SP_M_PER_DEG_LAT = 111_320;
export const SP_M_PER_DEG_LON = 111_320 * Math.cos((SP_ORIGIN.lat * Math.PI) / 180);

export function spGeoToWorld(lat: number, lon: number): { x: number; z: number } {
  return {
    x: (lon - SP_ORIGIN.lon) * SP_M_PER_DEG_LON,
    z: -(lat - SP_ORIGIN.lat) * SP_M_PER_DEG_LAT,
  };
}

export function spWorldToGeo(x: number, z: number): { lat: number; lon: number } {
  return {
    lat: SP_ORIGIN.lat - z / SP_M_PER_DEG_LAT,
    lon: SP_ORIGIN.lon + x / SP_M_PER_DEG_LON,
  };
}

export function spBBox(): { south: number; north: number; west: number; east: number } {
  const nw = spWorldToGeo(-SP_HALF, -SP_HALF);
  const se = spWorldToGeo(SP_HALF, SP_HALF);
  return { south: se.lat, north: nw.lat, west: nw.lon, east: se.lon };
}

// ---- Dados ----

/** Grade de alturas decodificada (metros) + zonas + nível da água (0 = sem água). */
export interface SpTerrainData {
  readonly n: number;
  /** Altura do chão em metros, índice k = j·n + i. */
  readonly heights: Float32Array;
  /** Zona por nó (SP_ZONE). */
  readonly zones: Uint8Array;
  /** Nível da água em metros; 0 fora da água. */
  readonly water: Float32Array;
  /** Correnteza por nó de água: 0 = lago (parada); 1…255 = ângulo (ver decodeSpFlow). */
  readonly flow: Uint8Array;
}

/** Ângulo (rad, atan2(dz, dx)) → byte 1…255. */
export function encodeSpFlow(angle: number): number {
  const a = ((angle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return 1 + (Math.round((a / (2 * Math.PI)) * 254) % 254);
}

/** Byte → direção unitária [dx, dz]; 0 = sem correnteza. */
export function decodeSpFlow(b: number): [number, number] {
  if (b === 0) return [0, 0];
  const a = ((b - 1) / 254) * 2 * Math.PI;
  return [Math.cos(a), Math.sin(a)];
}

export function spRawToMetres(raw: number): number {
  return (raw * SP_H_MAX) / 65535;
}

export function spMetresToRaw(m: number): number {
  return Math.max(0, Math.min(65535, Math.round((m / SP_H_MAX) * 65535)));
}

/** u16 little-endian → metros. Recusa tamanho errado. */
export function decodeSpHeights(bytes: Uint8Array, n = SP_GRID_N): Float32Array {
  if (bytes.byteLength !== n * n * 2) {
    throw new Error(`grade de São Paulo com ${bytes.byteLength} bytes, esperado ${n * n * 2}`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(n * n);
  for (let k = 0; k < out.length; k++) out[k] = spRawToMetres(view.getUint16(k * 2, true));
  return out;
}

/** Metros → u16 little-endian. */
export function encodeSpHeights(m: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(m.length * 2);
  const view = new DataView(out.buffer);
  for (let k = 0; k < m.length; k++) view.setUint16(k * 2, spMetresToRaw(m[k]!), true);
  return out;
}

export function decodeSpZones(bytes: Uint8Array, n = SP_GRID_N): Uint8Array {
  if (bytes.byteLength !== n * n) {
    throw new Error(`zonas de São Paulo com ${bytes.byteLength} bytes, esperado ${n * n}`);
  }
  for (let k = 0; k < bytes.length; k++) {
    if (bytes[k]! > 3) throw new Error(`zona inválida ${bytes[k]} no nó ${k}`);
  }
  return bytes;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Altura no triângulo da malha desenhada com `stride` (diagonal b–c,
 * índices a,c,b / b,c,d). Se a ordem dos índices mudar, esta função muda junto.
 */
export function sampleSpSurface(t: Pick<SpTerrainData, "n" | "heights">, x: number, z: number, stride: number): number {
  const n = t.n;
  const half = ((n - 1) * spStepFor(n)) / 2;
  const cell = spStepFor(n) * stride;
  const cells = Math.floor((n - 1) / stride);
  const fx = clamp((x + half) / cell, 0, cells);
  const fz = clamp((z + half) / cell, 0, cells);
  const i0 = Math.min(cells - 1, Math.floor(fx));
  const j0 = Math.min(cells - 1, Math.floor(fz));
  const tx = fx - i0;
  const tz = fz - j0;
  const h = t.heights;
  const at = (i: number, j: number) => h[j * stride * n + i * stride]!;
  const a = at(i0, j0);
  const b = at(i0 + 1, j0);
  const c = at(i0, j0 + 1);
  const d = at(i0 + 1, j0 + 1);
  if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
  return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
}

/** Passo da grade: 40 km / (n − 1) no jogo; grades sintéticas de teste usam o mesmo quadrado. */
function spStepFor(n: number): number {
  return (2 * SP_HALF) / (n - 1);
}

/**
 * Nível da água no ponto, interpolado só entre os nós de água da grade fina.
 * −Infinity fora da água.
 */
export function sampleSpWater(t: Pick<SpTerrainData, "n" | "water">, x: number, z: number): number {
  const n = t.n;
  const step = spStepFor(n);
  const fx = clamp((x + SP_HALF) / step, 0, n - 1);
  const fz = clamp((z + SP_HALF) / step, 0, n - 1);
  const i0 = Math.min(n - 2, Math.floor(fx));
  const j0 = Math.min(n - 2, Math.floor(fz));
  const tx = fx - i0;
  const tz = fz - j0;
  let sum = 0;
  let wsum = 0;
  const w = t.water;
  const take = (i: number, j: number, wt: number) => {
    const v = w[j * n + i]!;
    if (v > 0 && wt > 0) {
      sum += v * wt;
      wsum += wt;
    }
  };
  take(i0, j0, (1 - tx) * (1 - tz));
  take(i0 + 1, j0, tx * (1 - tz));
  take(i0, j0 + 1, (1 - tx) * tz);
  take(i0 + 1, j0 + 1, tx * tz);
  // Só conta como água se o nó mais próximo for água.
  const ni = Math.round(fx);
  const nj = Math.round(fz);
  if (wsum <= 0 || !(w[nj * n + ni]! > 0)) return -Infinity;
  return sum / wsum;
}

/** Chão do jato: superfície desenhada ou superfície da água, o que for mais alto. */
export function spFloor(t: SpTerrainData, x: number, z: number, stride: number): number {
  return Math.max(sampleSpSurface(t, x, z, stride), sampleSpWater(t, x, z));
}

/** Perfil da via: média de 5 pontos (centro + N/S/L/O a 15 m). Depende só da posição. */
export function spRoadProfile(t: Pick<SpTerrainData, "n" | "heights">, x: number, z: number, stride: number): number {
  const r = SP_ROAD_PROFILE_RADIUS;
  return (
    (sampleSpSurface(t, x, z, stride) +
      sampleSpSurface(t, x + r, z, stride) +
      sampleSpSurface(t, x - r, z, stride) +
      sampleSpSurface(t, x, z + r, stride) +
      sampleSpSurface(t, x, z - r, stride)) /
    5
  );
}

/** Zona do nó mais próximo. */
export function spZoneAt(t: Pick<SpTerrainData, "n" | "zones">, x: number, z: number): number {
  const n = t.n;
  const step = spStepFor(n);
  const i = clamp(Math.round((x + SP_HALF) / step), 0, n - 1);
  const j = clamp(Math.round((z + SP_HALF) / step), 0, n - 1);
  return t.zones[j * n + i]!;
}

// ---- Arquivos ----

export interface SpManifest {
  version: number;
  originLat: number;
  originLon: number;
  half: number;
  n: number;
  step: number;
  hMax: number;
  minBuildingHeight: number;
  buildingCount: number;
  roadCount: number;
  roadKm: number;
  bridgeCount: number;
  riverCount: number;
  lakeCount: number;
  demSource: string;
  demClean: { openRadiusNodes: number; blurSigmaNodes: number };
  osmTimestamp: string;
  generatedAt: string;
}

/** Divergências do manifest contra as constantes. Lista vazia = válido. */
export function checkSpManifest(m: unknown): string[] {
  if (!m || typeof m !== "object") return ["manifest ausente ou inválido"];
  const r = m as Record<string, unknown>;
  const out: string[] = [];
  const want: Array<[string, number, number]> = [
    ["version", SP_MANIFEST_VERSION, 0],
    ["n", SP_GRID_N, 0],
    ["half", SP_HALF, 0],
    ["step", SP_STEP, 1e-6],
    ["hMax", SP_H_MAX, 0],
    ["originLat", SP_ORIGIN.lat, 1e-9],
    ["originLon", SP_ORIGIN.lon, 1e-9],
  ];
  for (const [k, v, tol] of want) {
    const got = r[k];
    if (typeof got !== "number" || Math.abs(got - v) > tol) out.push(`${k}: esperado ${v}, veio ${String(got)}`);
  }
  for (const k of ["buildingCount", "roadCount", "bridgeCount", "riverCount", "lakeCount", "minBuildingHeight"]) {
    if (typeof r[k] !== "number" || !Number.isFinite(r[k])) out.push(`${k}: número ausente`);
  }
  return out;
}

/** Prédio: retângulo orientado. `rot` em [0, π/2). */
export interface SpBuilding {
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  h: number;
  minH: number;
}

export interface SpRoadWay {
  kind: SpRoadKind;
  name: string;
  lanes: number;
  width: number;
  oneway: boolean;
  layer: number;
  bridge: boolean;
  /** Índices em `SpRoads.nodes`. */
  nodes: number[];
  /** Altura absoluta mínima do asfalto por nó; null = segue o chão. */
  lift: Array<number | null>;
}

export interface SpRoads {
  nodes: Array<[number, number]>;
  ways: SpRoadWay[];
}

export interface SpWall {
  /** Pontos [x, z] ao longo da margem. */
  points: Array<[number, number]>;
  /** Topo e base absolutos por ponto. */
  top: number[];
  bottom: number[];
}

/** Metadados da água. A superfície sai das grades `waterlevel` e `waterflow`. */
export interface SpWater {
  walls: SpWall[];
  /** Linhas centrais dos rios, no sentido da correnteza (tacmap, radar, Estaiada). */
  centerlines: Array<{ major: boolean; name: string; points: Array<[number, number]> }>;
  lakes: Array<{ name: string; y: number; area: number }>;
}

/** Pontos de aceite (§2): HUD mostra o nome, o tacmap marca o ponto. */
export const SP_PLACES: PlaceOfInterest[] = [
  { name: "Praça da Sé", x: 0, z: 0, kind: "CITY" },
  { name: "Avenida Paulista", x: -2305, z: 1211, kind: "CITY" },
  { name: "Parque Ibirapuera", x: -2479, z: 4105, kind: "SUBURB" },
  { name: "Pico do Jaraguá", x: -13551, z: -10266, kind: "SUBURB" },
  { name: "Ponte Estaiada", x: -6632, z: 6922, kind: "SUBURB" },
  { name: "Congonhas", x: -2377, z: 8414, kind: "AIRPORT" },
  { name: "Guarulhos", x: 16349, z: -13361, kind: "AIRPORT" },
  { name: "Marginal Tietê", x: 389, z: -2897, kind: "SUBURB" },
];

/** Coordenadas geográficas publicadas dos pontos de aceite (teste de projeção). */
export const SP_PLACE_GEO: ReadonlyArray<{ name: string; lat: number; lon: number }> = [
  { name: "Praça da Sé", lat: -23.55052, lon: -46.63331 },
  { name: "Avenida Paulista", lat: -23.561399, lon: -46.655897 },
  { name: "Parque Ibirapuera", lat: -23.587394, lon: -46.657602 },
  { name: "Pico do Jaraguá", lat: -23.458301, lon: -46.766099 },
  { name: "Ponte Estaiada", lat: -23.612701, lon: -46.698299 },
  { name: "Congonhas", lat: -23.626104, lon: -46.656601 },
  { name: "Guarulhos", lat: -23.430501, lon: -46.473099 },
  { name: "Marginal Tietê", lat: -23.524496, lon: -46.629498 },
];
