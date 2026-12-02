import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { groundRange } from "./metroAirport";
import { footprintHalfExtents } from "./metroBridges";
import { buildMetroCity } from "./metroCity";
import type { MetroBuilding } from "./metroDowntown";
import { FINANCIAL_CODE, FINANCIAL_MAX_H, FINANCIAL_PLAZA, buildFinancialBlockout } from "./metroFinancial";
import {
  GREEN_CODE,
  GREEN_MAX_SLOPE,
  METRO_TREE_DETAIL_BUDGET,
  buildGreenBlockout,
  slopeUnder,
  thinTrees,
} from "./metroGreen";
import { METRO_GRID_N, decodeMetroHeights, metroZoneAt, sampleMetroHeight, type MetroTerrainData } from "./metroGrid";
import { INDUSTRIAL_CODE, buildIndustrialBlockout } from "./metroIndustrial";
import { clearOfBridges } from "./metroRegionKit";
import { RESIDENTIAL_CODE, buildResidentialBlockout } from "./metroResidential";
import {
  METRO_DETAIL_BUDGET,
  METRO_HLOD_BUDGET,
  METRO_SECTOR_N,
  buildMetroHlod,
  indexMetroSectors,
  isAlwaysOn,
  metroDetailWindow,
  metroWindowItems,
} from "./metroSectors";

const DIR = fileURLToPath(new URL("../../../../assets/maps/metropolitan/", import.meta.url));
const terrain: MetroTerrainData = {
  n: METRO_GRID_N,
  heights: decodeMetroHeights(
    new Uint8Array(gunzipSync(readFileSync(DIR + "heightmap_2049.u16.gz"))),
    METRO_GRID_N,
  ),
  zones: new Uint8Array(gunzipSync(readFileSync(DIR + "zoning_2049.u8.gz"))),
};

const financial = buildFinancialBlockout(terrain);
const residential = buildResidentialBlockout(terrain);
const industrial = buildIndustrialBlockout(terrain);
const green = buildGreenBlockout(terrain);
const city = buildMetroCity(terrain);

function corners(b: MetroBuilding): (readonly [number, number])[] {
  return [
    [b.x - b.w / 2, b.z - b.d / 2],
    [b.x + b.w / 2, b.z - b.d / 2],
    [b.x - b.w / 2, b.z + b.d / 2],
    [b.x + b.w / 2, b.z + b.d / 2],
  ];
}

/** Pairs of volumes closer than gap, via a coarse spatial hash. */
function crowded(list: readonly MetroBuilding[], gap: number): string[] {
  const cell = 400;
  const grid = new Map<string, MetroBuilding[]>();
  for (const b of list) {
    const k = `${Math.floor(b.x / cell)},${Math.floor(b.z / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(b);
  }
  const out: string[] = [];
  for (const p of list) {
    const ci = Math.floor(p.x / cell);
    const cj = Math.floor(p.z / cell);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++)
        for (const q of grid.get(`${ci + di},${cj + dj}`) ?? []) {
          if (q.id <= p.id) continue;
          const gx = Math.abs(p.x - q.x) - (p.w + q.w) / 2;
          const gz = Math.abs(p.z - q.z) - (p.d + q.d) / 2;
          if (Math.max(gx, gz) < gap) out.push(`${p.id} x ${q.id}`);
        }
  }
  return out;
}

const REGIONS = [
  { name: "Financial", code: FINANCIAL_CODE, list: financial.buildings, min: 350, max: 520, gap: 60, again: () => buildFinancialBlockout(terrain) },
  { name: "Residential", code: RESIDENTIAL_CODE, list: residential, min: 900, max: 1400, gap: 40, again: () => buildResidentialBlockout(terrain) },
  { name: "Industrial", code: INDUSTRIAL_CODE, list: industrial.buildings, min: 550, max: 900, gap: 10, again: () => buildIndustrialBlockout(terrain) },
] as const;

for (const r of REGIONS) {
  describe(`${r.name} blockout`, () => {
    it("is deterministic", () => {
      expect(r.again()).toEqual(r.name === "Residential" ? residential : r.name === "Financial" ? financial : industrial);
    });
    it("stays inside its budget", () => {
      expect(r.list.length).toBeGreaterThanOrEqual(r.min);
      expect(r.list.length).toBeLessThanOrEqual(r.max);
    });
    it("keeps every footprint corner in the region", () => {
      const out: string[] = [];
      for (const b of r.list) for (const [x, z] of corners(b)) if (metroZoneAt(terrain, x, z) !== r.code) out.push(b.id);
      expect(out).toEqual([]);
    });
    it("leaves streets between volumes", () => {
      expect(crowded(r.list, r.gap)).toEqual([]);
    });
    it("stands on flat ground, base at the highest ground under it", () => {
      for (const b of r.list) {
        const g = groundRange(terrain, { id: b.id, x: b.x, z: b.z, w: b.w, d: b.d });
        expect(g.max - g.min).toBeLessThanOrEqual(2.5);
        expect(Math.abs(b.base - g.max)).toBeLessThan(0.01);
      }
    });
    it("keeps clear of the bridges and their ramps", () => {
      expect(r.list.filter((b) => !clearOfBridges(terrain, b)).map((b) => b.id)).toEqual([]);
    });
  });
}

describe("Financial specifics", () => {
  it("builds offices of 60–200 m, never above the Downtown icons (Q1)", () => {
    for (const b of financial.buildings) {
      expect(b.kind).toBe("office");
      expect(b.h).toBeGreaterThanOrEqual(60);
      expect(b.h).toBeLessThanOrEqual(FINANCIAL_MAX_H);
    }
  });
  it("keeps the corporate plaza open", () => {
    const p = FINANCIAL_PLAZA;
    for (const b of financial.buildings) {
      const inside = Math.abs(b.x - p.x) < (p.w + b.w) / 2 && Math.abs(b.z - p.z) < (p.d + b.d) / 2;
      expect(inside).toBe(false);
    }
    expect(financial.slabs.some((s) => s.kind === "plaza")).toBe(true);
  });
});

describe("Residential specifics", () => {
  it("builds houses, schools and 3–12 floor apartments", () => {
    for (const b of residential) {
      expect(["house", "apartment", "school"]).toContain(b.kind);
      if (b.kind === "apartment") {
        expect(b.h).toBeGreaterThanOrEqual(9.6 - 1e-9);
        expect(b.h).toBeLessThanOrEqual(38.4 + 1e-9);
      }
    }
  });
  it("gets denser and taller toward the Downtown canal", () => {
    const east = residential.filter((b) => b.x > -9000);
    const west = residential.filter((b) => b.x < -15000);
    const mean = (xs: MetroBuilding[]): number => xs.reduce((s, b) => s + b.h, 0) / xs.length;
    expect(mean(east)).toBeGreaterThan(mean(west));
    expect(east.length / 4000).toBeGreaterThan(west.length / 5000);
  });
});

describe("Industrial specifics", () => {
  it("has factories, chimneys, warehouses, tanks and silos", () => {
    const kinds = new Set(industrial.buildings.map((b) => b.kind));
    for (const k of ["factory", "chimney", "warehouse", "tank", "silo"]) expect(kinds.has(k as never)).toBe(true);
  });
  it("runs the freight line into the Harbor", () => {
    const rail = industrial.slabs.filter((s) => s.kind === "rail");
    expect(rail.length).toBeGreaterThan(60);
    expect(rail.some((s) => metroZoneAt(terrain, s.x, s.z) === 6)).toBe(true);
    for (const s of rail) expect([4, 6]).toContain(metroZoneAt(terrain, s.x, s.z));
  });
});

describe("Green Zone", () => {
  it("is deterministic", () => {
    expect(buildGreenBlockout(terrain)).toEqual(green);
  });
  it("plants 2,000 to 4,000 clumps, all inside the zone", () => {
    expect(green.trees.length).toBeGreaterThanOrEqual(2000);
    expect(green.trees.length).toBeLessThanOrEqual(4000);
    for (const tr of green.trees) expect(metroZoneAt(terrain, tr.x, tr.z)).toBe(GREEN_CODE);
  });
  it("puts nothing on steep slopes and nothing floating", () => {
    for (const tr of green.trees) {
      expect(slopeUnder(terrain, tr.x, tr.z, tr.r)).toBeLessThanOrEqual(GREEN_MAX_SLOPE);
      expect(tr.base).toBeLessThanOrEqual(sampleMetroHeight(terrain, tr.x, tr.z) + 1e-6);
    }
  });
  it("has lakes whose surface stays under the whole rim, and trails", () => {
    const lakes = green.slabs.filter((s) => s.kind === "lake");
    expect(lakes.length).toBeGreaterThanOrEqual(10);
    for (const l of lakes) {
      const top = l.base + (l.h ?? 0);
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const rx = l.x + Math.cos(a) * (l.w / 2);
        const rz = l.z + Math.sin(a) * (l.d / 2);
        expect(sampleMetroHeight(terrain, rx, rz)).toBeGreaterThan(top);
      }
    }
    expect(green.slabs.filter((s) => s.kind === "trail").length).toBeGreaterThan(200);
  });
  it("keeps trees out of the water", () => {
    const lakes = green.slabs.filter((s) => s.kind === "lake");
    for (const tr of green.trees)
      for (const l of lakes) {
        const inBox = Math.abs(tr.x - l.x) < l.w / 2 && Math.abs(tr.z - l.z) < l.d / 2;
        if (inBox) expect(sampleMetroHeight(terrain, tr.x, tr.z)).toBeGreaterThan(l.base + (l.h ?? 0));
      }
  });
});

describe("Metropolitan budget (Q14 revised, B2)", () => {
  const idx = indexMetroSectors(city.buildings, isAlwaysOn);
  const trees = indexMetroSectors(city.trees);
  it("keeps every 3 × 3 window under the detail budget", () => {
    let worst = 0;
    for (let j = 0; j < METRO_SECTOR_N; j++)
      for (let i = 0; i < METRO_SECTOR_N; i++) {
        const w = metroDetailWindow({ i, j });
        worst = Math.max(worst, metroWindowItems(idx, w).length + idx.always.length);
        expect(metroWindowItems(trees, w).length).toBeLessThanOrEqual(METRO_TREE_DETAIL_BUDGET);
      }
    expect(worst).toBeLessThanOrEqual(METRO_DETAIL_BUDGET);
  });
  it("keeps the whole-map HLOD under its budget", () => {
    let n = 0;
    for (const list of buildMetroHlod(idx).values()) n += list.length;
    expect(n).toBeLessThanOrEqual(METRO_HLOD_BUDGET);
    expect(thinTrees(city.trees).length).toBeLessThan(city.trees.length / 4);
  });
  it("keeps every CheckPoint gate clear of every volume and tree", () => {
    const clashes: string[] = [];
    const all = [
      ...city.buildings,
      ...city.trees.map((t) => ({ id: t.id, x: t.x, z: t.z, w: 2 * t.r, d: 2 * t.r, h: t.h, base: t.base })),
    ];
    for (const [i, g] of city.gates.entries()) {
      for (const o of all) {
        const e = footprintHalfExtents(o);
        const dx = Math.max(0, Math.abs(g.x - o.x) - e.hx);
        const dz = Math.max(0, Math.abs(g.z - o.z) - e.hz);
        if (Math.hypot(dx, dz) > g.radius + 5) continue;
        if (o.base + o.h >= g.y - g.radius - 10) clashes.push(`gate ${i} x ${o.id}`);
      }
    }
    expect(clashes).toEqual([]);
  });
});
