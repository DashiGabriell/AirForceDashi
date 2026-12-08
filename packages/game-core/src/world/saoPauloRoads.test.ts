import { describe, expect, it } from "vitest";
import { SP_BRIDGE_MAX_GRADE, SP_DECK_THICKNESS, SP_PIER, SP_ROAD_LIFT, type SpRoads } from "./saoPaulo";
import { buildSpRoadGeometry, computeSpLifts, type RoadSurface } from "./saoPauloRoads";

const line = (x0: number, x1: number, step: number, z = 0): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (let x = x0; x <= x1 + 1e-9; x += step) out.push([x, z]);
  return out;
};

describe("São Paulo: folga e rampa", () => {
  it("ponte sobre rio tem folga e a rampa desce no máximo 6 % pelo grafo", () => {
    // Ponte x 0…100, aproximação x 100…300 (sem bridge), chão 725, rio 720 entre 40 e 60.
    const nodes = line(0, 300, 10);
    const bridge = { nodes: nodes.slice(0, 11).map((_, i) => i), bridge: true, layer: 1 };
    const approach = { nodes: nodes.slice(10).map((_, i) => i + 10), bridge: false, layer: 0 };
    const lift = computeSpLifts(nodes, [bridge, approach], {
      ground: () => 725,
      water: (x) => (x > 40 && x < 60 ? 720 : -Infinity),
    });
    expect(lift[5]!).toBeGreaterThanOrEqual(728);
    expect(lift[11]).not.toBeNull();
    for (let i = 1; i < nodes.length; i++) {
      const a = lift[i - 1] ?? 725;
      const b = lift[i] ?? 725;
      expect(Math.abs(a - b)).toBeLessThanOrEqual(SP_BRIDGE_MAX_GRADE * 10 + 1e-6);
    }
    expect(lift[30]).toBeNull();
  });

  it("viaduto (layer 1) sobre via de chão a 750 m tem a folga da via", () => {
    const nodes: Array<[number, number]> = [...line(-200, 200, 20), ...line(-200, 200, 20).map(([x]) => [0, x] as [number, number])];
    const upper = { nodes: Array.from({ length: 21 }, (_, i) => i), bridge: true, layer: 1 };
    const lower = { nodes: Array.from({ length: 21 }, (_, i) => i + 21), bridge: false, layer: 0 };
    // O nó central da via de baixo coincide em posição mas não é compartilhado.
    nodes[31] = [0.5, 0];
    const lift = computeSpLifts(nodes, [upper, lower], { ground: () => 750, water: () => -Infinity });
    expect(lift[10]!).toBeGreaterThanOrEqual(750 + 6 + 1.6);
  });
});

describe("São Paulo: geometria das vias", () => {
  const valley: RoadSurface = {
    surface: (x) => 700 + Math.abs(x) * 0.05,
    profile: (x) => 700 + Math.abs(x) * 0.05,
  };
  const ridge: RoadSurface = {
    surface: (x) => 760 - Math.abs(x) * 0.05,
    profile: (x) => 760 - Math.abs(x) * 0.05,
  };

  const mk = (ways: SpRoads["ways"], nodes: SpRoads["nodes"]): SpRoads => ({ nodes, ways });

  for (const [name, env] of [["vale", valley], ["crista", ridge]] as const) {
    it(`topo acima das bordas e largura certa (${name})`, () => {
      const nodes = line(-300, 300, 50, 0);
      const roads = mk(
        [{ kind: "primary", name: "", lanes: 4, width: 15.5, oneway: false, layer: 0, bridge: false, nodes: nodes.map((_, i) => i), lift: nodes.map(() => null) }],
        nodes,
      );
      const g = buildSpRoadGeometry(roads, env);
      let tops = 0;
      for (const s of g.sectors) {
        for (let v = 0; v < s.positions.length / 3; v++) {
          if (s.lane[v * 4 + 2] === 2) continue;
          tops++;
          const x = s.positions[v * 3]!;
          const y = s.positions[v * 3 + 1]!;
          const z = s.positions[v * 3 + 2]!;
          expect(y).toBeGreaterThanOrEqual(env.surface(x, z) + 0.1 - 1e-3);
          expect(Math.abs(Math.abs(z) - 15.5 / 2)).toBeLessThan(15.5 * 0.01);
        }
      }
      expect(tops).toBeGreaterThan(0);
    });
  }

  it("duas vias em T têm a mesma altura no nó comum", () => {
    const env: RoadSurface = { surface: (x, z) => 700 + x * 0.03 + z * 0.02, profile: (x, z) => 700 + x * 0.03 + z * 0.02 };
    const nodes: SpRoads["nodes"] = [[-200, 0], [0, 0], [200, 0], [0, 200]];
    const roads = mk(
      [
        { kind: "trunk", name: "", lanes: 3, width: 12, oneway: false, layer: 0, bridge: false, nodes: [0, 1, 2], lift: [null, null, null] },
        { kind: "primary", name: "", lanes: 2, width: 8.5, oneway: true, layer: 0, bridge: false, nodes: [1, 3], lift: [null, null] },
      ],
      nodes,
    );
    const g = buildSpRoadGeometry(roads, env);
    const ys = new Set<number>();
    for (const s of g.sectors) {
      for (let v = 0; v < s.positions.length / 3; v++) {
        if (s.lane[v * 4 + 2] === 2) continue;
        const x = s.positions[v * 3]!;
        const z = s.positions[v * 3 + 2]!;
        // vértices de topo da seção sobre o nó (0, 0)
        if (Math.abs(x) <= 6.5 && Math.abs(z) <= 6.5 && s.road[v * 2 + 1] !== undefined) {
          const vAlong = s.road[v * 2 + 1]!;
          if (Math.abs(vAlong - 200) < 1e-3 || Math.abs(vAlong) < 1e-3) ys.add(Math.round(s.positions[v * 3 + 1]! * 1000));
        }
      }
    }
    expect(ys.size).toBe(1);
  });

  it("ponte: pilares a cada ≤ 35 m, nenhum curto, colisão sem buraco", () => {
    const env: RoadSurface = { surface: () => 700, profile: () => 700 };
    const nodes = line(0, 400, 20);
    const lift = nodes.map(([x]) => (x >= 40 && x <= 360 ? 720 : x < 40 ? 700 + x * 0.5 : 700 + (400 - x) * 0.5));
    const roads = mk(
      [{ kind: "motorway", name: "", lanes: 3, width: 12, oneway: true, layer: 1, bridge: true, nodes: nodes.map((_, i) => i), lift }],
      nodes,
    );
    const g = buildSpRoadGeometry(roads, env);
    expect(g.piers.length).toBeGreaterThan(5);
    const xs = g.piers.map((p) => p.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeLessThanOrEqual(35 + 1e-6);
    for (const p of g.piers) expect(p.y1 - p.y0).toBeGreaterThanOrEqual(SP_PIER.minHeight);
    // Peças cobrem o trecho elevado de ponta a ponta.
    const decks = [...g.decks].sort((a, b) => a.x - b.x);
    for (let i = 1; i < decks.length; i++) {
      const prevEnd = decks[i - 1]!.x + decks[i - 1]!.w / 2;
      const start = decks[i]!.x - decks[i]!.w / 2;
      expect(start - prevEnd).toBeLessThan(1e-3);
      expect(decks[i]!.w).toBeLessThanOrEqual(30 + 1e-6);
    }
    expect(decks[0]!.y0).toBeLessThan(720 + SP_ROAD_LIFT - SP_DECK_THICKNESS + 1);
  });
});
