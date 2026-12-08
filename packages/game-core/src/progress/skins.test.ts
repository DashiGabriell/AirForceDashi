import { Aircraft } from "@afd/shared-types";
import { afterEach, describe, expect, it } from "vitest";
import { JET_SKINS, jetSkinFor, removeJetSkins, textureSkinsFor, upsertJetSkins } from "./skins";

const TEX = {
  id: "skin_f22_teste",
  label: "Teste",
  tint: 0xffffff,
  aircraft: Aircraft.F22_RAPTOR,
  texture: "/skin-files/skin_f22_teste.webp",
  thumb: "/skin-files/skin_f22_teste_thumb.webp",
};

describe("skins de textura", () => {
  afterEach(() => removeJetSkins(() => true));

  it("valem só na aeronave delas", () => {
    upsertJetSkins([TEX]);
    expect(jetSkinFor(TEX.id, Aircraft.F22_RAPTOR).id).toBe(TEX.id);
    expect(jetSkinFor(TEX.id, Aircraft.F15_EAGLE).id).toBe("factory");
  });

  it("tintas valem em qualquer aeronave", () => {
    expect(jetSkinFor("night", Aircraft.F15_EAGLE).id).toBe("night");
  });

  it("o seletor lista só as texturas da aeronave", () => {
    upsertJetSkins([TEX]);
    expect(textureSkinsFor(Aircraft.F22_RAPTOR).map((s) => s.id)).toEqual([TEX.id]);
    expect(textureSkinsFor(Aircraft.F15_EAGLE)).toEqual([]);
  });

  it("upsert troca pelo id e nunca sobrescreve tintas do código", () => {
    upsertJetSkins([TEX, { ...TEX, label: "Nova" }, { id: "factory", label: "X", tint: 0 }]);
    expect(JET_SKINS.filter((s) => s.id === TEX.id)).toHaveLength(1);
    expect(JET_SKINS.find((s) => s.id === TEX.id)!.label).toBe("Nova");
    expect(JET_SKINS.find((s) => s.id === "factory")!.tint).toBe(0xffffff);
  });

  it("skin desconhecida (ainda não carregada) cai para a de fábrica", () => {
    expect(jetSkinFor("skin_que_nao_existe", Aircraft.F22_RAPTOR).id).toBe("factory");
  });
});

describe("normalizeSkinId", () => {
  it("guarda skin publicada mesmo antes de carregar", async () => {
    const { normalizeSkinId } = await import("./skins");
    expect(normalizeSkinId("skin_f22_selva")).toBe("skin_f22_selva");
    expect(normalizeSkinId("night")).toBe("night");
    expect(normalizeSkinId("nope")).toBe("factory");
    expect(normalizeSkinId("skin_<script>")).toBe("factory");
    expect(normalizeSkinId(42)).toBe("factory");
  });
});
