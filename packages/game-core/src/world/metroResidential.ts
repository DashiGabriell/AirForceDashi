import type { MetroBuilding } from "./metroDowntown";
import type { MetroTerrainData } from "./metroGrid";
import { clamp, hashRand, lerp, placeVolume } from "./metroRegionKit";

export const RESIDENTIAL_CODE = 3;
/** The canal with Downtown runs along this x; density falls away from it. */
export const RESIDENTIAL_CANAL_X = -5200;
const PITCH = 300;
const X0 = -20000;
const X1 = -5000;
const Z0 = -15000;
const Z1 = 700;
/** Past this distance from the canal only houses remain. */
const APARTMENT_REACH = 5000;
const FALLOFF = 15000;
const FLOOR = 3.2;
/** One school per this many blocks along each axis. */
const SCHOOL_EVERY = 7;

/**
 * Residential District: apartment blocks of 3–12 floors near the Downtown
 * canal, thinning into rows of houses farther west. Occupancy falls with the
 * distance from the canal; schools sit on a coarse grid. The west bridge head
 * and gates 2–4 stay clear. Deterministic for a given terrain.
 */
export function buildResidentialBlockout(t: MetroTerrainData): MetroBuilding[] {
  const out: MetroBuilding[] = [];
  for (let z = Z0 + PITCH / 2; z < Z1; z += PITCH) {
    for (let x = X0 + PITCH / 2; x < X1; x += PITCH) {
      const bi = Math.round(x / PITCH);
      const bj = Math.round(z / PITCH);
      const dist = Math.max(0, RESIDENTIAL_CANAL_X - x);
      const near = 1 - clamp(dist / FALLOFF, 0, 1);
      if (bi % SCHOOL_EVERY === 0 && bj % SCHOOL_EVERY === 0) {
        const s = placeVolume(t, RESIDENTIAL_CODE, `res-school-${bi}-${bj}`, "school", { x, z, w: 110, d: 70 }, 12, 10);
        if (s) {
          out.push(s);
          continue;
        }
      }
      if (hashRand(bi, bj, 501) > lerp(0.3, 0.92, near)) continue;
      const jx = (hashRand(bi, bj, 502) * 2 - 1) * 40;
      const jz = (hashRand(bi, bj, 503) * 2 - 1) * 40;
      if (dist < APARTMENT_REACH || hashRand(bi, bj, 504) < 0.12 * near) {
        const floors = Math.round(lerp(3, 12, clamp(near * near * lerp(0.6, 1.15, hashRand(bi, bj, 505)), 0, 1)));
        const w = lerp(50, 110, hashRand(bi, bj, 506));
        const d = lerp(35, 80, hashRand(bi, bj, 507));
        const b = placeVolume(t, RESIDENTIAL_CODE, `res-apartment-${bi}-${bj}`, "apartment", { x: x + jx, z: z + jz, w, d }, floors * FLOOR, 3 * FLOOR);
        if (b) out.push(b);
      } else {
        // A row of houses: one long low volume per block, along x or z.
        const alongX = hashRand(bi, bj, 508) < 0.5;
        const len = lerp(90, 170, hashRand(bi, bj, 509));
        const f = { x: x + jx, z: z + jz, w: alongX ? len : 32, d: alongX ? 32 : len };
        const b = placeVolume(t, RESIDENTIAL_CODE, `res-house-${bi}-${bj}`, "house", f, lerp(6.5, 9, hashRand(bi, bj, 510)), 6);
        if (b) out.push(b);
      }
    }
  }
  return out;
}
