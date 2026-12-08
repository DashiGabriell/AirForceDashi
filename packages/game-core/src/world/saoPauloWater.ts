/**
 * Água de São Paulo (§6.6). A superfície é uma malha na grade fina (19,5 m)
 * sobre os nós com nível de água; a borda fica sob a margem, que o gerador
 * ergue acima do nível. Funções puras.
 */
import { SP_HALF, decodeSpFlow, type SpTerrainData } from "./saoPaulo";

/**
 * Nível ao longo do rio, no sentido da correnteza: margem − queda, e nunca
 * sobe (min acumulado). `bank[s]` é a margem em cada amostra.
 */
export function monotonicRiverLevels(bank: ArrayLike<number>, drop: number): Float32Array {
  const out = new Float32Array(bank.length);
  let prev = Infinity;
  for (let s = 0; s < bank.length; s++) {
    const v = Math.min(bank[s]! - drop, prev);
    out[s] = v;
    prev = v;
  }
  return out;
}

/** Reamostra uma polilinha a cada `step` m (mantém o primeiro e o último ponto). */
export function resamplePolyline(pts: ReadonlyArray<readonly [number, number]>, step: number): Array<[number, number]> {
  if (pts.length < 2) return pts.map((p) => [p[0], p[1]]);
  const out: Array<[number, number]> = [[pts[0]![0], pts[0]![1]]];
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const L = Math.hypot(bx - ax, bz - az);
    let d = step - carry;
    while (d < L) {
      out.push([ax + ((bx - ax) * d) / L, az + ((bz - az) * d) / L]);
      d += step;
    }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1]!;
  const tail = out[out.length - 1]!;
  if (Math.hypot(tail[0] - last[0], tail[1] - last[1]) > 1e-6) out.push([last[0], last[1]]);
  return out;
}

export interface SpWaterMesh {
  positions: Float32Array;
  /** Direção da correnteza por vértice [dx, dz]; (0, 0) no lago. */
  flow: Float32Array;
  indices: Uint32Array;
}

/**
 * Malha da água a partir da grade: um quad por célula cujos 4 cantos têm
 * nível > 0. Células com algum canto de rio (flow ≠ 0) vão para `river`;
 * as outras, para `lake`.
 */
export function buildSpWaterArrays(t: Pick<SpTerrainData, "n" | "water" | "flow">): {
  river: SpWaterMesh;
  lake: SpWaterMesh;
} {
  const n = t.n;
  const step = (2 * SP_HALF) / (n - 1);
  const build = (wantRiver: boolean): SpWaterMesh => {
    const vmap = new Int32Array(n * n).fill(-1);
    const pos: number[] = [];
    const flw: number[] = [];
    const idx: number[] = [];
    const vert = (i: number, j: number) => {
      const k = j * n + i;
      let v = vmap[k]!;
      if (v < 0) {
        v = pos.length / 3;
        vmap[k] = v;
        pos.push(-SP_HALF + i * step, t.water[k]!, -SP_HALF + j * step);
        const [dx, dz] = decodeSpFlow(t.flow[k]!);
        flw.push(dx, dz);
      }
      return v;
    };
    for (let j = 0; j + 1 < n; j++) {
      for (let i = 0; i + 1 < n; i++) {
        const k = j * n + i;
        const a = t.water[k]!;
        const b = t.water[k + 1]!;
        const c = t.water[k + n]!;
        const d = t.water[k + n + 1]!;
        if (!(a > 0 && b > 0 && c > 0 && d > 0)) continue;
        const river = t.flow[k]! > 0 || t.flow[k + 1]! > 0 || t.flow[k + n]! > 0 || t.flow[k + n + 1]! > 0;
        if (river !== wantRiver) continue;
        const va = vert(i, j);
        const vb = vert(i + 1, j);
        const vc = vert(i, j + 1);
        const vd = vert(i + 1, j + 1);
        // Mesma ordem do terreno (a, c, b / b, c, d): normal para +Y.
        idx.push(va, vc, vb, vb, vc, vd);
      }
    }
    return { positions: Float32Array.from(pos), flow: Float32Array.from(flw), indices: Uint32Array.from(idx) };
  };
  return { river: build(true), lake: build(false) };
}

/**
 * Dilata um conjunto de nós (máscara) por `r` nós (vizinhança quadrada).
 * Devolve a nova máscara; `src` não muda.
 */
export function dilateMask(src: Uint8Array, n: number, r: number): Uint8Array {
  if (r <= 0) return src.slice();
  const tmp = new Uint8Array(src.length);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!src[j * n + i]) continue;
      for (let o = Math.max(0, i - r); o <= Math.min(n - 1, i + r); o++) tmp[j * n + o] = 1;
    }
  }
  const out = new Uint8Array(src.length);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (!tmp[j * n + i]) continue;
      for (let o = Math.max(0, j - r); o <= Math.min(n - 1, j + r); o++) out[o * n + i] = 1;
    }
  }
  return out;
}

/** Cápsula (trecho de rio sem polígono): segmento a→b com raio r. */
export interface SpShoreCapsule {
  a: readonly [number, number];
  b: readonly [number, number];
  r: number;
}

/** Inclinação da margem em torno da linha d'água (m de altura por m na horizontal). Íngreme o bastante para
 * as marginais ficarem metros acima da lâmina: rente a ela, a água vazava pela pista de longe. */
export const SP_SHORE_SLOPE = 0.2;
/** Até esta distância da linha d'água a margem segue a rampa exata; depois mistura com o terreno. */
export const SP_SHORE_EXACT = 25;
/** Daqui em diante a margem volta ao terreno de antes. */
export const SP_SHORE_BLEND = 60;

/**
 * Distância com sinal (m) de cada nó de `band` até o contorno real da água
 * (anéis dos polígonos e bordas das cápsulas): positiva dentro (`mask` = 1),
 * negativa fora. Nós fora de `band` ficam NaN; sem contorno a menos de
 * `maxD`, o módulo é `maxD`. O sinal vem da máscara (a mesma rasterização
 * dos polígonos), então o contorno fica entre um nó molhado e um seco.
 */
export function spShoreDistance(
  n: number,
  mask: Uint8Array,
  band: Uint8Array,
  rings: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  capsules: ReadonlyArray<SpShoreCapsule>,
  maxD: number,
  half: number = SP_HALF,
): Float32Array {
  const step = (2 * half) / (n - 1);
  const cell = Math.max(maxD, 1);
  // Grade de baldes: segmentos de anel (r = −1) e cápsulas (r ≥ 0).
  const segs: number[] = [];
  const buckets = new Map<number, number[]>();
  const keyOf = (ci: number, cj: number) => ci * 100_003 + cj;
  const addSeg = (ax: number, az: number, bx: number, bz: number, r: number) => {
    const id = segs.length / 5;
    segs.push(ax, az, bx, bz, r);
    const pad = r > 0 ? r : 0;
    const i0 = Math.floor((Math.min(ax, bx) - pad) / cell);
    const i1 = Math.floor((Math.max(ax, bx) + pad) / cell);
    const j0 = Math.floor((Math.min(az, bz) - pad) / cell);
    const j1 = Math.floor((Math.max(az, bz) + pad) / cell);
    for (let cj = j0; cj <= j1; cj++) {
      for (let ci = i0; ci <= i1; ci++) {
        const k = keyOf(ci, cj);
        let l = buckets.get(k);
        if (!l) buckets.set(k, (l = []));
        l.push(id);
      }
    }
  };
  for (const ring of rings) {
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      addSeg(ring[b]![0], ring[b]![1], ring[a]![0], ring[a]![1], -1);
    }
  }
  for (const c of capsules) addSeg(c.a[0], c.a[1], c.b[0], c.b[1], c.r);

  const out = new Float32Array(n * n).fill(NaN);
  const seen = new Int32Array(segs.length / 5).fill(-1);
  for (let k = 0; k < n * n; k++) {
    if (!band[k]) continue;
    const i = k % n;
    const j = (k - i) / n;
    const x = -half + i * step;
    const z = -half + j * step;
    const ci = Math.floor(x / cell);
    const cj = Math.floor(z / cell);
    let best = maxD;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const l = buckets.get(keyOf(ci + di, cj + dj));
        if (!l) continue;
        for (const id of l) {
          if (seen[id] === k) continue;
          seen[id] = k;
          const o = id * 5;
          const ax = segs[o]!;
          const az = segs[o + 1]!;
          const dx = segs[o + 2]! - ax;
          const dz = segs[o + 3]! - az;
          const L2 = dx * dx + dz * dz;
          let t = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d0 = Math.hypot(ax + dx * t - x, az + dz * t - z);
          const r = segs[o + 4]!;
          const d = r >= 0 ? Math.abs(d0 - r) : d0;
          if (d < best) best = d;
        }
      }
    }
    // Nunca zero: o sinal decide de que lado o nó fica.
    const m = Math.max(best, 0.25);
    out[k] = mask[k] ? m : -m;
  }
  return out;
}

/**
 * Altura do chão num nó perto da água, para a linha d'água cair no contorno
 * real e não na grade: em volta do contorno, `chão = nível − SLOPE · φ`, que
 * é linear em φ e por isso corta o plano da água no ponto certo de cada
 * triângulo. Dentro, desce até `depth` e mantém o leito; fora, a rampa exata
 * vai até `SP_SHORE_EXACT` e depois mistura com `h` até `SP_SHORE_BLEND`.
 */
export function spShoreHeight(h: number, level: number, phi: number, depth: number): number {
  if (!Number.isFinite(phi)) return h;
  if (phi > 0) {
    const dz = SP_SHORE_SLOPE * phi;
    return dz < depth ? level - dz : Math.min(h, level - depth);
  }
  const d = -phi;
  const ramp = level + SP_SHORE_SLOPE * d;
  if (d <= SP_SHORE_EXACT) return ramp;
  if (d >= SP_SHORE_BLEND) return h;
  const w = (d - SP_SHORE_EXACT) / (SP_SHORE_BLEND - SP_SHORE_EXACT);
  return ramp + (h - ramp) * w;
}
