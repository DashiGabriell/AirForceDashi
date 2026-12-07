import { describe, expect, it } from "vitest";
import { Basis } from "../math/basis";
import { AIM_CONE_RAD, aimDirection, aimOffsetFromDir, clampAimOffset } from "./aimOffset";

const angle = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.acos(Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));

describe("aimDirection", () => {
  it("sem deslocamento é exatamente o nariz", () => {
    const b = new Basis();
    const n = b.nose();
    expect(aimDirection(b, 0, 0)).toEqual({ x: n.x, y: n.y, z: n.z });
  });

  it("ax positivo vai para a direita, ay positivo para cima", () => {
    const b = new Basis(); // nariz em -z, direita em +x, cima em +y
    const r = aimDirection(b, 1, 0);
    expect(r.x).toBeGreaterThan(0);
    const u = aimDirection(b, 0, 1);
    expect(u.y).toBeGreaterThan(0);
  });

  it("nunca passa do cone, mesmo com valores fora da faixa", () => {
    const b = new Basis();
    for (const [ax, ay] of [
      [5, 0],
      [3, 3],
      [-1, -1],
      [Number.NaN, 1],
    ] as const) {
      const d = aimDirection(b, ax, ay);
      expect(angle(d, b.nose())).toBeLessThanOrEqual(AIM_CONE_RAD + 1e-9);
      expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 9);
    }
  });
});

describe("aimOffsetFromDir", () => {
  it("é o inverso de aimDirection dentro do cone", () => {
    const b = new Basis();
    const d = aimDirection(b, 0.4, -0.3);
    const o = aimOffsetFromDir(b, d);
    expect(o.ax).toBeCloseTo(0.4, 6);
    expect(o.ay).toBeCloseTo(-0.3, 6);
  });

  it("direção para trás fica presa na borda do cone", () => {
    const b = new Basis();
    const o = aimOffsetFromDir(b, { x: 0.2, y: 0, z: 1 });
    expect(Math.hypot(o.ax, o.ay)).toBeCloseTo(1, 6);
  });
});

describe("clampAimOffset", () => {
  it("mantém dentro do círculo unitário", () => {
    const c = clampAimOffset(3, 4);
    expect(c.ax).toBeCloseTo(0.6);
    expect(c.ay).toBeCloseTo(0.8);
  });
});
