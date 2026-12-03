import { describe, expect, it } from "vitest";
import { Aircraft } from "@afd/shared-types";
import { FLEET } from "./fleet";
import {
  AIRCRAFT_GUN,
  GUNS,
  GUN_DPS_MAX,
  GUN_DPS_MIN,
  gunById,
  gunDamagePerRound,
  gunDps,
  gunForAircraft,
  gunMagazineSeconds,
} from "./guns";
import { ammoForGun, GUN_AMMO_NAMES, isGunAmmoCompatible } from "./gunAmmo";
import {
  defaultLoadoutFor,
  normalizeAircraftLoadout,
  normalizeGunAmmo,
} from "./weapons";

describe("gun catalog", () => {
  it("covers every fleet jet", () => {
    for (const entry of FLEET) {
      expect(entry.id in AIRCRAFT_GUN).toBe(true);
    }
  });

  it("leaves the jets without a real gun without one", () => {
    expect(AIRCRAFT_GUN.b2).toBeNull();
    expect(AIRCRAFT_GUN.u2).toBeNull();
    expect(AIRCRAFT_GUN.yf23).toBeNull();
    const armed = FLEET.filter((e) => AIRCRAFT_GUN[e.id] !== null);
    expect(armed).toHaveLength(18);
  });

  it("points every mount at a gun that exists", () => {
    for (const mount of Object.values(AIRCRAFT_GUN)) {
      if (!mount) continue;
      expect(gunById(mount.gunId)).not.toBeNull();
      expect(mount.rounds).toBeGreaterThan(0);
    }
  });

  it("gives the real seconds of fire (docs §3)", () => {
    const expected: [Aircraft, number][] = [
      [Aircraft.F22_RAPTOR, 4.8],
      [Aircraft.F15_EAGLE, 5.12],
      [Aircraft.F16_FALCON, 5.11],
      [Aircraft.FA18_SUPER_HORNET, 4.12],
      [Aircraft.TYPHOON, 5.29],
      [Aircraft.RAFALE, 3.0],
      [Aircraft.SU35, 6.0],
      [Aircraft.F35_LIGHTNING, 3.29],
      [Aircraft.F14_TOMCAT, 6.75],
      [Aircraft.GRIPEN, 4.24],
      [Aircraft.MIRAGE_2000, 5.0],
      [Aircraft.F2, 5.12],
      [Aircraft.MIG29, 6.0],
      [Aircraft.MIG35, 6.0],
      [Aircraft.SU57, 6.0],
      [Aircraft.F4_PHANTOM, 6.4],
      [Aircraft.SU34, 7.2],
      [Aircraft.A10, 18.06],
      [Aircraft.B2, 0],
      [Aircraft.U2, 0],
      [Aircraft.YF23, 0],
    ];
    for (const [aircraft, secs] of expected) {
      expect(gunMagazineSeconds(aircraft)).toBeCloseTo(secs, 1);
    }
  });

  it("derives the damage table of docs §4.2", () => {
    const dps: Record<string, number> = {
      m61a1: 1.2,
      m61a2: 1.2,
      gau22: 1.21,
      bk27: 1.1,
      "30m791": 1.26,
      defa554: 1.34,
      gsh301: 1.18,
      gau8: 1.75,
    };
    for (const gun of GUNS) {
      expect(gunDps(gun)).toBeCloseTo(dps[gun.id]!, 2);
      if (gun.id !== "gau8") {
        expect(gunDps(gun)).toBeGreaterThanOrEqual(GUN_DPS_MIN);
        expect(gunDps(gun)).toBeLessThanOrEqual(GUN_DPS_MAX);
      }
    }
    expect(gunDamagePerRound(gunById("m61a1")!)).toBeCloseTo(0.012, 4);
    expect(gunDamagePerRound(gunById("gsh301")!)).toBeCloseTo(0.0472, 3);
  });

  it("only offers ammo with a real name", () => {
    for (const gun of GUNS) {
      const offered = ammoForGun(gun);
      expect(offered.length).toBeGreaterThan(0);
      for (const a of offered) {
        expect(GUN_AMMO_NAMES[gun.id][a.id]).toBeTruthy();
      }
    }
    expect(isGunAmmoCompatible(gunById("gau8"), "tracer")).toBe(false);
    expect(isGunAmmoCompatible(gunById("gau8"), "ap")).toBe(true);
  });
});

describe("gun ammo in the loadout", () => {
  it("defaults to mixed on armed jets and empty without a gun", () => {
    expect(defaultLoadoutFor(Aircraft.F16_FALCON).gunAmmoId).toBe("mixed");
    expect(defaultLoadoutFor(Aircraft.B2).gunAmmoId).toBe("");
  });

  it("drops incompatible, unknown or missing ammo", () => {
    expect(normalizeGunAmmo(Aircraft.A10, "tracer")).toBe("mixed");
    expect(normalizeGunAmmo(Aircraft.A10, "ap")).toBe("ap");
    expect(normalizeGunAmmo(Aircraft.F22_RAPTOR, "nope")).toBe("mixed");
    expect(normalizeGunAmmo(Aircraft.U2, "hei")).toBe("");
    const old = normalizeAircraftLoadout(Aircraft.F22_RAPTOR, {
      aaWeaponId: "aim-9-sidewinder",
      agWeaponId: "jdam",
    });
    expect(old.gunAmmoId).toBe("mixed");
  });

  it("maps the F-15 to the F-15E mesh magazine", () => {
    expect(gunForAircraft(Aircraft.F15_EAGLE)?.id).toBe("m61a1");
    expect(AIRCRAFT_GUN.f15?.rounds).toBe(512);
  });
});
