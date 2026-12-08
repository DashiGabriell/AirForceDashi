import { WATER_LEVEL } from "../constants";
import { clamp } from "../math/vec3";
import type { MapAirbase, MapDefinition } from "./mapDefinition";
import { PACIFIC_MAP } from "./pacificMap";
import { bicubicU16, microRelief } from "./relief";

// Terrain queries take the map as a parameter (B8). The default is Pacific, so
// existing callers keep their behaviour; a world that owns another map passes it.

/** Peak of the Pacific baked map, in metres. Use `map.heightfield.hmax` for another map. */
export const HEIGHT_SCALE = PACIFIC_MAP.heightfield.hmax;

export enum Region {
  WATER = 0,
  RIVER = 1,
  CITY = 2,
  SUBURB = 3,
  FARM = 4,
  FOREST = 5,
  MEADOW = 6,
  ROCK = 7,
}

export function regionLabel(region: Region): string {
  switch (region) {
    case Region.WATER:
      return "OCEAN";
    case Region.RIVER:
      return "CHANNEL";
    case Region.CITY:
      return "AIRBASE";
    case Region.SUBURB:
      return "VILLAGE";
    case Region.FARM:
      return "COAST";
    case Region.FOREST:
      return "JUNGLE";
    case Region.ROCK:
      return "PEAKS";
    default:
      return "SHORE";
  }
}

/** True inside the map's authored airbase pad (false when the map has none). */
export function isInsideMapAirbase(
  x: number,
  z: number,
  airbase: MapAirbase | undefined,
): boolean {
  return (
    !!airbase &&
    Math.abs(x - airbase.x) <= airbase.halfX &&
    Math.abs(z - airbase.z) <= airbase.halfZ
  );
}

/** The map's authored chart. Past this edge the world is open ocean, not a repeat of the island. */
export function isInsideMap(wx: number, wz: number, map: MapDefinition = PACIFIC_MAP): boolean {
  const half = map.worldSize * 0.5;
  return Math.abs(wx) <= half && Math.abs(wz) <= half;
}

function sampleMeters(wx: number, wz: number, map: MapDefinition): number {
  if (!isInsideMap(wx, wz, map)) return WATER_LEVEL;
  const size = map.worldSize;
  const { res, u16, hmin, hmax } = map.heightfield;
  const span = Math.max(hmax - hmin, 1e-6);
  const half = size * 0.5;
  const u = ((wx + half) / size) * (res - 1);
  const v = ((wz + half) / size) * (res - 1);
  if (map.relief?.bicubic) {
    const q = Math.min(65535, Math.max(0, bicubicU16(u16, res, u, v))) / 65535;
    const base = hmin + q * span;
    return Math.max(hmin, base + microRelief(wx, wz, base, map));
  }
  const x0 = clamp(Math.floor(u), 0, res - 1);
  const z0 = clamp(Math.floor(v), 0, res - 1);
  const x1 = Math.min(x0 + 1, res - 1);
  const z1 = Math.min(z0 + 1, res - 1);
  const tx = u - x0;
  const tz = v - z0;
  const h00 = u16[z0 * res + x0]!;
  const h10 = u16[z0 * res + x1]!;
  const h01 = u16[z1 * res + x0]!;
  const h11 = u16[z1 * res + x1]!;
  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  const q = (hx0 + (hx1 - hx0) * tz) / 65535;
  return hmin + q * span;
}

/** Metres above the heightmap origin (sea level is 0). */
export function sampleHeight(wx: number, wz: number, map: MapDefinition = PACIFIC_MAP): number {
  return sampleMeters(wx, wz, map);
}

/** Height relative to the map peak, about 0 on the ocean and 1 on the summit. */
export function sampleHeight01(wx: number, wz: number, map: MapDefinition = PACIFIC_MAP): number {
  return sampleMeters(wx, wz, map) / map.heightfield.hmax;
}

export function sampleRegion(wx: number, wz: number, map: MapDefinition = PACIFIC_MAP): Region {
  if (!isInsideMap(wx, wz, map)) return Region.WATER;
  const x = wx;
  const z = wz;
  const h = sampleMeters(x, z, map);
  if (h < 1.2) return Region.WATER;
  if (isInsideMapAirbase(x, z, map.airbase) && h > 8 && h < 200) {
    return Region.CITY;
  }
  const village = map.village;
  if (
    Math.hypot(x - village.x, z - village.z) < village.radius &&
    h > 6 &&
    h < 200
  ) {
    return Region.SUBURB;
  }
  if (h < 35) return Region.MEADOW;
  if (h < 700) return Region.FOREST;
  return Region.ROCK;
}

export function biomeColor(region: Region, elev: number): [number, number, number] {
  switch (region) {
    case Region.WATER:
    case Region.RIVER:
      return [0.04, 0.22, 0.32];
    case Region.CITY:
      return [0.55, 0.52, 0.42];
    case Region.SUBURB:
      return [0.62, 0.58, 0.4];
    case Region.MEADOW:
      return elev < 18 ? [0.76, 0.68, 0.46] : [0.45, 0.58, 0.28];
    case Region.FOREST:
      return elev > 240 ? [0.16, 0.32, 0.16] : [0.28, 0.48, 0.2];
    case Region.ROCK:
      return elev > 1400
        ? [0.78, 0.76, 0.72]
        : elev > 900
          ? [0.62, 0.58, 0.52]
          : [0.52, 0.46, 0.4];
    default:
      return [0.4, 0.48, 0.3];
  }
}

export function solidFloor(wx: number, wz: number, map: MapDefinition = PACIFIC_MAP): number {
  return Math.max(sampleHeight(wx, wz, map), WATER_LEVEL);
}
