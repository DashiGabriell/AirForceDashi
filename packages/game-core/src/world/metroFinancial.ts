import type { MetroSlab } from "./metroAirport";
import type { MetroBuilding } from "./metroDowntown";
import type { MetroTerrainData } from "./metroGrid";
import { clamp, hashRand, lerp, placeVolume } from "./metroRegionKit";
import { groundUnder, footprintInZone } from "./metroAirport";

export interface MetroFinancialLayout {
  buildings: MetroBuilding[];
  slabs: MetroSlab[];
}

export const FINANCIAL_CODE = 2;
/** Corporate plaza in the middle of the district, on the 10 m plateau. */
export const FINANCIAL_PLAZA = { x: 6700, z: -3400, w: 420, d: 420 } as const;
const PITCH = 270;
const BLOCK = 190;
/** Financial towers stay under the Downtown icons (Q1). */
export const FINANCIAL_MAX_H = 200;
const FINANCIAL_MIN_H = 60;
const X0 = 3900;
const X1 = 9700;
const Z0 = -8400;
const Z1 = 1500;

/**
 * Financial District: dense office blocks of 60–200 m on a regular grid,
 * tallest around the corporate plaza and stepping down toward the canals.
 * The plaza stays open; the east bridge head and the course corridor stay
 * clear (towers under gates 7 and 8 are cut to the corridor ceiling).
 * Deterministic for a given terrain.
 */
export function buildFinancialBlockout(t: MetroTerrainData): MetroFinancialLayout {
  const buildings: MetroBuilding[] = [];
  const slabs: MetroSlab[] = [];
  const p = FINANCIAL_PLAZA;
  const plazaRect = { id: "fin-plaza", x: p.x, z: p.z, w: p.w, d: p.d };
  if (footprintInZone(t, plazaRect, FINANCIAL_CODE)) {
    slabs.push({ id: "fin-plaza", kind: "plaza", x: p.x, z: p.z, w: p.w, d: p.d, base: groundUnder(t, plazaRect) });
  }
  const maxDist = Math.hypot(X1 - X0, Z1 - Z0) / 2;
  for (let z = Z0 + PITCH / 2; z < Z1; z += PITCH) {
    for (let x = X0 + PITCH / 2; x < X1; x += PITCH) {
      const bi = Math.round(x / PITCH);
      const bj = Math.round(z / PITCH);
      if (Math.abs(x - p.x) < p.w / 2 + BLOCK / 2 && Math.abs(z - p.z) < p.d / 2 + BLOCK / 2) continue;
      if (hashRand(bi, bj, 401) < 0.06) continue;
      const dist = Math.hypot(x - p.x, z - p.z);
      const near = 1 - clamp(dist / maxDist, 0, 1);
      const w = lerp(60, BLOCK - 10, hashRand(bi, bj, 402));
      const d = lerp(60, BLOCK - 10, hashRand(bi, bj, 403));
      const jx = (BLOCK - w) * 0.3 * (hashRand(bi, bj, 404) * 2 - 1);
      const jz = (BLOCK - d) * 0.3 * (hashRand(bi, bj, 405) * 2 - 1);
      const peak = lerp(FINANCIAL_MIN_H, FINANCIAL_MAX_H, near * near);
      const h = clamp(peak * lerp(0.75, 1.1, hashRand(bi, bj, 406)), FINANCIAL_MIN_H, FINANCIAL_MAX_H);
      const b = placeVolume(t, FINANCIAL_CODE, `fin-office-${bi}-${bj}`, "office", { x: x + jx, z: z + jz, w, d }, h, FINANCIAL_MIN_H);
      if (b) buildings.push(b);
    }
  }
  return { buildings, slabs };
}
