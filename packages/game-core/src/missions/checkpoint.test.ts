import {
  Aircraft,
  MAX_AIRCRAFT_SPEED_MS,
  checkpointBounds,
  gateSlackPath,
} from "@afd/shared-types";
import { describe, expect, it } from "vitest";
import { handlingFor, maxSpeedOf } from "../jet/flightHandling";
import { CheckpointCourse } from "./CheckpointCourse";
import {
  buildCheckpointPoints,
  checkpointDef,
  gateIsFlat,
  CHECKPOINT_FIRST_LEAD,
  CHECKPOINT_START,
  CP_LEVEL_COUNT,
  type GatePoint,
} from "./checkpointLevels";
import { antidroneDef, AD_LEVEL_COUNT } from "./antidroneLevels";
import { AntiDroneCourse } from "./AntiDroneCourse";
import { MissileSystem } from "../combat/MissilePool";

describe("checkpoint server bounds", () => {
  it("never lets a jet beat the minimum clear time the API enforces", () => {
    for (const a of Object.values(Aircraft)) {
      if (typeof a !== "number") continue;
      expect(maxSpeedOf(handlingFor(a))).toBeLessThanOrEqual(MAX_AIRCRAFT_SPEED_MS);
    }
  });

  it("bounds every level below its real gate run, gate slack included", () => {
    for (let lv = 1; lv <= CP_LEVEL_COUNT; lv++) {
      const origin = { x: 0, y: 300, z: 0 };
      const d = checkpointDef(lv);
      const b = checkpointBounds({ kind: "level", level: lv });
      // Over sea, and over terrain that lifts the whole ribbon.
      for (const ground of [undefined, () => 2000]) {
        const pts = buildCheckpointPoints(lv, origin, 0.7, ground);
        let run = 0;
        let prev = origin;
        for (const g of pts) {
          run += Math.hypot(g.x - prev.x, g.y - prev.y, g.z - prev.z);
          prev = g;
        }
        const shortest = run - gateSlackPath(pts.length, d.radius);
        expect(b.minClearSec * MAX_AIRCRAFT_SPEED_MS).toBeLessThanOrEqual(shortest + 1e-6);
      }
      expect(b.maxTimeLeft).toBeLessThan(d.timeLimit);
      expect(b.maxTimeLeft).toBeGreaterThan(0);
    }
  });
});

describe("checkpoint levels", () => {
  it("defines 30 valid courses", () => {
    for (let i = 1; i <= CP_LEVEL_COUNT; i++) {
      const d = checkpointDef(i);
      expect(d.rings).toBeGreaterThanOrEqual(3);
      expect(d.radius).toBeGreaterThan(10);
      const pts = buildCheckpointPoints(i, { x: 0, y: 300, z: 0 }, 0);
      expect(pts.length).toBe(d.rings);
      for (const g of pts) {
        const n = Math.hypot(g.nx, g.ny, g.nz);
        expect(n).toBeCloseTo(1, 5);
      }
    }
  });

  it("builds a curved 3D path that intensifies with level", () => {
    const easy = buildCheckpointPoints(1, { x: 0, y: 300, z: 0 }, 0);
    const hard = buildCheckpointPoints(25, { x: 0, y: 300, z: 0 }, 0);

    const lateralSpan = (pts: typeof easy) => {
      const xs = pts.map((p) => p.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    const altSpan = (pts: typeof easy) => {
      const ys = pts.map((p) => p.y);
      return Math.max(...ys) - Math.min(...ys);
    };

    expect(lateralSpan(hard)).toBeGreaterThan(lateralSpan(easy));
    expect(altSpan(hard)).toBeGreaterThan(altSpan(easy) + 40);

    // Hard courses must include laid-flat (climb/dive) gates.
    expect(hard.some(gateIsFlat)).toBe(true);
    // Level 1 stays fully upright — no laid-flat rings.
    expect(easy.every((g) => Math.abs(g.ny) < 0.05)).toBe(true);
    expect(checkpointDef(1).rings).toBeLessThan(checkpointDef(12).rings);
    expect(checkpointDef(8).turnAmp).toBeGreaterThan(checkpointDef(1).turnAmp + 0.15);
  });

  it("opens far ahead of the jet and stretches farther on later levels", () => {
    const origin = { x: CHECKPOINT_START.x, y: 400, z: CHECKPOINT_START.z };
    const heading = CHECKPOINT_START.heading;
    const easy = buildCheckpointPoints(1, origin, heading);
    const hard = buildCheckpointPoints(30, origin, heading);
    const first = easy[0]!;
    const lead = Math.hypot(first.x - origin.x, first.z - origin.z);
    expect(lead).toBeGreaterThan(CHECKPOINT_FIRST_LEAD * 0.9);
    const reach = (pts: typeof easy) =>
      Math.max(...pts.map((g) => Math.hypot(g.x - origin.x, g.z - origin.z)));
    expect(reach(hard)).toBeGreaterThan(reach(easy) + 1500);
  });

  it("registers a gate pass and can win level 1", () => {
    const course = new CheckpointCourse();
    course.start(1, { x: 0, y: 300, z: 0 }, 0);
    const g0 = course.state.gates[0]!;
    course.tick(0.016, { x: g0.x, y: g0.y, z: g0.z });
    expect(course.state.ringIndex).toBe(1);

    for (const g of course.state.gates) {
      if (!g.done) course.tick(0.016, { x: g.x, y: g.y, z: g.z });
    }
    expect(course.state.status).toBe("WIN");
  });

  it("can clear a pitched gate by flying along its normal", () => {
    const course = new CheckpointCourse();
    course.start(20, { x: 0, y: 400, z: 0 }, 0);
    const pitched = course.state.gates.find(gateIsFlat);
    expect(pitched).toBeTruthy();
    // Walk every gate in order along its center — orientation must still accept.
    for (const g of course.state.gates) {
      if (!g.done) course.tick(0.016, { x: g.x, y: g.y, z: g.z });
    }
    expect(course.state.status).toBe("WIN");
  });
});

describe("fixed checkpoint course", () => {
  const gate = (x: number, y: number, z: number): GatePoint => ({
    x,
    y,
    z,
    nx: 0,
    ny: 0,
    nz: 1,
    radius: 45,
  });
  const gates = [gate(0, 300, 0), gate(0, 300, 500), gate(0, 300, 1000)];

  it("wins when every fixed gate is crossed in order", () => {
    const course = new CheckpointCourse();
    course.startFixed(gates, 30);
    expect(course.state.ringTotal).toBe(3);
    expect(course.state.level).toBe(1);
    for (const g of course.state.gates) {
      course.tick(0.016, { x: g.x, y: g.y, z: g.z });
    }
    expect(course.state.status).toBe("WIN");
  });

  it("fails with TIME when the limit runs out", () => {
    const course = new CheckpointCourse();
    course.startFixed(gates, 1);
    course.tick(2, { x: 0, y: 0, z: 0 });
    expect(course.state.status).toBe("FAIL");
    expect(course.state.failReason).toBe("TIME");
  });

  it("restarts the same fixed gates", () => {
    const course = new CheckpointCourse();
    course.startFixed(gates, 30);
    course.tick(0.016, { x: gates[0]!.x, y: gates[0]!.y, z: gates[0]!.z });
    expect(course.state.ringIndex).toBe(1);
    course.restart();
    expect(course.state.status).toBe("RUN");
    expect(course.state.ringIndex).toBe(0);
    expect(course.state.timeLeft).toBe(30);
    expect(course.state.ringTotal).toBe(3);
  });

  it("rejects an empty course", () => {
    expect(() => new CheckpointCourse().startFixed([], 30)).toThrow();
  });
});

describe("antidrone levels", () => {
  it("defines 30 levels with waves", () => {
    for (let i = 1; i <= AD_LEVEL_COUNT; i++) {
      const d = antidroneDef(i);
      expect(d.total).toBeGreaterThan(0);
      expect(d.waves.length).toBeGreaterThan(0);
    }
  });

  it("kills drones with missile segment and can clear tutorial", () => {
    const course = new AntiDroneCourse();
    course.start(1, { x: 0, y: 400, z: 0 }, 0);
    expect(course.state.drones.length).toBeGreaterThan(0);
    for (const d of [...course.state.drones]) {
      course.tryBlast(d.x, d.y, d.z, 20);
    }
    for (let i = 0; i < 40; i++) {
      course.tick(1);
      for (const d of course.state.drones) {
        if (d.alive) course.tryBlast(d.x, d.y, d.z, 30);
      }
      if (course.state.status === "WIN") break;
    }
    expect(course.state.status).toBe("WIN");
  });
});

describe("MissileSystem", () => {
  it("fires and impacts ground", () => {
    const sys = new MissileSystem();
    const m = sys.tryFire({ x: 0, y: 100, z: 0 }, { x: 0, y: -1, z: 0 });
    expect(m).not.toBeNull();
    expect(sys.ready).toBe(3);
    let hit = false;
    for (let i = 0; i < 120; i++) {
      const impacts = sys.tick(1 / 60, () => 0);
      if (impacts.length) {
        hit = true;
        break;
      }
    }
    expect(hit).toBe(true);
  });
});
