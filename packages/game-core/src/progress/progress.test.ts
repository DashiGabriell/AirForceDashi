import { describe, expect, it, beforeEach } from "vitest";
import { Aircraft } from "@afd/shared-types";
import {
  avatarLabel,
  avatarPublicPath,
  clampAvatarId,
} from "./avatars";
import { jetSkinById } from "./skins";
import {
  DEFAULT_PROGRESS,
  applyMissionReward,
  currentLoadout,
  setAaWeapon,
  setAgWeapon,
  setAvatar,
  setSkin,
  normalizeLocalChallenges,
  updateSettings,
} from "./localProgress";
import { normalizeOwnedAircraft, normalizeSelectedAircraft } from "./fleet";
import { internalHeightForQuality, normalizeSettings } from "./settings";
import {
  isWeaponCompatible,
  weaponsForAircraft,
} from "./weapons";

describe("settings", () => {
  it("maps quality to internal render height", () => {
    expect(internalHeightForQuality("low")).toBeLessThan(
      internalHeightForQuality("medium"),
    );
    expect(internalHeightForQuality("high")).toBeGreaterThan(
      internalHeightForQuality("medium"),
    );
    expect(internalHeightForQuality("ultra")).toBeGreaterThan(
      internalHeightForQuality("high"),
    );
    expect(internalHeightForQuality("ultra")).toBe(720);
  });

  it("accepts ultra quality in normalizeSettings", () => {
    expect(normalizeSettings({ quality: "ultra" }).quality).toBe("ultra");
  });

  it("normalizes invalid settings", () => {
    const s = normalizeSettings({
      quality: "nope" as never,
      masterVolume: 4,
      mouseSens: 0.01,
    });
    expect(s.quality).toBe("medium");
    expect(s.masterVolume).toBe(1);
    expect(s.mouseSens).toBe(0.35);
  });

  it("normalizes the profile options of the Config screen", () => {
    const s = normalizeSettings({
      shadows: "ultra" as never,
      antiAliasing: "taa",
      hudOpacity: 5,
      invertY: "yes" as never,
      language: "en",
    });
    expect(s.shadows).toBe("medium");
    expect(s.antiAliasing).toBe("taa");
    expect(s.hudOpacity).toBe(40);
    expect(s.invertY).toBe(false);
    expect(s.language).toBe("en");
    // Round-trip através do JSON da API mantém tudo.
    expect(normalizeSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
});

describe("progress economy stub", () => {
  beforeEach(() => {
    // vitest node — no localStorage required (save is best-effort)
  });

  it("applies offline reward credits/xp", () => {
    const p = applyMissionReward({ ...DEFAULT_PROGRESS }, 100, 25);
    expect(p.credits).toBe(DEFAULT_PROGRESS.credits + 100);
    expect(p.xp).toBe(25);
  });

  it("keeps the F-15 starter without forcing the F-22 back", () => {
    expect(normalizeOwnedAircraft([Aircraft.F15_EAGLE])).toEqual([Aircraft.F15_EAGLE]);
    expect(normalizeOwnedAircraft([])).toEqual([Aircraft.F22_RAPTOR]);
    expect(normalizeSelectedAircraft(Aircraft.F22_RAPTOR, [Aircraft.F15_EAGLE])).toBe(
      Aircraft.F15_EAGLE,
    );
  });

  it("sanitizes local aircraft challenges", () => {
    expect(
      normalizeLocalChallenges({ active: "gripen", progress: { f16: 2, bogus: 4, a10: -1 } }),
    ).toEqual({ active: "gripen", progress: { f16: 2 }, starterLocked: false });
    expect(normalizeLocalChallenges(null)).toEqual({
      active: null,
      progress: {},
      starterLocked: false,
    });
  });

  it("persists settings patch", () => {
    const p = updateSettings(DEFAULT_PROGRESS, { quality: "high", mouseSens: 1.4 });
    expect(p.settings.quality).toBe("high");
    expect(p.settings.mouseSens).toBe(1.4);
  });

  it("sets and clamps avatar id", () => {
    expect(clampAvatarId(99)).toBe(5);
    expect(avatarLabel(0)).toBe("RAPTOR-1");
    expect(avatarPublicPath(0)).toBe("/avatars/avatar_01.png");
    const p = setAvatar(DEFAULT_PROGRESS, 3);
    expect(p.avatarId).toBe(3);
    expect(avatarLabel(p.avatarId)).toBe("HAWK-4");
  });

  it("sets a known skin and falls back when the id is unknown", () => {
    const painted = setSkin(DEFAULT_PROGRESS, "night");
    expect(painted.skinId).toBe("night");
    expect(jetSkinById("nope").id).toBe("factory");
    expect(setSkin(painted, "nope").skinId).toBe("factory");
  });

  it("exposes F-22 AIM-9 / AIM-120C + JDAM loadout and rejects incompatible mounts", () => {
    const aa = weaponsForAircraft(Aircraft.F22_RAPTOR, "aa");
    const ag = weaponsForAircraft(Aircraft.F22_RAPTOR, "ag");
    expect(aa.map((w) => w.id)).toEqual(
      expect.arrayContaining(["aim-9-sidewinder", "aim-120c-amraam"]),
    );
    expect(ag.map((w) => w.id)).toContain("jdam");
    expect(isWeaponCompatible("aim-9-sidewinder", Aircraft.F15_EAGLE)).toBe(
      true,
    );
    expect(isWeaponCompatible("r-77", Aircraft.F22_RAPTOR)).toBe(false);

    const base = currentLoadout(DEFAULT_PROGRESS);
    expect(base.aaWeaponId).toBe("aim-9-sidewinder");
    expect(base.agWeaponId).toBe("jdam");

    const amraam = setAaWeapon(DEFAULT_PROGRESS, "aim-120c-amraam");
    expect(currentLoadout(amraam).aaWeaponId).toBe("aim-120c-amraam");

    const rejected = setAaWeapon(DEFAULT_PROGRESS, "jdam");
    expect(currentLoadout(rejected).aaWeaponId).toBe("aim-9-sidewinder");

    const ok = setAgWeapon(DEFAULT_PROGRESS, "jdam");
    expect(currentLoadout(ok).agWeaponId).toBe("jdam");
  });
});
