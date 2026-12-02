import { groundRange, type MetroSlab } from "./metroAirport";
import type { MetroBuilding } from "./metroDowntown";
import { metroZoneAt, type MetroTerrainData } from "./metroGrid";
import { HARBOR_CODE } from "./metroHarbor";
import { hashRand, lerp, placeVolume } from "./metroRegionKit";

export interface MetroIndustrialLayout {
  buildings: MetroBuilding[];
  slabs: MetroSlab[];
}

export const INDUSTRIAL_CODE = 4;
const LOT = 640;
const X0 = 5600;
const X1 = 20000;
const Z0 = -20000;
const Z1 = -7400;
/** Freight line from the Industrial Zone down into the Harbor yard. */
export const RAIL_X = 17200;
const RAIL_Z0 = -19000;
const RAIL_Z1 = -2600;
const RAIL_PIECE = 200;
/** Sidings of the marshalling yard, either side of the main line. */
const YARD_TRACKS = 6;
const YARD_Z0 = -11800;
const YARD_Z1 = -8200;

type LotKind = "factory" | "warehouses" | "tanks" | "silos";

function lotKind(bi: number, bj: number): LotKind {
  const r = hashRand(bi, bj, 601);
  return r < 0.4 ? "factory" : r < 0.72 ? "warehouses" : r < 0.88 ? "tanks" : "silos";
}

/**
 * Industrial Zone: 640 m lots of factory sheds with chimneys, warehouse
 * pairs, tank farms and silo groups, plus the freight line and its
 * marshalling yard running south into the Harbor. Deterministic.
 */
export function buildIndustrialBlockout(t: MetroTerrainData): MetroIndustrialLayout {
  const buildings: MetroBuilding[] = [];
  const slabs: MetroSlab[] = [];
  const add = (b: MetroBuilding | null): void => {
    if (b) buildings.push(b);
  };
  const C = INDUSTRIAL_CODE;
  for (let z = Z0 + LOT / 2; z < Z1; z += LOT) {
    for (let x = X0 + LOT / 2; x < X1; x += LOT) {
      const bi = Math.round(x / LOT);
      const bj = Math.round(z / LOT);
      // Keep the rail corridor clear.
      if (Math.abs(x - RAIL_X) < LOT * 0.6 + (z > YARD_Z0 - LOT ? 160 : 0)) continue;
      if (hashRand(bi, bj, 600) < 0.12) continue;
      const id = `ind-${bi}-${bj}`;
      switch (lotKind(bi, bj)) {
        case "factory": {
          const w = lerp(180, 280, hashRand(bi, bj, 602));
          const d = lerp(100, 160, hashRand(bi, bj, 603));
          const shed = placeVolume(t, C, `${id}-factory`, "factory", { x, z, w, d }, lerp(16, 26, hashRand(bi, bj, 604)), 12);
          add(shed);
          if (shed && hashRand(bi, bj, 613) < 0.45) {
            const cx = x + (w / 2 + 20) * (hashRand(bi, bj, 605) < 0.5 ? -1 : 1);
            add(placeVolume(t, C, `${id}-chimney`, "chimney", { x: cx, z: z - d / 4, w: 10, d: 10 }, lerp(55, 90, hashRand(bi, bj, 606)), 40));
          }
          break;
        }
        case "warehouses":
          for (const s of [-1, 1]) {
            add(placeVolume(t, C, `${id}-wh${s}`, "warehouse", { x, z: z + s * 90, w: lerp(200, 300, hashRand(bi, bj, 607)), d: 70 }, 13, 10));
          }
          break;
        case "tanks":
          for (let k = 0; k < 4; k++) {
            const ox = (k % 2 ? 1 : -1) * 55;
            const oz = (k < 2 ? 1 : -1) * 55;
            add(placeVolume(t, C, `${id}-tank${k}`, "tank", { x: x + ox, z: z + oz, w: 38, d: 38 }, lerp(12, 18, hashRand(bi, bj, 608 + k)), 10));
          }
          break;
        case "silos":
          for (let k = 0; k < 3; k++) {
            add(placeVolume(t, C, `${id}-silo${k}`, "silo", { x: x + (k - 1) * 36, z, w: 22, d: 22 }, lerp(32, 45, hashRand(bi, bj, 612)), 25));
          }
          break;
      }
    }
  }

  // Freight line and yard: pieces only where the ground is Industrial or Harbor and flat.
  const railPiece = (id: string, x: number, z: number): void => {
    const r = { id, x, z, w: 6, d: RAIL_PIECE };
    for (const [px, pz] of [[x, z - RAIL_PIECE / 2], [x, z], [x, z + RAIL_PIECE / 2]] as const) {
      const zone = metroZoneAt(t, px, pz);
      if (zone !== INDUSTRIAL_CODE && zone !== HARBOR_CODE) return;
    }
    const g = groundRange(t, r);
    if (g.max - g.min > 1.5) return;
    slabs.push({ id, kind: "rail", x, z, w: 6, d: RAIL_PIECE, base: g.max });
  };
  for (let z = RAIL_Z0 + RAIL_PIECE / 2; z < RAIL_Z1; z += RAIL_PIECE) {
    railPiece(`rail-main-${Math.round(z)}`, RAIL_X, z);
  }
  for (let k = 1; k <= YARD_TRACKS; k++) {
    const x = RAIL_X + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 22;
    for (let z = YARD_Z0 + RAIL_PIECE / 2; z < YARD_Z1; z += RAIL_PIECE) {
      railPiece(`rail-yard${k}-${Math.round(z)}`, x, z);
    }
  }
  return { buildings, slabs };
}
