import { describe, expect, it } from "vitest";
import { Aircraft } from "@afd/shared-types";
import {
  GUN_REARM_DELAY,
  GunSystem,
  gunCombatFor,
  gunLeadPoint,
} from "./GunSystem";

const DT = 1 / 30;
const ZERO = { x: 0, y: 0, z: 0 };
const flat = () => -1000;
const muzzle = [{ x: 0, y: 1000, z: 0 }];
const ahead = { x: 0, y: 1000, z: -600 };

function gun(aircraft: Aircraft, ammo?: string): GunSystem {
  return new GunSystem(gunCombatFor(aircraft, ammo));
}

/** Holds the trigger for `steps` steps, ticking packets. */
function burst(g: GunSystem, steps: number, mz = muzzle, aim = ahead): number {
  let fired = 0;
  for (let i = 0; i < steps; i++) {
    fired += g.fire(DT, true, mz, aim, ZERO);
    g.tick(DT, flat);
  }
  return fired;
}

describe("GunSystem rate and magazine", () => {
  it("fires the real rate: M61 ~100 rounds/s, GSh-30-1 ~25 rounds/s", () => {
    expect(Math.abs(burst(gun(Aircraft.F16_FALCON), 30) - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(burst(gun(Aircraft.SU35), 30) - 25)).toBeLessThanOrEqual(1);
  });

  it("fires the first round on the very step the trigger is pressed", () => {
    const g = gun(Aircraft.SU35);
    expect(g.fire(DT, true, muzzle, ahead, ZERO)).toBeGreaterThanOrEqual(1);
  });

  it("never goes below zero and the last packet takes only what is left", () => {
    const g = gun(Aircraft.RAFALE);
    const fired = burst(g, 30 * 10);
    expect(fired).toBe(125);
    expect(g.ammo).toBe(0);
    expect(g.fire(DT, true, muzzle, ahead, ZERO)).toBe(0);
  });

  it("does nothing on jets without a gun", () => {
    const g = gun(Aircraft.B2);
    expect(g.hasGun).toBe(false);
    expect(burst(g, 30)).toBe(0);
  });

  it("splits rounds over both Mirage barrels", () => {
    const g = gun(Aircraft.MIRAGE_2000);
    const two = [
      { x: -1, y: 1000, z: 0 },
      { x: 1, y: 1000, z: 0 },
    ];
    burst(g, 15, two);
    const barrels = new Set(g.packets.filter((p) => p.active).map((p) => p.barrel));
    expect(barrels).toEqual(new Set([0, 1]));
  });
});

describe("GunSystem ballistics and hits", () => {
  it("inherits the jet's velocity", () => {
    const g = gun(Aircraft.F16_FALCON);
    g.fire(DT, true, muzzle, ahead, { x: 0, y: 0, z: -400 });
    const p = g.packets.find((k) => k.active)!;
    expect(p.vz).toBeCloseTo(-1450, 0);
  });

  it("hits a still target 600 m ahead and misses one 10° off", () => {
    const hit = gun(Aircraft.F16_FALCON);
    let dmg = 0;
    for (let i = 0; i < 30; i++) {
      hit.fire(DT, true, muzzle, ahead, ZERO);
      hit.tick(DT, flat);
      dmg += hit.hitSphere(0, 1000, -600, 8, "air").damage;
    }
    expect(dmg).toBeGreaterThan(0.5);

    const miss = gun(Aircraft.F16_FALCON);
    const off = Math.tan((10 * Math.PI) / 180) * 600;
    let missDmg = 0;
    for (let i = 0; i < 30; i++) {
      miss.fire(DT, true, muzzle, ahead, ZERO);
      miss.tick(DT, flat);
      missDmg += miss.hitSphere(off, 1000, -600, 8, "air").damage;
    }
    expect(missDmg).toBe(0);
  });

  it("does not tunnel through a target crossing at 300 m/s", () => {
    const g = gun(Aircraft.F16_FALCON);
    // Crosses the line of fire at step 30, once the stream reaches 600 m.
    let tx = -300;
    let dmg = 0;
    for (let i = 0; i < 60; i++) {
      g.fire(DT, true, muzzle, ahead, ZERO);
      g.tick(DT, flat);
      tx += 300 * DT;
      dmg += g.hitSphere(tx, 1000, -600, 8, "air").damage;
    }
    expect(dmg).toBeGreaterThan(0);
  });

  it("retires packets that touch the water", () => {
    const g = gun(Aircraft.F16_FALCON);
    const low = [{ x: 0, y: 5, z: 0 }];
    g.fire(DT, true, low, { x: 0, y: -50, z: -300 }, ZERO);
    let water = 0;
    for (let i = 0; i < 30; i++) {
      water += g.tick(DT, () => -40, 0).filter((x) => x.surface === "water").length;
    }
    expect(water).toBeGreaterThan(0);
    expect(g.activeCount()).toBe(0);
  });

  it("applies ammo multipliers: AP doubles ground damage, HEI cuts 40%", () => {
    const mixed = gunCombatFor(Aircraft.A10, "mixed")!;
    const ap = gunCombatFor(Aircraft.A10, "ap")!;
    const hei = gunCombatFor(Aircraft.A10, "hei")!;
    expect(ap.groundMult / mixed.groundMult).toBeCloseTo(2, 5);
    expect(hei.groundMult / mixed.groundMult).toBeCloseTo(0.6, 5);
    expect(hei.airMult).toBeCloseTo(1.15, 5);
  });

  it("kills a jet in about 0.83 s of M61 fire when every round hits", () => {
    const g = gun(Aircraft.F16_FALCON);
    let dmg = 0;
    let steps = 0;
    while (dmg < 1 && steps < 90) {
      g.fire(DT, true, muzzle, ahead, ZERO);
      g.tick(DT, flat);
      dmg += g.hitSphere(0, 1000, -600, 30, "air").damage;
      steps++;
    }
    // ~25 steps of fire + ~18 steps of flight time to 600 m.
    expect(steps).toBeGreaterThan(30);
    expect(steps).toBeLessThan(55);
  });
});

describe("GunSystem single player rearm", () => {
  it("only starts after 6 s without firing", () => {
    const g = gun(Aircraft.F16_FALCON);
    burst(g, 30);
    const after = g.ammo;
    for (let i = 0; i < (GUN_REARM_DELAY - 1) * 30; i++) {
      g.fire(DT, false, muzzle, ahead, ZERO);
      g.rearm(DT);
    }
    expect(g.ammo).toBe(after);
    for (let i = 0; i < 60; i++) {
      g.fire(DT, false, muzzle, ahead, ZERO);
      g.rearm(DT);
    }
    expect(g.ammo).toBeGreaterThan(after);
  });
});

describe("gunLeadPoint", () => {
  it("leads a crossing target", () => {
    const lead = gunLeadPoint(
      { x: 0, y: 0, z: 0 },
      ZERO,
      { x: 0, y: 0, z: -800 },
      { x: 200, y: 0, z: 0 },
      1050,
    );
    expect(lead.x).toBeGreaterThan(100);
    expect(lead.tof).toBeGreaterThan(0.7);
  });
});
