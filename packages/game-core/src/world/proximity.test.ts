import { describe, expect, it } from "vitest";
import type { BuildingAabb } from "./buildingHit";
import { OBSTACLE_WARNING_S, obstacleAhead } from "./proximity";

const tower: BuildingAabb = { id: "t", cx: 0, cy: 150, cz: 0, hx: 30, hy: 150, hz: 30 };
const at = (x: number, y = 100, z = 0) => ({ x, y, z });

describe("obstacleAhead (B5)", () => {
  it("warns about a tower 100 m ahead", () => {
    const a = obstacleAhead(at(-145), { x: 250, y: 0, z: 0 }, [tower]);
    expect(a.level).toBe("warning");
    expect(a.id).toBe("t");
    expect(a.timeToImpact).toBeCloseTo(100 / 250, 3);
  });

  it("ignores a tower behind the jet", () => {
    expect(obstacleAhead(at(145), { x: 250, y: 0, z: 0 }, [tower]).level).toBe("none");
  });

  it("ignores a tower the jet passes beside or above", () => {
    expect(obstacleAhead(at(-1000, 100, 120), { x: 250, y: 0, z: 0 }, [tower]).level).toBe("none");
    expect(obstacleAhead(at(-1000, 340), { x: 250, y: 0, z: 0 }, [tower]).level).toBe("none");
  });

  it("measures time, not distance: same gap, faster jet, earlier warning", () => {
    const slow = obstacleAhead(at(-845), { x: 200, y: 0, z: 0 }, [tower]);
    const fast = obstacleAhead(at(-845), { x: 320, y: 0, z: 0 }, [tower]);
    expect(slow.level).toBe("caution");
    expect(fast.level).toBe("warning");
    expect(fast.timeToImpact).toBeLessThanOrEqual(OBSTACLE_WARNING_S);
  });

  it("picks the nearest of several volumes and stays quiet past 4 s", () => {
    const near: BuildingAabb = { ...tower, id: "near", cx: -400 };
    expect(obstacleAhead(at(-900), { x: 250, y: 0, z: 0 }, [tower, near]).id).toBe("near");
    expect(obstacleAhead(at(-3000), { x: 250, y: 0, z: 0 }, [tower]).level).toBe("none");
  });
});
