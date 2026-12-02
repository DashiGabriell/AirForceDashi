// Exporta a planta urbana de cada região do Metropolitan como SVG em escala
// real: a região inteira com 700 m de entorno, a legenda e, quando a região já
// tem blockout, um detalhe ampliado da área construída.
// Uso: npx tsx tools/metropolitan/export-region-svgs.mts
// Norte para cima. Saída: docs/Metropolitan/regiao-<id>.svg

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  METRO_AIRPORT_SPAWN,
  type MetroSlab,
  type MetroSlabKind,
} from "../../packages/game-core/src/world/metroAirport.ts";
import type { MetroBridgeStyle } from "../../packages/game-core/src/world/metroBridges.ts";
import { STADIUM_CENTER } from "../../packages/game-core/src/world/metroCoastal.ts";
import type { MetroBuilding, MetroBuildingKind } from "../../packages/game-core/src/world/metroDowntown.ts";
import { METRO_H_MAX, METRO_ZONE_RGB } from "../../packages/game-core/src/world/metroGrid.ts";
import {
  KIND_COLOR,
  KIND_LABEL,
  N,
  ROOT,
  SLAB_COLOR,
  SLAB_LABEL,
  STEP,
  airport,
  bridges,
  buildingRect,
  coastal,
  commit,
  contourSegments,
  downtown,
  esc,
  f,
  gates,
  gridX,
  harbor,
  label,
  rgb,
  slabRect,
  stats,
  terrain,
  zoneRuns,
  type GridBox,
  type RegionStats,
} from "./svg-common.mts";

const OUT_DIR = join(ROOT, "docs", "Metropolitan");
const PAD = 700;
const DETAIL_PAD = 250;
const MARGIN = 40;
const CAPTION = 44;
const OVERVIEW_MAX_W = 1600;
const OVERVIEW_MAX_H = 1500;
const LEGEND_W = 860;
const DETAIL_MAX_H = 1500;

/** Blockouts that belong to each region; regions not listed have none yet. */
const CONTENT: Record<number, { buildings: MetroBuilding[]; slabs: MetroSlab[] }> = {
  1: { buildings: downtown, slabs: [] },
  5: airport,
  6: harbor,
  7: coastal,
};
const TODO_TASK: Record<number, string> = { 2: "B6.1", 3: "B6.2", 4: "B6.3", 8: "B6.4" };
const BRIDGE_NAME: Record<MetroBridgeStyle, string> = {
  suspension: "Ponte pênsil",
  arch: "Ponte em arco",
  "cable-stayed": "Ponte estaiada",
};

const ALL_SLABS = [...airport.slabs, ...harbor.slabs, ...coastal.slabs];
const ALL_VOLUMES = [...downtown, ...airport.buildings, ...harbor.buildings, ...coastal.buildings].sort(
  (a, b) => a.base + a.h - (b.base + b.h),
);

const regionName = (code: number): string =>
  code === 0 ? "água" : stats.regions.find((r) => r.code === code)!.name;

function dimmed(code: number): string {
  const c = METRO_ZONE_RGB[code]!;
  const bg = [38, 51, 59];
  return rgb([0, 1, 2].map((k) => Math.round(c[k]! * 0.4 + bg[k]! * 0.6)) as [number, number, number]);
}

const ha = (m2: number): string => `${Math.round(m2 / 10000).toLocaleString("pt-BR")} ha`;
const km = (m: number): string =>
  `${(m / 1000 + 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`;
const metres = (m: number): string => (m >= 1000 ? km(m) : `${m} m`);

function niceStep(target: number, options: readonly number[]): number {
  return options.reduce((best, v) => (Math.abs(v - target) < Math.abs(best - target) ? v : best));
}

interface WorldRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

interface CellStats extends GridBox {
  sx: number;
  sz: number;
  n: number;
  hMin: number;
  hMax: number;
}

function scanCells(): Map<number, CellStats> {
  const out = new Map<number, CellStats>();
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const code = terrain.zones[k]!;
      if (code === 0) continue;
      let s = out.get(code);
      if (!s) {
        s = { i0: i, i1: i, j0: j, j1: j, sx: 0, sz: 0, n: 0, hMin: Infinity, hMax: -Infinity };
        out.set(code, s);
      }
      s.i0 = Math.min(s.i0, i);
      s.i1 = Math.max(s.i1, i);
      s.j0 = Math.min(s.j0, j);
      s.j1 = Math.max(s.j1, j);
      s.sx += gridX(i);
      s.sz += gridX(j);
      s.n++;
      const h = (terrain.heights[k]! / 65535) * METRO_H_MAX;
      s.hMin = Math.min(s.hMin, h);
      s.hMax = Math.max(s.hMax, h);
    }
  }
  return out;
}

function gridBoxFor(w: WorldRect): GridBox {
  const idx = (v: number): number => Math.round((v - gridX(0)) / STEP);
  const clamp = (v: number): number => Math.max(0, Math.min(N - 1, v));
  return { i0: clamp(idx(w.x0)), i1: clamp(idx(w.x1)), j0: clamp(idx(w.z0)), j1: clamp(idx(w.z1)) };
}

// Divisa da região: arestas de célula entre dentro e fora, unidas em trechos retos.
function outlinePath(code: number, box: GridBox): string {
  const inside = (i: number, j: number): boolean =>
    i >= 0 && j >= 0 && i < N && j < N && terrain.zones[j * N + i] === code;
  const half = STEP / 2;
  const segs: string[] = [];
  for (let j = box.j0; j <= box.j1 + 1; j++) {
    let i = box.i0;
    while (i <= box.i1) {
      if (inside(i, j) === inside(i, j - 1)) {
        i++;
        continue;
      }
      const start = i;
      while (i <= box.i1 && inside(i, j) !== inside(i, j - 1)) i++;
      segs.push(`M${f(gridX(start) - half)} ${f(gridX(j) - half)}H${f(gridX(i) - half)}`);
    }
  }
  for (let i = box.i0; i <= box.i1 + 1; i++) {
    let j = box.j0;
    while (j <= box.j1) {
      if (inside(i, j) === inside(i - 1, j)) {
        j++;
        continue;
      }
      const start = j;
      while (j <= box.j1 && inside(i, j) !== inside(i - 1, j)) j++;
      segs.push(`M${f(gridX(i) - half)} ${f(gridX(start) - half)}V${f(gridX(j) - half)}`);
    }
  }
  return segs.join("");
}

interface PanelOptions {
  r: RegionStats;
  world: WorldRect;
  px: { x: number; y: number; w: number; h: number };
  detail: boolean;
  hilly: boolean;
  mark?: WorldRect;
  emptyBanner?: { x: number; z: number };
}

/** One map as a nested <svg>: world units inside, k metres per pixel for text and strokes. */
function panel(o: PanelOptions): string {
  const { r, world, px } = o;
  const w = world.x1 - world.x0;
  const h = world.z1 - world.z0;
  const k = w / px.w;
  const P = (pixels: number): string => f(pixels * k);
  const inView = (x: number, z: number, m = 0): boolean =>
    x >= world.x0 - m && x <= world.x1 + m && z >= world.z0 - m && z <= world.z1 + m;
  const box = gridBoxFor(world);
  const own = CONTENT[r.code];
  const textW = (text: string, size: number): number => text.length * size * 0.56 * k;
  const clampedLabel = (x: number, z: number, text: string, size: number, cls: string): string => {
    const half = textW(text, size) / 2 + 8 * k;
    const cx = Math.min(Math.max(x, world.x0 + half), world.x1 - half);
    const cz = Math.min(Math.max(z, world.z0 + size * 1.4 * k), world.z1 - size * 0.6 * k);
    return label(cx, cz, text, size * k, cls);
  };

  const zones = [...zoneRuns(1, box).entries()]
    .map(
      ([code, d]) =>
        `<path fill="${code === r.code ? rgb(METRO_ZONE_RGB[code]!) : dimmed(code)}" d="${d}"><title>${esc(regionName(code))}</title></path>`,
    )
    .join("\n");

  const levels: number[] = [];
  for (let L = 10; L < METRO_H_MAX; L += 10) levels.push(L);
  const contours = contourSegments(levels, o.hilly && !o.detail ? 2 : 1, box)
    .filter((c) => c.d.length > 0)
    .map(({ level, d }) => {
      const major = level % 50 === 0;
      return `<path class="curva" stroke-width="${P(major ? 1.6 : 0.8)}" stroke-opacity="${major ? 0.6 : 0.38}" d="${d}"><title>${level} m</title></path>`;
    })
    .join("\n");

  const gStep = niceStep(w / (o.detail ? 9 : 8), [100, 250, 500, 1000, 2000, 4000]);
  const grid: string[] = [];
  const coords: string[] = [];
  for (let v = Math.ceil(world.x0 / gStep) * gStep; v <= world.x1; v += gStep) {
    grid.push(`<line class="grade" stroke-width="${P(0.8)}" x1="${v}" y1="${f(world.z0)}" x2="${v}" y2="${f(world.z1)}"/>`);
    coords.push(label(v, world.z0 + 20 * k, gStep >= 1000 ? km(v) : `${f(v)} m`, 15 * k, "coord"));
  }
  for (let v = Math.ceil(world.z0 / gStep) * gStep; v <= world.z1; v += gStep) {
    grid.push(`<line class="grade" stroke-width="${P(0.8)}" x1="${f(world.x0)}" y1="${v}" x2="${f(world.x1)}" y2="${v}"/>`);
    coords.push(
      `<text class="coord-esq" x="${f(world.x0 + 6 * k)}" y="${f(v - 5 * k)}" font-size="${P(15)}">${esc(gStep >= 1000 ? km(v) : `${f(v)} m`)}</text>`,
    );
  }

  const labels: string[] = [];
  if (!o.detail) {
    for (const code of [...new Set(terrain.zones)].filter((c) => c !== 0 && c !== r.code)) {
      let sx = 0;
      let sz = 0;
      let n = 0;
      for (let j = box.j0; j <= box.j1; j += 2) {
        for (let i = box.i0; i <= box.i1; i += 2) {
          if (terrain.zones[j * N + i] !== code) continue;
          sx += gridX(i);
          sz += gridX(j);
          n++;
        }
      }
      if (n * 4 * STEP * STEP < 2.5e6) continue;
      labels.push(clampedLabel(sx / n, sz / n, regionName(code), 24, "vizinha"));
    }
  }
  if (own && o.detail) {
    for (const b of own.buildings) {
      if (b.kind === "icon") labels.push(label(b.x, b.z - b.d / 2 - 6 * k, `${f(b.h)} m`, 15 * k, "poi"));
      if (b.kind === "control") {
        labels.push(label(b.x, b.z - b.d / 2 - 8 * k, `Torre de controle · ${f(b.h)} m`, 16 * k, "poi"));
      }
    }
  }
  if (r.code === 7 && inView(STADIUM_CENTER.x, STADIUM_CENTER.z)) {
    labels.push(label(STADIUM_CENTER.x, STADIUM_CENTER.z - (o.detail ? 160 : 40 * k), "Estádio", 18 * k, "poi"));
  }
  for (const b of bridges.bridges.filter((b) => inView(b.x, b.z))) {
    // Do lado oposto ao marcador do portal, que fica em (-az, ax).
    const off = 60 * k;
    labels.push(
      clampedLabel(b.x + b.az * off, b.z - b.ax * off, `${BRIDGE_NAME[b.style]} · vão ${Math.round(b.span)} m`, 16, "poi"),
    );
  }
  if (o.emptyBanner) {
    const { x, z } = o.emptyBanner;
    labels.push(
      `<rect class="aviso-caixa" stroke-width="${P(2)}" x="${f(x - 300 * k)}" y="${f(z - 46 * k)}" width="${P(600)}" height="${P(88)}" rx="${P(12)}"/>`,
      label(x, z - 6 * k, "Planta urbana a construir", 28 * k, "aviso-txt"),
      label(x, z + 26 * k, `tarefa ${TODO_TASK[r.code] ?? "B6"} do to-do · hoje só terreno`, 17 * k, "aviso-sub"),
    );
  }

  const route = `<polyline class="rota" stroke-width="${P(3.5)}" stroke-dasharray="${P(16)} ${P(9)}" points="${[METRO_AIRPORT_SPAWN, ...gates].map((p) => `${f(p.x)},${f(p.z)}`).join(" ")}"/>`;
  const gateMarks = gates
    .map((g, i) => ({ g, n: i + 1 }))
    .filter(({ g }) => inView(g.x, g.z))
    .map(({ g, n }) => {
      const lx = -g.nz;
      const lz = g.nx;
      const mx = g.x + lx * 34 * k;
      const mz = g.z + lz * 34 * k;
      return (
        `<line class="portal" stroke-width="${P(3)}" x1="${f(g.x - lx * g.radius)}" y1="${f(g.z - lz * g.radius)}" x2="${f(g.x + lx * g.radius)}" y2="${f(g.z + lz * g.radius)}"/>` +
        `<g><title>Portal ${n}: ${g.y} m de altitude, raio ${g.radius} m</title>` +
        `<circle class="portal-marca" stroke-width="${P(2.5)}" cx="${f(mx)}" cy="${f(mz)}" r="${P(15)}"/>` +
        `<text class="portal-num" x="${f(mx)}" y="${f(mz + 6 * k)}" font-size="${P(17)}">${n}</text>` +
        `<text class="portal-alt" stroke-width="${P(3)}" x="${f(mx)}" y="${f(mz + 32 * k)}" font-size="${P(13)}">${g.y} m</text></g>`
      );
    })
    .join("\n");
  const s = METRO_AIRPORT_SPAWN;
  const spawn = inView(s.x, s.z)
    ? `<path class="partida" stroke-width="${P(2)}" d="M${f(s.x)} ${f(s.z + 22 * k)}L${f(s.x - 14 * k)} ${f(s.z - 14 * k)}L${f(s.x + 14 * k)} ${f(s.z - 14 * k)}z"/>` +
      `<text class="nota-esq" stroke-width="${P(3)}" x="${f(s.x + 22 * k)}" y="${f(s.z + 6 * k)}" font-size="${P(16)}">Partida</text>`
    : "";
  const mark = o.mark
    ? `<rect class="marca" stroke-width="${P(2.5)}" stroke-dasharray="${P(10)} ${P(6)}" x="${f(o.mark.x0)}" y="${f(o.mark.z0)}" width="${f(o.mark.x1 - o.mark.x0)}" height="${f(o.mark.z1 - o.mark.z0)}"/>` +
      `<text class="nota-esq" stroke-width="${P(3)}" x="${f(o.mark.x0 + 6 * k)}" y="${f(o.mark.z0 - 7 * k)}" font-size="${P(15)}">Detalhe abaixo</text>`
    : "";

  return `<svg x="${f(px.x)}" y="${f(px.y)}" width="${f(px.w)}" height="${f(px.h)}" viewBox="${f(world.x0)} ${f(world.z0)} ${f(w)} ${f(h)}">
<rect x="${f(world.x0)}" y="${f(world.z0)}" width="${f(w)}" height="${f(h)}" fill="${rgb(METRO_ZONE_RGB[0]!)}"/>
<g class="zonas">
${zones}
</g>
<g class="relevo">
${contours}
</g>
<g class="grade">
${grid.join("\n")}
</g>
<path class="divisa" stroke-width="${P(o.detail ? 2.5 : 3)}" d="${outlinePath(r.code, box)}"/>
<g class="superficies">
${ALL_SLABS.filter((sl) => sl.kind !== "marking" && inView(sl.x, sl.z, Math.max(sl.w, sl.d) / 2)).map(slabRect).join("\n")}
${ALL_SLABS.filter((sl) => sl.kind === "marking" && inView(sl.x, sl.z, Math.max(sl.w, sl.d) / 2)).map(slabRect).join("\n")}
</g>
<g class="volumes" stroke-width="${f(Math.min(2, 0.5 * k))}">
${ALL_VOLUMES.filter((b) => inView(b.x, b.z, Math.max(b.w, b.d) / 2)).map(buildingRect).join("\n")}
</g>
<g class="volumes" stroke-width="${f(Math.min(2, 0.5 * k))}">
${bridges.buildings.filter((b) => inView(b.x, b.z, Math.max(b.w, b.d) / 2)).map(buildingRect).join("\n")}
</g>
<g class="checkpoint">
${route}
${gateMarks}
${spawn}
</g>
${mark}
<g class="rotulos" stroke-width="${P(4)}">
${labels.join("\n")}
</g>
<g class="coordenadas">
${coords.join("\n")}
</g>
</svg>
<rect x="${f(px.x)}" y="${f(px.y)}" width="${f(px.w)}" height="${f(px.h)}" fill="none" stroke="#2c4656" stroke-width="2"/>`;
}

/** Legend column in pixels; returns markup and height. */
function legend(
  r: RegionStats,
  cs: CellStats,
  x0: number,
  y0: number,
  overviewBar: { m: number; px: number },
): { svg: string; h: number } {
  const own = CONTENT[r.code];
  const tx = x0 + 28;
  const parts: string[] = [];
  let y = y0 + 52;
  const line = (text: string, size: number, cls = "leg"): void => {
    parts.push(`<text class="${cls}" x="${tx}" y="${f(y)}" font-size="${size}">${esc(text)}</text>`);
    y += size * 1.5;
  };
  const row = (icon: string, text: string): void => {
    parts.push(icon);
    parts.push(`<text class="leg" x="${tx + 46}" y="${f(y)}" font-size="18">${esc(text)}</text>`);
    y += 30;
  };
  const swatch = (fill: string, text: string, stroke = false): void =>
    row(
      `<rect x="${tx}" y="${f(y - 17)}" width="34" height="22" fill="${fill}"${stroke ? ' stroke="#1b1f24" stroke-width="1"' : ""}/>`,
      text,
    );
  const stroke = (cls: string, extra: string, text: string): void =>
    row(`<line class="${cls}" ${extra} x1="${tx}" y1="${f(y - 6)}" x2="${tx + 34}" y2="${f(y - 6)}"/>`, text);
  const gap = (px = 16): void => {
    y += px;
  };

  line(r.name, 38, "leg-titulo");
  line("Metropolitan · planta da região", 19, "leg-nota");
  line(`Escala real, gerado dos dados do jogo (commit ${commit})`, 16, "leg-nota");
  gap();
  line("Terreno", 25, "leg-sec");
  line(
    `Área ${r.area_km2.toLocaleString("pt-BR")} km² · extensão ${km((cs.i1 - cs.i0 + 1) * STEP)} × ${km((cs.j1 - cs.j0 + 1) * STEP)}`,
    18,
  );
  line(
    r.plateau_m === null
      ? `Colinas de ${f(cs.hMin)} a ${f(cs.hMax)} m`
      : `Platô de ${r.plateau_m} m · margens de ${f(cs.hMin)} a ${f(cs.hMax)} m`,
    18,
  );
  line(`Centro em x ${km(cs.sx / cs.n)}, z ${km(cs.sz / cs.n)}`, 18);
  gap(8);
  swatch(rgb(METRO_ZONE_RGB[r.code]!), r.name);
  swatch(dimmed(4), "Outras regiões (apagadas)");
  swatch(rgb(METRO_ZONE_RGB[0]!), "Água: mar e canais de 400 m");
  stroke("divisa", 'stroke-width="4"', "Divisa da região (grade de 28 m)");
  stroke("curva", 'stroke-width="2" stroke-opacity="0.7"', "Curvas a cada 10 m (forte a cada 50 m)");
  gap();

  if (own) {
    line(`Planta do teste 0: ${own.buildings.length} volumes, ${own.slabs.length} superfícies`, 25, "leg-sec");
    const byKind = new Map<MetroBuildingKind, MetroBuilding[]>();
    for (const b of own.buildings) byKind.set(b.kind, [...(byKind.get(b.kind) ?? []), b]);
    for (const kind of Object.keys(KIND_COLOR) as MetroBuildingKind[]) {
      const list = byKind.get(kind);
      if (!list) continue;
      const hs = list.map((b) => b.h);
      const lo = Math.min(...hs);
      const hi = Math.max(...hs);
      const range = lo === hi ? `${f(lo)} m` : `${f(lo)} a ${f(hi)} m`;
      swatch(KIND_COLOR[kind], `${KIND_LABEL[kind].replace(/ \(.*\)$/, "")} · ${list.length} · ${range} de altura`, true);
    }
    const bySlab = new Map<MetroSlabKind, MetroSlab[]>();
    for (const sl of own.slabs) bySlab.set(sl.kind, [...(bySlab.get(sl.kind) ?? []), sl]);
    for (const kind of Object.keys(SLAB_COLOR) as MetroSlabKind[]) {
      const list = bySlab.get(kind);
      if (!list) continue;
      swatch(SLAB_COLOR[kind], `${SLAB_LABEL[kind]} · ${list.length} · ${ha(list.reduce((a, sl) => a + sl.w * sl.d, 0))}`);
    }
    const foot = own.buildings.reduce((a, b) => a + b.w * b.d, 0);
    const tallest = own.buildings.reduce((m, b) => Math.max(m, b.base + b.h), 0);
    gap(6);
    const share = ((foot / (r.area_km2 * 1e6)) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
    line(`Projeção dos volumes ${ha(foot)} (${share}% da área da região)`, 18);
    line(`Topo mais alto a ${f(tallest)} m de altitude`, 18);
  } else {
    line("Planta urbana a construir", 25, "leg-sec");
    line(`Nenhum volume ainda: tarefa ${TODO_TASK[r.code] ?? "B6"} do to-do.`, 18);
    line("O recorte mostra só o terreno, a divisa e o relevo.", 18);
  }
  gap();

  const ownBridges = bridges.bridges.filter((b) => b.from === r.code || b.to === r.code);
  if (ownBridges.length > 0) {
    line("Pontes", 25, "leg-sec");
    for (const b of ownBridges) {
      line(`${BRIDGE_NAME[b.style]} · vão ${Math.round(b.span)} m · topo a ${Math.round(b.deckTop)} m`, 18);
      line(`liga ${regionName(b.from)} → ${regionName(b.to)}`, 16, "leg-nota");
    }
    gap();
  }

  line("CheckPoint", 25, "leg-sec");
  stroke("rota", 'stroke-width="4" stroke-dasharray="9 5"', "Rota do percurso de 12 portais");
  row(
    `<circle class="portal-marca" stroke-width="2.5" cx="${tx + 17}" cy="${f(y - 6)}" r="13"/><text class="portal-num" x="${tx + 17}" y="${f(y)}" font-size="15">1</text>`,
    "Portal em pé (raio 45 m) com a altitude",
  );
  gap();

  // Escala da visão geral e norte.
  const barPx = Math.min(overviewBar.px, LEGEND_W - 220);
  parts.push(`<text class="leg-nota" x="${tx}" y="${f(y)}" font-size="16">Escala da visão geral</text>`);
  y += 14;
  parts.push(`<rect x="${tx}" y="${f(y)}" width="${f(barPx)}" height="10" fill="#f2f2f2"/>`);
  parts.push(`<rect x="${tx}" y="${f(y)}" width="${f(barPx / 2)}" height="10" fill="#333"/>`);
  parts.push(`<text class="leg" x="${tx}" y="${f(y + 32)}" font-size="16">0</text>`);
  parts.push(
    `<text class="leg" x="${f(tx + barPx)}" y="${f(y + 32)}" font-size="16" text-anchor="end">${metres(overviewBar.m)}</text>`,
  );
  const nx = tx + barPx + 70;
  parts.push(`<path d="M${f(nx)} ${f(y - 30)}L${f(nx - 16)} ${f(y + 22)}L${f(nx)} ${f(y + 10)}L${f(nx + 16)} ${f(y + 22)}z" fill="#f2f2f2"/>`);
  parts.push(`<text class="leg" x="${f(nx)}" y="${f(y - 38)}" font-size="20" text-anchor="middle">N</text>`);
  y += 64;
  line("Eixos do jogo: +x = leste, +z = sul (para baixo)", 16, "leg-nota");
  line("Passe o mouse num volume, curva ou portal para ver os valores", 16, "leg-nota");
  y += 10;

  const h = y - y0;
  return {
    svg: `<rect x="${x0}" y="${y0}" width="${LEGEND_W}" height="${f(h)}" rx="14" fill="#13232e" stroke="#2c4656" stroke-width="2"/>\n${parts.join("\n")}`,
    h,
  };
}

function contentRect(code: number): WorldRect | null {
  const own = CONTENT[code];
  if (!own) return null;
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const it of [...own.buildings, ...own.slabs]) {
    const half = Math.max(it.w, it.d) / 2;
    x0 = Math.min(x0, it.x - half);
    x1 = Math.max(x1, it.x + half);
    z0 = Math.min(z0, it.z - half);
    z1 = Math.max(z1, it.z + half);
  }
  return { x0: x0 - DETAIL_PAD, z0: z0 - DETAIL_PAD, x1: x1 + DETAIL_PAD, z1: z1 + DETAIL_PAD };
}

function renderRegion(r: RegionStats, cs: CellStats): string {
  const overviewWorld: WorldRect = {
    x0: gridX(cs.i0) - STEP / 2 - PAD,
    x1: gridX(cs.i1) + STEP / 2 + PAD,
    z0: gridX(cs.j0) - STEP / 2 - PAD,
    z1: gridX(cs.j1) + STEP / 2 + PAD,
  };
  const ow = overviewWorld.x1 - overviewWorld.x0;
  const oh = overviewWorld.z1 - overviewWorld.z0;
  const os = Math.min(OVERVIEW_MAX_W / ow, OVERVIEW_MAX_H / oh);
  const overviewPx = { x: MARGIN, y: MARGIN + CAPTION, w: ow * os, h: oh * os };
  const barM = niceStep(ow / 6, [250, 500, 1000, 2000, 5000]);

  const legendX = overviewPx.x + overviewPx.w + MARGIN;
  const leg = legend(r, cs, legendX, overviewPx.y, { m: barM, px: barM * os });
  const totalW = legendX + LEGEND_W + MARGIN;
  let y = overviewPx.y + Math.max(overviewPx.h, leg.h);

  const detailWorld = contentRect(r.code);
  const hilly = r.plateau_m === null;
  const parts: string[] = [];
  parts.push(
    `<text class="titulo-painel" x="${MARGIN}" y="${MARGIN + 26}" font-size="24">${esc(r.name)} · região inteira com ${PAD} m de entorno</text>`,
  );
  parts.push(
    panel({
      r,
      world: overviewWorld,
      px: overviewPx,
      detail: false,
      hilly,
      mark: detailWorld ?? undefined,
      emptyBanner: detailWorld ? undefined : { x: cs.sx / cs.n, z: cs.sz / cs.n },
    }),
  );
  parts.push(leg.svg);

  if (detailWorld) {
    const dw = detailWorld.x1 - detailWorld.x0;
    const dh = detailWorld.z1 - detailWorld.z0;
    const ds = Math.min((totalW - 2 * MARGIN) / dw, DETAIL_MAX_H / dh);
    const detailPx = { x: (totalW - dw * ds) / 2, y: y + MARGIN + CAPTION, w: dw * ds, h: dh * ds };
    const dBar = niceStep(dw / 6, [100, 250, 500, 1000, 2000]);
    parts.push(
      `<text class="titulo-painel" x="${f(detailPx.x)}" y="${f(detailPx.y - 18)}" font-size="24">Detalhe da área construída · ${km(dw)} × ${km(dh)}</text>`,
    );
    const bx = detailPx.x + detailPx.w - dBar * ds;
    parts.push(
      `<rect x="${f(bx)}" y="${f(detailPx.y - 34)}" width="${f(dBar * ds)}" height="8" fill="#f2f2f2"/>` +
        `<rect x="${f(bx)}" y="${f(detailPx.y - 34)}" width="${f((dBar * ds) / 2)}" height="8" fill="#333"/>` +
        `<text class="leg" x="${f(bx - 10)}" y="${f(detailPx.y - 24)}" font-size="16" text-anchor="end">0 a ${metres(dBar)}</text>`,
    );
    parts.push(panel({ r, world: detailWorld, px: detailPx, detail: true, hilly }));
    y = detailPx.y + detailPx.h;
  }
  const totalH = y + MARGIN;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(totalW)} ${f(totalH)}" width="${Math.round(totalW)}" height="${Math.round(totalH)}">
<title>${esc(r.name)}, planta da região no Metropolitan (Air Force Dashi)</title>
<style>
  text { font-family: "Segoe UI", Arial, sans-serif; paint-order: stroke; stroke: #10202c; stroke-linejoin: round; }
  .titulo-painel { fill: #e6edf2; stroke: none; font-weight: 600; }
  .vizinha { fill: #d7e2ea; font-weight: 700; text-anchor: middle; opacity: 0.85; }
  .poi { fill: #ffe9a8; font-weight: 600; text-anchor: middle; }
  .nota-esq { fill: #ffffff; }
  .coord, .coord-esq { fill: #c9d8e2; stroke: none; opacity: 0.85; }
  .coord { text-anchor: middle; }
  .grade line { stroke: #ffffff; stroke-opacity: 0.18; }
  .divisa { fill: none; stroke: #ffffff; stroke-linecap: square; }
  .curva { fill: none; stroke: #0e3216; }
  .rota { fill: none; stroke: #0dffc7; stroke-opacity: 0.9; }
  .portal { stroke: #0dffc7; }
  .portal-marca { fill: #0b2a33; stroke: #0dffc7; }
  .portal-num { fill: #0dffc7; stroke: none; font-weight: 700; text-anchor: middle; }
  .portal-alt { fill: #c9fff1; text-anchor: middle; }
  .partida { fill: #ffffff; stroke: #10202c; }
  .marca { fill: none; stroke: #ffe9a8; }
  .aviso-caixa { fill: #13232e; fill-opacity: 0.88; stroke: #ff9d3b; }
  .aviso-txt { fill: #ffb36b; stroke: none; font-weight: 700; text-anchor: middle; }
  .aviso-sub { fill: #e6edf2; stroke: none; text-anchor: middle; }
  .leg { fill: #e6edf2; stroke: none; }
  .leg-titulo { fill: #ffffff; stroke: none; font-weight: 700; }
  .leg-sec { fill: #9fd8ff; stroke: none; font-weight: 700; }
  .leg-nota { fill: #9fb2c0; stroke: none; }
  .volumes rect { stroke: #1b1f24; }
</style>
<rect width="${f(totalW)}" height="${f(totalH)}" fill="#0c1820"/>
${parts.join("\n")}
</svg>
`;
}

const cells = scanCells();
for (const r of [...stats.regions].sort((a, b) => a.code - b.code)) {
  const cs = cells.get(r.code)!;
  const svg = renderRegion(r, cs);
  writeFileSync(join(OUT_DIR, `regiao-${r.id}.svg`), svg, "utf8");
  const own = CONTENT[r.code];
  console.log(
    `regiao-${r.id}.svg: ${(svg.length / 1024).toFixed(0)} KB, ` +
      `${own ? `${own.buildings.length} volumes, ${own.slabs.length} superfícies` : "sem planta ainda"}`,
  );
}
