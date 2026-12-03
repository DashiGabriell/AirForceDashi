import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildBridgesBlockout, footprintHalfExtents } from "./metroBridges";
import { buildMetroCity } from "./metroCity";
import { METRO_GRID_N, decodeMetroHeights, metroZoneAt, sampleMetroHeight, type MetroTerrainData } from "./metroGrid";
import {
  METRO_HIGHWAY,
  METRO_ROAD_MASK_AREA,
  METRO_ROAD_ZONES,
  buildMetroRoads,
  clipMetroRoad,
  metroHighwayLines,
  metroRoadLines,
  metroRoadMaskAt,
  rasterizeMetroRoads,
  type MetroRoad,
} from "./metroRoads";

const DIR = fileURLToPath(new URL("../../../../assets/maps/metropolitan/", import.meta.url));
const terrain: MetroTerrainData = {
  n: METRO_GRID_N,
  heights: decodeMetroHeights(
    new Uint8Array(gunzipSync(readFileSync(DIR + "heightmap_2049.u16.gz"))),
    METRO_GRID_N,
  ),
  zones: new Uint8Array(gunzipSync(readFileSync(DIR + "zoning_2049.u8.gz"))),
};

const city = buildMetroCity(terrain);
const roads = city.roads;
const mask = rasterizeMetroRoads(roads);
const bridgeIds = new Set(buildBridgesBlockout(terrain).buildings.map((b) => b.id));

function covers(r: MetroRoad, x: number, z: number, pad = 0): boolean {
  return Math.abs(x - r.x) <= r.w / 2 + pad && Math.abs(z - r.z) <= r.d / 2 + pad;
}

describe("Metropolitan roads (B16)", () => {
  it("paints streets in every built-up region and all three highway routes", () => {
    const prefixes = ["dt-avenue", "dt-street", "fin-", "res-", "ind-", "hw-airport", "hw-bridge-west", "hw-bridge-east", "hw-freight", "hw-harbor-entry", "harbor-service"];
    for (const p of prefixes) expect(roads.some((r) => r.id.startsWith(p)), p).toBe(true);
    expect(roads.length).toBeGreaterThan(200);
    // At least 30 km² of painted asphalt across the map.
    const area = roads.reduce((sum, r) => sum + r.w * r.d, 0);
    expect(area / 1e6).toBeGreaterThan(30);
  });

  it("is deterministic", () => {
    expect(buildMetroRoads(terrain)).toEqual(roads);
  });

  it("never paints on water, and streets stay on their own region", () => {
    const zoneOf = new Map(metroRoadLines().map((l) => [l.id, l.zone]));
    const bad: string[] = [];
    for (const r of roads) {
      const lineId = r.id.slice(0, r.id.lastIndexOf("-"));
      const zone = zoneOf.get(lineId);
      if (zone === undefined) {
        bad.push(`${r.id}: no line`);
        continue;
      }
      // Centre line every 20 m, inset 12 m from the piece ends.
      const alongX = r.w >= r.d;
      const len = alongX ? r.w : r.d;
      for (let u = -len / 2 + 12; u <= len / 2 - 12; u += 20) {
        const x = alongX ? r.x + u : r.x;
        const z = alongX ? r.z : r.z + u;
        const at = metroZoneAt(terrain, x, z);
        if (at === 0 || (zone !== null && at !== zone)) {
          bad.push(`${r.id} at ${Math.round(x)},${Math.round(z)} zone ${at}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("keeps every road clear of every volume (bridges excepted: their ramps carry the road)", () => {
    const hits: string[] = [];
    for (const b of city.buildings) {
      if (bridgeIds.has(b.id)) continue;
      const e = footprintHalfExtents(b);
      for (const r of roads) {
        if (Math.abs(b.x - r.x) < e.hx + r.w / 2 && Math.abs(b.z - r.z) < e.hz + r.d / 2) {
          hits.push(`${b.id} x ${r.id}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("paints each highway continuously on land, from end to end", () => {
    for (const line of metroHighwayLines()) {
      const half = line.width / 2;
      const gaps: string[] = [];
      for (let u = line.from + half; u <= line.to - half; u += 10) {
        const x = line.axis === "x" ? u : line.at;
        const z = line.axis === "x" ? line.at : u;
        // Over the canal, and where the road's edge already touches it, a bridge ramp carries the road.
        const across = [-half, 0, half].map((o) =>
          metroZoneAt(terrain, line.axis === "x" ? x : x + o, line.axis === "x" ? z + o : z),
        );
        if (across.includes(0)) continue;
        if (line.zone !== null && metroZoneAt(terrain, x, z) !== line.zone) continue;
        if (metroRoadMaskAt(mask, x, z) < 100) gaps.push(`${Math.round(x)},${Math.round(z)}`);
      }
      expect(gaps, line.id).toEqual([]);
    }
  });

  it("joins each highway to the streets it was routed to", () => {
    const H = METRO_HIGHWAY;
    const on = (prefix: string, x: number, z: number) =>
      roads.some((r) => r.id.startsWith(prefix) && covers(r, x, z, 1));
    // Airport → Downtown: leaves the apron and ends on the north–south avenue.
    expect(metroZoneAt(terrain, H.airportGateX, H.airportApronZ)).toBe(METRO_ROAD_ZONES.airport);
    expect(on("dt-avenue-z", H.downtownAvenueX, H.downtownJoinZ)).toBe(true);
    // Bridges: the avenue reaches the bridge heads and each road ends on a street past the canal.
    expect(on("res-z", H.westEndX, H.bridgeAvenueZ - 100)).toBe(true);
    expect(on("fin-z", H.eastEndX, H.bridgeAvenueZ - 100)).toBe(true);
    for (const b of city.bridges.filter((b) => b.id !== "bridge-harbor")) {
      for (const s of [-1, 1]) {
        // First land past the water on each bank, on the bridge axis.
        let x = b.x + s * (b.span / 2);
        while (metroZoneAt(terrain, x, b.z) === 0) x += s * 10;
        x += s * 20;
        expect(metroRoadMaskAt(mask, x, b.z), `${b.id} bank ${s}`).toBeGreaterThan(150);
      }
    }
    // Harbor → Industrial: crosses the Industrial streets and reaches the Harbor service road.
    expect(roads.some((r) => r.id.startsWith("ind-x") && covers(r, H.freightX, r.z))).toBe(true);
    expect(on("harbor-service", H.harborServiceX, H.harborEntryZ)).toBe(true);
  });

  it("keeps the highways on drivable grades (at most 10% over 40 m) away from the canals", () => {
    for (const line of metroHighwayLines()) {
      const pts: { u: number; h: number }[] = [];
      for (let u = line.from; u <= line.to; u += 40) {
        const x = line.axis === "x" ? u : line.at;
        const z = line.axis === "x" ? line.at : u;
        // Skip the canal and its banks: the bridge ramps carry the road there.
        const nearWater = [-200, 0, 200].some((o) =>
          metroZoneAt(terrain, line.axis === "x" ? x + o : x, line.axis === "x" ? z : z + o) === 0,
        );
        pts.push({ u, h: nearWater ? NaN : sampleMetroHeight(terrain, x, z) });
      }
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1]!;
        const b = pts[k]!;
        if (Number.isNaN(a.h) || Number.isNaN(b.h)) continue;
        expect(Math.abs(b.h - a.h) / 40, `${line.id} at ${Math.round(b.u)}`).toBeLessThanOrEqual(0.1);
      }
    }
  });

  it("rasterizes with exact edge coverage inside the mask area", () => {
    const area = { x0: 0, z0: 0, cell: 10, w: 10, h: 10 };
    const m = rasterizeMetroRoads([{ id: "a", kind: "highway", x: 50, z: 52.5, w: 20, d: 15 }], area);
    // 20 × 15 m: x 40..60 (two full columns), z 45..60 (half of row 4, all of row 5).
    expect(m.data[5 * 10 + 4]).toBe(255);
    expect(m.data[4 * 10 + 4]).toBe(128);
    expect(m.data[3 * 10 + 4]).toBe(0);
    expect(m.data[4 * 10 + 6]).toBe(0);
    // Every painted road lies inside the full-map mask area.
    const A = METRO_ROAD_MASK_AREA;
    for (const r of roads) {
      expect(r.x - r.w / 2).toBeGreaterThanOrEqual(A.x0);
      expect(r.x + r.w / 2).toBeLessThanOrEqual(A.x0 + A.w * A.cell);
      expect(r.z - r.d / 2).toBeGreaterThanOrEqual(A.z0);
      expect(r.z + r.d / 2).toBeLessThanOrEqual(A.z0 + A.h * A.cell);
    }
  });

  it("clips a line to its zone only", () => {
    const pieces = clipMetroRoad(terrain, {
      id: "t",
      kind: "street",
      axis: "x",
      at: -5000,
      from: -14000,
      to: 14000,
      width: 20,
      zone: METRO_ROAD_ZONES.downtown,
    });
    expect(pieces.length).toBeGreaterThan(0);
    for (const p of pieces) {
      expect(metroZoneAt(terrain, p.x - p.w / 2 + 5, p.z)).toBe(METRO_ROAD_ZONES.downtown);
      expect(metroZoneAt(terrain, p.x + p.w / 2 - 5, p.z)).toBe(METRO_ROAD_ZONES.downtown);
    }
  });
});
