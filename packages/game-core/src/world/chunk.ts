import { airbaseBuildingInstances } from "./airbaseLayout";
import { villageHouses } from "./village";
import {
  Region,
  biomeColor,
  isInsideMapAirbase,
  sampleHeight,
  sampleRegion,
} from "./heightfield";
import type { MapDefinition } from "./mapDefinition";
import { PACIFIC_MAP } from "./pacificMap";

/** Divides WORLD_SIZE (16 km) into 32 columns. */
export const CHUNK_SIZE = 500;
export const CHUNK_RES = 33; // verts per side near jet (32 quads, 15.6 m)
/** Mid / far LODs — fewer verts, faster bake + lighter GPU. */
export const CHUNK_RES_MID = 21; // 25 m
export const CHUNK_RES_FAR = 13; // 41.7 m
export const STREAM_RADIUS = 3; // chunks in each direction → 7×7

/** Pick mesh resolution from horizontal distance to the jet (metres). */
export function chunkResForDistance(distMeters: number): number {
  if (distMeters < CHUNK_SIZE * 1.55) return CHUNK_RES;
  if (distMeters < CHUNK_SIZE * 3.1) return CHUNK_RES_MID;
  return CHUNK_RES_FAR;
}

/** Horizontal distance from world point to chunk center. */
export function chunkCenterDistance(
  cx: number,
  cz: number,
  wx: number,
  wz: number,
  map: MapDefinition = PACIFIC_MAP,
): number {
  const half = map.worldSize * 0.5;
  const mx = -half + (cx + 0.5) * CHUNK_SIZE;
  const mz = -half + (cz + 0.5) * CHUNK_SIZE;
  const ex = mx - wx;
  const ez = mz - wz;
  return Math.hypot(ex, ez);
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function worldToChunk(
  wx: number,
  wz: number,
  map: MapDefinition = PACIFIC_MAP,
): { cx: number; cz: number } {
  const half = map.worldSize * 0.5;
  return {
    cx: Math.floor((wx + half) / CHUNK_SIZE),
    cz: Math.floor((wz + half) / CHUNK_SIZE),
  };
}

export function chunkInMap(cx: number, cz: number, map: MapDefinition = PACIFIC_MAP): boolean {
  const maxC = Math.floor(map.worldSize / CHUNK_SIZE);
  return cx >= 0 && cz >= 0 && cx < maxC && cz < maxC;
}

export function chunkOrigin(
  cx: number,
  cz: number,
  map: MapDefinition = PACIFIC_MAP,
): { x: number; z: number } {
  const half = map.worldSize * 0.5;
  return {
    x: -half + cx * CHUNK_SIZE,
    z: -half + cz * CHUNK_SIZE,
  };
}

export interface ChunkMeshData {
  cx: number;
  cz: number;
  /** interleaved x,y,z,r,g,b per vertex */
  vertices: Float32Array;
  indices: Uint32Array;
  res: number;
}

/**
 * Tiles straight down the nose for the opening approach (~2.6 km),
 * plus one chunk to each side. Baked at near resolution before the
 * first frame so the runway is resident while the player is already looking at it.
 */
export function approachCorridorChunks(
  wx: number,
  wz: number,
  vx: number,
  vz: number,
  mapDef: MapDefinition = PACIFIC_MAP,
): Array<{ cx: number; cz: number }> {
  const map = new Map<string, { cx: number; cz: number }>();
  const add = (x: number, z: number) => {
    const c = worldToChunk(x, z, mapDef);
    if (!chunkInMap(c.cx, c.cz, mapDef)) return;
    map.set(chunkKey(c.cx, c.cz), c);
  };
  const speed = Math.hypot(vx, vz);
  if (speed < 1) {
    add(wx, wz);
    return [...map.values()];
  }
  const dx = vx / speed;
  const dz = vz / speed;
  const sideX = dz;
  const sideZ = -dx;
  const reach = 2600;
  for (let d = 0; d <= reach; d += CHUNK_SIZE * 0.5) {
    const x = wx + dx * d;
    const z = wz + dz * d;
    add(x, z);
    add(x + sideX * CHUNK_SIZE, z + sideZ * CHUNK_SIZE);
    add(x - sideX * CHUNK_SIZE, z - sideZ * CHUNK_SIZE);
  }
  return [...map.values()];
}

export function neededChunks(
  wx: number,
  wz: number,
  radius = STREAM_RADIUS,
  map: MapDefinition = PACIFIC_MAP,
): Array<{ cx: number; cz: number }> {
  const { cx, cz } = worldToChunk(wx, wz, map);
  const out: Array<{ cx: number; cz: number }> = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const col = cx + dx;
      const row = cz + dz;
      if (!chunkInMap(col, row, map)) continue;
      out.push({ cx: col, cz: row });
    }
  }
  return out;
}

/** Velocity / altitude hint for prefetching chunks ahead of the jet. */
export interface StreamMotion {
  vx: number;
  vz: number;
  /** Radar / AGL altitude (m). */
  altitude?: number;
}

/**
 * Base ring around the jet plus lookahead samples along velocity.
 * Keeps the existing STREAM_RADIUS contract; only expands when needed.
 */
export function neededChunksLookahead(
  wx: number,
  wz: number,
  motion?: StreamMotion,
  radius = STREAM_RADIUS,
  mapDef: MapDefinition = PACIFIC_MAP,
): Array<{ cx: number; cz: number }> {
  let r = radius;
  const speed = Math.hypot(motion?.vx ?? 0, motion?.vz ?? 0);
  const alt = motion?.altitude ?? 400;
  if (alt > 900) r = Math.min(r + 1, STREAM_RADIUS + 1);
  if (speed > 140) r = Math.min(r + 1, STREAM_RADIUS + 1);

  const map = new Map<string, { cx: number; cz: number }>();
  const add = (list: Array<{ cx: number; cz: number }>) => {
    for (const c of list) map.set(chunkKey(c.cx, c.cz), c);
  };
  add(neededChunks(wx, wz, r, mapDef));

  if (speed > 35 && motion) {
    const lookSec = Math.min(7.5, Math.max(2.2, speed * 0.035));
    const inv = 1 / speed;
    const dx = motion.vx * inv;
    const dz = motion.vz * inv;
    const aheadR = Math.max(2, r - 1);
    for (const t of [0.4, 0.7, 1]) {
      const dist = speed * lookSec * t;
      add(neededChunks(wx + dx * dist, wz + dz * dist, aheadR, mapDef));
    }
  }
  return sortChunksByPriority([...map.values()], wx, wz, motion, mapDef);
}

/**
 * Load order: under the jet → ahead of velocity → sides → behind.
 * Stable for equal scores (cx, cz).
 */
export function sortChunksByPriority(
  chunks: Array<{ cx: number; cz: number }>,
  wx: number,
  wz: number,
  motion?: StreamMotion,
  map: MapDefinition = PACIFIC_MAP,
): Array<{ cx: number; cz: number }> {
  const half = map.worldSize * 0.5;
  const speed = Math.hypot(motion?.vx ?? 0, motion?.vz ?? 0);
  const hasDir = !!motion && speed > 35;
  const fdx = hasDir ? motion!.vx / speed : 0;
  const fdz = hasDir ? motion!.vz / speed : 0;

  const score = (c: { cx: number; cz: number }): number => {
    const mx = -half + (c.cx + 0.5) * CHUNK_SIZE;
    const mz = -half + (c.cz + 0.5) * CHUNK_SIZE;
    const ex = mx - wx;
    const ez = mz - wz;
    const distSq = ex * ex + ez * ez;
    if (!hasDir) return distSq;
    const ahead = ex * fdx + ez * fdz;
    // Ahead loads sooner; behind waits.
    return distSq * (ahead >= 0 ? 0.55 : 1.45);
  };

  return [...chunks].sort((a, b) => {
    const d = score(a) - score(b);
    if (d !== 0) return d;
    if (a.cx !== b.cx) return a.cx - b.cx;
    return a.cz - b.cz;
  });
}

/** Build terrain mesh for one chunk (main or worker). */
export function generateChunkMesh(
  cx: number,
  cz: number,
  res = CHUNK_RES,
  map: MapDefinition = PACIFIC_MAP,
): ChunkMeshData {
  const origin = chunkOrigin(cx, cz, map);
  const step = CHUNK_SIZE / (res - 1);
  const vertCount = res * res;
  const vertices = new Float32Array(vertCount * 6);
  const indices = new Uint32Array((res - 1) * (res - 1) * 6);

  let vi = 0;
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const wx = origin.x + i * step;
      const wz = origin.z + j * step;
      const y = sampleHeight(wx, wz, map);
      const region = sampleRegion(wx, wz, map);
      const [r, g, b] = biomeColor(region, y);
      vertices[vi++] = wx;
      vertices[vi++] = y;
      vertices[vi++] = wz;
      vertices[vi++] = r;
      vertices[vi++] = g;
      vertices[vi++] = b;
    }
  }

  let ii = 0;
  for (let j = 0; j < res - 1; j++) {
    for (let i = 0; i < res - 1; i++) {
      const a = j * res + i;
      const b = a + 1;
      const c = a + res;
      const d = c + 1;
      indices[ii++] = a;
      indices[ii++] = c;
      indices[ii++] = b;
      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = d;
    }
  }

  return { cx, cz, vertices, indices, res };
}

export interface BuildingInstance {
  /** Stable cell id — used by BuildingHitQuery / promote. */
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  yaw: number;
  /** "house": authored village houses (gabled roof in the renderer). */
  kind: "city" | "suburb" | "farm" | "house";
}

export const BUILDING_CELL = 280;
export const BUILDING_RADIUS = 1600;
export const MAX_CITY = 220;
export const MAX_SUBURB = 160;
export const MAX_FARM = 50;

export function gatherBuildings(
  wx: number,
  wz: number,
  map: MapDefinition = PACIFIC_MAP,
): BuildingInstance[] {
  const half = map.worldSize * 0.5;
  const airbase = map.airbase;
  const village = map.village;
  const sx = Math.round(wx / 140) * 140;
  const sz = Math.round(wz / 140) * 140;
  const i0 = Math.floor((sx + half - BUILDING_RADIUS) / BUILDING_CELL);
  const i1 = Math.floor((sx + half + BUILDING_RADIUS) / BUILDING_CELL);
  const j0 = Math.floor((sz + half - BUILDING_RADIUS) / BUILDING_CELL);
  const j1 = Math.floor((sz + half + BUILDING_RADIUS) / BUILDING_CELL);

  const out: BuildingInstance[] = [];
  let city = 0;
  let suburb = 0;
  let farm = 0;

  // Nearest cells first, so the per-kind caps cut the far ring evenly on every
  // side instead of whatever the loop reached last (B9).
  const cells: { i: number; j: number; d2: number }[] = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const dx = -half + (i + 0.5) * BUILDING_CELL - sx;
      const dz = -half + (j + 0.5) * BUILDING_CELL - sz;
      cells.push({ i, j, d2: dx * dx + dz * dz });
    }
  }
  cells.sort((a, b) => a.d2 - b.d2 || a.j - b.j || a.i - b.i);

  for (const { i, j, d2 } of cells) {
    {
      const cx = -half + (i + 0.5) * BUILDING_CELL;
      const cz = -half + (j + 0.5) * BUILDING_CELL;
      if (Math.abs(cx) > half || Math.abs(cz) > half) continue;
      if (d2 > BUILDING_RADIUS * BUILDING_RADIUS) continue;
      // The authored airbase replaces procedural city blocks on the pad.
      if (isInsideMapAirbase(cx, cz, airbase)) continue;
      // The authored village replaces procedural blocks on its disc.
      if (Math.hypot(cx - village.x, cz - village.z) < village.radius + BUILDING_CELL * 0.5) continue;

      const region = sampleRegion(cx, cz, map);
      if (
        region !== Region.CITY &&
        region !== Region.SUBURB &&
        region !== Region.FARM
      ) {
        continue;
      }
      const gh = sampleHeight(cx, cz, map);
      if (gh <= 2) continue;

      const seed = (i * 73856093) ^ (j * 19349663);
      const yaw = ((seed >>> 9) % 4) * (Math.PI * 0.5);

      if (region === Region.CITY && city < MAX_CITY) {
        let h = 22 + (seed % 78);
        let w = 42 + ((seed >>> 3) % 58);
        let d = 42 + ((seed >>> 7) % 58);
        if (seed % 11 === 0) {
          h *= 1.45;
          w *= 0.72;
          d *= 0.72;
        }
        out.push({
          id: `b_${i}_${j}`,
          x: cx,
          y: gh,
          z: cz,
          w,
          h,
          d,
          yaw,
          kind: "city",
        });
        city++;
      } else if (region === Region.SUBURB && suburb < MAX_SUBURB) {
        const h = 8 + (seed % 10);
        const w = 18 + ((seed >>> 2) % 16);
        const d = 16 + ((seed >>> 5) % 14);
        out.push({
          id: `b_${i}_${j}`,
          x: cx,
          y: gh,
          z: cz,
          w,
          h,
          d,
          yaw,
          kind: "suburb",
        });
        suburb++;
      } else if (region === Region.FARM && farm < MAX_FARM) {
        const h = 10 + (seed % 8);
        const w = 28 + ((seed >>> 3) % 20);
        const d = 18 + ((seed >>> 6) % 12);
        out.push({
          id: `b_${i}_${j}`,
          x: cx,
          y: gh,
          z: cz,
          w,
          h,
          d,
          yaw,
          kind: "farm",
        });
        farm++;
      }
    }
  }

  if (map.villageHouses && Math.hypot(sx - village.x, sz - village.z) < BUILDING_RADIUS + village.radius) {
    for (const b of villageHouses(map)) out.push(b);
  }

  const nearBase =
    !!airbase &&
    Math.hypot(sx - airbase.x, sz - airbase.z) < BUILDING_RADIUS + airbase.halfX;
  if (airbase && nearBase) {
    const padY = sampleHeight(airbase.x, airbase.z, map);
    for (const b of airbaseBuildingInstances(padY)) {
      out.push(b);
    }
  }
  return out;
}
