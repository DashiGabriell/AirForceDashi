import type { MapDefinition, MapFlatDisc } from "./mapDefinition";

/**
 * Finer relief on top of a baked heightfield, computed where it is sampled so
 * the client, the terrain worker and the server all agree on the ground.
 *
 * - Catmull-Rom between grid samples: slopes run smooth through the grid lines
 *   instead of creasing every cell (31 m on the Pacific).
 * - Micro-relief: two octaves of value noise, scaled up with height, zero on the
 *   beach, the airbase pad, the village and any flat disc the map lists.
 *
 * The noise uses an integer hash, not sin(), so every JS engine gives the same
 * metres (collision is shared with the server).
 */

/** Catmull-Rom weights for t in [0, 1]. */
function crWeights(t: number, out: Float64Array): void {
  const t2 = t * t;
  const t3 = t2 * t;
  out[0] = -0.5 * t3 + t2 - 0.5 * t;
  out[1] = 1.5 * t3 - 2.5 * t2 + 1;
  out[2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
  out[3] = 0.5 * t3 - 0.5 * t2;
}

const WX = new Float64Array(4);
const WZ = new Float64Array(4);

/** Bicubic sample of a u16 grid at fractional cell coords (u, v), 0..65535 scale. */
export function bicubicU16(u16: Uint16Array, res: number, u: number, v: number): number {
  const x1 = Math.floor(u);
  const z1 = Math.floor(v);
  crWeights(u - x1, WX);
  crWeights(v - z1, WZ);
  const last = res - 1;
  let sum = 0;
  for (let j = 0; j < 4; j++) {
    const zz = Math.min(last, Math.max(0, z1 - 1 + j)) * res;
    let row = 0;
    for (let i = 0; i < 4; i++) {
      const xx = Math.min(last, Math.max(0, x1 - 1 + i));
      row += WX[i]! * u16[zz + xx]!;
    }
    sum += WZ[j]! * row;
  }
  return sum;
}

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz * (1 - ux) + (d - b) * ux * uz;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 1 far from every flat zone, 0 inside one, smooth in between. */
function flatMask(wx: number, wz: number, map: MapDefinition, discs: readonly MapFlatDisc[]): number {
  let m = 1;
  const ab = map.airbase;
  if (ab) {
    const dx = Math.max(0, Math.abs(wx - ab.x) - ab.halfX);
    const dz = Math.max(0, Math.abs(wz - ab.z) - ab.halfZ);
    m = Math.min(m, smoothstep(0, 220, Math.hypot(dx, dz)));
  }
  const v = map.village;
  m = Math.min(m, smoothstep(v.radius, v.radius + 250, Math.hypot(wx - v.x, wz - v.z)));
  for (const d of discs) {
    m = Math.min(m, smoothstep(d.radius, d.radius + 150, Math.hypot(wx - d.x, wz - d.z)));
  }
  return m;
}

/** Metres added to the baked height `h` at (wx, wz). Zero when the map has no micro-relief. */
export function microRelief(wx: number, wz: number, h: number, map: MapDefinition): number {
  const relief = map.relief;
  if (!relief || relief.detail <= 0) return 0;
  // Nothing on the beach and the shallows; more on the high slopes.
  const amp =
    relief.detail * smoothstep(8, 40, h) * (0.4 + 0.6 * smoothstep(100, 900, h));
  if (amp <= 0) return 0;
  const mask = flatMask(wx, wz, map, relief.flat ?? []);
  if (mask <= 0) return 0;
  const n =
    (valueNoise(wx / 110, wz / 110) - 0.5) * 1.3 +
    (valueNoise(wx / 45 + 17.3, wz / 45 - 9.1) - 0.5) * 0.7;
  return n * amp * mask;
}
