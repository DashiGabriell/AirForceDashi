// Pistas de Congonhas, Guarulhos e Campo de Marte (B4): faixa plana com as
// marcas no shader. Só visual, sem pouso. Funções puras, sem Three.

/** Uma pista: cabeceiras `a` e `b` (eixo), largura e altura do asfalto em cada ponta. */
export interface SpRunway {
  /** "17R/35L"; vazio quando o OSM não tem `ref`. */
  ref: string;
  width: number;
  a: [number, number];
  b: [number, number];
  ya: number;
  yb: number;
}

export const SP_RUNWAY_DEFAULT_WIDTH = 45;
/** Pistas sem `ref` mais curtas que isto ficam de fora (heliponto, pista de teste). */
export const SP_RUNWAY_MIN_LENGTH = 800;
/** Declinação magnética em São Paulo (graus, oeste negativo), para numerar pistas sem `ref`. */
export const SP_MAG_DECLINATION = -21.5;
/** O asfalto fica isto acima do perfil; o chão, isto abaixo. */
export const SP_RUNWAY_ABOVE = 0.05;
export const SP_RUNWAY_GROUND_BELOW = 0.25;
/** Saia da pista até abaixo do chão (m). */
const SKIRT = 3;
/** Comprimento máximo de um trecho da malha ao longo da pista (m). */
const SEGMENT = 150;

const LETTER: Record<string, number> = { L: 1, C: 2, R: 3 };

/** Rumo verdadeiro (graus, 0 = norte, horário) de quem anda de `a` para `b`. +Z é sul. */
export function spBearing(a: [number, number], b: [number, number]): number {
  const deg = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** "17R" → 17·4 + 3. Número 1…36, letra 0 nenhuma · 1 L · 2 C · 3 R. */
export function spEncodeDesignator(d: string): number {
  const m = /^(\d{1,2})([LCR]?)$/.exec(d.trim().toUpperCase());
  if (!m) return 0;
  const n = Number(m[1]);
  if (n < 1 || n > 36) return 0;
  return n * 4 + (LETTER[m[2] ?? ""] ?? 0);
}

/** Número da pista para quem pousa andando de `from` para `to` (pelo rumo magnético). */
function headingNumber(from: [number, number], to: [number, number]): number {
  const mag = (spBearing(from, to) - SP_MAG_DECLINATION + 360) % 360;
  const n = Math.round(mag / 10) % 36;
  return n === 0 ? 36 : n;
}

const circDist = (x: number, y: number) => {
  const d = Math.abs(x - y) % 36;
  return Math.min(d, 36 - d);
};

/**
 * Designadores pintados na cabeceira `a` (quem pousa de `a` para `b`) e na `b`.
 * Usa o `ref` do OSM e escolhe a metade cujo número bate com o rumo; sem `ref`
 * válido, numera pelo rumo magnético.
 */
export function spRunwayDesignators(ref: string, a: [number, number], b: [number, number]): [number, number] {
  const na = headingNumber(a, b);
  const parts = ref.split("/").map((p) => spEncodeDesignator(p));
  if (parts.length === 2 && parts[0]! > 0 && parts[1]! > 0) {
    const n0 = Math.floor(parts[0]! / 4);
    const n1 = Math.floor(parts[1]! / 4);
    return circDist(n0, na) <= circDist(n1, na) ? [parts[0]!, parts[1]!] : [parts[1]!, parts[0]!];
  }
  const nb = headingNumber(b, a);
  return [na * 4, nb * 4];
}

/** Ajuste linear (mínimos quadrados) de y ao longo de t ∈ [0, 1]: altura nas duas pontas. */
export function spFitLine(ts: readonly number[], ys: readonly number[]): [number, number] {
  const n = ts.length;
  if (n === 0) return [0, 0];
  let st = 0;
  let sy = 0;
  let stt = 0;
  let sty = 0;
  for (let i = 0; i < n; i++) {
    st += ts[i]!;
    sy += ys[i]!;
    stt += ts[i]! * ts[i]!;
    sty += ts[i]! * ys[i]!;
  }
  const den = n * stt - st * st;
  const slope = Math.abs(den) < 1e-12 ? 0 : (n * sty - st * sy) / den;
  const c = (sy - slope * st) / n;
  return [c, c + slope];
}

export interface SpRunwayArrays {
  positions: Float32Array;
  normals: Float32Array;
  /** (u, v, saia): u em metros à direita de quem pousa em `a`, v em metros desde `a`. */
  rw: Float32Array;
  /** (comprimento, meia largura, designador em a, designador em b). */
  info: Float32Array;
  indices: Uint32Array;
}

/** Faixa plana de cada pista, com saia nas quatro bordas. Frente sempre para fora. */
export function buildSpRunwayArrays(runways: readonly SpRunway[]): SpRunwayArrays {
  const pos: number[] = [];
  const nrm: number[] = [];
  const rw: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];
  const vert = (x: number, y: number, z: number, n: [number, number, number], u: number, v: number, skirt: number, inf: number[]) => {
    pos.push(x, y, z);
    nrm.push(...n);
    rw.push(u, v, skirt);
    info.push(...inf);
    return pos.length / 3 - 1;
  };
  // Triângulo com a frente para o lado de `n` (confere pelo produto vetorial).
  const tri = (i0: number, i1: number, i2: number, n: [number, number, number]) => {
    const p = (i: number) => [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
    const [a, b, c] = [p(i0), p(i1), p(i2)];
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const cx = e1[1]! * e2[2]! - e1[2]! * e2[1]!;
    const cy = e1[2]! * e2[0]! - e1[0]! * e2[2]!;
    const cz = e1[0]! * e2[1]! - e1[1]! * e2[0]!;
    if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) idx.push(i0, i1, i2);
    else idx.push(i0, i2, i1);
  };
  const quad = (p0: number, p1: number, c0: number, c1: number, n: [number, number, number]) => {
    tri(p0, p1, c0, n);
    tri(c0, p1, c1, n);
  };

  for (const r of runways) {
    const [ax, az] = r.a;
    const [bx, bz] = r.b;
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1) continue;
    const tx = (bx - ax) / L;
    const tz = (bz - az) / L;
    // Direita de quem anda em (tx, tz), com +Z para o sul: (−tz, tx).
    const rx = -tz;
    const rz = tx;
    const hw = r.width / 2;
    const [da, db] = spRunwayDesignators(r.ref, r.a, r.b);
    const inf = [L, hw, da, db];
    const k = Math.max(1, Math.ceil(L / SEGMENT));
    const up: [number, number, number] = [0, 1, 0];
    const right: [number, number, number] = [rx, 0, rz];
    const left: [number, number, number] = [-rx, 0, -rz];
    let prev: number[] | null = null;
    for (let q = 0; q <= k; q++) {
      const t = q / k;
      const cx = ax + (bx - ax) * t;
      const cz = az + (bz - az) * t;
      const y = r.ya + (r.yb - r.ya) * t + SP_RUNWAY_ABOVE;
      const v = L * t;
      const cur = [
        vert(cx - rx * hw, y, cz - rz * hw, up, -hw, v, 0, inf),
        vert(cx + rx * hw, y, cz + rz * hw, up, hw, v, 0, inf),
        vert(cx - rx * hw, y, cz - rz * hw, left, -hw, v, 1, inf),
        vert(cx - rx * hw, y - SKIRT, cz - rz * hw, left, -hw, v, 1, inf),
        vert(cx + rx * hw, y, cz + rz * hw, right, hw, v, 1, inf),
        vert(cx + rx * hw, y - SKIRT, cz + rz * hw, right, hw, v, 1, inf),
      ];
      if (prev) {
        quad(prev[0]!, prev[1]!, cur[0]!, cur[1]!, up);
        quad(prev[2]!, prev[3]!, cur[2]!, cur[3]!, left);
        quad(prev[4]!, prev[5]!, cur[4]!, cur[5]!, right);
      }
      prev = cur;
    }
    // Saias das cabeceiras.
    for (const [t, sign] of [[0, -1], [1, 1]] as const) {
      const cx = ax + (bx - ax) * t;
      const cz = az + (bz - az) * t;
      const y = r.ya + (r.yb - r.ya) * t + SP_RUNWAY_ABOVE;
      const n: [number, number, number] = [tx * sign, 0, tz * sign];
      const v = L * t;
      const l0 = vert(cx - rx * hw, y, cz - rz * hw, n, -hw, v, 1, inf);
      const l1 = vert(cx - rx * hw, y - SKIRT, cz - rz * hw, n, -hw, v, 1, inf);
      const r0 = vert(cx + rx * hw, y, cz + rz * hw, n, hw, v, 1, inf);
      const r1 = vert(cx + rx * hw, y - SKIRT, cz + rz * hw, n, hw, v, 1, inf);
      quad(l0, l1, r0, r1, n);
    }
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nrm),
    rw: new Float32Array(rw),
    info: new Float32Array(info),
    indices: new Uint32Array(idx),
  };
}
