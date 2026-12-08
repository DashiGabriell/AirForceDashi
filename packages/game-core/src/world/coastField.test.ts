import { describe, expect, it } from "vitest";
import { buildCoastField, decodeCoast, encodeCoast } from "./coastField";
import { sampleHeight } from "./heightfield";
import { PACIFIC_MAP } from "./pacificMap";

describe("coast field", () => {
  const field = buildCoastField(PACIFIC_MAP, 256);
  const at = (x: number, z: number): number => {
    const i = Math.floor(((x + 8000) / 16000) * field.res);
    const j = Math.floor(((z + 8000) / 16000) * field.res);
    return decodeCoast(field.data[j * field.res + i]!);
  };

  it("round-trips metres within one step", () => {
    expect(decodeCoast(encodeCoast(100))).toBeCloseTo(100, 0);
    expect(decodeCoast(encodeCoast(-40))).toBeCloseTo(-40, 0);
  });

  it("is negative on land and positive at sea", () => {
    expect(sampleHeight(-2200, -1800)).toBeGreaterThan(10);
    expect(at(-2200, -1800)).toBeLessThan(0);
    expect(at(-7900, -7900)).toBeGreaterThan(300);
  });

  it("map corners are open ocean", () => {
    expect(field.data[0]).toBe(255);
    expect(field.data[field.data.length - 1]).toBe(255);
  });
});
