import { CHECKPOINT_ROUTES, type CheckpointRouteId, type PacificRouteId } from "@afd/shared-types";
import { WATER_LEVEL } from "../constants";
import { sampleHeight } from "../world/heightfield";
import { PACIFIC_MAP } from "../world/pacificMap";
import type { GatePoint } from "./checkpointLevels";

/**
 * Authored CheckPoint courses on the Pacific, ranked apart from the 30
 * procedural levels (their records stay comparable). Pure functions of the
 * baked heightfield, so the server-side bounds in shared-types can be checked
 * against the real gates by test.
 */

interface Waypoint {
  x: number;
  z: number;
  /** Metres above the ground (or the sea) under the gate. */
  agl: number;
  /** Absolute height instead of `agl`. */
  y?: number;
}

/** Crater Peak's central cone; the ring valley around it sits at ~1 200 m. */
const CONE = { x: 480, z: 420 };

function ring(cx: number, cz: number, r: number, fromDeg: number, stepDeg: number, n: number, agl: number): Waypoint[] {
  const out: Waypoint[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((fromDeg + i * stepDeg) * Math.PI) / 180;
    out.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, agl });
  }
  return out;
}

/**
 * Points round the cone on alternating contour lines: along each bearing, the
 * first spot (walking out from the summit) whose ground is below `heights[i]`.
 */
function contourSlalom(fromDeg: number, stepDeg: number, heights: readonly number[], agl: number): Waypoint[] {
  const out: Waypoint[] = [];
  heights.forEach((target, i) => {
    const a = ((fromDeg + i * stepDeg) * Math.PI) / 180;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let r = 300;
    while (r < 3500 && sampleHeight(CONE.x + dx * r, CONE.z + dz * r, PACIFIC_MAP) > target) r += 20;
    out.push({ x: CONE.x + dx * r, z: CONE.z + dz * r, agl });
  });
  return out;
}

const WAYPOINTS: Record<PacificRouteId, readonly Waypoint[]> = {
  // In from the west, one lap of the ring valley round the cone, over the
  // summit and down the east face.
  "pacific-crater": [
    { x: -900, z: 420, agl: 160 },
    ...ring(CONE.x, CONE.z, 520, 180, -36, 10, 70),
    { x: CONE.x, z: CONE.z, agl: 110 },
    { x: 1700, z: 420, agl: 220 },
  ],
  // Slalom round the massif's flanks, in and out of the gullies.
  "pacific-slopes": contourSlalom(200, -28, [800, 1000, 800, 1000, 800, 1000, 800, 1000, 800, 1000, 800, 1000], 90),
  // Low over the water: west sound, south coast, round the village island.
  "pacific-islands": [
    { x: -4000, z: 2700, agl: 70 },
    { x: -2600, z: 2850, agl: 70 },
    { x: -1000, z: 2950, agl: 70 },
    { x: 300, z: 2950, agl: 70 },
    { x: 1500, z: 3150, agl: 70 },
    { x: 2200, z: 3700, agl: 70 },
    { x: 2400, z: 4450, agl: 70 },
    { x: 3700, z: 4650, agl: 70 },
    { x: 5300, z: 4300, agl: 70 },
    { x: 5300, z: 2700, agl: 70 },
    { x: 4200, z: 2300, agl: 70 },
    { x: 3200, z: 2200, agl: 70 },
  ],
};

/** Land routes lift their gates until every leg clears the ground by this much. */
const LEG_CLEARANCE = 55;
/** Over-water routes stay low; their legs must simply not cross land. */
const WATER_ROUTES: ReadonlySet<PacificRouteId> = new Set(["pacific-islands"]);

/** Lowest height of the straight leg a→b above the ground, and where. */
export function legClearance(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  let worst = Infinity;
  const n = Math.max(8, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 15));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const y = a.y + (b.y - a.y) * t;
    worst = Math.min(worst, y - ground(x, z));
  }
  return worst;
}

/** Gate aperture radius of every Pacific route, metres. */
export const PACIFIC_ROUTE_GATE_RADIUS = 42;

function ground(x: number, z: number): number {
  return Math.max(WATER_LEVEL, sampleHeight(x, z, PACIFIC_MAP));
}

export interface PacificRoute {
  id: CheckpointRouteId;
  gates: GatePoint[];
  /** Where the jet starts: 1.6 km before the first gate, nose on it. */
  spawn: { x: number; y: number; z: number; heading: number };
}

const cache = new Map<PacificRouteId, PacificRoute>();

export function pacificRoute(id: PacificRouteId): PacificRoute {
  const hit = cache.get(id);
  if (hit) return hit;
  const wps = WAYPOINTS[id];
  const pts = wps.map((w) => ({ x: w.x, z: w.z, y: w.y ?? ground(w.x, w.z) + w.agl }));
  if (!WATER_ROUTES.has(id)) {
    // Raise both ends of any leg that dips under the clearance, until none does.
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 1; i < pts.length; i++) {
        const c = legClearance(pts[i - 1]!, pts[i]!);
        if (c < LEG_CLEARANCE) {
          const up = Math.ceil(LEG_CLEARANCE - c) + 1;
          pts[i - 1]!.y += up;
          pts[i]!.y += up;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
  const route = routeFromPoints(id, pts, PACIFIC_ROUTE_GATE_RADIUS, (x, z) => ground(x, z) + 250);
  cache.set(id, route);
  return route;
}

/**
 * Gates facing along the path (previous gate → next gate) and a spawn 1.6 km
 * before the first one, nose on it, no lower than the first gate nor `minSpawnY`.
 */
export function routeFromPoints(
  id: CheckpointRouteId,
  pts: ReadonlyArray<{ x: number; y: number; z: number }>,
  radius: number,
  minSpawnY: (x: number, z: number) => number,
): PacificRoute {
  const gates: GatePoint[] = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    let nx = b.x - a.x;
    let ny = b.y - a.y;
    let nz = b.z - a.z;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    return { x: p.x, y: p.y, z: p.z, nx, ny, nz, radius };
  });
  const g0 = gates[0]!;
  const hx = g0.nx;
  const hz = g0.nz;
  const hl = Math.hypot(hx, hz) || 1;
  const sx = g0.x - (hx / hl) * 1600;
  const sz = g0.z - (hz / hl) * 1600;
  return {
    id,
    gates,
    spawn: {
      x: sx,
      z: sz,
      y: Math.max(g0.y, minSpawnY(sx, sz)),
      // Forward for heading h is (-sin h, -cos h).
      heading: Math.atan2(-hx, -hz),
    },
  };
}

/** Straight-line run from the first gate to the last, metres. */
export function routeRun(gates: readonly GatePoint[]): number {
  let run = 0;
  for (let i = 1; i < gates.length; i++) {
    const a = gates[i - 1]!;
    const b = gates[i]!;
    run += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  return run;
}

export { CHECKPOINT_ROUTES };
