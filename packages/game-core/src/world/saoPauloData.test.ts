import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  SP_BUILDING_MAX,
  SP_GRID_N,
  SP_HALF,
  SP_PLACES,
  SP_ZONE,
  checkSpManifest,
  decodeSpHeights,
  decodeSpZones,
  sampleSpSurface,
  sampleSpWater,
  spZoneAt,
  type SpBuilding,
  type SpRoads,
  type SpTerrainData,
  type SpWater,
} from "./saoPaulo";
import { spRunwayDesignators, type SpRunway } from "./saoPauloRunways";

// Dados gerados por tools/sao-paulo/build-terrain.mts. Sem eles (clone sem rodar o pipeline)
// o bloco é pulado em vez de falhar.
const DIR = fileURLToPath(new URL("../../../../assets/maps/sao-paulo/", import.meta.url));
const FILES = [
  "manifest.json",
  "heightmap_2049.u16.gz",
  "zones_2049.u8.gz",
  "waterlevel_2049.u16.gz",
  "buildings.json",
  "roads.json",
  "water.json",
  "runways.json",
];
const HAS_DATA = FILES.every((f) => existsSync(DIR + f));

function gz(name: string): Uint8Array {
  return new Uint8Array(gunzipSync(readFileSync(DIR + name)));
}
function json<T>(name: string): T {
  return JSON.parse(readFileSync(DIR + name, "utf8")) as T;
}

describe.skipIf(!HAS_DATA)("São Paulo: dados gerados", () => {
  const manifest = HAS_DATA ? json<Record<string, number>>("manifest.json") : {};
  const t: SpTerrainData = HAS_DATA
    ? {
        n: SP_GRID_N,
        heights: decodeSpHeights(gz("heightmap_2049.u16.gz")),
        zones: decodeSpZones(gz("zones_2049.u8.gz")),
        water: decodeSpHeights(gz("waterlevel_2049.u16.gz")),
        flow: new Uint8Array(SP_GRID_N * SP_GRID_N),
      }
    : { n: 2, heights: new Float32Array(4), zones: new Uint8Array(4), water: new Float32Array(4), flow: new Uint8Array(4) };
  const at = (name: string) => SP_PLACES.find((p) => p.name === name)!;
  const ground = (name: string) => sampleSpSurface(t, at(name).x, at(name).z, 1);

  it("manifest dentro do contrato", () => {
    expect(checkSpManifest(manifest)).toEqual([]);
  });

  it("relevo real nos pontos de aceite", () => {
    expect(ground("Praça da Sé")).toBeGreaterThan(720);
    expect(ground("Praça da Sé")).toBeLessThan(790);
    expect(ground("Avenida Paulista")).toBeGreaterThan(ground("Praça da Sé"));
    expect(ground("Pico do Jaraguá")).toBeGreaterThan(1000);
    // O Tietê é o fundo do vale: o Jaraguá fica mais de 250 m acima.
    expect(ground("Pico do Jaraguá") - ground("Marginal Tietê")).toBeGreaterThan(250);
  });

  it("todo o chão fica dentro da escala da grade", () => {
    let min = Infinity;
    let max = -Infinity;
    for (const h of t.heights) {
      if (h < min) min = h;
      if (h > max) max = h;
    }
    expect(min).toBeGreaterThan(550);
    expect(max).toBeLessThan(1300);
  });

  it("toda zona de água tem nível de água", () => {
    // O nível é dilatado (WATER_DILATE) para a malha entrar sob a margem, então há nós
    // molhados fora da zona; o contrário não pode acontecer.
    let water = 0;
    let dry = 0;
    for (let k = 0; k < t.zones.length; k++) {
      if (t.zones[k] !== SP_ZONE.WATER) continue;
      water++;
      if (!(t.water[k]! > 0)) dry++;
    }
    expect(water).toBeGreaterThan(10_000);
    expect(dry).toBe(0);
    // Algum nó perto da Marginal tem água (o Tietê corre a ~3 km ao norte da Sé).
    const m = at("Marginal Tietê");
    let found = false;
    for (let dz = -600; dz <= 600 && !found; dz += 20) {
      if (sampleSpWater(t, m.x, m.z + dz) > 0) found = true;
    }
    expect(found).toBe(true);
  });

  it("aeroportos em zona de aeroporto", () => {
    expect(spZoneAt(t, at("Congonhas").x, at("Congonhas").z)).toBe(SP_ZONE.AIRPORT);
    expect(spZoneAt(t, at("Guarulhos").x, at("Guarulhos").z)).toBe(SP_ZONE.AIRPORT);
  });

  it("prédios válidos e no limite do manifest", () => {
    const b = json<SpBuilding[]>("buildings.json");
    expect(b.length).toBe(manifest.buildingCount);
    expect(b.length).toBeLessThanOrEqual(SP_BUILDING_MAX);
    for (const p of b) {
      expect(Math.abs(p.x)).toBeLessThan(SP_HALF);
      expect(Math.abs(p.z)).toBeLessThan(SP_HALF);
      expect(p.w).toBeGreaterThan(0);
      expect(p.d).toBeGreaterThan(0);
      expect(p.h).toBeGreaterThanOrEqual(manifest.minBuildingHeight!);
      expect(p.minH).toBeGreaterThanOrEqual(0);
      expect(p.minH).toBeLessThan(p.h);
    }
  });

  it("vias referenciam nós existentes e lift tem o tamanho dos nós", () => {
    const r = json<SpRoads>("roads.json");
    expect(r.ways.length).toBe(manifest.roadCount);
    for (const w of r.ways) {
      expect(w.lift.length).toBe(w.nodes.length);
      for (const k of w.nodes) expect(r.nodes[k]).toBeDefined();
      expect(w.width).toBeGreaterThanOrEqual(4);
      expect(w.width).toBeLessThanOrEqual(40);
    }
  });

  it("pistas de Congonhas e Guarulhos na zona de aeroporto, com número certo", () => {
    const r = json<SpRunway[]>("runways.json");
    const refs = r.map((p) => p.ref).sort();
    for (const ref of ["17R/35L", "17L/35R", "10L/28R", "10R/28L"]) expect(refs).toContain(ref);
    for (const p of r) {
      const mx = (p.a[0] + p.b[0]) / 2;
      const mz = (p.a[1] + p.b[1]) / 2;
      expect(spZoneAt(t, mx, mz)).toBe(SP_ZONE.AIRPORT);
      // Chão aplainado logo abaixo do asfalto no meio da pista.
      expect(Math.abs(sampleSpSurface(t, mx, mz, 1) - (p.ya + p.yb) / 2)).toBeLessThan(1);
      // O ref casa com o rumo: o número de cada cabeceira fica a ≤ 3 (30°) do rumo magnético.
      const [da] = spRunwayDesignators(p.ref, p.a, p.b);
      const [ga] = spRunwayDesignators("", p.a, p.b);
      const d = Math.abs(Math.floor(da / 4) - Math.floor(ga / 4)) % 36;
      expect(Math.min(d, 36 - d)).toBeLessThanOrEqual(3);
    }
  });

  it("muros com arrays coerentes e topo acima da base", () => {
    const w = json<SpWater>("water.json");
    for (const wall of w.walls) {
      expect(wall.top.length).toBe(wall.points.length);
      expect(wall.bottom.length).toBe(wall.points.length);
      for (let i = 0; i < wall.top.length; i++) expect(wall.top[i]!).toBeGreaterThanOrEqual(wall.bottom[i]!);
    }
    expect(w.lakes.length).toBe(manifest.lakeCount);
  });
});
