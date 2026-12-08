import { describe, expect, it } from "vitest";
import { AD_LEVEL_COUNT, antidroneDef, DroneKind } from "./antidroneLevels";
import { AD_LEAK_RADIUS, AntiDroneCourse, droneFiresSeeker } from "./AntiDroneCourse";

const ORIGIN = { x: 1000, y: 450, z: -2000 };
const GROUND = 50;

function startCourse(level: number, floor?: (x: number, z: number) => number): AntiDroneCourse {
  const c = new AntiDroneCourse();
  c.start(level, ORIGIN, 0.7, { groundY: GROUND, ...(floor ? { floor } : {}) });
  return c;
}

function horiz(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

describe("anti-drone course", () => {
  it("puts the base on the ground under the spawn", () => {
    const c = startCourse(1);
    expect(c.state.base).toEqual({ x: ORIGIN.x, y: GROUND, z: ORIGIN.z });
  });

  it("spawns every wave kilometres away, out of the drones' lock range", () => {
    for (let lv = 1; lv <= AD_LEVEL_COUNT; lv++) {
      const c = startCourse(lv);
      // Drain the waves without killing anything.
      for (let t = 0; t < 60 && c.state.wave < c.state.waves; t += 0.5) {
        for (const d of c.state.drones) {
          // Spawn distance is measured the moment a wave appears.
          if (d.vx === 0 && d.vz === 0) expect(horiz(d, c.state.base)).toBeGreaterThan(2400);
        }
        c.tick(0.5);
      }
    }
  });

  it("flies drones toward the base and counts a leak when they reach it", () => {
    const c = startCourse(1);
    const first = c.state.drones[0]!;
    const d0 = horiz(first, c.state.base);
    c.tick(2);
    expect(horiz(first, c.state.base)).toBeLessThan(d0);
    for (let i = 0; i < 4000 && c.state.status === "RUN"; i++) c.tick(0.05);
    expect(c.state.status).toBe("FAIL");
    expect(c.state.failReason).toBe("LEAK");
    expect(c.state.leaks).toBe(antidroneDef(1).maxLeaks);
    expect(c.state.kills).toBe(0);
  });

  it("does not win on its own: nothing dies without the player", () => {
    for (const lv of [1, 10, 20, 30]) {
      const c = startCourse(lv);
      for (let i = 0; i < 6000 && c.state.status === "RUN"; i++) c.tick(0.05);
      expect(c.state.status).toBe("FAIL");
      expect(c.state.kills).toBe(0);
    }
  });

  it("wins only after the player kills the drones", () => {
    const c = startCourse(10);
    for (let i = 0; i < 6000 && c.state.status === "RUN"; i++) {
      c.tick(0.05);
      for (const d of c.state.drones) if (d.alive) c.tryBlast(d.x, d.y, d.z, 5);
    }
    expect(c.state.status).toBe("WIN");
    expect(c.state.kills).toBe(antidroneDef(10).total);
    expect(c.state.leaks).toBe(0);
  });

  it("shares the leak budget with seeker hits on the player", () => {
    const c = startCourse(1);
    const max = c.state.maxLeaks;
    for (let i = 0; i < max - 1; i++) c.registerPlayerHit();
    expect(c.state.status).toBe("RUN");
    c.registerPlayerHit();
    expect(c.state.status).toBe("FAIL");
    expect(c.state.failReason).toBe("HIT");
  });

  it("keeps drones above the terrain while cruising", () => {
    // A ridge 600 m tall between the spawn ring and the base.
    const floor = (x: number, z: number) => (horiz({ x, z }, ORIGIN) > 900 ? 600 : GROUND);
    const c = startCourse(5, floor);
    for (let i = 0; i < 400; i++) {
      c.tick(0.05);
      for (const d of c.state.drones) {
        if (horiz(d, c.state.base) > 1200) expect(d.y).toBeGreaterThan(600);
      }
    }
  });

  it("leaks inside the leak radius only", () => {
    expect(AD_LEAK_RADIUS).toBeGreaterThan(20);
    expect(AD_LEAK_RADIUS).toBeLessThan(120);
  });

  it("only armed drones fire seekers", () => {
    expect(droneFiresSeeker(DroneKind.GERAN)).toBe(false);
    expect(droneFiresSeeker(DroneKind.ORLAN)).toBe(true);
    expect(droneFiresSeeker(DroneKind.LANCET)).toBe(true);
  });
});
