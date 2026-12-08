import { describe, expect, it } from "vitest";
import { SP_PLACES, SP_POLE, type SpRoads } from "./saoPaulo";
import { SP_ESTAIADA_HEIGHT, SP_ESTAIADA_STAYS, buildSpEstaiada, spBeamMatrix } from "./saoPauloEstaiada";
import { buildSpPoleMatrices } from "./saoPauloGeometry";
import { buildSpRoadGeometry, type RoadSurface } from "./saoPauloRoads";
import {
  buildSpRunwayArrays,
  spBearing,
  spEncodeDesignator,
  spFitLine,
  spRunwayDesignators,
  type SpRunway,
} from "./saoPauloRunways";

const flat = (y: number): RoadSurface => ({ surface: () => y, profile: () => y });

/** Normal da face de cada triângulo pelo produto vetorial dos índices. */
function faceNormals(pos: Float32Array, idx: Uint32Array): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  for (let t = 0; t < idx.length; t += 3) {
    const p = (i: number) => [pos[idx[i]! * 3]!, pos[idx[i]! * 3 + 1]!, pos[idx[i]! * 3 + 2]!];
    const [a, b, c] = [p(t), p(t + 1), p(t + 2)];
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    out.push([e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!, idx[t]!]);
  }
  return out;
}

describe("São Paulo: pistas (B4)", () => {
  it("rumo verdadeiro com +Z para o sul", () => {
    expect(spBearing([0, 0], [0, -100])).toBeCloseTo(0);
    expect(spBearing([0, 0], [100, 0])).toBeCloseTo(90);
    expect(spBearing([0, 0], [0, 100])).toBeCloseTo(180);
    expect(spBearing([0, 0], [-100, 0])).toBeCloseTo(270);
  });

  it("designadores: código e escolha da cabeceira pelo rumo", () => {
    expect(spEncodeDesignator("17R")).toBe(17 * 4 + 3);
    expect(spEncodeDesignator("09")).toBe(9 * 4);
    expect(spEncodeDesignator("40")).toBe(0);
    // Congonhas: eixo NNO–SSE. Quem pousa de norte para sul lê 17 (rumo magnético ~170°).
    const north: [number, number] = [-2838, 7729];
    const south: [number, number] = [-1799, 9366];
    const [dn, ds] = spRunwayDesignators("17R/35L", north, south);
    expect(dn).toBe(17 * 4 + 3);
    expect(ds).toBe(35 * 4 + 1);
    // A ordem do ref não importa.
    expect(spRunwayDesignators("35L/17R", north, south)).toEqual([dn, ds]);
    // Sem ref: número pelo rumo magnético, sem letra.
    const [a, b] = spRunwayDesignators("", north, south);
    expect(Math.floor(a / 4)).toBe(17);
    expect(Math.floor(b / 4)).toBe(35);
  });

  it("ajuste linear do perfil", () => {
    const ts = [0, 0.25, 0.5, 0.75, 1];
    expect(spFitLine(ts, ts.map((t) => 700 + 10 * t))).toEqual([expect.closeTo(700), expect.closeTo(710)]);
    const [a, b] = spFitLine(ts, [700, 702, 700, 702, 700]);
    expect((a + b) / 2).toBeCloseTo(700.8);
  });

  it("faixa com frente para fora, plana no perfil e com a largura da pista", () => {
    const r: SpRunway = { ref: "10/28", width: 45, a: [0, 0], b: [1000, -300], ya: 740, yb: 745 };
    const arr = buildSpRunwayArrays([r]);
    const nrm = arr.normals;
    for (const [nx, ny, nz, i0] of faceNormals(arr.positions, arr.indices)) {
      const dot = nx * nrm[i0 * 3]! + ny * nrm[i0 * 3 + 1]! + nz * nrm[i0 * 3 + 2]!;
      expect(dot).toBeGreaterThan(0);
    }
    const L = Math.hypot(1000, 300);
    for (let v = 0; v < arr.positions.length / 3; v++) {
      if (arr.rw[v * 3 + 2]! > 0.5) continue; // saia
      const u = arr.rw[v * 3]!;
      const s = arr.rw[v * 3 + 1]!;
      expect(Math.abs(u)).toBeCloseTo(22.5);
      expect(arr.positions[v * 3 + 1]!).toBeCloseTo(740 + (5 * s) / L + 0.05, 3);
      expect(arr.info[v * 4]!).toBeCloseTo(L);
    }
  });
});

describe("São Paulo: Ponte Estaiada (B2)", () => {
  const mark = SP_PLACES.find((p) => p.name === "Ponte Estaiada")!;
  // Ponte leste–oeste de 600 m passando pelo marco, tabuleiro 20 m acima do chão (700).
  const nodes: Array<[number, number]> = [];
  for (let x = -300; x <= 300; x += 50) nodes.push([mark.x + x, mark.z]);
  const roads: SpRoads = {
    nodes,
    ways: [
      { kind: "motorway_link", name: "", lanes: 2, width: 12, oneway: true, layer: 1, bridge: true, nodes: nodes.map((_, i) => i), lift: nodes.map(() => 720) },
    ],
  };
  const geo = buildSpRoadGeometry(roads, flat(700));
  const e = buildSpEstaiada(roads, geo.decks, () => 700)!;

  it("mastro de 138 m em X, perpendicular à via, sobre o marco", () => {
    expect(e).not.toBeNull();
    expect(e.foot.x).toBeCloseTo(mark.x);
    expect(e.foot.z).toBeCloseTo(mark.z);
    for (const l of e.legs) {
      expect(l.b[1] - 700).toBeCloseTo(SP_ESTAIADA_HEIGHT);
      // Perpendicular a uma via leste–oeste: as pernas variam só em z.
      expect(l.a[0]).toBeCloseTo(mark.x);
      expect(l.b[0]).toBeCloseTo(mark.x);
    }
    // As pernas se cruzam na metade da altura.
    const [l0, l1] = e.legs;
    expect(l0!.a[2]).toBeCloseTo(l1!.b[2]);
    expect(l0!.b[2]).toBeCloseTo(l1!.a[2]);
  });

  it("o tabuleiro passa entre as pernas, e as pernas colidem", () => {
    const deckTop = e.foot.deckY;
    expect(deckTop).toBeGreaterThan(715);
    // Nenhuma caixa de colisão das pernas toca o gabarito do tabuleiro (meia largura 6 m + folga).
    for (const a of e.aabbs) {
      const touchesDeckHeight = a.cy - a.hy < deckTop + 5 && a.cy + a.hy > deckTop - 2;
      if (!touchesDeckHeight) continue;
      expect(Math.abs(a.cz - mark.z) - a.hz).toBeGreaterThan(6);
    }
    expect(e.aabbs.some((a) => a.cy + a.hy > 700 + SP_ESTAIADA_HEIGHT - 10)).toBe(true);
  });

  it("estais do mastro às bordas do tabuleiro, nos dois sentidos", () => {
    expect(e.cables).toHaveLength(SP_ESTAIADA_STAYS * 4);
    for (const c of e.cables) {
      expect(c.ay).toBeGreaterThan(c.by + 50);
      expect(Math.abs(c.bz - mark.z)).toBeCloseTo(5.7, 1);
      expect(c.by).toBeCloseTo(e.foot.deckY + 1.1, 1);
    }
    expect(e.cables.some((c) => c.bx > mark.x + 100)).toBe(true);
    expect(e.cables.some((c) => c.bx < mark.x - 100)).toBe(true);
  });

  it("sem via com ponte perto do marco, não há mastro", () => {
    const far: SpRoads = { nodes: [[0, 0], [100, 0]], ways: [{ ...roads.ways[0]!, nodes: [0, 1], lift: [720, 720] }] };
    expect(buildSpEstaiada(far, [], () => 700)).toBeNull();
  });

  it("matriz da viga leva a base em a e o topo em b", () => {
    const m = spBeamMatrix([10, 0, 5], [40, 100, -20], 6);
    const apply = (x: number, y: number, z: number) => [
      m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
      m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
      m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
    ];
    expect(apply(0, 0, 0)).toEqual([10, 0, 5]);
    apply(0, 1, 0).forEach((v, i) => expect(v).toBeCloseTo([40, 100, -20][i]!));
    // Seção 6 × 6, ortogonal ao eixo.
    expect(Math.hypot(m[0]!, m[1]!, m[2]!)).toBeCloseTo(6);
    expect(Math.hypot(m[8]!, m[9]!, m[10]!)).toBeCloseTo(6);
    expect(m[0]! * m[4]! + m[1]! * m[5]! + m[2]! * m[6]!).toBeCloseTo(0);
  });
});

describe("São Paulo: postes (B5)", () => {
  const nodes: Array<[number, number]> = [];
  for (let x = -1000; x <= 1000; x += 100) nodes.push([x, 0]);
  const way = { kind: "motorway" as const, name: "", lanes: 3, width: 14, oneway: true, layer: 0, bridge: false, nodes: nodes.map((_, i) => i), lift: nodes.map(() => null) };

  it("mão única: postes na borda direita, a cada ≥ 40 m, braço sobre a pista", () => {
    const g = buildSpRoadGeometry({ nodes, ways: [way] }, flat(700));
    expect(g.poles.length).toBeGreaterThan(30);
    const xs = g.poles.map((p) => p.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(SP_POLE.spacing - 1e-6);
    for (const p of g.poles) {
      // Andando para leste (+x), a direita é +z (sul).
      expect(p.z).toBeCloseTo(7 + SP_POLE.offset);
      expect(p.y).toBeCloseTo(700);
      // Braço (local +x) aponta para a pista: −z.
      const m = buildSpPoleMatrices([p]);
      expect(m[0]!).toBeCloseTo(0);
      expect(m[2]!).toBeCloseTo(-1);
    }
  });

  it("mão dupla: dois braços no eixo; primary não tem poste", () => {
    const two = buildSpRoadGeometry({ nodes, ways: [{ ...way, oneway: false }] }, flat(700));
    expect(two.poles.length % 2).toBe(0);
    for (const p of two.poles) expect(p.z).toBeCloseTo(0);
    const prim = buildSpRoadGeometry({ nodes, ways: [{ ...way, kind: "primary" }] }, flat(700));
    expect(prim.poles).toHaveLength(0);
  });
});
