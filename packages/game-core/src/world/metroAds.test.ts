import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  AD_ATLAS_COLS,
  AD_ATLAS_ROWS,
  AD_BRANDS,
  AD_FACE_MARGIN,
  adTileOffset,
  buildMetroAdSlots,
} from "./metroAds";
import { buildMetroCity } from "./metroCity";
import { METRO_GRID_N, decodeMetroHeights, type MetroTerrainData } from "./metroGrid";

const DIR = fileURLToPath(new URL("../../../../assets/maps/metropolitan/", import.meta.url));
const terrain: MetroTerrainData = {
  n: METRO_GRID_N,
  heights: decodeMetroHeights(new Uint8Array(gunzipSync(readFileSync(DIR + "heightmap_2049.u16.gz"))), METRO_GRID_N),
  zones: new Uint8Array(gunzipSync(readFileSync(DIR + "zoning_2049.u8.gz"))),
};
const city = buildMetroCity(terrain);
const slots = buildMetroAdSlots(city.buildings);
const byId = new Map(city.buildings.map((b) => [b.id, b]));

describe("Metropolitan ad slots (B10)", () => {
  it("has premium panels on the icons, tower panels and four stadium naming-rights panels", () => {
    expect(slots.filter((s) => s.type === "facade" && s.premium).length).toBe(20);
    expect(slots.filter((s) => s.type === "facade" && !s.premium).length).toBe(20);
    expect(slots.filter((s) => s.type === "naming-rights").length).toBe(4);
  });

  it("fits every slot on the face of its volume", () => {
    for (const s of slots) {
      const b = byId.get(s.buildingId)!;
      expect(b).toBeDefined();
      const faceW = s.type === "naming-rights" ? b.w : s.nx !== 0 ? b.d : b.w;
      expect(s.w).toBeLessThanOrEqual(faceW - 2 * AD_FACE_MARGIN + 1e-9);
      expect(s.y + s.h / 2).toBeLessThanOrEqual(b.base + b.h - AD_FACE_MARGIN + 1e-9);
      expect(s.y - s.h / 2).toBeGreaterThanOrEqual(b.base);
      expect(s.w).toBeGreaterThan(8);
    }
  });

  it("points every panel away from its volume", () => {
    for (const s of slots) {
      const b = byId.get(s.buildingId)!;
      expect((s.x - b.x) * s.nx + (s.z - b.z) * s.nz).toBeGreaterThan(0);
      expect(Math.hypot(s.nx, s.nz)).toBeCloseTo(1, 6);
    }
  });

  it("uses fictional brands that fit the atlas", () => {
    expect(AD_BRANDS.length).toBeLessThanOrEqual(AD_ATLAS_COLS * AD_ATLAS_ROWS);
    for (const s of slots) {
      expect(s.brand).toBeLessThan(AD_BRANDS.length);
      const o = adTileOffset(s.brand);
      expect(o.u).toBeGreaterThanOrEqual(0);
      expect(o.v).toBeGreaterThanOrEqual(0);
      expect(o.u).toBeLessThan(1);
      expect(o.v).toBeLessThan(1);
    }
  });
});
