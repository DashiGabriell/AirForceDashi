import {
  CHECKPOINT_FIRST_LEAD,
  CP_LEVEL_COUNT,
  checkpointDef,
  type CheckpointDef,
} from "@afd/shared-types";
import { WATER_LEVEL } from "../constants";
import { lerp } from "../math/vec3";
import { NE_VILLAGE } from "../world/places";

export { CHECKPOINT_FIRST_LEAD, CP_LEVEL_COUNT, checkpointDef, type CheckpointDef };

/** Every checkpoint level starts over NE Village, nose toward the map interior. */
export const CHECKPOINT_START = {
  x: NE_VILLAGE.x,
  z: NE_VILLAGE.z,
  heading: Math.atan2(NE_VILLAGE.x, NE_VILLAGE.z),
};

export interface GatePoint {
  x: number;
  y: number;
  z: number;
  /** Unit normal = path tangent (fly-through axis). */
  nx: number;
  ny: number;
  nz: number;
  radius: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * True when the gate lies closer to horizontal ("deitado") than vertical ("de pé").
 * Driven by path pitch: climb/dive segments lay the ring flat.
 */
export function gateIsFlat(g: Pick<GatePoint, "ny">): boolean {
  return Math.abs(g.ny) >= 0.35;
}

/**
 * Build a flyable 3D ribbon: S-curves + climb/dive ladders that intensify with level.
 * Each gate faces along the path tangent (upright on flat legs, laid flat on steep legs).
 */
export function buildCheckpointPoints(
  level: number,
  origin: { x: number; y: number; z: number },
  heading: number,
  heightFn?: (x: number, z: number) => number,
): GatePoint[] {
  const d = checkpointDef(level);
  const t = (d.level - 1) / (CP_LEVEL_COUNT - 1);
  const seed = (d.level * 2654435761) >>> 0;

  let yaw = heading;
  let pitch = 0;
  let x = origin.x;
  let y = origin.y;
  let z = origin.z;

  const out: GatePoint[] = [];

  for (let i = 0; i < d.rings; i++) {
    const jitter = hash01(seed + i * 17.3);
    const first = i === 0;
    // First leg stays on the spawn heading so the opening gate is straight ahead.
    if (!first) {
      const hand = (d.level % 2 === 0 ? -1 : 1) * (i % 2 === 0 ? 1 : -1);
      let turn = hand * d.turnAmp * (0.75 + 0.25 * Math.sin(i * 1.3 + d.level));
      if (t > 0.28 && i % 4 === 0) {
        turn = hand * d.turnAmp * lerp(1.1, 1.45, t);
      }
      yaw += turn;
    }
    const step = first ? CHECKPOINT_FIRST_LEAD : d.spacing;

    // Climb / level / dive / level. Flat legs keep the ring upright ("de pé").
    // Steep legs lay it down ("deitado"). Early levels stay level.
    let pitchTarget = 0;
    if (d.altAmp > 0) {
      const leg = Math.floor(i / 2) % 4;
      const climbSign = d.level % 3 === 0 ? -1 : 1;
      if (leg === 0) pitchTarget = climbSign * d.altAmp;
      else if (leg === 2) pitchTarget = -climbSign * d.altAmp;
      else pitchTarget = 0;
      if (jitter > 0.82) pitchTarget *= 0.45;
    }
    pitch += (pitchTarget - pitch) * (d.altAmp > 0 ? 0.9 : 1);
    pitch = clamp(pitch, -Math.max(d.altAmp, 0.001), Math.max(d.altAmp, 0.001));
    if (d.altAmp === 0) pitch = 0;

    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const nx = -Math.sin(yaw) * cp;
    const ny = sp;
    const nz = -Math.cos(yaw) * cp;
    const len = Math.hypot(nx, ny, nz) || 1;

    x += (nx / len) * step;
    y += (ny / len) * step;
    z += (nz / len) * step;

    out.push({
      x,
      y,
      z,
      nx: nx / len,
      ny: ny / len,
      nz: nz / len,
      radius: d.radius,
    });
  }

  // Lift the whole ribbon together so terrain clearance does not flatten climbs.
  let lift = WATER_LEVEL + 80 - Math.min(...out.map((g) => g.y));
  if (heightFn) {
    for (const g of out) {
      lift = Math.max(lift, heightFn(g.x, g.z) + 110 - g.y);
    }
  }
  if (lift > 0) {
    for (const g of out) g.y += lift;
  }

  return out;
}
