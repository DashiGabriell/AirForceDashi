import { describe, expect, it } from "vitest";
import { Color, ShaderLib, type Texture } from "three";
import {
  SP_BUILDING_CACHE_KEY,
  SP_WINDOW_COLS,
  SP_WINDOW_TEX,
  buildWindowPixels,
  createSaoPauloBuildingMaterial,
  patchBuildingFragment,
  patchBuildingVertex,
} from "./SaoPauloBuildingMaterial";
import { SP_ROAD_CACHE_KEY, createSaoPauloRoadMaterial, patchRoadFragment, patchRoadVertex } from "./SaoPauloRoadMaterial";
import { SP_RUNWAY_CACHE_KEY, createSaoPauloRunwayMaterial, patchRunwayFragment, patchRunwayVertex } from "./SaoPauloRunwayMaterial";
import { SP_WATER_CACHE_KEY, createSaoPauloWaterMaterial, updateSaoPauloWater } from "./SaoPauloWaterMaterial";

describe("São Paulo: material das vias", () => {
  it("troca os includes esperados e declara os atributos", () => {
    const v = patchRoadVertex(ShaderLib.lambert.vertexShader);
    const f = patchRoadFragment(ShaderLib.lambert.fragmentShader);
    for (const a of ["attribute vec2 aRoad", "attribute vec4 aLane", "attribute float aMark", "vRoad = aRoad"]) expect(v).toContain(a);
    expect(f).toContain("uniform vec3 uYellow");
    expect(f).toContain("spLine(");
    expect(f.indexOf("#include <color_fragment>")).toBeLessThan(f.indexOf("float tone = vLane.z"));
  });
  it("chave de cache e dispose", () => {
    const m = createSaoPauloRoadMaterial();
    expect(m.customProgramCacheKey()).toBe(SP_ROAD_CACHE_KEY);
    let disposed = false;
    m.addEventListener("dispose", () => (disposed = true));
    m.dispose();
    expect(disposed).toBe(true);
  });
});

describe("São Paulo: material da água", () => {
  it("tem os uniforms e o update anda o tempo", () => {
    const m = createSaoPauloWaterMaterial({ deep: "#33473d", shallow: "#566a55" });
    for (const k of ["uTime", "uSunDir", "uHaze", "uDay", "uDeep", "uShallow"]) expect(m.uniforms).toHaveProperty(k);
    expect(m.customProgramCacheKey()).toBe(SP_WATER_CACHE_KEY);
    updateSaoPauloWater(m, 0.5, { x: 0, y: 1, z: 0 }, new Color(0x9fb9d6), 0.8);
    expect(m.uniforms.uTime.value).toBeCloseTo(0.5);
    expect(m.uniforms.uDay.value).toBe(0.8);
    let disposed = false;
    m.addEventListener("dispose", () => (disposed = true));
    m.dispose();
    expect(disposed).toBe(true);
  });
});

describe("São Paulo: fachada dos prédios (B1)", () => {
  it("textura 256² com parede branca e vidro escuro", () => {
    const px = buildWindowPixels();
    expect(px.length).toBe(SP_WINDOW_TEX * SP_WINDOW_TEX * 4);
    // Canto da célula é parede (multiplica por 1); o miolo é vidro.
    expect(px[0]).toBe(255);
    const cw = SP_WINDOW_TEX / SP_WINDOW_COLS;
    const o = (8 * SP_WINDOW_TEX + cw / 2) * 4;
    expect(px[o]!).toBeLessThan(200);
    expect(px[o + 2]!).toBeGreaterThan(px[o]!);
  });
  it("patch lê a escala da instância e descarta a textura junto", () => {
    const v = patchBuildingVertex(ShaderLib.lambert.vertexShader);
    const f = patchBuildingFragment(ShaderLib.lambert.fragmentShader);
    expect(v).toContain("instanceMatrix[1].xyz");
    expect(v).toContain("vFacade = vec3(");
    expect(f.indexOf("#include <color_fragment>")).toBeLessThan(f.indexOf("texture2D(uWindows"));
    expect(f).toContain("totalEmissiveRadiance += diffuseColor.rgb");
    const m = createSaoPauloBuildingMaterial();
    expect(m.customProgramCacheKey()).toBe(SP_BUILDING_CACHE_KEY);
    const tex = (m.userData.uniforms as { uWindows: { value: Texture } }).uWindows.value;
    let texDisposed = false;
    tex.addEventListener("dispose", () => (texDisposed = true));
    m.dispose();
    expect(texDisposed).toBe(true);
  });
});

describe("São Paulo: material das pistas (B4)", () => {
  it("troca os includes e declara os atributos", () => {
    const v = patchRunwayVertex(ShaderLib.lambert.vertexShader);
    const f = patchRunwayFragment(ShaderLib.lambert.fragmentShader);
    for (const a of ["attribute vec3 aRw", "attribute vec4 aRwInfo", "vRw = aRw"]) expect(v).toContain(a);
    expect(f).toContain("rwDesignator(");
    expect(f.indexOf("#include <color_fragment>")).toBeLessThan(f.indexOf("float L = vRwInfo.x"));
    const m = createSaoPauloRunwayMaterial();
    expect(m.customProgramCacheKey()).toBe(SP_RUNWAY_CACHE_KEY);
    m.dispose();
  });
});

describe("São Paulo: chão com as ruas", () => {
  it("sem campo é o Lambert de sempre; com campo, patch e textura descartada junto", async () => {
    const { SP_STREET_TEX } = await import("@afd/game-core");
    const { SP_TERRAIN_CACHE_KEY, createSaoPauloTerrainMaterial, patchTerrainFragment, patchTerrainVertex } = await import(
      "./SaoPauloTerrainMaterial"
    );
    const plain = createSaoPauloTerrainMaterial(null);
    expect(plain.vertexColors).toBe(true);
    expect(plain.userData.uniforms).toBeUndefined();
    plain.dispose();
    const v = patchTerrainVertex(ShaderLib.lambert.vertexShader);
    const f = patchTerrainFragment(ShaderLib.lambert.fragmentShader);
    expect(v).toContain("vSpXZ = (modelMatrix");
    expect(f.indexOf("#include <color_fragment>")).toBeLessThan(f.indexOf("texture2D(uStreets"));
    expect(f).toContain("fwidth(spD)");
    const m = createSaoPauloTerrainMaterial(new Uint8Array(SP_STREET_TEX * SP_STREET_TEX).fill(255));
    expect(m.customProgramCacheKey()).toBe(SP_TERRAIN_CACHE_KEY);
    const tex = (m.userData.uniforms as { uStreets: { value: Texture } }).uStreets.value;
    let texDisposed = false;
    tex.addEventListener("dispose", () => (texDisposed = true));
    m.dispose();
    expect(texDisposed).toBe(true);
    expect(() => createSaoPauloTerrainMaterial(new Uint8Array(16))).toThrow(/ruas/);
  });
});
