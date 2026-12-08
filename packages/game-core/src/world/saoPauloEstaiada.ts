// Ponte Estaiada (B2): mastro em X e estais sobre o tabuleiro que já vem do OSM.
// Funções puras, sem Three.
import type { BuildingAabb } from "./buildingHit";
import type { MetroCable } from "./metroBridges";
import { SP_PLACES, type SpRoads } from "./saoPaulo";
import type { SpBox } from "./saoPauloRoads";

/** Altura do mastro acima do chão (m). */
export const SP_ESTAIADA_HEIGHT = 138;
/** Seção de cada perna (m). */
export const SP_ESTAIADA_LEG = 6;
/** Estais por borda do tabuleiro, em cada sentido. */
export const SP_ESTAIADA_STAYS = 9;
/** Primeiro e último ponto de ancoragem no tabuleiro, a partir do mastro (m). */
const ANCHOR_FIRST = 24;
const ANCHOR_LAST = 150;
/** Faixa do mastro onde os estais se prendem (fração da altura). */
const MAST_ATTACH = [0.62, 0.95] as const;
/** Fatias de colisão por perna. */
const LEG_SLICES = 14;

export type SpVec3 = [number, number, number];

export interface SpEstaiada {
  /** Pé e topo do eixo de cada perna. */
  legs: Array<{ a: SpVec3; b: SpVec3 }>;
  cables: MetroCable[];
  aabbs: BuildingAabb[];
  /** Ponto do eixo da via sob o mastro e a tangente da via ali. */
  foot: { x: number; z: number; tx: number; tz: number; deckY: number; groundY: number };
}

interface Hit {
  way: number;
  seg: number;
  t: number;
  d: number;
}

/** Via com `bridge` mais próxima do ponto. */
function nearestBridge(roads: SpRoads, x: number, z: number): Hit | null {
  let best: Hit | null = null;
  roads.ways.forEach((w, wi) => {
    if (!w.bridge) return;
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const [ax, az] = roads.nodes[w.nodes[i]!]!;
      const [bx, bz] = roads.nodes[w.nodes[i + 1]!]!;
      const dx = bx - ax;
      const dz = bz - az;
      const L2 = dx * dx + dz * dz;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (!best || d < best.d) best = { way: wi, seg: i, t, d };
    }
  });
  return best;
}

/** Anda `dist` metros pela polilinha a partir de (seg, t), para frente (+1) ou para trás (−1). */
function walk(pts: Array<[number, number]>, seg: number, t: number, dist: number, dir: 1 | -1): [number, number] {
  let i = seg;
  let [x, z] = [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * t, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * t];
  let left = dist;
  while (left > 0) {
    const target = dir > 0 ? pts[i + 1] : pts[i];
    if (!target) break;
    const L = Math.hypot(target[0] - x, target[1] - z);
    if (L >= left) {
      x += ((target[0] - x) * left) / L;
      z += ((target[1] - z) * left) / L;
      return [x, z];
    }
    left -= L;
    [x, z] = target;
    if (dir > 0) {
      if (i + 2 >= pts.length) break;
      i++;
    } else {
      if (i - 1 < 0) break;
      i--;
    }
  }
  return [x, z];
}

/** Topo do tabuleiro perto de (x, z): a peça de colisão mais alta a até `r` m. */
function deckTop(decks: readonly SpBox[], x: number, z: number, r: number): number | null {
  let y: number | null = null;
  for (const d of decks) {
    if (Math.abs(d.x - x) > r + d.w || Math.abs(d.z - z) > r + d.w) continue;
    if (Math.hypot(d.x - x, d.z - z) > r) continue;
    if (y === null || d.y1 > y) y = d.y1;
  }
  return y;
}

/**
 * Mastro em X perpendicular à via com `bridge` mais próxima do marco "Ponte
 * Estaiada", e os estais do topo às duas bordas do tabuleiro, nos dois sentidos.
 * Null se não houver via com ponte a menos de 400 m do marco.
 */
export function buildSpEstaiada(
  roads: SpRoads,
  decks: readonly SpBox[],
  surface: (x: number, z: number) => number,
): SpEstaiada | null {
  const mark = SP_PLACES.find((p) => p.name === "Ponte Estaiada");
  if (!mark) return null;
  const hit = nearestBridge(roads, mark.x, mark.z);
  if (!hit || hit.d > 400) return null;
  const way = roads.ways[hit.way]!;
  const pts = way.nodes.map((k) => roads.nodes[k]!);
  const [ax, az] = pts[hit.seg]!;
  const [bx, bz] = pts[hit.seg + 1]!;
  const sl = Math.hypot(bx - ax, bz - az) || 1;
  const tx = (bx - ax) / sl;
  const tz = (bz - az) / sl;
  const fx = ax + (bx - ax) * hit.t;
  const fz = az + (bz - az) * hit.t;
  // Transversal: a esquerda de quem anda em (tx, tz) é (tz, −tx).
  const nx = tz;
  const nz = -tx;
  const g = surface(fx, fz);
  const deckY = deckTop(decks, fx, fz, 30) ?? g + 15;
  const H = SP_ESTAIADA_HEIGHT;
  const hw = way.width / 2;
  // Abertura na base: o tabuleiro passa entre as pernas com 4 m de folga de cada lado.
  const dh = Math.max(0, deckY - g);
  const open = Math.max(0.2, 1 - (2 * dh) / H);
  const a = Math.min(60, Math.max(30, (hw + 4 + SP_ESTAIADA_LEG / 2) / open));

  const legs: Array<{ a: SpVec3; b: SpVec3 }> = [
    { a: [fx - nx * a, g - 2, fz - nz * a], b: [fx + nx * a, g + H, fz + nz * a] },
    { a: [fx + nx * a, g - 2, fz + nz * a], b: [fx - nx * a, g + H, fz - nz * a] },
  ];

  // Estais: a perna que está à esquerda acima do cruzamento segura a borda esquerda.
  const cables: MetroCable[] = [];
  const n = SP_ESTAIADA_STAYS;
  for (const dir of [1, -1] as const) {
    for (let i = 0; i < n; i++) {
      const dist = ANCHOR_FIRST + ((ANCHOR_LAST - ANCHOR_FIRST) * i) / (n - 1);
      const [px, pz] = walk(pts, hit.seg, hit.t, dist, dir);
      const y = deckTop(decks, px, pz, 20) ?? deckY;
      const h = MAST_ATTACH[0] + ((MAST_ATTACH[1] - MAST_ATTACH[0]) * i) / (n - 1);
      const across = a * (2 * h - 1); // offset da perna nessa altura
      for (const side of [1, -1] as const) {
        const ex = px + nx * side * (hw - 0.3);
        const ez = pz + nz * side * (hw - 0.3);
        cables.push({
          ax: fx + nx * side * across,
          ay: g + H * h,
          az: fz + nz * side * across,
          bx: ex,
          by: y + 1.1,
          bz: ez,
        });
      }
    }
  }

  // Colisão: fatias de cada perna como AABB.
  const aabbs: BuildingAabb[] = [];
  const r = SP_ESTAIADA_LEG / 2;
  legs.forEach((leg, li) => {
    for (let s = 0; s < LEG_SLICES; s++) {
      const p = (f: number): SpVec3 => [
        leg.a[0] + (leg.b[0] - leg.a[0]) * f,
        leg.a[1] + (leg.b[1] - leg.a[1]) * f,
        leg.a[2] + (leg.b[2] - leg.a[2]) * f,
      ];
      const p0 = p(s / LEG_SLICES);
      const p1 = p((s + 1) / LEG_SLICES);
      aabbs.push({
        id: `sp-estaiada-${li}-${s}`,
        cx: (p0[0] + p1[0]) / 2,
        cy: (p0[1] + p1[1]) / 2,
        cz: (p0[2] + p1[2]) / 2,
        hx: Math.abs(p1[0] - p0[0]) / 2 + r,
        hy: Math.abs(p1[1] - p0[1]) / 2,
        hz: Math.abs(p1[2] - p0[2]) / 2 + r,
      });
    }
  });

  return { legs, cables, aabbs, foot: { x: fx, z: fz, tx, tz, deckY, groundY: g } };
}

/**
 * Matriz (coluna principal) que leva a caixa unitária com base em y = 0
 * (`BoxGeometry(1,1,1).translate(0, 0.5, 0)`) a uma viga de `a` até `b`,
 * com seção `size` × `size`.
 */
export function spBeamMatrix(a: SpVec3, b: SpVec3, size: number): Float32Array {
  const yx = b[0] - a[0];
  const yy = b[1] - a[1];
  const yz = b[2] - a[2];
  const L = Math.hypot(yx, yy, yz) || 1;
  const ux = yx / L;
  const uy = yy / L;
  const uz = yz / L;
  // X = normalize(up × Y); se a viga é vertical, X = +x.
  let xx = uz;
  let xy = 0;
  let xz = -ux;
  let xl = Math.hypot(xx, xz);
  if (xl < 1e-6) {
    xx = 1;
    xz = 0;
    xl = 1;
  }
  xx /= xl;
  xz /= xl;
  // Z = X × Y.
  const zx = xy * uz - xz * uy;
  const zy = xz * ux - xx * uz;
  const zz = xx * uy - xy * ux;
  return new Float32Array([
    xx * size, xy * size, xz * size, 0,
    yx, yy, yz, 0,
    zx * size, zy * size, zz * size, 0,
    a[0], a[1], a[2], 1,
  ]);
}
