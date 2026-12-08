import type { BuildingInstance } from "./chunk";
import { sampleHeight } from "./heightfield";
import type { MapDefinition } from "./mapDefinition";

/**
 * Authored village: houses scattered over the map's village disc, denser near
 * the middle, an open square at the centre, none on steep ground. Each house
 * sits on the lowest corner of its footprint and grows a foundation to meet the
 * uphill side, so it never floats on a slope.
 *
 * The generic region rule cannot place them: the Pacific village sits at ~260 m,
 * above the 200 m ceiling for SUBURB ground.
 */

const SPACING = 36;
const JITTER = 9;
/** Open square at the centre, metres. */
const PLAZA = 40;
/** Max rise across a footprint, metres. */
const MAX_STEP = 5;

function hash(i: number, j: number, salt: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const cache = new Map<string, readonly BuildingInstance[]>();

/** Every house of the map's village (deterministic, cached per map). */
export function villageHouses(map: MapDefinition): readonly BuildingInstance[] {
  const hit = cache.get(map.id);
  if (hit) return hit;
  const v = map.village;
  const out: BuildingInstance[] = [];
  const n = Math.ceil(v.radius / SPACING);
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const x = v.x + i * SPACING + (hash(i, j, 1) - 0.5) * 2 * JITTER;
      const z = v.z + j * SPACING + (hash(i, j, 2) - 0.5) * 2 * JITTER;
      const r = Math.hypot(x - v.x, z - v.z);
      if (r < PLAZA || r > v.radius * 0.95) continue;
      // Dense core, thinning toward the edge.
      const keep = 0.85 - 0.55 * (r / v.radius);
      if (hash(i, j, 3) > keep) continue;

      const w = 10 + hash(i, j, 4) * 7;
      const d = 8 + hash(i, j, 5) * 5;
      // Facing the square, snapped to 15° so streets read as streets.
      const face = Math.atan2(v.x - x, v.z - z);
      const yaw = Math.round(face / (Math.PI / 12)) * (Math.PI / 12);
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      let lo = Infinity;
      let hi = -Infinity;
      for (const [ax, az] of [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
        [0.5, 0.5],
      ] as const) {
        const lx = ax * w;
        const lz = az * d;
        const h = sampleHeight(x + lx * c + lz * s, z - lx * s + lz * c, map);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo > MAX_STEP || lo < 3) continue;
      const body = 7 + hash(i, j, 6) * 3.5;
      out.push({
        id: `v_${i}_${j}`,
        x,
        y: lo - 0.4,
        z,
        w,
        h: body + (hi - lo) + 0.4,
        d,
        yaw,
        kind: "house",
      });
    }
  }
  cache.set(map.id, out);
  return out;
}
