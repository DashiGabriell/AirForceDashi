import { describe, expect, it } from "vitest";
import { edgeWarningIntensity } from "./boundary";

describe("edgeWarningIntensity", () => {
  const R = 29000;
  const BAND = 2000;

  it("stays at zero until 2 km from the edge", () => {
    expect(edgeWarningIntensity(0, 0, R, BAND)).toBe(0);
    expect(edgeWarningIntensity(0, R - BAND, R, BAND)).toBe(0);
    expect(edgeWarningIntensity(0, -(R - BAND - 1), R, BAND)).toBe(0);
  });

  it("rises smoothly and reaches one at the edge", () => {
    const mid = edgeWarningIntensity(0, R - BAND / 2, R, BAND);
    expect(mid).toBeCloseTo(0.5, 5);
    expect(edgeWarningIntensity(R, 0, R, BAND)).toBe(1);
    expect(edgeWarningIntensity(0, R + 500, R, BAND)).toBe(1);
  });

  it("is radial, so x and z behave the same", () => {
    expect(edgeWarningIntensity(R - 500, 0, R, BAND)).toBeCloseTo(
      edgeWarningIntensity(0, R - 500, R, BAND),
      8,
    );
  });

  it("clamps a band larger than the radius", () => {
    expect(edgeWarningIntensity(0, 0, 1000, 5000)).toBe(0);
    expect(edgeWarningIntensity(0, 1000, 1000, 5000)).toBe(1);
  });
});
