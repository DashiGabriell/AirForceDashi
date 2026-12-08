import { describe, expect, it } from "vitest";
import { SP_HALF, type SpTerrainData } from "./saoPaulo";
import {
  buildSpAabbs,
  buildSpApron,
  buildSpBuildingMatrices,
  buildSpTerrainArrays,
  spBuildingBase,
} from "./saoPauloGeometry";
import { buildSpWaterArrays, dilateMask, monotonicRiverLevels, resamplePolyline } from "./saoPauloWater";
import { clipRingToSquare, gaussianBlur, morphOpen, pointInRings, rasterPolygon, ringArea, simplifyDP } from "./saoPauloRaster";

function flat(n: number, h = 750): SpTerrainData {
  return {
    n,
    heights: new Float32Array(n * n).fill(h),
    zones: new Uint8Array(n * n).fill(2),
    water: new Float32Array(n * n),
    flow: new Uint8Array(n * n),
  };
}

describe("São Paulo: terreno", () => {
  it("contagens e normal para cima", () => {
    const t = flat(9);
    const m = 5;
    const a = buildSpTerrainArrays(t, 2);
    expect(a.positions.length).toBe(m * m * 3);
    expect(a.indices.length).toBe((m - 1) * (m - 1) * 6);
    const p = (i: number) => [a.positions[i * 3]!, a.positions[i * 3 + 1]!, a.positions[i * 3 + 2]!];
    const [A, B, C] = [p(a.indices[0]!), p(a.indices[1]!), p(a.indices[2]!)];
    const u = [B[0]! - A[0]!, B[1]! - A[1]!, B[2]! - A[2]!];
    const v = [C[0]! - A[0]!, C[1]! - A[1]!, C[2]! - A[2]!];
    expect(u[2]! * v[0]! - u[0]! * v[2]!).toBeGreaterThan(0);
  });
  it("avental fica todo fora do quadrado, menos a borda de dentro", () => {
    const ap = buildSpApron(flat(9), 2);
    for (let i = 0; i < ap.positions.length / 3; i++) {
      const x = ap.positions[i * 3]!;
      const z = ap.positions[i * 3 + 2]!;
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThanOrEqual(SP_HALF - 1e-3);
    }
  });
});

describe("São Paulo: prédios", () => {
  it("base sobre rampa fica abaixo dos 4 cantos", () => {
    const surf = (x: number, z: number) => 700 + x * 0.2 + z * 0.1;
    const b = { x: 100, z: 50, w: 40, d: 20, rot: 0.3, h: 60, minH: 0 };
    const base = spBuildingBase(b, surf);
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    for (const [lx, lz] of [[-20, -10], [20, -10], [-20, 10], [20, 10]] as const) {
      expect(base).toBeLessThanOrEqual(surf(b.x + c * lx + s * lz, b.z - s * lx + c * lz));
    }
    const m = buildSpBuildingMatrices([b], surf);
    expect(m[13]).toBeCloseTo(base, 4);
  });
  it("AABB de 40×20 a 45°", () => {
    const [a] = buildSpAabbs([{ x: 0, z: 0, w: 40, d: 20, rot: Math.PI / 4, h: 50, minH: 0 }], () => 0);
    expect(a!.hx).toBeCloseTo(21.21 * 0.92, 1);
    expect(a!.hz).toBeCloseTo(21.21 * 0.92, 1);
  });
});

describe("São Paulo: água e raster", () => {
  it("nível do rio nunca sobe", () => {
    const lv = monotonicRiverLevels([730, 728, 735, 740, 726, 727], 3);
    for (let i = 1; i < lv.length; i++) expect(lv[i]!).toBeLessThanOrEqual(lv[i - 1]!);
    expect(lv[0]).toBe(727);
  });
  it("reamostragem mantém as pontas", () => {
    const r = resamplePolyline([[0, 0], [100, 0], [100, 55]], 50);
    expect(r[0]).toEqual([0, 0]);
    expect(r[r.length - 1]).toEqual([100, 55]);
    expect(r.length).toBe(5);
  });
  it("malha da água: rio e lago separados, normal para cima", () => {
    const t = flat(9);
    for (const k of [0, 1, 9, 10]) t.water[k] = 700;
    for (const k of [70, 71, 79, 80]) {
      t.water[k] = 690;
      t.flow[k] = 5;
    }
    const w = buildSpWaterArrays(t);
    expect(w.lake.indices.length).toBe(6);
    expect(w.river.indices.length).toBe(6);
    expect(w.river.flow.some((f) => f !== 0)).toBe(true);
    expect(w.lake.positions[1]).toBe(700);
  });
  it("dilatação, polígono com furo, recorte, Douglas–Peucker", () => {
    const m = new Uint8Array(25);
    m[12] = 1;
    expect(dilateMask(m, 5, 1).reduce((a, b) => a + b, 0)).toBe(9);
    const outer = [[0, 0], [100, 0], [100, 100], [0, 100]] as const;
    const hole = [[40, 40], [60, 40], [60, 60], [40, 60]] as const;
    expect(pointInRings(10, 10, [outer, hole])).toBe(true);
    expect(pointInRings(50, 50, [outer, hole])).toBe(false);
    let count = 0;
    rasterPolygon({ n: 2049 }, [outer], () => count++);
    expect(count).toBeGreaterThan(20);
    const clipped = clipRingToSquare([[-30, -30], [30, -30], [30, 30], [-30, 30]], 20);
    expect(Math.abs(ringArea(clipped))).toBeCloseTo(1600, 3);
    expect(simplifyDP([[0, 0], [5, 0.1], [10, 0], [20, 0]], 2, (i) => i === 2)).toEqual([0, 2, 3]);
  });
  it("abertura tira o pico estreito e mantém o platô; blur conserva o plano", () => {
    const n = 21;
    const h = new Float32Array(n * n).fill(700);
    h[16 * n + 16] = 760; // torre de 1 nó
    for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) h[j * n + i] = 800; // morro largo
    const o = morphOpen(h, n, 2);
    expect(o[16 * n + 16]).toBe(700);
    expect(o[3 * n + 3]).toBe(800);
    const g = gaussianBlur(new Float32Array(n * n).fill(5), n, 1);
    expect(g[50]).toBeCloseTo(5, 5);
  });
});
