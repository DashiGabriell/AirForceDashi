import { describe, expect, it } from "vitest";
import { DEFAULT_MISSILE_PROFILE } from "@afd/game-core";
import {
  Arsenal,
  FIRE_COOLDOWN,
  PVP_DAMAGE_SCALE,
  decideWinner,
  launchMissile,
  missileHits,
  segmentPointDistance,
  stepMissile,
} from "./combat";

const profile = { ...DEFAULT_MISSILE_PROFILE, maxReady: 2, rearm: 1 };
const origin = { x: 0, y: 1000, z: 0 };
const north = { x: 0, y: 0, z: -1 };

describe("Arsenal", () => {
  it("spends rails, respects the shot cooldown, and rearms one at a time", () => {
    const a = new Arsenal(profile);
    expect(a.tryFire()).toBe(true);
    expect(a.tryFire()).toBe(false); // cooldown
    a.tick(FIRE_COOLDOWN + 0.01);
    expect(a.tryFire()).toBe(true);
    expect(a.ready).toBe(0);
    a.tick(FIRE_COOLDOWN + 0.01);
    expect(a.tryFire()).toBe(false); // empty
    a.tick(1);
    expect(a.ready).toBe(1);
    a.tick(1);
    expect(a.ready).toBe(2);
    a.tick(5);
    expect(a.ready).toBe(2);
  });
});

describe("missiles", () => {
  it("scale damage for PvP and leave ahead of the nose", () => {
    const m = launchMissile(1, "a", 0, "", "aim", profile, origin, north, 300);
    expect(m.damage).toBeCloseTo(profile.damage * PVP_DAMAGE_SCALE);
    expect(m.z).toBeLessThan(0);
    expect(Math.hypot(m.vx, m.vy, m.vz)).toBeCloseTo(profile.speed + 300);
  });

  it("dumb fire flies straight with a slight drop", () => {
    const m = launchMissile(1, "a", 0, "", "aim", profile, origin, north, 0);
    for (let i = 0; i < 30; i++) stepMissile(m, 1 / 30, null);
    expect(Math.abs(m.x)).toBeLessThan(1e-6);
    expect(m.y).toBeLessThan(origin.y);
  });

  it("a guided missile turns toward its target", () => {
    const m = launchMissile(1, "a", 0, "b", "aim", profile, origin, north, 0);
    const target = { x: 600, y: 1000, z: -1200 };
    for (let i = 0; i < 15; i++)
      stepMissile(m, 1 / 30, { pos: target, decoy: null });
    expect(m.vx).toBeGreaterThan(0);
    expect(m.target).toBe("b");
  });

  it("flares steal a closing seeker in the band, and it never comes back", () => {
    const m = launchMissile(1, "a", 0, "b", "aim", profile, origin, north, 0);
    const target = { x: 0, y: 1000, z: -500 };
    const decoy = { x: 200, y: 1000, z: -480 };
    stepMissile(m, 1 / 30, { pos: target, decoy });
    expect(m.target).toBe("");
    expect(m.decoy).not.toBeNull();
    // The flare window closes; the missile still ignores the jet.
    for (let i = 0; i < 10; i++)
      stepMissile(m, 1 / 30, { pos: target, decoy: null });
    expect(m.target).toBe("");
    expect(m.vx).toBeGreaterThan(0);
  });

  it("flares too early (out of the band) do nothing", () => {
    const m = launchMissile(1, "a", 0, "b", "aim", profile, origin, north, 0);
    const far = { x: 0, y: 1000, z: -3000 };
    stepMissile(m, 1 / 30, { pos: far, decoy: { x: 100, y: 1000, z: -2900 } });
    expect(m.target).toBe("b");
    expect(m.decoy).toBeNull();
  });

  it("a lost target leaves the missile flying dumb", () => {
    const m = launchMissile(1, "a", 0, "b", "aim", profile, origin, north, 0);
    stepMissile(m, 1 / 30, null);
    expect(m.target).toBe("");
  });
});

describe("hit test", () => {
  it("measures distance to a segment", () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 100, y: 0, z: 0 };
    expect(segmentPointDistance(a, b, { x: 50, y: 5, z: 0 })).toBeCloseTo(5);
    expect(segmentPointDistance(a, b, { x: -10, y: 0, z: 0 })).toBeCloseTo(10);
  });

  it("does not let a fast missile tunnel through a jet", () => {
    // The missile jumps 50 m in one tick, straight through a parked jet.
    const m = launchMissile(1, "a", 0, "", "aim", profile, origin, north, 0);
    const from = { x: 0, y: 1000, z: -100 };
    Object.assign(m, { x: 0, y: 1000, z: -150 });
    const jet = { x: 0, y: 1000, z: -125 };
    expect(missileHits(m, from, jet, jet)).toBe(true);
    const away = { x: 200, y: 1000, z: -125 };
    expect(missileHits(m, from, away, away)).toBe(false);
  });

  it("uses relative motion: a jet crossing the missile's path is hit", () => {
    const m = launchMissile(1, "a", 0, "", "aim", profile, origin, north, 0);
    const from = { x: 0, y: 1000, z: -100 };
    Object.assign(m, { x: 0, y: 1000, z: -150 });
    // The jet flies across, from x=+10 to x=-10 at z=-125: they meet mid-tick.
    expect(
      missileHits(
        m,
        from,
        { x: 10, y: 1000, z: -125 },
        { x: -10, y: 1000, z: -125 },
      ),
    ).toBe(true);
  });
});

describe("decideWinner", () => {
  it("higher score wins, a tie is a draw", () => {
    expect(decideWinner([3, 1])).toBe(0);
    expect(decideWinner([1, 3])).toBe(1);
    expect(decideWinner([2, 2])).toBeNull();
  });
});
