import { describe, expect, it } from "vitest";
import { MISSILE_MAX, MISSILE_REARM, MissileSystem, sampleAim } from "./MissilePool";

const ground = () => -1000;
const origin = { x: 0, y: 500, z: 0 };
const dir = { x: 0, y: 0, z: -1 };

describe("MissileSystem.rearmProgress", () => {
  it("é 1 com todos os mísseis no trilho", () => {
    const m = new MissileSystem();
    expect(m.maxReady).toBe(MISSILE_MAX);
    expect(m.rearmProgress()).toBe(1);
  });

  it("começa em 0 após o disparo e sobe com o tempo", () => {
    const m = new MissileSystem();
    m.tryFire(origin, dir);
    expect(m.ready).toBe(MISSILE_MAX - 1);
    expect(m.rearmProgress()).toBe(0);
    m.tick(MISSILE_REARM / 2, ground);
    expect(m.rearmProgress()).toBeCloseTo(0.5, 5);
  });

  it("segue o slot mais adiantado e volta a 1 quando todos recarregam", () => {
    const m = new MissileSystem();
    m.tryFire(origin, dir);
    m.tick(MISSILE_REARM * 0.6, ground);
    m.tryFire(origin, dir);
    expect(m.rearmProgress()).toBeCloseTo(0.6, 5);
    m.tick(MISSILE_REARM, ground);
    expect(m.ready).toBe(MISSILE_MAX);
    expect(m.rearmProgress()).toBe(1);
  });
});

describe("sampleAim", () => {
  const floor = () => 0;
  const high = { x: 0, y: 1500, z: 0 };

  it("sem chão ao alcance (nariz no horizonte) não inventa ponto no terreno", () => {
    const a = sampleAim(high, { x: 0, y: 0, z: -1 }, floor);
    expect(a.valid).toBe(false);
    expect(a.inDlz).toBe(false);
    expect(a.y).toBeGreaterThan(1000);
  });

  it("nariz apontado para o chão dá ponto de impacto válido", () => {
    const down = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
    const a = sampleAim({ x: 0, y: 800, z: 0 }, down, floor);
    expect(a.valid).toBe(true);
    expect(a.y).toBeLessThan(2);
  });
});
