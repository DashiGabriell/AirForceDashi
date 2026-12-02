import { describe, expect, it } from "vitest";
import type { MetroBuilding } from "./metroDowntown";
import {
  METRO_HLOD_TALL_PER_SECTOR,
  METRO_SECTOR,
  METRO_SECTOR_HYSTERESIS,
  METRO_SECTOR_N,
  buildSectorHlod,
  indexMetroSectors,
  metroDetailWindow,
  metroSectorOf,
  metroWindowItems,
  nextMetroSectorCentre,
} from "./metroSectors";

function box(id: string, x: number, z: number, h: number, w = 40): MetroBuilding {
  return { id, kind: "low", x, z, w, d: w, h, base: 10 };
}

describe("Metropolitan sectors", () => {
  it("maps the layout square onto a 10 × 10 grid and clamps outside it", () => {
    expect(metroSectorOf(-19999, -19999)).toEqual({ i: 0, j: 0 });
    expect(metroSectorOf(0, 0)).toEqual({ i: 5, j: 5 });
    expect(metroSectorOf(19999, -1)).toEqual({ i: 9, j: 4 });
    expect(metroSectorOf(-28000, 28000)).toEqual({ i: 0, j: METRO_SECTOR_N - 1 });
  });

  it("only moves the centre after the hysteresis band", () => {
    const c = metroSectorOf(100, 100);
    const edge = c.i * METRO_SECTOR - 20000 + METRO_SECTOR;
    expect(nextMetroSectorCentre(c, edge + METRO_SECTOR_HYSTERESIS - 10, 100)).toEqual(c);
    expect(nextMetroSectorCentre(c, edge + METRO_SECTOR_HYSTERESIS + 10, 100)).toEqual({
      i: c.i + 1,
      j: c.j,
    });
  });

  it("builds a 3 × 3 window, cut at the grid border", () => {
    expect(metroDetailWindow({ i: 5, j: 5 }).size).toBe(9);
    expect(metroDetailWindow({ i: 0, j: 0 }).size).toBe(4);
    expect(metroDetailWindow({ i: 9, j: 4 }).size).toBe(6);
  });

  it("indexes by sector and keeps always-on items apart", () => {
    const items = [box("a-1", 100, 100, 20), box("a-2", 9000, 100, 20), box("a-3", 150, 120, 20)];
    const idx = indexMetroSectors(items, (b) => b.id === "a-2");
    expect(idx.always.map((b) => b.id)).toEqual(["a-2"]);
    const win = metroDetailWindow(metroSectorOf(100, 100), 0);
    expect(metroWindowItems(idx, win).map((b) => b.id)).toEqual(["a-1", "a-3"]);
  });

  it("keeps the tallest volumes exact and merges the rest by cell", () => {
    const items: MetroBuilding[] = [];
    for (let k = 0; k < 30; k++) items.push(box(`res-${k}`, 100 + (k % 6) * 120, 100 + Math.floor(k / 6) * 120, 10 + k));
    const hlod = buildSectorHlod(items);
    const tallest = hlod.slice(0, METRO_HLOD_TALL_PER_SECTOR);
    expect(tallest.map((b) => b.h)).toEqual([39, 38, 37, 36, 35, 34]);
    expect(hlod.length).toBeLessThan(items.length / 2);
    const merged = hlod.slice(METRO_HLOD_TALL_PER_SECTOR);
    for (const m of merged) {
      expect(m.h).toBeGreaterThan(10);
      expect(m.h).toBeLessThan(34);
    }
  });

  it("is symmetric: a window centred anywhere sees both sides", () => {
    const items: MetroBuilding[] = [];
    for (let i = 0; i < METRO_SECTOR_N; i++)
      for (let j = 0; j < METRO_SECTOR_N; j++)
        items.push(box(`g-${i}-${j}`, -20000 + (i + 0.5) * METRO_SECTOR, -20000 + (j + 0.5) * METRO_SECTOR, 30));
    const idx = indexMetroSectors(items);
    const got = metroWindowItems(idx, metroDetailWindow({ i: 4, j: 4 }));
    const xs = got.map((b) => b.x);
    const zs = got.map((b) => b.z);
    expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(2 * (-20000 + 4.5 * METRO_SECTOR));
    expect(Math.min(...zs) + Math.max(...zs)).toBeCloseTo(2 * (-20000 + 4.5 * METRO_SECTOR));
  });
});
