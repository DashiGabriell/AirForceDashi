import { describe, expect, it } from "vitest";
import { MapId } from "./maps";
import { mapRuntime } from "./mapRuntime";
import type { MapDefinition } from "./mapDefinition";
import { PACIFIC_MAP } from "./pacificMap";
import {
  Region,
  isInsideMap,
  sampleHeight,
  sampleHeight01,
  sampleRegion,
  solidFloor,
} from "./heightfield";
import { chunkInMap, gatherBuildings, generateChunkMesh, worldToChunk } from "./chunk";
import { buildPlaces } from "./places";
import { radarCoastPolys } from "./radarTerrain";
import { terrainMapById } from "./terrainMaps";

/**
 * A 2 km square map: 40 m plateau in the middle 1 km, sea around it.
 * No airbase. Heights in u16 span 0..100 m.
 */
function testMap(): MapDefinition {
  const res = 33;
  const u16 = new Uint16Array(res * res);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const inner = i >= 8 && i <= 24 && j >= 8 && j <= 24;
      u16[j * res + i] = inner ? Math.round(0.4 * 65535) : 0;
    }
  }
  return {
    id: "test",
    worldSize: 2000,
    spawn: { x: 0, z: 0, heading: 0 },
    heightfield: { res, hmin: 0, hmax: 100, u16 },
    village: { x: 5000, z: 5000, radius: 10 },
    places: [
      { name: "Inside", x: 100, z: 100, kind: "CITY" },
      { name: "Outside", x: 1500, z: 0, kind: "FARM" },
    ],
  };
}

describe("terrain queries take the map as a parameter (B8)", () => {
  const map = testMap();

  it("samples the given heightfield, not the Pacific", () => {
    expect(sampleHeight(0, 0, map)).toBeCloseTo(40, 1);
    expect(sampleHeight01(0, 0, map)).toBeCloseTo(0.4, 2);
    expect(sampleHeight(-900, -900, map)).toBe(0);
    expect(solidFloor(0, 0, map)).toBeCloseTo(40, 1);
  });

  it("uses the given map's edge", () => {
    expect(isInsideMap(999, 0, map)).toBe(true);
    expect(isInsideMap(1001, 0, map)).toBe(false);
    // Inside the Pacific chart, outside the test map: open water.
    expect(isInsideMap(3000, 0)).toBe(true);
    expect(sampleRegion(3000, 0, map)).toBe(Region.WATER);
  });

  it("reads regions without an airbase", () => {
    expect(sampleRegion(0, 0, map)).toBe(Region.FOREST);
    expect(sampleRegion(-900, -900, map)).toBe(Region.WATER);
  });

  it("keeps the Pacific as the default, identical to passing it", () => {
    for (const [x, z] of [
      [0, 0],
      [-4200, -1800],
      [3800, 3600],
      [1200, -2500],
    ] as const) {
      expect(sampleHeight(x, z)).toBe(sampleHeight(x, z, PACIFIC_MAP));
      expect(sampleRegion(x, z)).toBe(sampleRegion(x, z, PACIFIC_MAP));
    }
    expect(gatherBuildings(-2200, -1800)).toEqual(gatherBuildings(-2200, -1800, PACIFIC_MAP));
  });

  it("lays the chunk grid on the given map", () => {
    expect(worldToChunk(-1000, -1000, map)).toEqual({ cx: 0, cz: 0 });
    expect(chunkInMap(3, 3, map)).toBe(true);
    expect(chunkInMap(4, 0, map)).toBe(false);
    const mesh = generateChunkMesh(1, 1, 4, map);
    // Chunk (1,1) spans -500..0 on both axes; its far corner sits on the plateau.
    const last = (mesh.res * mesh.res - 1) * 6;
    expect(mesh.vertices[last + 1]).toBeCloseTo(40, 1);
  });

  it("puts no airbase buildings on a map without an airbase", () => {
    expect(gatherBuildings(0, 0, map).some((b) => !b.id.startsWith("b_"))).toBe(false);
  });

  it("lists only the places inside the given map", () => {
    expect(buildPlaces(map).map((p) => p.name)).toEqual(["Inside"]);
  });

  it("traces the radar coast of the given map", () => {
    const coast = radarCoastPolys(map);
    expect(coast.length).toBeGreaterThan(0);
    // The radar subsamples every 8th cell (500 m here), so the outline sits
    // within one coarse cell of the plateau edge, well inside the 1 km half-size.
    for (const poly of coast) {
      for (const p of poly) {
        expect(Math.abs(p.x)).toBeLessThan(1000);
        expect(Math.abs(p.z)).toBeLessThan(1000);
      }
    }
    expect(radarCoastPolys()).toBe(radarCoastPolys(PACIFIC_MAP));
  });

  it("resolves heightfield maps by id for the chunk workers", () => {
    expect(terrainMapById("pacific")).toBe(PACIFIC_MAP);
    expect(() => terrainMapById("metropolitan")).toThrow();
  });

  it("gives the Pacific runtime its heightfield and leaves the others on their own terrain", () => {
    expect(mapRuntime(MapId.PACIFIC).terrain).toBe(PACIFIC_MAP);
    expect(mapRuntime(MapId.ARENA).terrain).toBeUndefined();
    expect(mapRuntime(MapId.METROPOLITAN).terrain).toBeUndefined();
  });
});
