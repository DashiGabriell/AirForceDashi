import { groundRange, type MetroSlab } from "./metroAirport";
import { metroZoneAt, sampleMetroHeight, type MetroTerrainData } from "./metroGrid";
import { fbm2 } from "./noise";
import { clearOfBridges, hashRand, lerp } from "./metroRegionKit";

/** A clump of trees, drawn as one instanced crown. Collides as its bounding box. */
export interface MetroTree {
  id: string;
  x: number;
  z: number;
  /** Crown radius, metres. */
  r: number;
  /** Height above the base. */
  h: number;
  /** Lowest ground under the crown, so the trunk never floats. */
  base: number;
}

export interface MetroGreenLayout {
  trees: MetroTree[];
  slabs: MetroSlab[];
}

export const GREEN_CODE = 8;
/** Ceiling for detailed tree clumps in the 3 × 3 streaming window. */
export const METRO_TREE_DETAIL_BUDGET = 2500;
/** One clump in this many survives in the far forest, grown to cover the gap. */
export const TREE_HLOD_KEEP = 5;
/** Steepest ground (rise over run) a clump may stand on. */
export const GREEN_MAX_SLOPE = 0.3;
const TREE_PITCH = 210;
const X0 = -20000;
const X1 = -1000;
const Z0 = -1600;
const Z1 = 15200;
/** Forest where the noise passes this; the rest stays as open park. */
const FOREST_THRESHOLD = -0.05;
const LAKE_PITCH = 700;
/** Half side of a lake box; its rim must stand above the water all around. */
const LAKE_HALF = 220;
/** Least rise from the basin floor to the lowest point of the rim, metres. */
const LAKE_MIN_RIM = 3;
const LAKE_MAX_DEPTH = 4;
const TRAIL_PIECE = 60;
/** Trail lines across the zone (start and end), followed piece by piece. */
const TRAILS: readonly (readonly [number, number, number, number])[] = [
  [-18500, 2000, -2500, 2000],
  [-17000, 7000, -3500, 9500],
  [-15000, 13000, -5000, 12000],
  [-12000, -600, -12000, 14000],
  [-6500, 1000, -7500, 13500],
];

/**
 * A lake in a natural basin: a water box whose surface sits below the whole
 * rim, so the hills hide its sides and the shore follows the contour.
 */
function basinLake(t: MetroTerrainData, x: number, z: number): MetroSlab | null {
  if (!inGreen(t, x, z, LAKE_HALF + 60)) return null;
  // Walk down to the local floor first.
  let cx = x;
  let cz = z;
  for (let step = 0; step < 12; step++) {
    let best = sampleMetroHeight(t, cx, cz);
    let bx = cx;
    let bz = cz;
    for (const [dx, dz] of [[40, 0], [-40, 0], [0, 40], [0, -40]] as const) {
      const h = sampleMetroHeight(t, cx + dx, cz + dz);
      if (h < best) {
        best = h;
        bx = cx + dx;
        bz = cz + dz;
      }
    }
    if (bx === cx && bz === cz) break;
    cx = bx;
    cz = bz;
  }
  if (!inGreen(t, cx, cz, LAKE_HALF + 60)) return null;
  const floor = sampleMetroHeight(t, cx, cz);
  let rim = Infinity;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    // Box corners reach farther than the half side.
    for (const r of [LAKE_HALF, LAKE_HALF * Math.SQRT2]) {
      rim = Math.min(rim, sampleMetroHeight(t, cx + Math.cos(a) * r, cz + Math.sin(a) * r));
    }
  }
  for (let s = -LAKE_HALF; s <= LAKE_HALF; s += 40) {
    for (const [px, pz] of [[cx + s, cz - LAKE_HALF], [cx + s, cz + LAKE_HALF], [cx - LAKE_HALF, cz + s], [cx + LAKE_HALF, cz + s]] as const) {
      rim = Math.min(rim, sampleMetroHeight(t, px, pz));
    }
  }
  if (rim - floor < LAKE_MIN_RIM) return null;
  const surface = floor + Math.min(LAKE_MAX_DEPTH, rim - floor - 1);
  return {
    id: `green-lake-${Math.round(cx)}-${Math.round(cz)}`,
    kind: "lake",
    x: cx,
    z: cz,
    w: 2 * LAKE_HALF,
    d: 2 * LAKE_HALF,
    base: floor - 1,
    h: surface - (floor - 1),
  };
}

/** Highest slope under a crown, from five probes. */
export function slopeUnder(t: MetroTerrainData, x: number, z: number, r: number): number {
  const c = sampleMetroHeight(t, x, z);
  let worst = 0;
  for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]] as const) {
    worst = Math.max(worst, Math.abs(sampleMetroHeight(t, x + dx, z + dz) - c) / r);
  }
  return worst;
}

function inGreen(t: MetroTerrainData, x: number, z: number, r: number): boolean {
  for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] as const) {
    if (metroZoneAt(t, x + dx, z + dz) !== GREEN_CODE) return false;
  }
  return true;
}

/**
 * Green Zone: forest clumps (instanced crowns, not buildings) where a noise
 * field says forest, open park elsewhere, lakes in the flat basins and
 * trails across the hills. Nothing stands on a slope steeper than
 * GREEN_MAX_SLOPE. Deterministic for a given terrain.
 */
export function buildGreenBlockout(t: MetroTerrainData): MetroGreenLayout {
  const slabs: MetroSlab[] = [];
  const lakes: MetroSlab[] = [];
  for (let z = Z0 + LAKE_PITCH / 2; z < Z1; z += LAKE_PITCH / 2) {
    for (let x = X0 + LAKE_PITCH / 2; x < X1; x += LAKE_PITCH / 2) {
      const lake = basinLake(t, x, z);
      if (!lake) continue;
      if (lakes.some((l) => Math.hypot(l.x - lake.x, l.z - lake.z) < LAKE_PITCH)) continue;
      lakes.push(lake);
    }
  }
  slabs.push(...lakes);
  const inLake = (x: number, z: number, pad: number): boolean =>
    lakes.some(
      (l) =>
        Math.abs(x - l.x) < l.w / 2 + pad &&
        Math.abs(z - l.z) < l.d / 2 + pad &&
        sampleMetroHeight(t, x, z) < l.base + (l.h ?? 0) + 1.5,
    );

  TRAILS.forEach(([ax, az, bx, bz], k) => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.floor(len / TRAIL_PIECE);
    for (let s = 0; s < n; s++) {
      const u = (s + 0.5) / n;
      const x = lerp(ax, bx, u);
      const z = lerp(az, bz, u);
      const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
      const r = { id: `green-trail${k}-${s}`, x, z, w: alongX ? TRAIL_PIECE : 8, d: alongX ? 8 : TRAIL_PIECE };
      if (!inGreen(t, x, z, TRAIL_PIECE / 2) || inLake(x, z, 10)) continue;
      const g = groundRange(t, r);
      if (g.max - g.min > 2) continue;
      slabs.push({ ...r, kind: "trail", base: g.min, h: g.max - g.min + 0.35 });
    }
  });
  const onTrail = (x: number, z: number, pad: number): boolean =>
    slabs.some((s) => s.kind === "trail" && Math.abs(x - s.x) < s.w / 2 + pad && Math.abs(z - s.z) < s.d / 2 + pad);

  const trees: MetroTree[] = [];
  for (let z = Z0 + TREE_PITCH / 2; z < Z1; z += TREE_PITCH) {
    for (let x = X0 + TREE_PITCH / 2; x < X1; x += TREE_PITCH) {
      const bi = Math.round(x / TREE_PITCH);
      const bj = Math.round(z / TREE_PITCH);
      const px = x + (hashRand(bi, bj, 702) * 2 - 1) * 70;
      const pz = z + (hashRand(bi, bj, 703) * 2 - 1) * 70;
      if (fbm2(px, pz, 7, 3, 1 / 2600) < FOREST_THRESHOLD) continue;
      const r = lerp(18, 40, hashRand(bi, bj, 704));
      if (!inGreen(t, px, pz, r)) continue;
      if (inLake(px, pz, r + 20) || onTrail(px, pz, r + 6)) continue;
      if (slopeUnder(t, px, pz, r) > GREEN_MAX_SLOPE) continue;
      if (!clearOfBridges(t, { x: px, z: pz, w: 2 * r, d: 2 * r })) continue;
      let base = Infinity;
      for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] as const) {
        base = Math.min(base, sampleMetroHeight(t, px + dx, pz + dz));
      }
      trees.push({ id: `green-tree-${bi}-${bj}`, x: px, z: pz, r, h: lerp(14, 28, hashRand(bi, bj, 705)), base });
    }
  }
  return { trees, slabs };
}

/** Far forest: one clump in TREE_HLOD_KEEP, larger, so distant hills still read as wooded. */
export function thinTrees(trees: readonly MetroTree[]): MetroTree[] {
  const out: MetroTree[] = [];
  trees.forEach((tr, k) => {
    if (k % TREE_HLOD_KEEP !== 0) return;
    out.push({ ...tr, id: `hlod-${tr.id}`, r: tr.r * 1.9, h: tr.h * 1.2 });
  });
  return out;
}
