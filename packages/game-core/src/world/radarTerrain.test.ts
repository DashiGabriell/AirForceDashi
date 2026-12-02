import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  METRO_CIRCLE_R,
  METRO_GRID_N,
  decodeMetroHeights,
  type MetroTerrainData,
} from "./metroGrid";
import { metroRadarCoastPolys } from "./radarTerrain";

const dir = new URL("../../../../assets/maps/metropolitan/", import.meta.url);
const read = (f: string) => new Uint8Array(gunzipSync(readFileSync(new URL(f, dir))));
const terrain: MetroTerrainData = {
  n: METRO_GRID_N,
  heights: decodeMetroHeights(read("heightmap_2049.u16.gz"), METRO_GRID_N),
  zones: read("zoning_2049.u8.gz"),
};

describe("metroRadarCoastPolys", () => {
  const polys = metroRadarCoastPolys(terrain);

  it("traces the Metropolitan coast and canals", () => {
    expect(polys.length).toBeGreaterThan(0);
    const pts = polys.reduce((n, p) => n + p.length, 0);
    expect(pts).toBeGreaterThan(200);
    expect(pts).toBeLessThan(40000);
  });

  it("stays inside the map square", () => {
    for (const p of polys)
      for (const q of p) {
        expect(Math.abs(q.x)).toBeLessThanOrEqual(METRO_CIRCLE_R + 1);
        expect(Math.abs(q.z)).toBeLessThanOrEqual(METRO_CIRCLE_R + 1);
      }
  });
});
