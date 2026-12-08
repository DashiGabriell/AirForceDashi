import { describe, expect, it } from "vitest";
import {
  SP_HALF,
  SP_PLACES,
  SP_PLACE_GEO,
  SP_STEP,
  checkSpManifest,
  decodeSpFlow,
  decodeSpHeights,
  encodeSpFlow,
  encodeSpHeights,
  sampleSpSurface,
  sampleSpWater,
  spBBox,
  spFloor,
  spGeoToWorld,
  spRoadProfile,
  spWorldToGeo,
  type SpTerrainData,
} from "./saoPaulo";

const MANIFEST = {
  version: 1,
  originLat: -23.55052,
  originLon: -46.63331,
  half: 20000,
  n: 2049,
  step: 19.53125,
  hMax: 1400,
  minBuildingHeight: 18,
  buildingCount: 0,
  roadCount: 0,
  roadKm: 0,
  bridgeCount: 0,
  riverCount: 0,
  lakeCount: 0,
  demSource: "x",
  demClean: { openRadiusNodes: 4, blurSigmaNodes: 1 },
  osmTimestamp: "",
  generatedAt: "",
};

/** Grade sintética 9×9 (passo de 5 km) com h = 100 + i·10 + j·3 + bump. */
function synth(): SpTerrainData {
  const n = 9;
  const heights = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) heights[j * n + i] = 100 + i * 10 + j * 3 + ((i * 7 + j * 5) % 4);
  return { n, heights, zones: new Uint8Array(n * n).fill(2), water: new Float32Array(n * n), flow: new Uint8Array(n * n) };
}
const step9 = (2 * SP_HALF) / 8;
const X = (i: number) => -SP_HALF + i * step9;

describe("São Paulo: projeção", () => {
  it("Sé cai na origem", () => {
    const p = spGeoToWorld(-23.55052, -46.63331);
    expect(Math.hypot(p.x, p.z)).toBeLessThan(1);
  });
  it("os oito pontos de aceite caem a menos de 150 m", () => {
    for (const g of SP_PLACE_GEO) {
      const p = spGeoToWorld(g.lat, g.lon);
      const want = SP_PLACES.find((q) => q.name === g.name)!;
      expect(Math.hypot(p.x - want.x, p.z - want.z), g.name).toBeLessThan(150);
      expect(Math.abs(want.x)).toBeLessThanOrEqual(20000);
      expect(Math.abs(want.z)).toBeLessThanOrEqual(20000);
    }
  });
  it("ida e volta erra menos de 5 cm", () => {
    for (let k = 0; k < 100; k++) {
      const x = -19000 + ((k * 7919) % 38000);
      const z = -19000 + ((k * 104729) % 38000);
      const g = spWorldToGeo(x, z);
      const p = spGeoToWorld(g.lat, g.lon);
      expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(0.05);
    }
  });
  it("bbox bate com a tabela", () => {
    const b = spBBox();
    expect(b.south).toBeCloseTo(-23.730182, 6);
    expect(b.north).toBeCloseTo(-23.370858, 6);
    expect(b.west).toBeCloseTo(-46.829296, 6);
    expect(b.east).toBeCloseTo(-46.437324, 6);
    expect(SP_STEP).toBe(19.53125);
  });
});

describe("São Paulo: amostragem", () => {
  const t = synth();
  it("no nó devolve o nó, em todo stride", () => {
    for (const s of [1, 2, 4]) {
      expect(sampleSpSurface(t, X(4), X(4), s)).toBeCloseTo(t.heights[4 * 9 + 4]!, 4);
      expect(sampleSpSurface(t, X(0), X(8), s)).toBeCloseTo(t.heights[8 * 9]!, 4);
    }
  });
  it("meio da aresta a–b dá a média", () => {
    const h = t.heights;
    expect(sampleSpSurface(t, (X(2) + X(3)) / 2, X(5), 1)).toBeCloseTo((h[5 * 9 + 2]! + h[5 * 9 + 3]!) / 2, 4);
    expect(sampleSpSurface(t, (X(2) + X(4)) / 2, X(4), 2)).toBeCloseTo((h[4 * 9 + 2]! + h[4 * 9 + 4]!) / 2, 4);
  });
  it("triângulos dos dois lados da diagonal b–c", () => {
    const h = t.heights;
    const a = h[0]!;
    const b = h[1]!;
    const c = h[9]!;
    const d = h[10]!;
    // tx=0.2, tz=0.3 → lado a
    expect(sampleSpSurface(t, X(0) + 0.2 * step9, X(0) + 0.3 * step9, 1)).toBeCloseTo(a + (b - a) * 0.2 + (c - a) * 0.3, 3);
    // tx=0.8, tz=0.7 → lado d
    expect(sampleSpSurface(t, X(0) + 0.8 * step9, X(0) + 0.7 * step9, 1)).toBeCloseTo(d + (c - d) * 0.2 + (b - d) * 0.3, 3);
  });
  it("fora da grade devolve a borda", () => {
    expect(sampleSpSurface(t, -99999, -99999, 2)).toBeCloseTo(t.heights[0]!, 4);
    expect(sampleSpSurface(t, 99999, 99999, 4)).toBeCloseTo(t.heights[80]!, 4);
  });
  it("spFloor: nível da água no nó de água, superfície fora", () => {
    const w = { ...t, water: new Float32Array(81) };
    for (const k of [40, 41, 49, 50]) w.water[k] = 500;
    expect(spFloor(w, X(4) + 100, X(4) + 100, 1)).toBeCloseTo(500, 3);
    expect(sampleSpWater(w, X(0), X(0))).toBe(-Infinity);
    expect(spFloor(w, X(0), X(0), 1)).toBeCloseTo(t.heights[0]!, 4);
  });
  it("perfil da via só depende da posição", () => {
    const a = spRoadProfile(t, 1234, -567, 2);
    const b = spRoadProfile(t, 1234, -567, 2);
    expect(a).toBe(b);
  });
});

describe("São Paulo: arquivos", () => {
  it("manifest de exemplo passa e cada campo alterado aparece", () => {
    expect(checkSpManifest(MANIFEST)).toEqual([]);
    for (const k of ["version", "n", "half", "step", "hMax"] as const) {
      const bad = { ...MANIFEST, [k]: (MANIFEST[k] as number) + 1 };
      expect(checkSpManifest(bad).join(" ")).toContain(k);
    }
    expect(checkSpManifest(null).length).toBeGreaterThan(0);
  });
  it("u16 ida e volta com 2,1 cm de resolução", () => {
    const m = Float32Array.from([0, 720.5, 1135.12, 1400]);
    const back = decodeSpHeights(encodeSpHeights(m), 2);
    m.forEach((v, i) => expect(Math.abs(back[i]! - v)).toBeLessThan(0.011));
    expect(() => decodeSpHeights(new Uint8Array(7), 2)).toThrow();
  });
  it("correnteza codifica ângulo", () => {
    for (const a of [0, 1, -2, 3]) {
      const [dx, dz] = decodeSpFlow(encodeSpFlow(a));
      expect(Math.abs(Math.atan2(Math.sin(Math.atan2(dz, dx) - a), Math.cos(Math.atan2(dz, dx) - a)))).toBeLessThan(0.02);
    }
    expect(decodeSpFlow(0)).toEqual([0, 0]);
  });
});
