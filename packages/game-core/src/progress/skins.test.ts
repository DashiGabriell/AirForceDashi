import { Aircraft } from "@afd/shared-types";
import { describe, expect, it } from "vitest";
import { JET_SKINS, jetSkinFor, textureSkinsFor } from "./skins";

describe("skins de textura", () => {
  const tex = JET_SKINS.find((s) => s.texture)!;

  it("valem só na aeronave delas", () => {
    expect(jetSkinFor(tex.id, tex.aircraft!).id).toBe(tex.id);
    const other = tex.aircraft === Aircraft.F15_EAGLE ? Aircraft.F16_FALCON : Aircraft.F15_EAGLE;
    expect(jetSkinFor(tex.id, other).id).toBe("factory");
  });

  it("tintas valem em qualquer aeronave", () => {
    expect(jetSkinFor("night", Aircraft.F15_EAGLE).id).toBe("night");
  });

  it("o seletor lista só as texturas da aeronave", () => {
    expect(textureSkinsFor(tex.aircraft!).map((s) => s.id)).toContain(tex.id);
    for (const s of JET_SKINS) {
      if (s.texture) expect(s.aircraft, s.id).toBeDefined();
    }
  });
});
