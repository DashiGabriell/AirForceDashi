import { WATER_LEVEL } from "../constants";
import type { MapDefinition } from "./mapDefinition";
import { sampleHeight } from "./heightfield";

/**
 * Distance to the shoreline, baked once per map into an R8 grid for the ocean
 * shader (shallow-water colour and surf). Signed: positive over water, negative
 * on land, so bilinear filtering puts the zero right on the coast.
 *
 * Byte = COAST_ZERO + metres * COAST_PER_M, clamped to 0..255:
 * land down to -128 m, water up to ~890 m (past that it is all open ocean).
 */
export const COAST_ZERO = 32;
export const COAST_PER_M = 0.25;
/** Grid cells per side. 16 km / 1024 ≈ 15.6 m per cell. */
export const COAST_RES = 1024;
/** Same threshold `sampleRegion` uses for water. */
const LAND_ABOVE = WATER_LEVEL + 1.2;

export interface CoastField {
  res: number;
  /** World size covered (the map's square), in metres. */
  size: number;
  data: Uint8Array;
}

export function encodeCoast(metres: number): number {
  return Math.max(0, Math.min(255, Math.round(COAST_ZERO + metres * COAST_PER_M)));
}

export function decodeCoast(byte: number): number {
  return (byte - COAST_ZERO) / COAST_PER_M;
}

/**
 * Two-pass chamfer distance (3-4 weights, ~2% error), once from land and once
 * from water, so both sides of the coast get a distance.
 */
function chamfer(seed: Uint8Array, res: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(res * res);
  for (let i = 0; i < d.length; i++) d[i] = seed[i] ? 0 : INF;
  const a = 1;
  const b = Math.SQRT2;
  for (let y = 0; y < res; y++) {
    for (let x = 0; x < res; x++) {
      const i = y * res + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1]! + a);
      if (y > 0) {
        v = Math.min(v, d[i - res]! + a);
        if (x > 0) v = Math.min(v, d[i - res - 1]! + b);
        if (x < res - 1) v = Math.min(v, d[i - res + 1]! + b);
      }
      d[i] = v;
    }
  }
  for (let y = res - 1; y >= 0; y--) {
    for (let x = res - 1; x >= 0; x--) {
      const i = y * res + x;
      let v = d[i]!;
      if (v === 0) continue;
      if (x < res - 1) v = Math.min(v, d[i + 1]! + a);
      if (y < res - 1) {
        v = Math.min(v, d[i + res]! + a);
        if (x < res - 1) v = Math.min(v, d[i + res + 1]! + b);
        if (x > 0) v = Math.min(v, d[i + res - 1]! + b);
      }
      d[i] = v;
    }
  }
  return d;
}

/** Row-major, row = +Z. Cell (i, j) sits at the centre of its square. */
export function buildCoastField(map: MapDefinition, res = COAST_RES): CoastField {
  const size = map.worldSize;
  const half = size * 0.5;
  const cell = size / res;
  const land = new Uint8Array(res * res);
  const water = new Uint8Array(res * res);
  for (let j = 0; j < res; j++) {
    const z = -half + (j + 0.5) * cell;
    for (let i = 0; i < res; i++) {
      const x = -half + (i + 0.5) * cell;
      const isLand = sampleHeight(x, z, map) > LAND_ABOVE;
      land[j * res + i] = isLand ? 1 : 0;
      water[j * res + i] = isLand ? 0 : 1;
    }
  }
  const toLand = chamfer(land, res);
  const toWater = chamfer(water, res);
  const data = new Uint8Array(res * res);
  for (let i = 0; i < data.length; i++) {
    // Half a cell back so the zero lands between a land cell and a water cell.
    const m = land[i] ? -(toWater[i]! - 0.5) * cell : (toLand[i]! - 0.5) * cell;
    data[i] = encodeCoast(m);
  }
  return { res, size, data };
}
