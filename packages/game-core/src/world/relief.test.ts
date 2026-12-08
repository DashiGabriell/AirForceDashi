import { describe, expect, it } from "vitest";
import { AIRBASE } from "./airbaseLayout";
import { CONTROL_TOWER } from "./controlTower";
import { sampleHeight } from "./heightfield";
import type { MapDefinition } from "./mapDefinition";
import { PACIFIC_MAP } from "./pacificMap";
import { microRelief } from "./relief";

const { relief: _relief, ...plain } = PACIFIC_MAP;
const BILINEAR: MapDefinition = plain;

describe("Pacific relief", () => {
  it("is deterministic", () => {
    const a = sampleHeight(1234.5, -987.25);
    const b = sampleHeight(1234.5, -987.25);
    expect(a).toBe(b);
  });

  it("keeps the airbase pad flat", () => {
    const pad = sampleHeight(AIRBASE.x, AIRBASE.z);
    for (const [dx, dz] of [[-1500, 0], [1500, 0], [0, 400], [-800, -400]] as const) {
      expect(Math.abs(sampleHeight(AIRBASE.x + dx, AIRBASE.z + dz) - pad)).toBeLessThan(0.5);
    }
  });

  it("adds no micro-relief on the tower pad, the village or the beach", () => {
    const h = (x: number, z: number) => sampleHeight(x, z, BILINEAR);
    expect(microRelief(CONTROL_TOWER.x, CONTROL_TOWER.z, h(CONTROL_TOWER.x, CONTROL_TOWER.z), PACIFIC_MAP)).toBe(0);
    const v = PACIFIC_MAP.village;
    expect(microRelief(v.x, v.z, h(v.x, v.z), PACIFIC_MAP)).toBe(0);
    expect(microRelief(0, 0, 5, PACIFIC_MAP)).toBe(0);
  });

  it("stays within a few metres of the baked grid", () => {
    let maxDiff = 0;
    let moved = 0;
    for (let z = -7800; z <= 7800; z += 137) {
      for (let x = -7800; x <= 7800; x += 137) {
        const d = Math.abs(sampleHeight(x, z) - sampleHeight(x, z, BILINEAR));
        maxDiff = Math.max(maxDiff, d);
        if (d > 0.5) moved++;
      }
    }
    expect(moved).toBeGreaterThan(100);
    expect(maxDiff).toBeLessThan(40);
  });

  it("never dips below sea level", () => {
    for (let x = -8000; x <= 8000; x += 53) {
      expect(sampleHeight(x, 2719)).toBeGreaterThanOrEqual(0);
    }
  });
});
