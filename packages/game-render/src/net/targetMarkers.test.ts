import { describe, expect, it } from "vitest";
import { placeOnScreen } from "./targetMarkers";

// 90° vertical fov, square screen: p0 = p5 = 1.
const W = 800;
const H = 800;
const M = 40;
const place = (x: number, y: number, z: number) => placeOnScreen(x, y, z, 1, 1, W, H, M);

describe("placeOnScreen", () => {
  it("puts a point straight ahead in the centre", () => {
    const p = place(0, 0, -100);
    expect(p.on).toBe(true);
    expect(p.x).toBeCloseTo(400);
    expect(p.y).toBeCloseTo(400);
  });

  it("maps up to the top half of the screen", () => {
    const p = place(0, 50, -100);
    expect(p.on).toBe(true);
    expect(p.y).toBeCloseTo(200);
  });

  it("pins an off-screen point above to the top edge, arrow pointing up", () => {
    const p = place(0, 500, -100);
    expect(p.on).toBe(false);
    expect(p.y).toBeCloseTo(M);
    expect(p.x).toBeCloseTo(400);
    expect(p.angle).toBeCloseTo(-Math.PI / 2);
  });

  it("points a target behind and to the right at the right edge", () => {
    const p = place(100, 0, 100);
    expect(p.on).toBe(false);
    expect(p.x).toBeCloseTo(W - M);
    expect(p.angle).toBeCloseTo(0);
  });

  it("points a target behind and below downward", () => {
    const p = place(0, -100, 50);
    expect(p.on).toBe(false);
    expect(p.y).toBeCloseTo(H - M);
    expect(p.angle).toBeCloseTo(Math.PI / 2);
  });

  it("points a target dead behind down (turn around)", () => {
    const p = place(0, 0, 100);
    expect(p.on).toBe(false);
    expect(p.y).toBeCloseTo(H - M);
  });

  it("keeps the edge point inside the inset rectangle", () => {
    for (const [x, y, z] of [
      [300, 200, -10],
      [-900, 30, 5],
      [10, -900, -1],
    ] as const) {
      const p = place(x, y, z);
      expect(p.on).toBe(false);
      expect(p.x).toBeGreaterThanOrEqual(M - 1e-6);
      expect(p.x).toBeLessThanOrEqual(W - M + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(M - 1e-6);
      expect(p.y).toBeLessThanOrEqual(H - M + 1e-6);
    }
  });
});
