import { footprintInZone, groundRange } from "./metroAirport";
import { buildBridgesBlockout, buildMetroCheckpoint, footprintHalfExtents } from "./metroBridges";
import type { MetroBuilding, MetroBuildingKind } from "./metroDowntown";
import type { MetroTerrainData } from "./metroGrid";
import type { GatePoint } from "../missions/checkpointLevels";

/**
 * Shared tools for the region blockouts of step 9 (Financial, Residential,
 * Industrial, Green): a hash for deterministic variety, the footprint checks
 * (inside the region, on flat ground, off the bridges) and the height cap
 * that keeps the CheckPoint course clear.
 */

export function hashRand(i: number, j: number, salt: number): number {
  let h =
    Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Free space kept around every bridge piece, metres. */
export const BRIDGE_CLEARANCE = 120;
/** Lateral half width of the CheckPoint corridor, metres. */
export const COURSE_CORRIDOR = 260;
/** Clear height kept under the corridor's flight line, metres. */
export const COURSE_HEADROOM = 70;

interface Obstacles {
  bridges: MetroBuilding[];
  gates: GatePoint[];
}

const cache = new WeakMap<MetroTerrainData, Obstacles>();

function obstacles(t: MetroTerrainData): Obstacles {
  let o = cache.get(t);
  if (!o) {
    const layout = buildBridgesBlockout(t);
    o = { bridges: layout.buildings, gates: buildMetroCheckpoint(layout.bridges) };
    cache.set(t, o);
  }
  return o;
}

export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** True when the footprint keeps BRIDGE_CLEARANCE from every bridge piece. */
export function clearOfBridges(t: MetroTerrainData, f: Footprint): boolean {
  for (const b of obstacles(t).bridges) {
    const e = footprintHalfExtents(b);
    if (
      Math.abs(f.x - b.x) < f.w / 2 + e.hx + BRIDGE_CLEARANCE &&
      Math.abs(f.z - b.z) < f.d / 2 + e.hz + BRIDGE_CLEARANCE
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Highest top (absolute altitude) a footprint may reach without entering the
 * CheckPoint corridor: within COURSE_CORRIDOR of a leg between two gates, the
 * top must stay COURSE_HEADROOM plus the gate radius below the flight line.
 */
export function courseCeiling(t: MetroTerrainData, f: Footprint): number {
  const gates = obstacles(t).gates;
  let cap = Infinity;
  const reach = Math.hypot(f.w, f.d) / 2 + COURSE_CORRIDOR;
  for (let k = 0; k + 1 < gates.length; k++) {
    const a = gates[k]!;
    const b = gates[k + 1]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const u = clamp(((f.x - a.x) * dx + (f.z - a.z) * dz) / len2, 0, 1);
    const px = a.x + dx * u;
    const pz = a.z + dz * u;
    if (Math.hypot(f.x - px, f.z - pz) > reach) continue;
    const line = lerp(a.y, b.y, u);
    cap = Math.min(cap, line - a.radius - COURSE_HEADROOM);
  }
  return cap;
}

export interface PlaceOptions {
  /** Largest ground rise allowed under the footprint, metres. */
  maxRise?: number;
}

/**
 * A volume on the ground of one region: every probe of the footprint in the
 * region, ground flat enough, off the bridges, and clipped under the course.
 * Returns null when it does not fit. Height may shrink to the course ceiling,
 * but never below minH.
 */
export function placeVolume(
  t: MetroTerrainData,
  code: number,
  id: string,
  kind: MetroBuildingKind,
  f: Footprint,
  h: number,
  minH: number,
  opts: PlaceOptions = {},
): MetroBuilding | null {
  const rect = { id, ...f };
  if (!footprintInZone(t, rect, code)) return null;
  const g = groundRange(t, rect);
  if (g.max - g.min > (opts.maxRise ?? 2.5)) return null;
  if (!clearOfBridges(t, f)) return null;
  const top = Math.min(g.max + h, courseCeiling(t, f));
  const hh = top - g.max;
  if (hh < minH) return null;
  return { id, kind, x: f.x, z: f.z, w: f.w, d: f.d, h: hh, base: g.max };
}

/** Gates of the course, for the tests. */
export function metroCourseGates(t: MetroTerrainData): readonly GatePoint[] {
  return obstacles(t).gates;
}
