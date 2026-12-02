import { describe, expect, it } from "vitest";
import { AIRPORT_CENTER, RUNWAY_LENGTH } from "./metroAirport";
import { RUNWAY_NORTH_Z, TRAFFIC_CYCLE, airlinerPose } from "./metroTraffic";

describe("Metropolitan air traffic (B11)", () => {
  it("lands on the west runway: on the glide slope, then on the ground inside the runway", () => {
    let touched = false;
    for (let t = 0; t < TRAFFIC_CYCLE; t += 0.5) {
      const p = airlinerPose("arrival", 0, t);
      if (!p.visible) continue;
      expect(p.x).toBeLessThan(AIRPORT_CENTER.x);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(900);
      if (p.z >= RUNWAY_NORTH_Z) {
        touched = true;
        expect(p.y).toBeLessThan(5);
        expect(p.z).toBeLessThan(RUNWAY_NORTH_Z + RUNWAY_LENGTH);
      }
    }
    expect(touched).toBe(true);
  });

  it("takes off from the east runway and climbs past 1,500 m", () => {
    let top = 0;
    for (let t = 0; t < TRAFFIC_CYCLE; t += 0.5) {
      const p = airlinerPose("departure", 0, t);
      if (!p.visible) continue;
      expect(p.x).toBeGreaterThan(AIRPORT_CENTER.x);
      if (p.z < RUNWAY_NORTH_Z + 1500) expect(p.y).toBeLessThan(10);
      top = Math.max(top, p.y);
    }
    expect(top).toBeGreaterThan(1500);
  });

  it("spaces two airliners per path half a cycle apart", () => {
    const a = airlinerPose("arrival", 0, 10);
    const b = airlinerPose("arrival", 1, 10 + TRAFFIC_CYCLE / 2);
    expect(b).toEqual(a);
  });
});
