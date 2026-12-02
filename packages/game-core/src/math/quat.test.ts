import { describe, expect, it } from "vitest";
import { Basis } from "./basis";
import { basisToQuat, quatToBasis } from "./quat";

describe("quat", () => {
  it("round-trips arbitrary orientations through a quaternion", () => {
    const cases: [number, number, number][] = [
      [0, 0, 0],
      [0.08, Math.PI, 0],
      [-1.2, 0.7, 2.9],
      [1.5, -2.2, -0.4],
      [0.3, 3.1, Math.PI],
    ];
    for (const [p, y, r] of cases) {
      const b = Basis.fromEuler(p, y, r);
      const q = basisToQuat(b);
      expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 9);
      const back = quatToBasis(q);
      for (const axis of ["x", "y", "z"] as const) {
        expect(back[axis].x).toBeCloseTo(b[axis].x, 9);
        expect(back[axis].y).toBeCloseTo(b[axis].y, 9);
        expect(back[axis].z).toBeCloseTo(b[axis].z, 9);
      }
    }
  });
});
