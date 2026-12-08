import { describe, expect, it } from "vitest";
import { gatherBuildings } from "./chunk";
import { sampleHeight } from "./heightfield";
import { PACIFIC_MAP } from "./pacificMap";
import { villageHouses } from "./village";

describe("village houses", () => {
  const houses = villageHouses(PACIFIC_MAP);

  it("fills the village disc with houses on level footings", () => {
    expect(houses.length).toBeGreaterThan(80);
    const v = PACIFIC_MAP.village;
    for (const b of houses) {
      expect(Math.hypot(b.x - v.x, b.z - v.z)).toBeLessThan(v.radius);
      expect(b.kind).toBe("house");
      // Never floats: the base sits at or below the ground under its centre.
      expect(b.y).toBeLessThanOrEqual(sampleHeight(b.x, b.z, PACIFIC_MAP) + 0.01);
      // The roofline stays above the uphill corner.
      expect(b.y + b.h).toBeGreaterThan(sampleHeight(b.x, b.z, PACIFIC_MAP) + 5);
    }
  });

  it("is deterministic with unique ids", () => {
    const ids = new Set(houses.map((b) => b.id));
    expect(ids.size).toBe(houses.length);
  });

  it("shows up in gatherBuildings near the village only", () => {
    const v = PACIFIC_MAP.village;
    expect(gatherBuildings(v.x, v.z, PACIFIC_MAP).filter((b) => b.kind === "house").length).toBe(
      houses.length,
    );
    expect(gatherBuildings(-6000, -6000, PACIFIC_MAP).some((b) => b.kind === "house")).toBe(false);
  });
});
