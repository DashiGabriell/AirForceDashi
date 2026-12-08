/**
 * Terreno, avental e prédios de São Paulo como arrays tipados (A4).
 * Nada de Three aqui: o mundo só embrulha os arrays em BufferGeometry.
 */
import { BUILDING_COLLISION_XZ, type BuildingAabb } from "./buildingHit";
import { footprintHalfExtents } from "./metroBridges";
import {
  SP_APRON_OUTER,
  SP_GROUND_RGB,
  SP_HALF,
  SP_ZONE,
  type SpBuilding,
  type SpTerrainData,
} from "./saoPaulo";
import type { SpBox, SpPole } from "./saoPauloRoads";

/** sRGB (0–255) → linear, a mesma conta do Color.setRGB(..., SRGBColorSpace). */
export function srgbToLinear(c255: number): number {
  const c = c255 / 255;
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

const ZONE_LINEAR: Array<[number, number, number]> = [0, 1, 2, 3].map((z) => {
  const rgb = SP_GROUND_RGB[z]!;
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
});

export interface SpMeshArrays {
  positions: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

/** Malha do terreno com o stride dado: m² vértices, (m−1)²·2 triângulos (a,c,b / b,c,d). */
export function buildSpTerrainArrays(t: Pick<SpTerrainData, "n" | "heights" | "zones">, stride: number): SpMeshArrays {
  const n = t.n;
  const m = Math.floor((n - 1) / stride) + 1;
  const step = ((2 * SP_HALF) / (n - 1)) * stride;
  const positions = new Float32Array(m * m * 3);
  const colors = new Float32Array(m * m * 3);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const v = j * m + i;
      const k = j * stride * n + i * stride;
      positions[v * 3] = -SP_HALF + i * step;
      positions[v * 3 + 1] = t.heights[k]!;
      positions[v * 3 + 2] = -SP_HALF + j * step;
      const c = ZONE_LINEAR[t.zones[k]!] ?? ZONE_LINEAR[SP_ZONE.URBAN]!;
      colors[v * 3] = c[0];
      colors[v * 3 + 1] = c[1];
      colors[v * 3 + 2] = c[2];
    }
  }
  const indices = new Uint32Array((m - 1) * (m - 1) * 6);
  let p = 0;
  for (let j = 0; j + 1 < m; j++) {
    for (let i = 0; i + 1 < m; i++) {
      const a = j * m + i;
      const b = a + 1;
      const c = a + m;
      const d = c + 1;
      indices[p++] = a;
      indices[p++] = c;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = c;
      indices[p++] = d;
    }
  }
  return { positions, colors, indices };
}

/**
 * Avental: anel de ±20 km a ±60 km. A borda de dentro usa os mesmos vértices
 * (mesma altura) da borda da malha, então não há fresta nem precipício; a de
 * fora fica plana na média da borda − 2 m. Cor URBAN a 85 %.
 */
export function buildSpApron(t: Pick<SpTerrainData, "n" | "heights">, stride: number): SpMeshArrays & { apronY: number } {
  const n = t.n;
  const m = Math.floor((n - 1) / stride) + 1;
  const step = ((2 * SP_HALF) / (n - 1)) * stride;
  const h = (i: number, j: number) => t.heights[j * stride * n + i * stride]!;
  // Borda no sentido horário visto de cima: norte (j=0, i↑), leste (i=m−1, j↑), sul (j=m−1, i↓), oeste (i=0, j↓).
  const ring: Array<[number, number, number]> = [];
  for (let i = 0; i < m - 1; i++) ring.push([-SP_HALF + i * step, h(i, 0), -SP_HALF]);
  for (let j = 0; j < m - 1; j++) ring.push([SP_HALF, h(m - 1, j), -SP_HALF + j * step]);
  for (let i = m - 1; i > 0; i--) ring.push([-SP_HALF + i * step, h(i, m - 1), SP_HALF]);
  for (let j = m - 1; j > 0; j--) ring.push([-SP_HALF, h(0, j), -SP_HALF + j * step]);
  let sum = 0;
  for (const r of ring) sum += r[1];
  const apronY = sum / ring.length - 2;
  const k = SP_APRON_OUTER / SP_HALF;
  const R = ring.length;
  const positions = new Float32Array(R * 2 * 3);
  const colors = new Float32Array(R * 2 * 3);
  const c = ZONE_LINEAR[SP_ZONE.URBAN]!;
  for (let q = 0; q < R; q++) {
    const [x, y, z] = ring[q]!;
    positions.set([x, y, z], q * 6);
    positions.set([x * k, apronY, z * k], q * 6 + 3);
    for (let s = 0; s < 2; s++) colors.set([c[0] * 0.85, c[1] * 0.85, c[2] * 0.85], q * 6 + s * 3);
  }
  const indices = new Uint32Array(R * 6);
  for (let q = 0; q < R; q++) {
    const a = q * 2; // dentro
    const b = a + 1; // fora
    const c2 = ((q + 1) % R) * 2;
    const d = c2 + 1;
    // Anel horário visto de cima, fora "à esquerda" do sentido: normal para +Y.
    indices.set([a, c2, b, b, c2, d], q * 6);
  }
  return { positions, colors, indices, apronY };
}

/** Base do prédio: o menor chão nos 4 cantos − 1 m, mais minH. */
export function spBuildingBase(b: SpBuilding, surface: (x: number, z: number) => number): number {
  const c = Math.cos(b.rot);
  const s = Math.sin(b.rot);
  let lo = Infinity;
  for (const [lx, lz] of [
    [-b.w / 2, -b.d / 2],
    [b.w / 2, -b.d / 2],
    [-b.w / 2, b.d / 2],
    [b.w / 2, b.d / 2],
  ] as const) {
    // Rotação Y do three: x local → (cos, −sin).
    const x = b.x + c * lx + s * lz;
    const z = b.z - s * lx + c * lz;
    lo = Math.min(lo, surface(x, z));
  }
  return lo - 1 + b.minH;
}

/**
 * Matrizes (coluna maior, como Matrix4.elements) para uma caixa unitária com
 * o pivô na base: translação · rotação Y · escala (w, h − minH, d).
 */
export function buildSpBuildingMatrices(buildings: readonly SpBuilding[], surface: (x: number, z: number) => number): Float32Array {
  const out = new Float32Array(buildings.length * 16);
  buildings.forEach((b, i) => {
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    const H = Math.max(1, b.h - b.minH);
    const base = spBuildingBase(b, surface);
    out.set([c * b.w, 0, -s * b.w, 0, 0, H, 0, 0, s * b.d, 0, c * b.d, 0, b.x, base, b.z, 1], i * 16);
  });
  return out;
}

export function buildSpAabbs(buildings: readonly SpBuilding[], surface: (x: number, z: number) => number): BuildingAabb[] {
  return buildings.map((b, i) => {
    const { hx, hz } = footprintHalfExtents({ w: b.w, d: b.d, yaw: b.rot });
    const base = spBuildingBase(b, surface);
    const H = Math.max(1, b.h - b.minH);
    return {
      id: `sp-b${i}`,
      cx: b.x,
      cy: base + H / 2,
      cz: b.z,
      hx: hx * BUILDING_COLLISION_XZ,
      hy: H / 2,
      hz: hz * BUILDING_COLLISION_XZ,
    };
  });
}

/** Caixas orientadas (tabuleiros, pilares) → AABB de colisão. */
export function spBoxAabbs(boxes: readonly SpBox[], prefix: string): BuildingAabb[] {
  return boxes.map((b, i) => {
    const { hx, hz } = footprintHalfExtents({ w: b.w, d: b.d, yaw: b.yaw });
    return {
      id: `${prefix}${i}`,
      cx: b.x,
      cy: (b.y0 + b.y1) / 2,
      cz: b.z,
      hx: hx * BUILDING_COLLISION_XZ,
      hy: (b.y1 - b.y0) / 2,
      hz: hz * BUILDING_COLLISION_XZ,
    };
  });
}

/** Matrizes dos pilares (caixa unitária com pivô na base). */
export function buildSpBoxMatrices(boxes: readonly SpBox[]): Float32Array {
  const out = new Float32Array(boxes.length * 16);
  boxes.forEach((b, i) => {
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const H = Math.max(0.1, b.y1 - b.y0);
    out.set([c * b.w, 0, -s * b.w, 0, 0, H, 0, 0, s * b.d, 0, c * b.d, 0, b.x, b.y0, b.z, 1], i * 16);
  });
  return out;
}

/** Matrizes dos postes: só translação e yaw (a geometria do poste já tem mastro e braço). */
export function buildSpPoleMatrices(poles: readonly SpPole[]): Float32Array {
  const out = new Float32Array(poles.length * 16);
  poles.forEach((p, i) => {
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    out.set([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, p.x, p.y, p.z, 1], i * 16);
  });
  return out;
}
