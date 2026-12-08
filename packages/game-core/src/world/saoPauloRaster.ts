/**
 * Rasterização e filtros da grade de São Paulo, usados pelo gerador
 * (tools/sao-paulo). Funções puras: nada de arquivo, rede ou Three.
 */
import { SP_HALF } from "./saoPaulo";

export type XZ = readonly [number, number];
export type Ring = ReadonlyArray<XZ>;

/** Grade quadrada n×n cobrindo o quadrado de ±SP_HALF (ou ±half). */
export interface GridSpec {
  n: number;
  half?: number;
}

const stepOf = (g: GridSpec) => (2 * (g.half ?? SP_HALF)) / (g.n - 1);

export function nodeX(g: GridSpec, i: number): number {
  return -(g.half ?? SP_HALF) + i * stepOf(g);
}

/** Abertura morfológica (erosão → dilatação) com janela quadrada de raio r nós. */
export function morphOpen(h: Float32Array, n: number, r: number): Float32Array {
  if (r <= 0) return h.slice();
  const ero = slide(slide(h, n, r, Math.min, true), n, r, Math.min, false);
  return slide(slide(ero, n, r, Math.max, true), n, r, Math.max, false);
}

/** Mín/máx deslizante separável (linhas ou colunas), borda replicada. */
function slide(
  src: Float32Array,
  n: number,
  r: number,
  op: (a: number, b: number) => number,
  rows: boolean,
): Float32Array {
  const out = new Float32Array(src.length);
  // Algoritmo van Herk/Gil-Werman seria O(n); com r ≤ 6 o ingênuo basta.
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < n; b++) {
      let acc = rows ? src[a * n + b]! : src[b * n + a]!;
      for (let o = -r; o <= r; o++) {
        const bb = b + o < 0 ? 0 : b + o >= n ? n - 1 : b + o;
        const v = rows ? src[a * n + bb]! : src[bb * n + a]!;
        acc = op(acc, v);
      }
      if (rows) out[a * n + b] = acc;
      else out[b * n + a] = acc;
    }
  }
  return out;
}

/** Desfoque gaussiano separável; kernel de raio ceil(2σ) (σ = 1 → 5×5). */
export function gaussianBlur(h: Float32Array, n: number, sigma: number): Float32Array {
  if (sigma <= 0) return h.slice();
  const r = Math.ceil(2 * sigma);
  const k: number[] = [];
  let sum = 0;
  for (let o = -r; o <= r; o++) {
    const v = Math.exp(-(o * o) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] = k[i]! / sum;
  const pass = (src: Float32Array, rows: boolean) => {
    const out = new Float32Array(src.length);
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        let acc = 0;
        for (let o = -r; o <= r; o++) {
          const bb = b + o < 0 ? 0 : b + o >= n ? n - 1 : b + o;
          acc += k[o + r]! * (rows ? src[a * n + bb]! : src[bb * n + a]!);
        }
        if (rows) out[a * n + b] = acc;
        else out[b * n + a] = acc;
      }
    }
    return out;
  };
  return pass(pass(h, true), false);
}

/** Ponto dentro de polígono com furos (par-ímpar sobre todos os anéis). */
export function pointInRings(x: number, z: number, rings: ReadonlyArray<Ring>): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [xa, za] = ring[a]!;
      const [xb, zb] = ring[b]!;
      if (za > z !== zb > z && x < ((xb - xa) * (z - za)) / (zb - za) + xa) inside = !inside;
    }
  }
  return inside;
}

/** Chama `cb(k, i, j)` para cada nó da grade dentro do polígono (anéis: externo + furos). */
export function rasterPolygon(g: GridSpec, rings: ReadonlyArray<Ring>, cb: (k: number, i: number, j: number) => void): void {
  const step = stepOf(g);
  const half = g.half ?? SP_HALF;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of rings) {
    for (const [x, z] of r) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  const i0 = Math.max(0, Math.ceil((minX + half) / step));
  const i1 = Math.min(g.n - 1, Math.floor((maxX + half) / step));
  const j0 = Math.max(0, Math.ceil((minZ + half) / step));
  const j1 = Math.min(g.n - 1, Math.floor((maxZ + half) / step));
  for (let j = j0; j <= j1; j++) {
    const z = -half + j * step;
    for (let i = i0; i <= i1; i++) {
      const x = -half + i * step;
      if (pointInRings(x, z, rings)) cb(j * g.n + i, i, j);
    }
  }
}

/** Distância de um ponto a um segmento, com o parâmetro t ∈ [0,1]. */
export function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const L2 = dx * dx + dz * dz;
  let t = L2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + dx * t - px;
  const qz = az + dz * t - pz;
  return { d: Math.sqrt(qx * qx + qz * qz), t };
}

/**
 * Para cada nó a até `radius` m da polilinha, chama `cb(k, d, seg, t)` com a
 * menor distância (um nó é visitado uma vez por segmento; quem chama agrega).
 */
export function rasterLine(
  g: GridSpec,
  pts: ReadonlyArray<XZ>,
  radius: number,
  cb: (k: number, d: number, seg: number, t: number) => void,
): void {
  const step = stepOf(g);
  const half = g.half ?? SP_HALF;
  for (let s = 0; s + 1 < pts.length; s++) {
    const [ax, az] = pts[s]!;
    const [bx, bz] = pts[s + 1]!;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - radius + half) / step));
    const i1 = Math.min(g.n - 1, Math.floor((Math.max(ax, bx) + radius + half) / step));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - radius + half) / step));
    const j1 = Math.min(g.n - 1, Math.floor((Math.max(az, bz) + radius + half) / step));
    for (let j = j0; j <= j1; j++) {
      const z = -half + j * step;
      for (let i = i0; i <= i1; i++) {
        const x = -half + i * step;
        const { d, t } = segDist(x, z, ax, az, bx, bz);
        if (d <= radius) cb(j * g.n + i, d, s, t);
      }
    }
  }
}

/** Área com sinal (positiva = anti-horário em x→z). */
export function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return a / 2;
}

/** Recorte Sutherland–Hodgman contra o quadrado ±h. */
export function clipRingToSquare(ring: Ring, h: number): Array<[number, number]> {
  type P = [number, number];
  let pts: P[] = ring.map(([x, z]) => [x, z]);
  const edges: Array<[(p: P) => boolean, (a: P, b: P) => P]> = [
    [(p) => p[0] >= -h, (a, b) => lerpAt(a, b, (-h - a[0]) / (b[0] - a[0]))],
    [(p) => p[0] <= h, (a, b) => lerpAt(a, b, (h - a[0]) / (b[0] - a[0]))],
    [(p) => p[1] >= -h, (a, b) => lerpAt(a, b, (-h - a[1]) / (b[1] - a[1]))],
    [(p) => p[1] <= h, (a, b) => lerpAt(a, b, (h - a[1]) / (b[1] - a[1]))],
  ];
  for (const [inside, cut] of edges) {
    if (pts.length === 0) break;
    const out: P[] = [];
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i]!;
      const prev = pts[(i + pts.length - 1) % pts.length]!;
      const ci = inside(cur);
      const pi = inside(prev);
      if (ci) {
        if (!pi) out.push(cut(prev, cur));
        out.push(cur);
      } else if (pi) out.push(cut(prev, cur));
    }
    pts = out;
  }
  return pts;
}

function lerpAt(a: [number, number], b: [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Douglas–Peucker; índices em `keep` nunca saem. Devolve os índices mantidos. */
export function simplifyDP(pts: ReadonlyArray<XZ>, tol: number, keep?: (i: number) => boolean): number[] {
  const n = pts.length;
  if (n <= 2) return pts.map((_, i) => i);
  const mark = new Uint8Array(n);
  mark[0] = 1;
  mark[n - 1] = 1;
  if (keep) for (let i = 1; i < n - 1; i++) if (keep(i)) mark[i] = 1;
  // Simplifica cada trecho entre pontos obrigatórios.
  const fixed: number[] = [];
  for (let i = 0; i < n; i++) if (mark[i]) fixed.push(i);
  const stack: Array<[number, number]> = [];
  for (let f = 0; f + 1 < fixed.length; f++) stack.push([fixed[f]!, fixed[f + 1]!]);
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1;
    let bestD = tol;
    for (let i = a + 1; i < b; i++) {
      const { d } = segDist(pts[i]![0], pts[i]![1], pts[a]![0], pts[a]![1], pts[b]![0], pts[b]![1]);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      mark[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (mark[i]) out.push(i);
  return out;
}

/** Percentil p (0–100) de uma lista (cópia ordenada). */
export function percentile(vals: ArrayLike<number>, p: number): number {
  const a = Array.from(vals).sort((x, y) => x - y);
  if (a.length === 0) return NaN;
  const idx = Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))));
  return a[idx]!;
}
