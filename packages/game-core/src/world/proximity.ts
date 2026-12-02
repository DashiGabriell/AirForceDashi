import type { BuildingAabb } from "./buildingHit";

/** Seconds to impact that raise the caution, then the warning (B5, Q2). */
export const OBSTACLE_CAUTION_S = 4;
export const OBSTACLE_WARNING_S = 2.5;
/** Extra clearance around each volume, metres, so a near miss still alerts. */
export const OBSTACLE_MARGIN = 15;
/** Below this speed the alert stays silent (taxi, stall). */
const MIN_SPEED = 20;

export type ObstacleLevel = "none" | "caution" | "warning";

export interface ObstacleAlert {
  level: ObstacleLevel;
  /** Seconds to the nearest volume ahead, Infinity when none. */
  timeToImpact: number;
  id: string | null;
}

export const NO_OBSTACLE: ObstacleAlert = { level: "none", timeToImpact: Infinity, id: null };

/** Time along the ray until it enters the box, or Infinity. 0 when already inside. */
function rayBoxTime(
  px: number,
  py: number,
  pz: number,
  vx: number,
  vy: number,
  vz: number,
  b: BuildingAabb,
  margin: number,
): number {
  let t0 = 0;
  let t1 = Infinity;
  const axes: readonly [number, number, number, number][] = [
    [px, vx, b.cx, b.hx + margin],
    [py, vy, b.cy, b.hy + margin],
    [pz, vz, b.cz, b.hz + margin],
  ];
  for (const [p, v, c, h] of axes) {
    const lo = c - h;
    const hi = c + h;
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return Infinity;
      continue;
    }
    let a = (lo - p) / v;
    let z = (hi - p) / v;
    if (a > z) [a, z] = [z, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, z);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/**
 * Tower proximity alert (Q2): the volume the jet would hit first if it kept
 * its velocity, as seconds to impact. Only an alert; the auto pull and the
 * altitude warnings keep measuring the terrain alone (§4.2).
 */
export function obstacleAhead(
  pos: { x: number; y: number; z: number },
  vel: { x: number; y: number; z: number },
  boxes: readonly BuildingAabb[],
  margin = OBSTACLE_MARGIN,
): ObstacleAlert {
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  if (speed < MIN_SPEED) return NO_OBSTACLE;
  let best = Infinity;
  let id: string | null = null;
  for (const b of boxes) {
    const t = rayBoxTime(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, b, margin);
    if (t < best) {
      best = t;
      id = b.id;
    }
  }
  if (best > OBSTACLE_CAUTION_S) return NO_OBSTACLE;
  return { level: best <= OBSTACLE_WARNING_S ? "warning" : "caution", timeToImpact: best, id };
}
