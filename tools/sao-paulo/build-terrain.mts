// Gera os dados do jogo para São Paulo (§6.2–6.6).
// Uso: npx tsx tools/sao-paulo/build-terrain.mts
//
// Entradas: source/Copernicus_*.tif e source/osm-{roads,water,areas,buildings}.json
// Saídas (assets/maps/sao-paulo/): heightmap_2049.u16.gz, zones_2049.u8.gz,
//   waterlevel_2049.u16.gz, waterflow_2049.u8.gz, buildings.json, roads.json,
//   water.json, manifest.json.
//
// Ordem: limpar o DEM → água (calha, níveis, margem) → vias (lift, leito) → zonas → prédios.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import osmtogeojson from "osmtogeojson";
import {
  SP_BUILDING_HEIGHT_LADDER,
  SP_BUILDING_MAX,
  SP_BUILDING_MIN_SIDE,
  SP_GRID_N,
  SP_HALF,
  SP_H_MAX,
  SP_LAKE_BANK_DROP,
  SP_LAKE_BED_DEPTH,
  SP_LAKE_MIN_AREA,
  SP_MAJOR_RIVERS,
  SP_MANIFEST_VERSION,
  SP_ORIGIN,
  SP_RIVER_BANK_DROP,
  SP_RIVER_BED_DEPTH,
  SP_RIVER_WIDTH,
  SP_ROAD_KINDS,
  SP_STEP,
  SP_WALL_TOP,
  SP_ZONE,
  checkSpManifest,
  encodeSpFlow,
  encodeSpHeights,
  sampleSpSurface,
  sampleSpWater,
  spGeoToWorld,
  spRoadProfile,
  type SpBuilding,
  type SpManifest,
  type SpRoadKind,
  type SpRoadWay,
  type SpRoads,
  type SpWall,
  type SpWater,
} from "../../packages/game-core/src/world/saoPaulo.ts";
import {
  clipRingToSquare,
  percentile,
  pointInRings,
  rasterLine,
  rasterPolygon,
  ringArea,
  segDist,
  simplifyDP,
  type Ring,
} from "../../packages/game-core/src/world/saoPauloRaster.ts";
import { computeSpLifts } from "../../packages/game-core/src/world/saoPauloRoads.ts";
import {
  SP_RUNWAY_DEFAULT_WIDTH,
  SP_RUNWAY_GROUND_BELOW,
  SP_RUNWAY_MIN_LENGTH,
  spFitLine,
  type SpRunway,
} from "../../packages/game-core/src/world/saoPauloRunways.ts";
import {
  SP_SHORE_BLEND,
  dilateMask,
  monotonicRiverLevels,
  resamplePolyline,
  spShoreDistance,
  spShoreHeight,
  type SpShoreCapsule,
} from "../../packages/game-core/src/world/saoPauloWater.ts";
import { OUT, SRC, log, type OsmDump, type OsmNode, type OsmWay } from "./common.mts";
import { DEM_CLEAN, cleanGrid, loadRawGrid } from "./dem.mts";
import { firstNumber, isOneway, isTagError, parseHeight, parseMinHeight, roadWidth } from "./osm-parse.mts";

const N = SP_GRID_N;
const G = { n: N };
const T0 = performance.now();
const lap = (msg: string) => log(`${((performance.now() - T0) / 1000).toFixed(1)} s · ${msg}`);

/** Margem erguida: a superfície da água avança 4 nós (78 m) sob a margem. */
const WATER_DILATE = 4;
/** A margem sob a água dilatada fica ao menos isto acima do nível. */
const BANK_ABOVE_WATER = 1.0;
/** Largura mínima do rio desenhado pela linha central (m): ≥ 1,25 × o passo do terreno em medium. */
const RIVER_MIN_WIDTH = 50;
/** Até onde a lâmina d'água passa da linha d'água, no seco (m): um quadrado da grade e pouco (19,5·√2). */
const WATER_REACH = 30;
/** Pontos de via a mais de SP_HALF + isto saem. */
const ROAD_CLIP = 50;
/** Densificação das vias antes do lift (m). */
const ROAD_DENSIFY = 25;
/** Tolerância do Douglas–Peucker das vias (m). */
const ROAD_DP = 2;

function loadDump(name: string): OsmDump {
  const f = join(SRC, `osm-${name}.json`);
  if (!existsSync(f)) throw new Error(`falta ${f}: rode fetch-osm.mts`);
  return JSON.parse(readFileSync(f, "utf8")) as OsmDump;
}

type GeoFeature = {
  id: string;
  properties: Record<string, unknown> & { tags?: Record<string, string> };
  geometry: { type: string; coordinates: unknown };
};

function features(dump: OsmDump): GeoFeature[] {
  const gj = (osmtogeojson as unknown as (d: unknown, o?: unknown) => { features: GeoFeature[] })(dump, { flatProperties: false });
  return gj.features;
}

const tagsOf = (f: GeoFeature): Record<string, string> =>
  (f.properties.tags as Record<string, string> | undefined) ?? (f.properties as unknown as Record<string, string>);

const toXZ = (c: number[]): [number, number] => {
  const p = spGeoToWorld(c[1]!, c[0]!);
  return [p.x, p.z];
};

/** Polígonos (anéis em metros) de um feature: lista de [externo, ...furos]. */
function polygonsOf(f: GeoFeature): Array<Array<Array<[number, number]>>> {
  const g = f.geometry;
  if (g.type === "Polygon") return [(g.coordinates as number[][][]).map((r) => r.map(toXZ))];
  if (g.type === "MultiPolygon") return (g.coordinates as number[][][][]).map((p) => p.map((r) => r.map(toXZ)));
  return [];
}

function idxOf(x: number, z: number): number {
  const i = Math.max(0, Math.min(N - 1, Math.round((x + SP_HALF) / SP_STEP)));
  const j = Math.max(0, Math.min(N - 1, Math.round((z + SP_HALF) / SP_STEP)));
  return j * N + i;
}

function bilinear(g: Float32Array, x: number, z: number): number {
  const fx = Math.max(0, Math.min(N - 1.0001, (x + SP_HALF) / SP_STEP));
  const fz = Math.max(0, Math.min(N - 1.0001, (z + SP_HALF) / SP_STEP));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const k = j * N + i;
  return (
    g[k]! * (1 - tx) * (1 - tz) + g[k + 1]! * tx * (1 - tz) + g[k + N]! * (1 - tx) * tz + g[k + N + 1]! * tx * tz
  );
}

function clipPolys(polys: Array<Array<Array<[number, number]>>>): Ring[][] {
  const out: Ring[][] = [];
  for (const p of polys) {
    const rings = p.map((r) => clipRingToSquare(r, SP_HALF)).filter((r) => r.length >= 3);
    if (rings.length && Math.abs(ringArea(rings[0]!)) > 1) out.push(rings);
  }
  return out;
}

// ─────────────────────────────── principal ───────────────────────────────

async function main() {
  const raw = await loadRawGrid();
  lap("DEM lido");
  const clean = cleanGrid(raw, DEM_CLEAN);
  lap("DEM limpo");
  const H = clean.slice();

  // ── Água ──
  const waterDump = loadDump("water");
  const waterFeat = features(waterDump);
  const isRiverPoly = (t: Record<string, string>) => t.natural === "water" && /^(river|canal)$/.test(t.water ?? "");
  const isLakePoly = (t: Record<string, string>) =>
    t.natural === "water" && !/^(river|canal|stream|stream_pool|ditch|drain|wastewater)$/.test(t.water ?? "");

  const riverPolys: Ring[][] = [];
  const lakePolys: Array<{ name: string; rings: Ring[] }> = [];
  for (const f of waterFeat) {
    const t = tagsOf(f);
    if (t.tunnel && t.tunnel !== "no") continue;
    if (t.covered === "yes") continue;
    const polys = clipPolys(polygonsOf(f));
    if (isRiverPoly(t)) riverPolys.push(...polys);
    else if (isLakePoly(t)) {
      for (const rings of polys) {
        const area = Math.abs(ringArea(rings[0]!)) - rings.slice(1).reduce((s, r) => s + Math.abs(ringArea(r)), 0);
        if (area >= SP_LAKE_MIN_AREA) lakePolys.push({ name: t.name ?? "", rings });
      }
    }
  }

  // Linhas centrais: ways waterway, sem túnel, encadeadas pelo nome e pelas pontas.
  const wNodes = new Map<number, OsmNode>();
  for (const el of waterDump.elements) if (el.type === "node") wNodes.set(el.id, el);
  const lines = waterDump.elements.filter(
    (e): e is OsmWay =>
      e.type === "way" &&
      !!e.tags?.waterway &&
      /^(river|canal)$/.test(e.tags.waterway) &&
      !(e.tags.tunnel && e.tags.tunnel !== "no") &&
      e.tags.covered !== "yes" &&
      !/^Antigo curso/i.test(e.tags.name ?? ""),
  );
  const chains = chainWays(lines);
  type Center = { name: string; major: boolean; width: number; pts: Array<[number, number]> };
  const centers: Center[] = [];
  for (const ch of chains) {
    const pts: Array<[number, number]> = [];
    for (const id of ch.nodes) {
      const nd = wNodes.get(id);
      if (!nd) continue;
      const p = spGeoToWorld(nd.lat, nd.lon);
      if (Math.abs(p.x) > SP_HALF + 2000 || Math.abs(p.z) > SP_HALF + 2000) continue;
      pts.push([p.x, p.z]);
    }
    if (pts.length < 2) continue;
    const name = ch.tags.name ?? "";
    const major = SP_MAJOR_RIVERS.some((m) => name.includes(m)) && !/^Braço|Córrego/i.test(name);
    const wTag = Number((ch.tags.width ?? "").replace(",", "."));
    const tagged = major ? SP_RIVER_WIDTH.major : Number.isFinite(wTag) && wTag >= 4 && wTag <= 200 ? wTag : ch.tags.waterway === "canal" ? 12 : SP_RIVER_WIDTH.other;
    // Mais fino que isto o rio some em trechos no terreno de 39 m (qualidade medium) e vira pontilhado.
    const width = Math.max(tagged, RIVER_MIN_WIDTH);
    centers.push({ name, major, width, pts: resamplePolyline(pts, 50) });
  }
  lap(`água: ${riverPolys.length} polígonos de rio, ${lakePolys.length} lagos, ${centers.length} linhas centrais`);

  // Máscara de rio: polígonos + faixa onde a linha central não está em polígono.
  const riverMask = new Uint8Array(N * N);
  for (const rings of riverPolys) rasterPolygon(G, rings, (k) => (riverMask[k] = 1));
  const polyIdx = polyIndex(riverPolys);
  let stripes = 0;
  const capsules: SpShoreCapsule[] = [];
  for (const c of centers) {
    for (let s = 0; s + 1 < c.pts.length; s++) {
      const [ax, az] = c.pts[s]!;
      const [bx, bz] = c.pts[s + 1]!;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (polyIdx.inside(mx, mz)) {
        // Dentro do polígono: só alarga onde o polígono é mesmo estreito, e no
        // meio dele. A linha central do OSM costuma correr fora do centro: uma
        // cápsula nela saía do canal e alagava a marginal ao lado (Tietê).
        const sl = Math.hypot(bx - ax, bz - az) || 1;
        const nx = -(bz - az) / sl;
        const nz = (bx - ax) / sl;
        const reach = (sgn: number) => {
          let t = 0;
          while (t < RIVER_MIN_WIDTH && polyIdx.inside(mx + nx * sgn * (t + 2), mz + nz * sgn * (t + 2))) t += 2;
          return t;
        };
        const d1 = reach(1);
        const d2 = reach(-1);
        if (d1 + d2 >= RIVER_MIN_WIDTH - 4) continue;
        const sh = (d1 - d2) / 2;
        const a: [number, number] = [ax + nx * sh, az + nz * sh];
        const b: [number, number] = [bx + nx * sh, bz + nz * sh];
        capsules.push({ a, b, r: RIVER_MIN_WIDTH / 2 });
        rasterLine(G, [a, b], RIVER_MIN_WIDTH / 2, (k) => (riverMask[k] = 1));
        continue;
      }
      stripes++;
      capsules.push({ a: c.pts[s]!, b: c.pts[s + 1]!, r: c.width / 2 });
      rasterLine(G, [c.pts[s]!, c.pts[s + 1]!], c.width / 2, (k) => (riverMask[k] = 1));
    }
  }
  lap(`faixas de rio fora de polígono: ${stripes} trechos de 50 m`);

  // Margem de cada amostra da linha central → nível monotônico.
  const bankBand = dilateMask(riverMask, 2, 2);
  for (let k = 0; k < bankBand.length; k++) if (riverMask[k]) bankBand[k] = 0;
  const bankGrid = new Map<string, number[]>();
  for (let k = 0; k < bankBand.length; k++) {
    if (!bankBand[k]) continue;
    const i = k % N;
    const j = (k - i) / N;
    const key = `${Math.floor(i / 16)},${Math.floor(j / 16)}`;
    let l = bankGrid.get(key);
    if (!l) bankGrid.set(key, (l = []));
    l.push(k);
  }
  type CSample = { x: number; z: number; level: number; angle: number; major: boolean };
  const samples: CSample[] = [];
  for (const c of centers) {
    const bank: number[] = [];
    for (const [x, z] of c.pts) {
      const vals: number[] = [];
      const ci = Math.floor((x + SP_HALF) / SP_STEP / 16);
      const cj = Math.floor((z + SP_HALF) / SP_STEP / 16);
      const r2 = (150 + c.width / 2) ** 2;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          for (const k of bankGrid.get(`${ci + di},${cj + dj}`) ?? []) {
            const kx = -SP_HALF + (k % N) * SP_STEP;
            const kz = -SP_HALF + Math.floor(k / N) * SP_STEP;
            if ((kx - x) ** 2 + (kz - z) ** 2 <= r2) vals.push(clean[k]!);
          }
        }
      }
      bank.push(vals.length >= 3 ? percentile(vals, 20) : bilinear(clean, x, z));
    }
    const lv = monotonicRiverLevels(bank, SP_RIVER_BANK_DROP);
    c.pts.forEach(([x, z], s) => {
      const a = c.pts[Math.max(0, s - 1)]!;
      const b = c.pts[Math.min(c.pts.length - 1, s + 1)]!;
      samples.push({ x, z, level: lv[s]!, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), major: c.major });
    });
  }
  // Nós de rio → amostra mais próxima.
  const level = new Float32Array(N * N);
  const flow = new Uint8Array(N * N);
  const sGrid = new Map<string, number[]>();
  const SC = 500;
  samples.forEach((s, i) => {
    const key = `${Math.floor(s.x / SC)},${Math.floor(s.z / SC)}`;
    let l = sGrid.get(key);
    if (!l) sGrid.set(key, (l = []));
    l.push(i);
  });
  let orphan = 0;
  const orphanMask = new Uint8Array(N * N);
  for (let k = 0; k < riverMask.length; k++) {
    if (!riverMask[k]) continue;
    const x = -SP_HALF + (k % N) * SP_STEP;
    const z = -SP_HALF + Math.floor(k / N) * SP_STEP;
    let best = -1;
    let bd = Infinity;
    for (let r = 0; r <= 2 && best < 0; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          for (const si of sGrid.get(`${Math.floor(x / SC) + di},${Math.floor(z / SC) + dj}`) ?? []) {
            const s = samples[si]!;
            const d = (s.x - x) ** 2 + (s.z - z) ** 2;
            if (d < bd) {
              bd = d;
              best = si;
            }
          }
        }
      }
    }
    if (best < 0 || bd > 1500 ** 2) {
      orphan++;
      orphanMask[k] = 1;
      riverMask[k] = 0;
      continue;
    }
    level[k] = samples[best]!.level;
    flow[k] = encodeSpFlow(samples[best]!.angle);
  }
  lap(`nós de rio: ${riverMask.reduce((a, b) => a + b, 0)}; sem linha central (viram lago): ${orphan}`);

  // Lagos (inclui polígonos de rio sem linha central, agrupados por polígono).
  const lakeMask = new Uint8Array(N * N);
  const lakesOut: SpWater["lakes"] = [];
  const doLake = (name: string, rings: Ring[], filter?: (k: number) => boolean) => {
    const contour: number[] = [];
    for (const p of resamplePolyline(rings[0]!.map((q) => [q[0], q[1]] as [number, number]), 20)) contour.push(bilinear(clean, p[0], p[1]));
    const y = percentile(contour, 10) - SP_LAKE_BANK_DROP;
    let cells = 0;
    rasterPolygon(G, rings, (k) => {
      if (riverMask[k] || (filter && !filter(k))) return;
      lakeMask[k] = 1;
      level[k] = level[k]! > 0 ? Math.min(level[k]!, y) : y;
      flow[k] = 0;
      cells++;
    });
    if (cells) lakesOut.push({ name, y: Math.round(y * 100) / 100, area: Math.round(Math.abs(ringArea(rings[0]!))) });
  };
  for (const l of lakePolys) doLake(l.name, l.rings);
  for (const rings of riverPolys) doLake("", rings, (k) => orphanMask[k] === 1);
  lap(`lagos: ${lakesOut.length}`);

  // Calha: nós de água descem ao leito; margem dilatada fica acima do nível.
  const W = new Uint8Array(N * N);
  for (let k = 0; k < W.length; k++) W[k] = riverMask[k] || lakeMask[k] ? 1 : 0;
  for (let k = 0; k < W.length; k++) {
    if (!W[k]) continue;
    H[k] = Math.min(H[k]!, level[k]! - (riverMask[k] ? SP_RIVER_BED_DEPTH : SP_LAKE_BED_DEPTH));
  }
  // Propaga nível e correnteza para a margem (BFS de 4 passos) e ergue a margem.
  const floorMin = new Float32Array(N * N).fill(-Infinity);
  let frontier: number[] = [];
  for (let k = 0; k < W.length; k++) if (W[k]) frontier.push(k);
  const reached = W.slice();
  for (let step = 0; step < WATER_DILATE + 1; step++) {
    const next: number[] = [];
    for (const k of frontier) {
      const i = k % N;
      const j = (k - i) / N;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue;
        const q = jj * N + ii;
        if (reached[q]) continue;
        reached[q] = 1;
        if (step < WATER_DILATE) {
          level[q] = level[k]!;
          flow[q] = flow[k]!;
        }
        floorMin[q] = level[k]! + BANK_ABOVE_WATER;
        H[q] = Math.max(H[q]!, level[k]! + BANK_ABOVE_WATER);
        next.push(q);
      }
    }
    frontier = next;
  }
  // Linha d'água no contorno real (e não nos degraus da grade de 19,5 m): perto
  // da água o chão vira uma rampa linear na distância ao contorno do OSM.
  const shoreRings = [...riverPolys.flat(), ...lakePolys.flatMap((l) => l.rings)];
  const phi = spShoreDistance(N, W, reached, shoreRings, capsules, SP_SHORE_BLEND + 20);
  let shaped = 0;
  for (let k = 0; k < N * N; k++) {
    if (!reached[k] || !Number.isFinite(phi[k]!)) continue;
    if (W[k]) {
      H[k] = spShoreHeight(H[k]!, level[k]!, phi[k]!, riverMask[k] ? SP_RIVER_BED_DEPTH : SP_LAKE_BED_DEPTH);
    } else {
      if (!(floorMin[k]! > -Infinity)) continue;
      const h = spShoreHeight(H[k]!, floorMin[k]! - BANK_ABOVE_WATER, phi[k]!, 0);
      H[k] = h;
      floorMin[k] = Math.min(floorMin[k]!, h);
    }
    shaped++;
  }
  lap(`calha e margem prontas (${shaped} nós de margem no contorno real, ${capsules.length} cápsulas)`);

  // Muros nos rios canalizados (polígonos e faixas dos rios principais).
  const walls: SpWall[] = [];
  const inW = (x: number, z: number) => W[idxOf(x, z)] === 1;
  const wallFromLine = (pts: Array<[number, number]>) => {
    const dense = resamplePolyline(pts, 25);
    let cur: SpWall | null = null;
    for (let i = 0; i < dense.length; i++) {
      const [x, z] = dense[i]!;
      const a = dense[Math.max(0, i - 1)]!;
      const b = dense[Math.min(dense.length - 1, i + 1)]!;
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / tl;
      const nz = (b[0] - a[0]) / tl;
      const s1 = inW(x + nx * 15, z + nz * 15);
      const s2 = inW(x - nx * 15, z - nz * 15);
      const k = idxOf(x, z);
      const lvl = level[k]! > 0 ? level[k]! : 0;
      if (s1 !== s2 && lvl > 0) {
        // Topo: o chão mais alto do lado seco, a até 25 m.
        const ox = s1 ? -nx : nx;
        const oz = s1 ? -nz : nz;
        const bank = Math.max(bilinear(H, x + ox * 12, z + oz * 12), bilinear(H, x + ox * 25, z + oz * 25), lvl + BANK_ABOVE_WATER);
        cur ??= { points: [], top: [], bottom: [] };
        cur.points.push([round1(x), round1(z)]);
        cur.top.push(round2(bank + SP_WALL_TOP));
        cur.bottom.push(round2(lvl - 1));
      } else if (cur) {
        if (cur.points.length >= 2) walls.push(cur);
        cur = null;
      }
    }
    if (cur && cur.points.length >= 2) walls.push(cur);
  };
  const majorPts = samples.filter((s) => s.major);
  const nearMajor = (x: number, z: number) => majorPts.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 300 ** 2);
  for (const rings of riverPolys) {
    const r0 = rings[0]!;
    const c = r0.reduce((a, p) => [a[0] + p[0] / r0.length, a[1] + p[1] / r0.length], [0, 0]);
    // Polígono de rio principal: algum vértice perto da linha central de um deles.
    if (!r0.some((p, i) => i % 10 === 0 && nearMajor(p[0], p[1])) && !nearMajor(c[0], c[1])) continue;
    for (const r of rings) wallFromLine([...r.map((p) => [p[0], p[1]] as [number, number]), [r[0]![0], r[0]![1]]]);
  }
  for (const c of centers) {
    if (!c.major) continue;
    for (const side of [1, -1]) {
      const off: Array<[number, number]> = c.pts.map(([x, z], i) => {
        const a = c.pts[Math.max(0, i - 1)]!;
        const b = c.pts[Math.min(c.pts.length - 1, i + 1)]!;
        const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [x + (side * -(b[1] - a[1]) * (c.width / 2 + 1)) / tl, z + (side * (b[0] - a[0]) * (c.width / 2 + 1)) / tl];
      });
      // Só onde a faixa não está dentro de polígono (senão o muro do polígono já cobre).
      const keep = off.map(([x, z], i) => !polyIdx.inside(c.pts[i]![0], c.pts[i]![1]) && Math.abs(x) <= SP_HALF && Math.abs(z) <= SP_HALF);
      let run: Array<[number, number]> = [];
      off.forEach((p, i) => {
        if (keep[i]) run.push(p);
        else {
          if (run.length >= 2) wallFromLine(run);
          run = [];
        }
      });
      if (run.length >= 2) wallFromLine(run);
    }
  }
  lap(`muros: ${walls.length} trechos, ${walls.reduce((s, w) => s + w.points.length, 0)} pontos`);

  // ── Vias ──
  const roadsOut = buildRoads(H, level, W);
  lap(`vias: ${roadsOut.roads.ways.length} ways, ${roadsOut.km.toFixed(0)} km, ${roadsOut.bridges} pontes, ${roadsOut.roads.nodes.length} nós`);

  // Leito das vias (não escava sob ponte nem abaixo da margem da água).
  carveRoads(H, roadsOut.roads, floorMin, W);
  lap("leito das vias escavado");

  // Pistas dos aeroportos (B4): chão aplainado no perfil linear de cada pista.
  const runways = buildRunways(H, W);
  lap(`pistas: ${runways.map((r) => r.ref || "sem ref").join(", ")}`);

  // ── Zonas ──
  const zones = new Uint8Array(N * N).fill(SP_ZONE.URBAN);
  const areaFeat = features(loadDump("areas"));
  let parks = 0;
  let airports = 0;
  for (const pass of ["park", "airport"] as const) {
    for (const f of areaFeat) {
      const t = tagsOf(f);
      const isPark = t.leisure === "park" || t.landuse === "forest" || t.natural === "wood";
      const isAir = t.aeroway === "aerodrome";
      if ((pass === "park" && !isPark) || (pass === "airport" && !isAir)) continue;
      for (const rings of clipPolys(polygonsOf(f))) {
        rasterPolygon(G, rings, (k) => (zones[k] = pass === "park" ? SP_ZONE.PARK : SP_ZONE.AIRPORT));
        if (pass === "park") parks++;
        else airports++;
      }
    }
  }
  for (let k = 0; k < W.length; k++) if (W[k]) zones[k] = SP_ZONE.WATER;
  lap(`zonas: ${parks} parques/matas, ${airports} aeroportos`);

  // ── Prédios ──
  const b = buildBuildings(W, roadsOut.roads);
  lap(`prédios: ${b.buildings.length} (limite ${b.minH} m)`);

  // ── Gravar ──
  const waterLevelOut = new Float32Array(N * N);
  for (let k = 0; k < N * N; k++) waterLevelOut[k] = level[k]! > 0 && reachedWithin(k) ? level[k]! : 0;
  // A lâmina d'água só passa da margem o bastante para fechar o quadrado da
  // grade que a linha d'água corta. Mais longe ela ficava sob as marginais, a
  // poucos metros do chão, e vazava por elas de longe (precisão de profundidade).
  function reachedWithin(k: number) {
    if (W[k] === 1) return true;
    return reached[k] === 1 && floorMin[k]! > -Infinity && level[k]! > 0 && phi[k]! >= -WATER_REACH;
  }
  for (let k = 0; k < N * N; k++) {
    if (H[k]! < 0 || H[k]! > SP_H_MAX) throw new Error(`altura fora de 0…${SP_H_MAX} no nó ${k}: ${H[k]}`);
  }
  writeFileSync(join(OUT, "heightmap_2049.u16.gz"), gzipSync(encodeSpHeights(H), { level: 9 }));
  writeFileSync(join(OUT, "zones_2049.u8.gz"), gzipSync(zones, { level: 9 }));
  writeFileSync(join(OUT, "waterlevel_2049.u16.gz"), gzipSync(encodeSpHeights(waterLevelOut), { level: 9 }));
  writeFileSync(join(OUT, "waterflow_2049.u8.gz"), gzipSync(flow.map((f, k) => (waterLevelOut[k]! > 0 ? f : 0)), { level: 9 }));
  writeFileSync(join(OUT, "buildings.json"), JSON.stringify(b.buildings));
  writeFileSync(join(OUT, "roads.json"), JSON.stringify(roadsOut.roads));
  writeFileSync(join(OUT, "runways.json"), JSON.stringify(runways));
  const water: SpWater = {
    walls,
    centerlines: centers
      .filter((c) => c.pts.some(([x, z]) => Math.abs(x) <= SP_HALF && Math.abs(z) <= SP_HALF))
      .map((c) => ({ major: c.major, name: c.name, points: c.pts.map(([x, z]) => [round1(x), round1(z)] as [number, number]) })),
    lakes: lakesOut,
  };
  writeFileSync(join(OUT, "water.json"), JSON.stringify(water));
  const manifest: SpManifest = {
    version: SP_MANIFEST_VERSION,
    originLat: SP_ORIGIN.lat,
    originLon: SP_ORIGIN.lon,
    half: SP_HALF,
    n: N,
    step: SP_STEP,
    hMax: SP_H_MAX,
    minBuildingHeight: b.minH,
    buildingCount: b.buildings.length,
    roadCount: roadsOut.roads.ways.length,
    roadKm: Math.round(roadsOut.km),
    bridgeCount: roadsOut.bridges,
    riverCount: centers.filter((c) => c.pts.some(([x, z]) => Math.abs(x) <= SP_HALF && Math.abs(z) <= SP_HALF)).length,
    lakeCount: lakesOut.length,
    demSource: "Copernicus GLO-30 (tiles: S24_W047)",
    demClean: DEM_CLEAN,
    osmTimestamp: waterDump.osm3s?.timestamp_osm_base ?? "",
    generatedAt: new Date().toISOString(),
  };
  const bad = checkSpManifest(manifest);
  if (bad.length) throw new Error(`manifest inválido: ${bad.join("; ")}`);
  writeFileSync(join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  lap("arquivos gravados");

  // Conferência rápida.
  const t = { n: N, heights: H, water: waterLevelOut };
  const jar = Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((a) => sampleSpSurface(t, -13551 + 150 * Math.cos(a), -10266 + 150 * Math.sin(a), 1)), sampleSpSurface(t, -13551, -10266, 1));
  log(
    `Sé ${sampleSpSurface(t, 0, 0, 1).toFixed(1)} · Jaraguá ${jar.toFixed(1)} · partida ${sampleSpSurface(t, 0, -5000, 1).toFixed(1)} · água no Tietê ${sampleSpWater(t, 330, -2838).toFixed(1)}`,
  );
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Índice espacial simples de polígonos (bbox + par-ímpar). */
function polyIndex(polys: Ring[][]) {
  const boxes = polys.map((rings) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const [x, z] of rings[0]!) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    return { x0, x1, z0, z1, rings };
  });
  return {
    inside(x: number, z: number) {
      return boxes.some((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && pointInRings(x, z, b.rings));
    },
  };
}

/** Encadeia ways de água do mesmo nome pelas pontas (fim de uma = início da outra). */
function chainWays(ways: OsmWay[]): Array<{ nodes: number[]; tags: Record<string, string> }> {
  const byStart = new Map<string, OsmWay[]>();
  const hasPred = new Set<OsmWay>();
  const key = (name: string, id: number) => `${name}|${id}`;
  for (const w of ways) {
    const k = key(w.tags?.name ?? `#${w.id}`, w.nodes[0]!);
    let l = byStart.get(k);
    if (!l) byStart.set(k, (l = []));
    l.push(w);
  }
  for (const w of ways) {
    for (const nx of byStart.get(key(w.tags?.name ?? `#${w.id}`, w.nodes[w.nodes.length - 1]!)) ?? []) if (nx !== w) hasPred.add(nx);
  }
  const used = new Set<OsmWay>();
  const out: Array<{ nodes: number[]; tags: Record<string, string> }> = [];
  const follow = (start: OsmWay) => {
    const nodes = [...start.nodes];
    used.add(start);
    let cur = start;
    for (;;) {
      const nexts = (byStart.get(key(cur.tags?.name ?? `#${cur.id}`, cur.nodes[cur.nodes.length - 1]!)) ?? []).filter((w) => !used.has(w));
      if (!nexts.length) break;
      const nx = nexts[0]!;
      used.add(nx);
      nodes.push(...nx.nodes.slice(1));
      cur = nx;
    }
    out.push({ nodes, tags: start.tags ?? {} });
  };
  for (const w of ways) if (!hasPred.has(w) && !used.has(w)) follow(w);
  for (const w of ways) if (!used.has(w)) follow(w);
  return out;
}

// ─────────────────────────────────── vias ───────────────────────────────────

function buildRoads(H: Float32Array, level: Float32Array, W: Uint8Array): { roads: SpRoads; km: number; bridges: number } {
  const dump = loadDump("roads");
  const osmNodes = new Map<number, OsmNode>();
  for (const el of dump.elements) if (el.type === "node") osmNodes.set(el.id, el);
  const kinds = new Set<string>(SP_ROAD_KINDS);
  const nodes: Array<[number, number]> = [];
  const nodeOf = new Map<number, number>();
  const getNode = (id: number): number | null => {
    let k = nodeOf.get(id);
    if (k !== undefined) return k;
    const nd = osmNodes.get(id);
    if (!nd) return null;
    const p = spGeoToWorld(nd.lat, nd.lon);
    k = nodes.length;
    nodes.push([p.x, p.z]);
    nodeOf.set(id, k);
    return k;
  };
  const inside = (k: number) => Math.abs(nodes[k]![0]) <= SP_HALF + ROAD_CLIP && Math.abs(nodes[k]![1]) <= SP_HALF + ROAD_CLIP;
  type W0 = Omit<SpRoadWay, "lift">;
  const ways: W0[] = [];
  let dropTunnel = 0;
  for (const el of dump.elements) {
    if (el.type !== "way" || !el.tags || !kinds.has(el.tags.highway ?? "")) continue;
    const t = el.tags;
    if ((t.tunnel && t.tunnel !== "no") || t.covered === "yes") {
      dropTunnel++;
      continue;
    }
    const { width, lanes } = roadWidth(t);
    const bridge = !!t.bridge && t.bridge !== "no";
    const layer = Number.parseInt(t.layer ?? (bridge ? "1" : "0"), 10) || 0;
    // Corta nos pontos fora do quadrado; densifica cada segmento a ≤ 25 m.
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 2) {
        ways.push({ kind: t.highway as SpRoadKind, name: t.name ?? t.ref ?? "", lanes, width: round2(width), oneway: isOneway(t), layer, bridge, nodes: run });
      }
      run = [];
    };
    for (const id of el.nodes) {
      const k = getNode(id);
      if (k === null || !inside(k)) {
        flush();
        continue;
      }
      if (run.length) {
        const a = nodes[run[run.length - 1]!]!;
        const b = nodes[k]!;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const m = Math.ceil(L / ROAD_DENSIFY);
        for (let q = 1; q < m; q++) {
          nodes.push([a[0] + ((b[0] - a[0]) * q) / m, a[1] + ((b[1] - a[1]) * q) / m]);
          run.push(nodes.length - 1);
        }
      }
      run.push(k);
    }
    flush();
  }
  // Superfície para o lift: terreno depois da calha, stride 1.
  const tGround = { n: N, heights: H };
  const tWater = { n: N, water: (() => {
    const w = new Float32Array(N * N);
    for (let k = 0; k < N * N; k++) if (W[k]) w[k] = level[k]!;
    return w;
  })() };
  const lifts = computeSpLifts(nodes, ways, {
    ground: (x, z) => spRoadProfile(tGround, x, z, 1),
    water: (x, z) => sampleSpWater(tWater, x, z),
  });
  // Simplifica (Douglas–Peucker), mantendo cruzamentos e nós com lift (e vizinhos).
  const use = new Uint16Array(nodes.length);
  for (const w of ways) for (const k of w.nodes) use[k] = use[k]! + 1;
  const keepNode = (k: number) => use[k]! > 1 || lifts[k] !== null;
  const remap = new Map<number, number>();
  const outNodes: Array<[number, number]> = [];
  const outWays: SpRoadWay[] = [];
  let km = 0;
  let bridges = 0;
  for (const w of ways) {
    const pts = w.nodes.map((k) => nodes[k]!);
    const kept = simplifyDP(pts, ROAD_DP, (i) => {
      const k = w.nodes[i]!;
      if (keepNode(k)) return true;
      const prev = w.nodes[i - 1];
      const next = w.nodes[i + 1];
      return (prev !== undefined && lifts[prev] !== null) || (next !== undefined && lifts[next] !== null);
    });
    const ids = kept.map((i) => {
      const k = w.nodes[i]!;
      let r = remap.get(k);
      if (r === undefined) {
        r = outNodes.length;
        outNodes.push([round1(nodes[k]![0]), round1(nodes[k]![1])]);
        remap.set(k, r);
      }
      return r;
    });
    for (let i = 1; i < w.nodes.length; i++) {
      const a = nodes[w.nodes[i - 1]!]!;
      const b = nodes[w.nodes[i]!]!;
      km += Math.hypot(b[0] - a[0], b[1] - a[1]) / 1000;
    }
    if (w.bridge) bridges++;
    outWays.push({ ...w, nodes: ids, lift: kept.map((i) => lifts[w.nodes[i]!] ?? null) });
  }
  log(`  vias em túnel/cobertas descartadas: ${dropTunnel}`);
  return { roads: { nodes: outNodes, ways: outWays }, km, bridges };
}

function carveRoads(H: Float32Array, roads: SpRoads, floorMin: Float32Array, W: Uint8Array): void {
  const before = { n: N, heights: H.slice() };
  const target = new Float32Array(N * N);
  const weight = new Float32Array(N * N);
  for (const w of roads.ways) {
    const hw = w.width / 2;
    for (let s = 0; s + 1 < w.nodes.length; s++) {
      if (w.lift[s] !== null || w.lift[s + 1] !== null) continue;
      const a = roads.nodes[w.nodes[s]!]!;
      const b = roads.nodes[w.nodes[s + 1]!]!;
      rasterLine(G, [a, b], hw + 8, (k, d, _seg, t) => {
        if (W[k]) return;
        const wt = d <= hw + 2 ? 1 : 1 - (d - (hw + 2)) / 6;
        if (wt <= weight[k]!) return;
        weight[k] = wt;
        target[k] = spRoadProfile(before, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 1);
      });
    }
  }
  for (let k = 0; k < N * N; k++) {
    const wt = weight[k]!;
    if (wt <= 0) continue;
    H[k] = Math.max(floorMin[k]!, H[k]! + (target[k]! - H[k]!) * wt);
  }
}

// ────────────────────────────────── pistas ──────────────────────────────────

/** Margem aplainada em volta da pista (m), com rampa de transição depois dela. */
const RUNWAY_FLAT = 40;
const RUNWAY_BLEND = 25;

/**
 * Junta os pedaços de cada pista pelo `ref` (o OSM divide a pista e marca as
 * cabeceiras deslocadas em ways próprios), pega o par de pontos mais distante
 * como eixo, ajusta um perfil linear no terreno e aplaina o chão sob ela.
 */
function buildRunways(H: Float32Array, W: Uint8Array): SpRunway[] {
  if (!existsSync(join(SRC, "osm-runways.json"))) {
    if (!process.argv.includes("--sem-pistas")) throw new Error("falta osm-runways.json: rode fetch-osm.mts --only=runways");
    return [];
  }
  const dump = loadDump("runways");
  const osmNodes = new Map<number, OsmNode>();
  for (const el of dump.elements) if (el.type === "node") osmNodes.set(el.id, el);
  const groups = new Map<string, { ref: string; width: number; pts: Array<[number, number]> }>();
  for (const el of dump.elements) {
    if (el.type !== "way" || el.tags?.aeroway !== "runway") continue;
    const pts: Array<[number, number]> = [];
    for (const id of el.nodes) {
      const nd = osmNodes.get(id);
      if (nd) pts.push(toXZ([nd.lon, nd.lat]));
    }
    if (pts.length < 2) continue;
    const ref = (el.tags.ref ?? "").trim();
    const key = ref || `way/${el.id}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { ref, width: 0, pts: [] }));
    g.pts.push(...pts);
    const w = firstNumber(el.tags.width);
    if (w !== null && w >= 10 && w <= 100) g.width = Math.max(g.width, w);
  }
  const before = { n: N, heights: H.slice() };
  const out: SpRunway[] = [];
  for (const g of [...groups.values()].sort((p, q) => p.ref.localeCompare(q.ref))) {
    let bi = 0;
    let bj = 0;
    let L = -1;
    for (let i = 0; i < g.pts.length; i++) {
      for (let j = i + 1; j < g.pts.length; j++) {
        const d = Math.hypot(g.pts[j]![0] - g.pts[i]![0], g.pts[j]![1] - g.pts[i]![1]);
        if (d > L) [bi, bj, L] = [i, j, d];
      }
    }
    if (L < (g.ref ? 300 : SP_RUNWAY_MIN_LENGTH)) continue;
    let a = g.pts[bi]!;
    let b = g.pts[bj]!;
    if (![a, b].every(([x, z]) => Math.abs(x) < SP_HALF - 200 && Math.abs(z) < SP_HALF - 200)) continue;
    // Ordem determinística: `a` é a ponta mais a oeste (ou mais ao norte).
    if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) [a, b] = [b, a];
    const ts: number[] = [];
    const ys: number[] = [];
    const m = Math.max(2, Math.ceil(L / 20));
    for (let q = 0; q <= m; q++) {
      const t = q / m;
      ts.push(t);
      ys.push(sampleSpSurface(before, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 1));
    }
    const [ya, yb] = spFitLine(ts, ys);
    out.push({
      ref: g.ref,
      width: g.width || SP_RUNWAY_DEFAULT_WIDTH,
      a: [round1(a[0]), round1(a[1])],
      b: [round1(b[0]), round1(b[1])],
      ya: round2(ya),
      yb: round2(yb),
    });
  }
  // Pista sem `ref` desenhada por cima de uma com `ref` (as duas pontas a menos
  // de 150 m do eixo dela) é duplicata e sai.
  const named = out.filter((r) => r.ref);
  const kept = out.filter(
    (r) => r.ref || !named.some((q) => segDist(r.a[0], r.a[1], q.a[0], q.a[1], q.b[0], q.b[1]).d < 150 && segDist(r.b[0], r.b[1], q.a[0], q.a[1], q.b[0], q.b[1]).d < 150),
  );
  out.length = 0;
  out.push(...kept);
  const target = new Float32Array(N * N);
  const weight = new Float32Array(N * N);
  for (const r of out) {
    const hw = r.width / 2;
    rasterLine(G, [r.a, r.b], hw + RUNWAY_FLAT + RUNWAY_BLEND, (k, d, _seg, t) => {
      if (W[k]) return;
      const wt = d <= hw + RUNWAY_FLAT ? 1 : 1 - (d - hw - RUNWAY_FLAT) / RUNWAY_BLEND;
      if (wt <= weight[k]!) return;
      weight[k] = wt;
      target[k] = r.ya + (r.yb - r.ya) * t - SP_RUNWAY_GROUND_BELOW;
    });
  }
  for (let k = 0; k < N * N; k++) {
    const wt = weight[k]!;
    if (wt > 0) H[k] = H[k]! + (target[k]! - H[k]!) * wt;
  }
  return out;
}

// ────────────────────────────────── prédios ──────────────────────────────────

function buildBuildings(W: Uint8Array, roads: SpRoads): { buildings: SpBuilding[]; minH: number } {
  if (!existsSync(join(SRC, "osm-buildings.json"))) {
    if (!process.argv.includes("--sem-predios")) throw new Error("falta osm-buildings.json: rode fetch-osm.mts");
    log("  AVISO: --sem-predios, buildings.json sai vazio (só para testar o resto)");
    return { buildings: [], minH: SP_BUILDING_HEIGHT_LADDER[0] };
  }
  const feats = features(loadDump("buildings"));
  type Cand = { b: SpBuilding; part: boolean; rings: Ring[] };
  const cands: Cand[] = [];
  const drop = { semAltura: 0, erroTag: 0, fora: 0, pequeno: 0, agua: 0, pista: 0, substituido: 0 };
  const tagErrors: string[] = [];
  for (const f of feats) {
    const t = tagsOf(f);
    const part = !!t["building:part"] && !t.building;
    if (!t.building && !t["building:part"]) continue;
    const polys = polygonsOf(f);
    if (!polys.length) continue;
    // MultiPolygon: só o de maior área.
    const rings = polys.reduce((best, p) => (Math.abs(ringArea(p[0]!)) > Math.abs(ringArea(best[0]!)) ? p : best));
    const h = parseHeight(t);
    if (h === null) {
      drop.semAltura++;
      continue;
    }
    if (isTagError(h)) {
      drop.erroTag++;
      tagErrors.push(f.id);
      continue;
    }
    const rect = minAreaRect(rings[0]!);
    if (!rect) continue;
    const minH = part ? parseMinHeight(t) : 0;
    if (minH >= h) continue;
    cands.push({ b: { ...rect, h, minH }, part, rings });
  }
  // Partes substituem o contorno.
  const partGrid = new Map<string, Cand[]>();
  for (const c of cands) {
    if (!c.part) continue;
    const key = `${Math.floor(c.b.x / 200)},${Math.floor(c.b.z / 200)}`;
    let l = partGrid.get(key);
    if (!l) partGrid.set(key, (l = []));
    l.push(c);
  }
  const roadGrid = new Map<string, Array<[number, number, number, number, number]>>();
  for (const w of roads.ways) {
    if (!/^(motorway|trunk)$/.test(w.kind)) continue;
    for (let s = 0; s + 1 < w.nodes.length; s++) {
      const a = roads.nodes[w.nodes[s]!]!;
      const b = roads.nodes[w.nodes[s + 1]!]!;
      const key = `${Math.floor((a[0] + b[0]) / 400)},${Math.floor((a[1] + b[1]) / 400)}`;
      let l = roadGrid.get(key);
      if (!l) roadGrid.set(key, (l = []));
      l.push([a[0], a[1], b[0], b[1], w.width / 2]);
    }
  }
  const onExpressway = (x: number, z: number) => {
    const ci = Math.floor(x / 200);
    const cj = Math.floor(z / 200);
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++)
        for (const [ax, az, bx, bz, hw] of roadGrid.get(`${ci + di},${cj + dj}`) ?? []) if (segDist(x, z, ax, az, bx, bz).d < hw) return true;
    return false;
  };
  const kept: SpBuilding[] = [];
  for (const c of cands) {
    const { b } = c;
    if (!c.part) {
      const ci = Math.floor(b.x / 200);
      const cj = Math.floor(b.z / 200);
      let replaced = false;
      for (let dj = -1; dj <= 1 && !replaced; dj++)
        for (let di = -1; di <= 1 && !replaced; di++)
          for (const p of partGrid.get(`${ci + di},${cj + dj}`) ?? []) if (pointInRings(p.b.x, p.b.z, c.rings)) replaced = true;
      if (replaced) {
        drop.substituido++;
        continue;
      }
    }
    if (Math.abs(b.x) > SP_HALF || Math.abs(b.z) > SP_HALF) {
      drop.fora++;
      continue;
    }
    if (Math.max(b.w, b.d) < SP_BUILDING_MIN_SIDE) {
      drop.pequeno++;
      continue;
    }
    if (W[idxOf(b.x, b.z)]) {
      drop.agua++;
      continue;
    }
    if (onExpressway(b.x, b.z)) {
      drop.pista++;
      continue;
    }
    kept.push(b);
  }
  let minH: number = SP_BUILDING_HEIGHT_LADDER[0];
  let out = kept.filter((b) => b.h >= minH);
  for (const lim of SP_BUILDING_HEIGHT_LADDER) {
    minH = lim;
    out = kept.filter((b) => b.h >= lim);
    if (out.length <= SP_BUILDING_MAX) break;
  }
  if (out.length > SP_BUILDING_MAX) throw new Error(`${out.length} prédios acima de ${minH} m: passa de ${SP_BUILDING_MAX}`);
  const low = kept.length - out.length;
  log(`  prédios descartados: ${JSON.stringify({ ...drop, abaixoDoLimite: low })}`);
  if (tagErrors.length) log(`  erros de tag (h > 240): ${tagErrors.slice(0, 20).join(" ")}${tagErrors.length > 20 ? " …" : ""}`);
  out = out.map((b) => ({ x: round2(b.x), z: round2(b.z), w: round2(b.w), d: round2(b.d), rot: Math.round(b.rot * 10000) / 10000, h: round2(b.h), minH: round2(b.minH) }));
  out.sort((a, b) => a.z - b.z || a.x - b.x);
  return { buildings: out, minH };
}

/** Retângulo orientado de área mínima (casca convexa + calipers). rot em [0, π/2). */
function minAreaRect(ring: Ring): { x: number; z: number; w: number; d: number; rot: number } | null {
  const pts = [...ring].map((p) => [p[0], p[1]] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return null;
  const cross = (o: number[], a: number[], b: number[]) => (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const lower: Array<[number, number]> = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Array<[number, number]> = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (hull.length < 3) return null;
  let best: { area: number; th: number; u0: number; u1: number; v0: number; v1: number } | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const th = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(th);
    const s = Math.sin(th);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (const p of hull) {
      const u = p[0] * c + p[1] * s;
      const v = -p[0] * s + p[1] * c;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, th, u0, u1, v0, v1 };
  }
  if (!best) return null;
  const { th, u0, u1, v0, v1 } = best;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const uc = (u0 + u1) / 2;
  const vc = (v0 + v1) / 2;
  let w = u1 - u0;
  let d = v1 - v0;
  // Lado w na direção (cos th, sin th) em XZ. Rotação Y do three: x local → (cos rot, −sin rot), então rot = −th.
  let rot = -th;
  rot = ((rot % Math.PI) + Math.PI) % Math.PI;
  if (rot >= Math.PI / 2) {
    rot -= Math.PI / 2;
    [w, d] = [d, w];
  }
  return { x: uc * c - vc * s, z: uc * s + vc * c, w, d, rot };
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
