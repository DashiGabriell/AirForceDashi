/**
 * Vias, pontes e viadutos de São Paulo (§6.5 e A4). Funções puras, sem Three:
 * - gerador: largura já vem do script; aqui ficam a rampa/folga das pontes
 *   (`computeSpLifts`);
 * - jogo: geometria das vias por setor, pilares e peças de colisão
 *   (`buildSpRoadGeometry`).
 */
import {
  SP_BRIDGE_CLEAR_ROAD,
  SP_BRIDGE_CLEAR_WATER,
  SP_BRIDGE_MAX_GRADE,
  SP_DECK_PIECE,
  SP_DECK_THICKNESS,
  SP_HALF,
  SP_JUNCTION_FADE,
  SP_PARAPET,
  SP_PIER,
  SP_POLE,
  SP_ROAD_LIFT,
  SP_ROAD_SAMPLE,
  SP_ROAD_SECTOR,
  SP_ROAD_SKIRT,
  type SpRoads,
  type SpWall,
} from "./saoPaulo";
import { segDist } from "./saoPauloRaster";

// ───────────────────────── Gerador: folga e rampa ─────────────────────────

export interface LiftWay {
  nodes: number[];
  bridge: boolean;
  layer: number;
}

export interface LiftEnv {
  /** Perfil do chão (altura da via que segue o chão), metros. */
  ground(x: number, z: number): number;
  /** Nível da água no ponto, ou −Infinity. */
  water(x: number, z: number): number;
}

/** Fila de prioridade (máximo primeiro). */
class MaxHeap {
  private v: number[] = [];
  private k: number[] = [];
  get size() {
    return this.v.length;
  }
  push(key: number, val: number) {
    const v = this.v;
    const k = this.k;
    v.push(val);
    k.push(key);
    let i = v.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (v[p]! >= v[i]!) break;
      [v[p], v[i]] = [v[i]!, v[p]!];
      [k[p], k[i]] = [k[i]!, k[p]!];
      i = p;
    }
  }
  pop(): [number, number] {
    const v = this.v;
    const k = this.k;
    const top: [number, number] = [k[0]!, v[0]!];
    const lv = v.pop()!;
    const lk = k.pop()!;
    if (v.length) {
      v[0] = lv;
      k[0] = lk;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < v.length && v[l]! > v[m]!) m = l;
        if (r < v.length && v[r]! > v[m]!) m = r;
        if (m === i) break;
        [v[m], v[i]] = [v[i]!, v[m]!];
        [k[m], k[i]] = [k[i]!, k[m]!];
        i = m;
      }
    }
    return top;
  }
}

/** Interseção de AB com CD: parâmetros (t em AB, u em CD) ou null. */
function segCross(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): [number, number] | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den;
  const u = ((cx - ax) * rz - (cz - az) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [t, u];
}

/**
 * Altura mínima absoluta do asfalto por nó (§6.5, passos 3–4). Devolve, por
 * nó, o valor do lift ou null onde a via segue o chão. As exigências de folga
 * descem 6 % por metro de grafo, inclusive pelas vias vizinhas (aterro).
 */
export function computeSpLifts(
  nodes: ReadonlyArray<readonly [number, number]>,
  ways: ReadonlyArray<LiftWay>,
  env: LiftEnv,
): Array<number | null> {
  const N = nodes.length;
  const ground = new Float64Array(N);
  for (let i = 0; i < N; i++) ground[i] = env.ground(nodes[i]![0], nodes[i]![1]);
  // Adjacência.
  const adj: Array<Array<[number, number]>> = Array.from({ length: N }, () => []);
  for (const w of ways) {
    for (let s = 0; s + 1 < w.nodes.length; s++) {
      const a = w.nodes[s]!;
      const b = w.nodes[s + 1]!;
      const L = Math.hypot(nodes[b]![0] - nodes[a]![0], nodes[b]![1] - nodes[a]![1]);
      adj[a]!.push([b, L]);
      adj[b]!.push([a, L]);
    }
  }
  // Grade espacial dos segmentos (para achar o que passa por baixo).
  const CELL = 200;
  const segGrid = new Map<string, Array<[number, number]>>(); // [way, seg]
  const cellKey = (cx: number, cz: number) => `${cx},${cz}`;
  ways.forEach((w, wi) => {
    for (let s = 0; s + 1 < w.nodes.length; s++) {
      const [ax, az] = nodes[w.nodes[s]!]!;
      const [bx, bz] = nodes[w.nodes[s + 1]!]!;
      for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++) {
        for (let cz = Math.floor(Math.min(az, bz) / CELL); cz <= Math.floor(Math.max(az, bz) / CELL); cz++) {
          const key = cellKey(cx, cz);
          let list = segGrid.get(key);
          if (!list) segGrid.set(key, (list = []));
          list.push([wi, s]);
        }
      }
    }
  });

  const val = new Float64Array(N).fill(-Infinity);
  const heightOnWay = (w: LiftWay, s: number, u: number) => {
    const a = w.nodes[s]!;
    const b = w.nodes[s + 1]!;
    const ha = Math.max(ground[a]!, val[a]!);
    const hb = Math.max(ground[b]!, val[b]!);
    return ha + (hb - ha) * u + SP_ROAD_LIFT;
  };

  const layers = [...new Set(ways.filter((w) => w.bridge).map((w) => w.layer))].sort((a, b) => a - b);
  for (const layer of layers) {
    const heap = new MaxHeap();
    const source = (node: number, v: number) => {
      if (v > val[node]!) {
        val[node] = v;
        heap.push(node, v);
      }
    };
    ways.forEach((w, wi) => {
      if (!w.bridge || w.layer !== layer) return;
      for (let s = 0; s + 1 < w.nodes.length; s++) {
        const a = w.nodes[s]!;
        const b = w.nodes[s + 1]!;
        const [ax, az] = nodes[a]!;
        const [bx, bz] = nodes[b]!;
        const L = Math.hypot(bx - ax, bz - az);
        const m = Math.max(1, Math.ceil(L / 5));
        const req = (t: number, v: number) => {
          source(a, v - SP_BRIDGE_MAX_GRADE * t * L);
          source(b, v - SP_BRIDGE_MAX_GRADE * (1 - t) * L);
        };
        for (let q = 0; q <= m; q++) {
          const t = q / m;
          const x = ax + (bx - ax) * t;
          const z = az + (bz - az) * t;
          let r = env.ground(x, z) + SP_DECK_THICKNESS + 1;
          const wl = env.water(x, z);
          if (Number.isFinite(wl)) r = Math.max(r, wl + SP_BRIDGE_CLEAR_WATER);
          req(t, r);
        }
        // Vias de baixo.
        const seen = new Set<number>();
        for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++) {
          for (let cz = Math.floor(Math.min(az, bz) / CELL); cz <= Math.floor(Math.max(az, bz) / CELL); cz++) {
            for (const [owi, os] of segGrid.get(cellKey(cx, cz)) ?? []) {
              if (owi === wi) continue;
              const key = owi * 1e6 + os;
              if (seen.has(key)) continue;
              seen.add(key);
              const o = ways[owi]!;
              if (o.bridge && o.layer >= layer) continue;
              const c = o.nodes[os]!;
              const d = o.nodes[os + 1]!;
              if (c === a || c === b || d === a || d === b) continue;
              const hit = segCross(ax, az, bx, bz, nodes[c]![0], nodes[c]![1], nodes[d]![0], nodes[d]![1]);
              if (!hit) continue;
              req(hit[0], heightOnWay(o, os, hit[1]) + SP_BRIDGE_CLEAR_ROAD + SP_DECK_THICKNESS);
            }
          }
        }
      }
    });
    // Propagação pelo grafo: cai 6 % por metro até encontrar o chão.
    while (heap.size) {
      const [u, v] = heap.pop();
      if (v < val[u]!) continue;
      for (const [w, L] of adj[u]!) {
        const nv = v - SP_BRIDGE_MAX_GRADE * L;
        if (nv <= ground[w]!) continue; // a rampa já chegou ao chão
        if (nv > val[w]!) {
          val[w] = nv;
          heap.push(w, nv);
        }
      }
    }
  }
  const out: Array<number | null> = [];
  for (let i = 0; i < N; i++) {
    const v = val[i]!;
    out.push(v > ground[i]! + 0.01 ? Math.round(v * 100) / 100 : null);
  }
  return out;
}

// ───────────────────────────── Jogo: geometria ─────────────────────────────

/** Superfícies que a geometria consulta. */
export interface RoadSurface {
  /** Superfície desenhada (triângulo da malha). */
  surface(x: number, z: number): number;
  /** Perfil da via (média de 5 pontos). */
  profile(x: number, z: number): number;
}

export interface SpRoadSectorArrays {
  sector: number;
  positions: Float32Array;
  normals: Float32Array;
  /** (u, v): u em metros a partir do eixo (−meia largura … +meia largura), v em metros ao longo. */
  road: Float32Array;
  /** (faixas, mão dupla 0/1, tom 0 expressa · 1 primary · 2 concreto, meia largura). */
  lane: Float32Array;
  /** 0…1: faixas somem perto dos cruzamentos. */
  mark: Float32Array;
  indices: Uint32Array;
}

/** Caixa orientada (colisão): centro, lados ao longo de yaw, altura absoluta. */
export interface SpBox {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  y0: number;
  y1: number;
}

/** Poste de iluminação: pé (x, y, z) e yaw do braço (o braço aponta para local +x). */
export interface SpPole {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface SpRoadGeometry {
  sectors: SpRoadSectorArrays[];
  piers: SpBox[];
  /** Postes das vias expressas (B5); um poste duplo do canteiro vira dois. */
  poles: SpPole[];
  /** Peças do tabuleiro, para a colisão. */
  decks: SpBox[];
  vertexCount: number;
}

const SECTORS_PER_SIDE = Math.ceil((2 * SP_HALF) / SP_ROAD_SECTOR);

export function spSectorOf(x: number, z: number): number {
  const c = (v: number) => Math.max(0, Math.min(SECTORS_PER_SIDE - 1, Math.floor((v + SP_HALF) / SP_ROAD_SECTOR)));
  return c(z) * SECTORS_PER_SIDE + c(x);
}

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  road: number[] = [];
  lane: number[] = [];
  mark: number[] = [];
  idx: number[] = [];
  /** Meia largura da via que está sendo emitida (vai no 4º componente de lane). */
  half = 0;
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, lanes: number, two: number, tone: number, mk: number): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.road.push(u, v);
    this.lane.push(lanes, two, tone, this.half);
    this.mark.push(mk);
    return this.pos.length / 3 - 1;
  }
  /** Quad a-b (amostra anterior) e c-d (amostra atual), com a frente para o lado da normal dada. */
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, c, b, b, c, d);
  }
}

interface Sample {
  x: number;
  z: number;
  s: number;
  /** Lift interpolado (−∞ se a via segue o chão). */
  lift: number;
  /** Índice do nó da via, se a amostra é um nó; senão −1. */
  node: number;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Geometria das vias (A4): topo com faixas, saia (meio-fio/aterro), tabuleiro
 * com guarda-corpo e face de baixo nas pontes, pilares e peças de colisão.
 * Os muros dos rios entram com tom de concreto.
 */
export function buildSpRoadGeometry(roads: SpRoads, env: RoadSurface, walls: ReadonlyArray<SpWall> = []): SpRoadGeometry {
  const nodes = roads.nodes;
  // Uso dos nós: cruzamento = nó em mais de uma via (ou repetido).
  const use = new Uint16Array(nodes.length);
  for (const w of roads.ways) for (const k of w.nodes) use[k] = use[k]! + 1;
  for (const w of roads.ways) {
    // Pontas de via não contam como cruzamento só por serem pontas.
    const first = w.nodes[0]!;
    const last = w.nodes[w.nodes.length - 1]!;
    if (first === last) use[first] = use[first]! - 1;
  }
  // Lift por nó (o mesmo nó tem o mesmo lift em todas as vias).
  const nodeLift = new Float64Array(nodes.length).fill(-Infinity);
  for (const w of roads.ways) {
    w.nodes.forEach((k, i) => {
      const l = w.lift[i];
      if (l !== null && l !== undefined) nodeLift[k] = Math.max(nodeLift[k]!, l);
    });
  }
  const yRoad = (x: number, z: number, lift: number) => Math.max(env.profile(x, z), lift) + SP_ROAD_LIFT;

  // Passo 1: altura de cada nó = máximo entre as vias que passam por ele,
  // com as bordas de cada via acima da superfície. Garante cruzamento sem degrau.
  const nodeY = new Float64Array(nodes.length).fill(-Infinity);
  for (const w of roads.ways) {
    for (let i = 0; i < w.nodes.length; i++) {
      const k = w.nodes[i]!;
      const [x, z] = nodes[k]!;
      const prev = nodes[w.nodes[Math.max(0, i - 1)]!]!;
      const next = nodes[w.nodes[Math.min(w.nodes.length - 1, i + 1)]!]!;
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const hw = w.width / 2;
      let y = yRoad(x, z, nodeLift[k]!);
      if (!(y - env.surface(x, z) > SP_PIER.minHeight && Number.isFinite(nodeLift[k]!))) {
        y = Math.max(y, env.surface(x - tz * hw, z + tx * hw) + 0.1, env.surface(x + tz * hw, z - tx * hw) + 0.1);
      }
      nodeY[k] = Math.max(nodeY[k]!, y);
    }
  }

  const builders = new Map<number, Builder>();
  const getB = (sec: number) => {
    let b = builders.get(sec);
    if (!b) builders.set(sec, (b = new Builder()));
    return b;
  };
  const piers: SpBox[] = [];
  const decks: SpBox[] = [];
  const poles: SpPole[] = [];

  for (const w of roads.ways) {
    if (w.nodes.length < 2) continue;
    const hw = w.width / 2;
    const tone = w.kind === "primary" ? 1 : 0;
    const two = w.oneway ? 0 : 1;
    const lanes = Math.max(1, w.lanes);
    const fadeLen = SP_JUNCTION_FADE * w.width;

    // Amostras.
    const S: Sample[] = [];
    let arc = 0;
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const ka = w.nodes[i]!;
      const kb = w.nodes[i + 1]!;
      const [ax, az] = nodes[ka]!;
      const [bx, bz] = nodes[kb]!;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      const la = nodeLift[ka]!;
      const lb = nodeLift[kb]!;
      const liftA = Number.isFinite(la) ? la : Number.isFinite(lb) ? env.profile(ax, az) : -Infinity;
      const liftB = Number.isFinite(lb) ? lb : Number.isFinite(la) ? env.profile(bx, bz) : -Infinity;
      let m = Math.max(1, Math.ceil(L / SP_ROAD_SAMPLE.flat));
      let prevH = env.surface(ax, az);
      for (let q = 1; q <= m; q++) {
        const h = env.surface(ax + ((bx - ax) * q) / m, az + ((bz - az) * q) / m);
        if (Math.abs(h - prevH) > SP_ROAD_SAMPLE.roughDelta) {
          m = Math.max(m, Math.ceil(L / SP_ROAD_SAMPLE.rough));
          break;
        }
        prevH = h;
      }
      if (S.length === 0) S.push({ x: ax, z: az, s: arc, lift: liftA, node: ka });
      for (let q = 1; q <= m; q++) {
        const t = q / m;
        S.push({
          x: ax + (bx - ax) * t,
          z: az + (bz - az) * t,
          s: arc + L * t,
          lift: Number.isFinite(liftA) ? liftA + (liftB - liftA) * t : -Infinity,
          node: q === m ? kb : -1,
        });
      }
      arc += L;
    }
    if (S.length < 2) continue;

    // Cruzamentos ao longo da via (comprimento de arco).
    const junctionS: number[] = [];
    for (const sm of S) if (sm.node >= 0 && use[sm.node]! > 1) junctionS.push(sm.s);

    // Seção por amostra.
    const n = S.length;
    const nx = new Float64Array(n); // normal lateral (esquerda) x
    const nz = new Float64Array(n);
    const miter = new Float64Array(n);
    const Y = new Float64Array(n);
    const elev = new Uint8Array(n);
    const surfC = new Float64Array(n);
    const mk = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = S[i]!;
      const a = S[Math.max(0, i - 1)]!;
      const b = S[Math.min(n - 1, i + 1)]!;
      // Tangentes dos dois segmentos vizinhos.
      let t1x = p.x - a.x;
      let t1z = p.z - a.z;
      let t2x = b.x - p.x;
      let t2z = b.z - p.z;
      const l1 = Math.hypot(t1x, t1z);
      const l2 = Math.hypot(t2x, t2z);
      if (l1 > 1e-6) {
        t1x /= l1;
        t1z /= l1;
      }
      if (l2 > 1e-6) {
        t2x /= l2;
        t2z /= l2;
      }
      if (l1 <= 1e-6) {
        t1x = t2x;
        t1z = t2z;
      }
      if (l2 <= 1e-6) {
        t2x = t1x;
        t2z = t1z;
      }
      let tx = t1x + t2x;
      let tz = t1z + t2z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      // Com +Z para o sul, a esquerda de quem anda na direção (tx, tz) é (tz, −tx).
      nx[i] = tz;
      nz[i] = -tx;
      const cosHalf = Math.max(0.5, tx * t1x + tz * t1z);
      miter[i] = Math.min(2, 1 / cosHalf);
      surfC[i] = env.surface(p.x, p.z);
      let y: number;
      if (p.node >= 0) y = nodeY[p.node]!;
      else {
        y = yRoad(p.x, p.z, p.lift);
        const off = hw * miter[i]!;
        const lifted = Number.isFinite(p.lift) && y - surfC[i]! > SP_PIER.minHeight;
        if (!lifted) {
          y = Math.max(
            y,
            env.surface(p.x + nx[i]! * off, p.z + nz[i]! * off) + 0.1,
            env.surface(p.x - nx[i]! * off, p.z - nz[i]! * off) + 0.1,
          );
        }
      }
      Y[i] = y;
      elev[i] = Number.isFinite(p.lift) && y - surfC[i]! > SP_PIER.minHeight ? 1 : 0;
      let dj = Infinity;
      for (const js of junctionS) dj = Math.min(dj, Math.abs(p.s - js));
      mk[i] = smooth(0.5 * fadeLen, fadeLen, dj);
    }

    // Postes (B5): só motorway/trunk, longe dos cruzamentos. Mão única: na borda
    // direita, com o braço sobre a pista; mão dupla: no eixo, com dois braços.
    if (w.kind === "motorway" || w.kind === "trunk") {
      let nextS = SP_POLE.spacing / 2;
      for (let i = 0; i < n; i++) {
        const p = S[i]!;
        if (p.s < nextS) continue;
        nextS = p.s + SP_POLE.spacing;
        if (mk[i]! < 0.99) continue;
        // Braço para a esquerda de quem anda: (nx, nz). yaw tal que local +x = (cos, −sin).
        const yawL = Math.atan2(-nz[i]!, nx[i]!);
        if (two) {
          poles.push({ x: p.x, y: Y[i]!, z: p.z, yaw: yawL }, { x: p.x, y: Y[i]!, z: p.z, yaw: yawL + Math.PI });
        } else {
          const off = elev[i] ? hw * miter[i]! - 0.4 : hw * miter[i]! + SP_POLE.offset;
          const px = p.x - nx[i]! * off;
          const pz = p.z - nz[i]! * off;
          poles.push({ x: px, y: elev[i] ? Y[i]! : env.surface(px, pz), z: pz, yaw: yawL });
        }
      }
    }

    // Faixa base: topo (2) + pé da saia esquerda e direita (2) por amostra.
    let prevSec = -1;
    let prevIdx: number[] = [];
    const emitBase = (b: Builder, i: number): number[] => {
      const p = S[i]!;
      const off = hw * miter[i]!;
      const lx = p.x + nx[i]! * off;
      const lz = p.z + nz[i]! * off;
      const rx = p.x - nx[i]! * off;
      const rz = p.z - nz[i]! * off;
      const y = Y[i]!;
      const ybL = elev[i] ? y - SP_DECK_THICKNESS : Math.min(y - 0.3, env.surface(lx, lz) - SP_ROAD_SKIRT);
      const ybR = elev[i] ? y - SP_DECK_THICKNESS : Math.min(y - 0.3, env.surface(rx, rz) - SP_ROAD_SKIRT);
      const v = p.s;
      b.half = hw;
      // A saia reaproveita a borda do asfalto como topo: 4 vértices por amostra.
      return [
        b.vert(lx, y, lz, 0, 1, 0, -hw, v, lanes, two, tone, mk[i]!),
        b.vert(rx, y, rz, 0, 1, 0, hw, v, lanes, two, tone, mk[i]!),
        b.vert(lx, ybL, lz, nx[i]!, 0, nz[i]!, -hw, v, 0, 0, 2, 0),
        b.vert(rx, ybR, rz, -nx[i]!, 0, -nz[i]!, hw, v, 0, 0, 2, 0),
      ];
    };
    for (let i = 0; i < n; i++) {
      const mid = i === 0 ? S[0]! : { x: (S[i - 1]!.x + S[i]!.x) / 2, z: (S[i - 1]!.z + S[i]!.z) / 2 };
      const sec = spSectorOf(mid.x, mid.z);
      const b = getB(sec);
      if (i > 0 && sec !== prevSec) prevIdx = emitBase(b, i - 1);
      const cur = emitBase(b, i);
      if (i > 0) {
        const [pt0, pt1, pl1, pr1] = prevIdx;
        const [ct0, ct1, cl1, cr1] = cur;
        const pl0 = pt0;
        const cl0 = ct0;
        const pr0 = pt1;
        const cr0 = ct1;
        // Topo: borda esquerda e direita; normal para cima.
        b.idx.push(pt0!, pt1!, ct0!, ct0!, pt1!, ct1!);
        // Saia esquerda (normal para a esquerda) e direita.
        b.idx.push(pl0!, cl0!, pl1!, pl1!, cl0!, cl1!);
        b.idx.push(pr0!, pr1!, cr0!, cr0!, pr1!, cr1!);
      }
      prevIdx = cur;
      prevSec = sec;
    }

    // Pontes: face de baixo e guarda-corpos, só nos trechos elevados. Os
    // vértices de uma amostra são reaproveitados pelo segmento seguinte.
    let lastPart: { k: number; b: Builder; idx: number[] } | null = null;
    for (let i = 1; i < n; i++) {
      if (!elev[i - 1] && !elev[i]) continue;
      const mid = { x: (S[i - 1]!.x + S[i]!.x) / 2, z: (S[i - 1]!.z + S[i]!.z) / 2 };
      const b = getB(spSectorOf(mid.x, mid.z));
      const part = (k: number) => {
        const p = S[k]!;
        const off = hw * miter[k]!;
        const ex = nx[k]!;
        const ez = nz[k]!;
        const y = Y[k]!;
        const h = elev[k] ? SP_PARAPET.h : 0;
        const pw = SP_PARAPET.w;
        const lx = p.x + ex * off;
        const lz = p.z + ez * off;
        const rx = p.x - ex * off;
        const rz = p.z - ez * off;
        const yb = y - SP_DECK_THICKNESS;
        const ybL = elev[k] ? yb : Math.min(y - 0.3, env.surface(lx, lz) - SP_ROAD_SKIRT);
        const ybR = elev[k] ? yb : Math.min(y - 0.3, env.surface(rx, rz) - SP_ROAD_SKIRT);
        const v = p.s;
        return [
          // face de baixo (normal para baixo)
          b.vert(lx, ybL, lz, 0, -1, 0, 0, v, 0, 0, 2, 0),
          b.vert(rx, ybR, rz, 0, -1, 0, 0, v, 0, 0, 2, 0),
          // guarda-corpo esquerdo: externo, topo, interno
          b.vert(lx, y, lz, ex, 0, ez, 0, v, 0, 0, 2, 0),
          b.vert(lx, y + h, lz, ex, 0, ez, 0, v, 0, 0, 2, 0),
          b.vert(lx, y + h, lz, 0, 1, 0, 0, v, 0, 0, 2, 0),
          b.vert(lx - ex * pw, y + h, lz - ez * pw, 0, 1, 0, 0, v, 0, 0, 2, 0),
          b.vert(lx - ex * pw, y + h, lz - ez * pw, -ex, 0, -ez, 0, v, 0, 0, 2, 0),
          b.vert(lx - ex * pw, y, lz - ez * pw, -ex, 0, -ez, 0, v, 0, 0, 2, 0),
          // guarda-corpo direito: externo, topo, interno
          b.vert(rx, y, rz, -ex, 0, -ez, 0, v, 0, 0, 2, 0),
          b.vert(rx, y + h, rz, -ex, 0, -ez, 0, v, 0, 0, 2, 0),
          b.vert(rx, y + h, rz, 0, 1, 0, 0, v, 0, 0, 2, 0),
          b.vert(rx + ex * pw, y + h, rz + ez * pw, 0, 1, 0, 0, v, 0, 0, 2, 0),
          b.vert(rx + ex * pw, y + h, rz + ez * pw, ex, 0, ez, 0, v, 0, 0, 2, 0),
          b.vert(rx + ex * pw, y, rz + ez * pw, ex, 0, ez, 0, v, 0, 0, 2, 0),
        ];
      };
      const P = lastPart && lastPart.k === i - 1 && lastPart.b === b ? lastPart.idx : part(i - 1);
      const C = part(i);
      lastPart = { k: i, b, idx: C };
      const q = (a: number, c: number, flip: boolean) => {
        // Faixa entre o par (P[a], P[a+1]) e (C[a], C[a+1]).
        const p0 = P[a]!;
        const p1 = P[a + 1]!;
        const c0 = C[a]!;
        const c1 = C[a + 1]!;
        if (flip) b.idx.push(p0, c0, p1, p1, c0, c1);
        else b.idx.push(p0, p1, c0, c0, p1, c1);
      };
      q(0, 0, true); // face de baixo
      q(2, 2, false); // externo esq.
      q(4, 4, false); // topo esq.
      q(6, 6, false); // interno esq.
      q(8, 8, true); // externo dir.
      q(10, 10, true); // topo dir.
      q(12, 12, true); // interno dir.
    }

    // Pilares e peças de colisão nos trechos elevados.
    let i = 0;
    while (i < n) {
      if (!elev[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < n && elev[j + 1]) j++;
      const s0 = S[i]!.s;
      const s1 = S[j]!.s;
      const at = (s: number) => {
        let k = i;
        while (k < j && S[k + 1]!.s < s) k++;
        const a = S[k]!;
        const b = S[Math.min(j, k + 1)]!;
        const t = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
        const y = Y[k]! + (Y[Math.min(j, k + 1)]! - Y[k]!) * t;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const L = Math.hypot(dx, dz) || 1;
        return { x: a.x + dx * t, z: a.z + dz * t, y, tx: dx / L, tz: dz / L };
      };
      // Pilares a cada 35 m.
      const len = s1 - s0;
      const count = Math.max(1, Math.ceil(len / SP_PIER.spacing));
      for (let q = 0; q < count; q++) {
        const s = s0 + ((q + 0.5) * len) / count;
        const p = at(s);
        const bottom = p.y - SP_DECK_THICKNESS;
        const yaw = Math.atan2(-p.tz, p.tx);
        const offs = w.width > 20 ? [-w.width / 4, w.width / 4] : [0];
        for (const o of offs) {
          const px = p.x + p.tz * o;
          const pz = p.z - p.tx * o;
          const g = env.surface(px, pz);
          if (bottom - g < SP_PIER.minHeight) continue;
          piers.push({ x: px, z: pz, w: SP_PIER.w, d: SP_PIER.d, yaw, y0: g - 1, y1: bottom });
        }
      }
      // Peças de colisão de até 30 m, sem buraco entre elas.
      const pieces = Math.max(1, Math.ceil(len / SP_DECK_PIECE));
      for (let q = 0; q < pieces; q++) {
        const a = at(s0 + (q * len) / pieces);
        const c = at(s0 + ((q + 1) * len) / pieces);
        const dx = c.x - a.x;
        const dz = c.z - a.z;
        const L = Math.hypot(dx, dz);
        decks.push({
          x: (a.x + c.x) / 2,
          z: (a.z + c.z) / 2,
          w: Math.max(L, 1),
          d: w.width + 2 * SP_PARAPET.w,
          yaw: Math.atan2(-dz, dx),
          y0: Math.min(a.y, c.y) - SP_DECK_THICKNESS,
          y1: Math.max(a.y, c.y) + SP_PARAPET.h,
        });
      }
      i = j + 1;
    }
  }

  // Muros dos rios canalizados: fita vertical de duas faces.
  for (const wall of walls) {
    for (let i = 1; i < wall.points.length; i++) {
      const [ax, az] = wall.points[i - 1]!;
      const [bx, bz] = wall.points[i]!;
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      const ex = -(bz - az) / L;
      const ez = (bx - ax) / L;
      const b = getB(spSectorOf((ax + bx) / 2, (az + bz) / 2));
      for (const sgn of [1, -1]) {
        const a0 = b.vert(ax, wall.bottom[i - 1]!, az, ex * sgn, 0, ez * sgn, 0, 0, 0, 0, 2, 0);
        const a1 = b.vert(ax, wall.top[i - 1]!, az, ex * sgn, 0, ez * sgn, 0, 0, 0, 0, 2, 0);
        const b0 = b.vert(bx, wall.bottom[i]!, bz, ex * sgn, 0, ez * sgn, 0, 0, 0, 0, 2, 0);
        const b1 = b.vert(bx, wall.top[i]!, bz, ex * sgn, 0, ez * sgn, 0, 0, 0, 0, 2, 0);
        if (sgn > 0) b.idx.push(a0, b0, a1, a1, b0, b1);
        else b.idx.push(a0, a1, b0, b0, a1, b1);
      }
    }
  }

  const sectors: SpRoadSectorArrays[] = [];
  let vertexCount = 0;
  for (const [sector, b] of [...builders.entries()].sort((a, c) => a[0] - c[0])) {
    if (b.idx.length === 0) continue;
    vertexCount += b.pos.length / 3;
    sectors.push({
      sector,
      positions: Float32Array.from(b.pos),
      normals: Float32Array.from(b.nrm),
      road: Float32Array.from(b.road),
      lane: Float32Array.from(b.lane),
      mark: Float32Array.from(b.mark),
      indices: Uint32Array.from(b.idx),
    });
  }
  return { sectors, piers, poles, decks, vertexCount };
}

/** Distância horizontal de um ponto à via mais próxima (testes e gerador). */
export function distToRoads(roads: SpRoads, x: number, z: number): number {
  let best = Infinity;
  for (const w of roads.ways) {
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const [ax, az] = roads.nodes[w.nodes[i]!]!;
      const [bx, bz] = roads.nodes[w.nodes[i + 1]!]!;
      best = Math.min(best, segDist(x, z, ax, az, bx, bz).d);
    }
  }
  return best;
}
