import { describe, expect, it } from "vitest";
import { rasterLine, rasterPolygon } from "./saoPauloRaster";
import {
  SP_SHORE_BLEND,
  SP_SHORE_EXACT,
  SP_SHORE_SLOPE,
  dilateMask,
  spShoreDistance,
  spShoreHeight,
} from "./saoPauloWater";

const N = 129;
const HALF = 1000;
const STEP = (2 * HALF) / (N - 1);
const LEVEL = 700;

/** Pontos onde o chão (interpolado em cada aresta da grade) corta o nível da água. */
function shoreline(h: Float32Array): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const pos = (i: number, j: number): [number, number] => [-HALF + i * STEP, -HALF + j * STEP];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      for (const [di, dj] of [[1, 0], [0, 1]] as const) {
        if (i + di >= N || j + dj >= N) continue;
        const q = (j + dj) * N + i + di;
        const a = h[k]! - LEVEL;
        const b = h[q]! - LEVEL;
        if (a < 0 === b < 0) continue;
        const t = a / (a - b);
        const [ax, az] = pos(i, j);
        const [bx, bz] = pos(i + di, j + dj);
        pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      }
    }
  }
  return pts;
}

function shape(mask: Uint8Array, phi: Float32Array, h0: number): Float32Array {
  const h = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) h[k] = spShoreHeight(mask[k] ? LEVEL - 3 : h0, LEVEL, phi[k]!, 3);
  return h;
}

describe("São Paulo: margem pela distância ao contorno real", () => {
  it("lago redondo: a linha d'água segue o círculo, e não os degraus da grade", () => {
    const R = 300;
    const ring: Array<[number, number]> = [];
    for (let a = 0; a < 64; a++) ring.push([Math.cos((a / 64) * 2 * Math.PI) * R, Math.sin((a / 64) * 2 * Math.PI) * R]);
    const mask = new Uint8Array(N * N);
    rasterPolygon({ n: N, half: HALF }, [ring], (k) => (mask[k] = 1));
    const band = dilateMask(mask, N, 6);
    const phi = spShoreDistance(N, mask, band, [ring], [], 120, HALF);
    const pts = shoreline(shape(mask, phi, LEVEL + 5));
    expect(pts.length).toBeGreaterThan(40);
    // O polígono de 64 lados fica entre R·cos(π/64) e R.
    for (const [x, z] of pts) expect(Math.abs(Math.hypot(x, z) - R)).toBeLessThan(2.5);
    // Só com a máscara (nó molhado ou seco) o erro chegaria a meio passo da grade.
    expect(STEP / 2).toBeGreaterThan(7);
  });

  it("rio fino (cápsula): a margem fica à meia largura do eixo", () => {
    const cap = { a: [-800, -300] as const, b: [800, 260] as const, r: 14 };
    const mask = new Uint8Array(N * N);
    rasterLine({ n: N, half: HALF }, [cap.a, cap.b], cap.r, (k) => (mask[k] = 1));
    const band = dilateMask(mask, N, 6);
    const phi = spShoreDistance(N, mask, band, [], [cap], 120, HALF);
    const pts = shoreline(shape(mask, phi, LEVEL + 5)).filter(([x]) => Math.abs(x) < 700);
    expect(pts.length).toBeGreaterThan(20);
    const [ax, az] = cap.a;
    const dx = cap.b[0] - ax;
    const dz = cap.b[1] - az;
    const L = Math.hypot(dx, dz);
    for (const [x, z] of pts) {
      const d = Math.abs(((x - ax) * dz - (z - az) * dx) / L);
      expect(Math.abs(d - cap.r)).toBeLessThan(2.5);
    }
  });

  it("nós fora da faixa ficam NaN e a altura não muda", () => {
    const mask = new Uint8Array(N * N);
    const band = new Uint8Array(N * N);
    const phi = spShoreDistance(N, mask, band, [], [], 100, HALF);
    expect(Number.isNaN(phi[0]!)).toBe(true);
    expect(spShoreHeight(812, LEVEL, NaN, 3)).toBe(812);
  });

  it("altura contínua: rampa exata, mistura e leito", () => {
    const h = LEVEL + 20;
    expect(spShoreHeight(h, LEVEL, -10, 3)).toBeCloseTo(LEVEL + SP_SHORE_SLOPE * 10, 6);
    expect(spShoreHeight(h, LEVEL, 10, 3)).toBeCloseTo(LEVEL - SP_SHORE_SLOPE * 10, 6);
    const e = 1e-3;
    expect(spShoreHeight(h, LEVEL, -SP_SHORE_EXACT - e, 3)).toBeCloseTo(spShoreHeight(h, LEVEL, -SP_SHORE_EXACT + e, 3), 2);
    expect(spShoreHeight(h, LEVEL, -SP_SHORE_BLEND + e, 3)).toBeCloseTo(h, 2);
    expect(spShoreHeight(h, LEVEL, -SP_SHORE_BLEND - 5, 3)).toBe(h);
    // Leito fundo: passa da rampa e mantém o mais fundo.
    expect(spShoreHeight(LEVEL - 9, LEVEL, 200, 3)).toBe(LEVEL - 9);
    // Fora da água o chão nunca fica abaixo do nível.
    for (let d = 0.25; d < 120; d += 3) expect(spShoreHeight(LEVEL + 1, LEVEL, -d, 3)).toBeGreaterThan(LEVEL);
  });
});
