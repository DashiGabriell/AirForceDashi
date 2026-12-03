import { describe, expect, it } from "vitest";
import { Aircraft } from "@afd/shared-types";
import { loadoutAllowed } from "./server";

const who = {
  playerId: "p1",
  callsign: "VIPER",
  aircraft: [Aircraft.F22_RAPTOR, Aircraft.A10, Aircraft.B2],
};
const base = { aaWeaponId: "", agWeaponId: "" };

describe("loadoutAllowed: gun ammo", () => {
  it("takes no ammo (the gun's default) and ammo the gun offers", () => {
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.F22_RAPTOR, gunAmmoId: "" })).toBe(true);
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.F22_RAPTOR, gunAmmoId: "hei" })).toBe(true);
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.A10, gunAmmoId: "ap" })).toBe(true);
  });

  it("refuses ammo the gun has no real round for", () => {
    // The GAU-8 has no tracer belt.
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.A10, gunAmmoId: "tracer" })).toBe(false);
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.F22_RAPTOR, gunAmmoId: "laser" })).toBe(false);
  });

  it("refuses any ammo on a jet without a gun", () => {
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.B2, gunAmmoId: "" })).toBe(true);
    expect(loadoutAllowed(who, { ...base, aircraft: Aircraft.B2, gunAmmoId: "mixed" })).toBe(false);
  });
});
