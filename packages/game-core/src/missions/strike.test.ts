import { describe, expect, it } from "vitest";
import { attackDef, AT_LEVEL_COUNT } from "./attackLevels";
import { AttackCourse } from "./AttackCourse";
import { allStrikeSpecs, routeAt, routeLength, strikePlan } from "./strikePlan";
import { sampleHeight } from "../world/heightfield";
import { PACIFIC_MAP } from "../world/pacificMap";

const ground = (x: number, z: number) => sampleHeight(x, z, PACIFIC_MAP);

describe("strike plan", () => {
  it("sends as many targets as attackDef counts, on every level", () => {
    for (let lv = 1; lv <= AT_LEVEL_COUNT; lv++) {
      expect(strikePlan(lv).length).toBe(attackDef(lv).targetCount);
    }
  });

  it("keeps AA and trucks on land, ships in open water", () => {
    for (const s of allStrikeSpecs()) {
      const loop = s.kind === "ship";
      const pts = s.path
        ? Array.from({ length: 60 }, (_, i) => routeAt(s.path!, loop, (i / 60) * routeLength(s.path!, loop) * (loop ? 1 : 2)))
        : [{ x: s.x, z: s.z }];
      for (const p of pts) {
        if (s.kind === "ship") {
          // Clear water around the hull, not just under it.
          for (const [ox, oz] of [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70]] as const) {
            expect(ground(p.x + ox, p.z + oz), `${s.id} at ${p.x},${p.z}`).toBeLessThan(1);
          }
        } else {
          expect(ground(p.x, p.z), `${s.id} at ${p.x},${p.z}`).toBeGreaterThan(4);
        }
      }
    }
  });

  it("stays well away from Dashi AFB", () => {
    const ab = PACIFIC_MAP.airbase!;
    for (const s of allStrikeSpecs()) {
      const far = Math.abs(s.x - ab.x) > ab.halfX + 600 || Math.abs(s.z - ab.z) > ab.halfZ + 600;
      expect(far, s.id).toBe(true);
    }
  });
});

describe("attack on the Pacific", () => {
  const origin = { x: -4200, y: 400, z: -1800 };

  it("targets enemies, never the base's own buildings", () => {
    const c = new AttackCourse();
    c.start(1, origin, 0);
    expect(c.state.targets.every((t) => t.kind !== undefined)).toBe(true);
    expect(c.state.targets.some((t) => t.buildingId.startsWith("afb"))).toBe(false);
  });

  it("moves ships along their patrol", () => {
    const c = new AttackCourse();
    c.start(2, origin, 0);
    const t = c.state.targets[0]!;
    const x0 = t.aabb.cx;
    const z0 = t.aabb.cz;
    for (let i = 0; i < 60; i++) c.tick(0.1);
    expect(Math.hypot(t.aabb.cx - x0, t.aabb.cz - z0)).toBeGreaterThan(40);
    expect(t.baseY).toBeLessThan(0);
  });

  it("holds fire while the jet is out of range", () => {
    const c = new AttackCourse();
    c.start(10, origin, 0);
    for (let i = 0; i < 300; i++) c.tick(0.05, { ...origin, vx: 0, vy: 0, vz: 0 });
    expect(c.state.flak.length).toBe(0);
    expect(c.state.armor).toBe(c.state.armorMax);
  });

  it("shoots down a jet that loiters over an AA site", () => {
    const c = new AttackCourse();
    c.start(10, origin, 0);
    const aa = c.state.targets.find((t) => t.kind === "aa")!;
    const jet = { x: aa.aabb.cx + 300, y: aa.baseY + 500, z: aa.aabb.cz, vx: 0, vy: 0, vz: 0 };
    let bursts = 0;
    for (let i = 0; i < 20000 && c.state.status === "RUN"; i++) {
      c.tick(0.05, jet);
      bursts = Math.max(bursts, c.state.flak.length);
      c.state.timeLeft = 100;
    }
    expect(bursts).toBeGreaterThan(0);
    expect(c.state.status).toBe("FAIL");
    expect(c.state.failReason).toBe("SHOT_DOWN");
    expect(c.state.armor).toBe(0);
  });

  it("is deterministic for a level", () => {
    const run = () => {
      const c = new AttackCourse();
      c.start(9, origin, 0);
      const aa = c.state.targets.find((t) => t.kind === "aa")!;
      const jet = { x: aa.aabb.cx, y: aa.baseY + 600, z: aa.aabb.cz + 400, vx: 0, vy: 0, vz: 0 };
      for (let i = 0; i < 400; i++) c.tick(0.05, jet);
      return c.state.flak.map((b) => [b.x, b.y, b.z].map((v) => v.toFixed(2)).join()).join("|");
    };
    expect(run()).toBe(run());
  });
});
