import { describe, expect, it, vi } from "vitest";
import { SP_PLACES, SP_STREET_TEX, SP_ZONE, type SpRoads } from "@afd/game-core";
import { BufferGeometry, Material, Mesh, Scene, Texture, type Object3D } from "three";
import type { SaoPauloData } from "./SaoPauloTerrainLoader";

// Dados sintéticos pequenos no lugar do download real.
const N = 65;
const STREETS = new Uint8Array(SP_STREET_TEX * SP_STREET_TEX).fill(255);
function fakeData(): SaoPauloData {
  const est = SP_PLACES.find((p) => p.name === "Ponte Estaiada")!;
  const nodes: Array<[number, number]> = [];
  for (let x = -300; x <= 300; x += 50) nodes.push([est.x + x, est.z]);
  const n0 = nodes.length;
  for (let z = -2000; z <= 2000; z += 100) nodes.push([3000, z]);
  const roads: SpRoads = {
    nodes,
    ways: [
      { kind: "motorway_link", name: "", lanes: 2, width: 12, oneway: true, layer: 1, bridge: true, nodes: nodes.slice(0, n0).map((_, i) => i), lift: nodes.slice(0, n0).map(() => 770) },
      { kind: "motorway", name: "Teste", lanes: 3, width: 14, oneway: true, layer: 0, bridge: false, nodes: nodes.slice(n0).map((_, i) => i + n0), lift: nodes.slice(n0).map(() => null) },
    ],
  };
  const zones = new Uint8Array(N * N).fill(SP_ZONE.URBAN);
  const water = new Float32Array(N * N);
  for (let j = 30; j < 34; j++) for (let i = 0; i < N; i++) {
    zones[j * N + i] = SP_ZONE.WATER;
    water[j * N + i] = 748;
  }
  return {
    terrain: { n: N, heights: new Float32Array(N * N).fill(750), zones, water, flow: new Uint8Array(N * N).fill(1) },
    buildings: [
      { x: 100, z: 100, w: 20, d: 30, rot: 0.3, h: 60, minH: 0 },
      { x: -500, z: 800, w: 25, d: 25, rot: 0, h: 90, minH: 0 },
    ],
    roads,
    water: { walls: [], centerlines: [], lakes: [] },
    runways: [{ ref: "17R/35L", width: 45, a: [-2838, 7729], b: [-1799, 9366], ya: 750, yb: 750 }],
    streets: STREETS,
  };
}

let release: (() => void) | null = null;
let gate = false;
vi.mock("./SaoPauloTerrainLoader", () => ({
  loadSaoPaulo: () =>
    gate ? new Promise<SaoPauloData>((res) => (release = () => res(fakeData()))) : Promise.resolve(fakeData()),
}));

// Céu e nuvens baixam HDR e GLB: no teste, dublês com a mesma interface usada pelo mundo.
vi.mock("./SkySystem", async () => {
  const { Color } = await import("three");
  return {
    SkySystem: class {
      fogTint = new Color(0x9fb9d6);
      update() {}
      dispose() {}
    },
  };
});
vi.mock("./CloudField", async () => {
  const { Group } = await import("three");
  return {
    CloudField: class {
      group = new Group();
      seed() {}
      update() {}
      dispose() {}
    },
  };
});

const { SaoPauloWorld } = await import("./SaoPauloWorld");

/** Geometrias, materiais e texturas (inclusive em uniforms) de tudo na cena. */
function resources(scene: Scene) {
  const geos = new Set<BufferGeometry>();
  const mats = new Set<Material>();
  const texs = new Set<Texture>();
  scene.traverse((o: Object3D) => {
    const m = o as Mesh;
    if (m.geometry) geos.add(m.geometry);
    for (const mat of ([] as Material[]).concat(m.material ?? [])) {
      mats.add(mat);
      const u = (mat.userData?.uniforms ?? {}) as Record<string, { value: unknown }>;
      for (const k of Object.keys(u)) if (u[k]!.value instanceof Texture) texs.add(u[k]!.value as Texture);
    }
  });
  return { geos, mats, texs };
}

describe("São Paulo: mundo", () => {
  it("monta as peças da Parte A e B dentro do orçamento de chamadas", async () => {
    const scene = new Scene();
    const before = scene.children.length;
    const w = new SaoPauloWorld(scene, "medium");
    const withSky = scene.children.length;
    await w.warm(0, -5000);
    const names = scene.children.map((o) => o.name);
    for (const n of [
      "SaoPauloTerrain",
      "SaoPauloApron",
      "SaoPauloRivers",
      "SaoPauloPiers",
      "SaoPauloPoles",
      "SaoPauloRunways",
      "SaoPauloEstaiadaMast",
      "SaoPauloEstaiadaStays",
      "SaoPauloBuildings",
    ]) {
      expect(names).toContain(n);
    }
    expect(names.some((n) => n.startsWith("SaoPauloRoads-"))).toBe(true);
    // Objetos do mapa (fora céu e nuvens): no pior caso, 25 setores de via + 11 peças.
    const mapObjects = scene.children.length - withSky;
    const roadSectors = names.filter((n) => n.startsWith("SaoPauloRoads-")).length;
    expect(mapObjects - roadSectors).toBeLessThanOrEqual(11);
    expect(before).toBe(0);
    // A Estaiada e os prédios colidem.
    const aabbs = w.buildings.getCollisionAabbs();
    expect(aabbs.some((a) => a.id.startsWith("sp-estaiada-"))).toBe(true);
    expect(aabbs.length).toBeGreaterThan(2);
    w.dispose();
  });

  it("troca de mapa: dispose devolve a cena vazia e descarta tudo", async () => {
    const scene = new Scene();
    const w = new SaoPauloWorld(scene, "medium");
    await w.warm(0, -5000);
    const { geos, mats, texs } = resources(scene);
    expect(texs.size).toBeGreaterThan(1); // janelas e ruas
    const disposed = new Set<unknown>();
    for (const r of [...geos, ...mats, ...texs]) r.addEventListener("dispose", () => disposed.add(r));
    w.dispose();
    expect(scene.children).toHaveLength(0);
    for (const r of [...geos, ...mats, ...texs]) expect(disposed.has(r)).toBe(true);
  });

  it("qualidade low não tem postes", async () => {
    const scene = new Scene();
    const w = new SaoPauloWorld(scene, "low");
    await w.warm(0, -5000);
    expect(scene.children.map((o) => o.name)).not.toContain("SaoPauloPoles");
    w.dispose();
  });

  it("descartado durante o download, não acrescenta nada depois", async () => {
    gate = true;
    const scene = new Scene();
    const w = new SaoPauloWorld(scene, "medium");
    const p = w.warm(0, -5000);
    w.dispose();
    release!();
    await p;
    gate = false;
    expect(scene.children).toHaveLength(0);
  });
});
