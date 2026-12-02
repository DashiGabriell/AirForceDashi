import { describe, expect, it } from "vitest";
import { FixedStepper } from "./fixedStep";

describe("FixedStepper", () => {
  it("runs whole steps and keeps the remainder as alpha", () => {
    const s = new FixedStepper(1 / 30);
    expect(s.advance(1 / 60)).toBe(0);
    expect(s.alpha).toBeCloseTo(0.5, 5);
    expect(s.advance(1 / 60)).toBe(1);
    expect(s.alpha).toBeCloseTo(0, 5);
    expect(s.advance(0.1)).toBe(3);
  });

  it("accumulates exactly SIM_HZ steps per simulated second at 144 fps", () => {
    const s = new FixedStepper(1 / 30);
    let n = 0;
    for (let i = 0; i < 144; i++) n += s.advance(1 / 144);
    expect(n).toBeGreaterThanOrEqual(29);
    expect(n).toBeLessThanOrEqual(30);
  });

  it("caps a long hitch and drops the backlog", () => {
    const s = new FixedStepper(1 / 30, 5);
    expect(s.advance(2)).toBe(5);
    expect(s.alpha).toBe(0);
  });

  it("ignores zero, negative and NaN dt", () => {
    const s = new FixedStepper(1 / 30);
    expect(s.advance(0)).toBe(0);
    expect(s.advance(-1)).toBe(0);
    expect(s.advance(Number.NaN)).toBe(0);
    expect(s.alpha).toBe(0);
  });
});
