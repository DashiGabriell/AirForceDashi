import { describe, expect, it } from "vitest";
import { AttackCourse } from "./AttackCourse";
import { AT_LEVEL_COUNT, attackDef } from "./attackLevels";
import { proceduralStrikePlan, strikeGroups, type StrikeSurface } from "./strikeField";
import { strikePlan } from "./strikePlan";

const ORIGIN = { x: 0, z: 0, heading: 0 };

const SEA: StrikeSurface = {
  floor: () => 0,
  water: () => true,
  blocked: () => false,
  inBounds: (x, z) => Math.abs(x) < 12000 && Math.abs(z) < 12000,
};

const PLAIN: StrikeSurface = {
  floor: () => 40,
  water: () => false,
  blocked: () => false,
  inBounds: () => true,
};

/** Cidade num planalto a 760 m, com um rio de 80 m em x ≈ 1500 e quarteirões cheios. */
const CITY: StrikeSurface = {
  floor: (x) => (Math.abs(x - 1500) < 40 ? 758 : 760),
  water: (x) => Math.abs(x - 1500) < 40,
  // Prédio em cada quarteirão de 200 m, menos nas avenidas a cada 600 m.
  blocked: (x, z, r) => {
    const avenue = (v: number) => Math.abs(((v % 600) + 600) % 600 - 300) < 30 + r * 0 && r <= 20;
    if (Math.abs(x - 1500) < 60) return false;
    return !(avenue(x) || avenue(z));
  },
  inBounds: (x, z) => Math.abs(x) < 18000 && Math.abs(z) < 18000,
};

function countFor(level: number): number {
  return strikePlan(level).length;
}

describe("procedural strike plan", () => {
  it("keeps each level's mix of targets", () => {
    for (let lv = 1; lv <= AT_LEVEL_COUNT; lv++) {
      const total = strikeGroups(lv).reduce((s, g) => s + g.count, 0);
      expect(total).toBe(countFor(lv));
      expect(total).toBe(attackDef(lv).targetCount);
    }
  });

  for (const [name, surface] of [
    ["all-sea map (Arena)", SEA],
    ["all-land map", PLAIN],
    ["city with a river (São Paulo)", CITY],
  ] as const) {
    it(`places every level on an ${name}`, () => {
      for (let lv = 1; lv <= AT_LEVEL_COUNT; lv++) {
        const specs = proceduralStrikePlan(lv, ORIGIN, surface);
        expect(specs.length).toBe(countFor(lv));
        for (const s of specs) {
          expect(surface.inBounds(s.x, s.z)).toBe(true);
          const d = Math.hypot(s.x - ORIGIN.x, s.z - ORIGIN.z);
          expect(d).toBeGreaterThan(1500);
          if (s.kind === "ship") expect(surface.water(s.x, s.z)).toBe(true);
          else expect(surface.water(s.x, s.z)).toBe(false);
          for (const p of s.path ?? []) {
            expect(surface.water(p.x, p.z)).toBe(s.kind === "ship");
          }
        }
      }
    });
  }

  it("turns land targets into ships on an all-sea map", () => {
    const kinds = new Set(proceduralStrikePlan(10, ORIGIN, SEA).map((s) => s.kind));
    expect([...kinds]).toEqual(["ship"]);
  });

  it("turns ships into land targets on a map without water", () => {
    const specs = proceduralStrikePlan(2, ORIGIN, PLAIN);
    expect(specs.every((s) => s.kind !== "ship")).toBe(true);
  });

  it("keeps groups apart", () => {
    const specs = proceduralStrikePlan(9, ORIGIN, PLAIN).filter((s) => s.kind !== "truck");
    for (let i = 0; i < specs.length; i++) {
      for (let j = i + 1; j < specs.length; j++) {
        expect(Math.hypot(specs[i]!.x - specs[j]!.x, specs[i]!.z - specs[j]!.z)).toBeGreaterThanOrEqual(600);
      }
    }
  });

  it("is the same field every time", () => {
    expect(proceduralStrikePlan(7, ORIGIN, CITY)).toEqual(proceduralStrikePlan(7, ORIGIN, CITY));
  });
});

describe("attack on a generated map", () => {
  it("sets targets on the world floor and lets them fire flak", () => {
    const c = new AttackCourse();
    c.start(10, { x: 0, y: 1400, z: 0 }, 0, { surface: CITY });
    expect(c.state.total).toBe(3);
    for (const t of c.state.targets) {
      expect(t.baseY).toBeGreaterThan(700);
    }
    // Sobrevoa o primeiro alvo que atira: a flak deve aparecer.
    const gun = c.state.targets.find((t) => t.kind !== "truck")!;
    for (let i = 0; i < 300 && c.state.flak.length === 0; i++) {
      c.tick(1 / 30, { x: gun.aabb.cx, y: gun.baseY + 600, z: gun.aabb.cz + 400, vx: 0, vy: 0, vz: -200 });
    }
    expect(c.state.flak.length).toBeGreaterThan(0);
  });

  it("puts ships on the sea of an all-water map and can be won", () => {
    const c = new AttackCourse();
    c.start(3, { x: 0, y: 900, z: 0 }, 0, { surface: SEA });
    expect(c.state.targets.every((t) => t.kind === "ship")).toBe(true);
    for (const t of c.state.targets) expect(t.baseY).toBe(-2);
    for (const t of [...c.state.targets]) {
      for (let k = 0; k < 10 && !t.destroyed; k++) c.tryBlast(t.aabb.cx, t.aabb.cy, t.aabb.cz, 20, 1);
    }
    expect(c.state.status).toBe("WIN");
  });
});
