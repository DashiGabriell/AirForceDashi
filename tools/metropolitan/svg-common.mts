// Dados e desenho compartilhados pelos exportadores de SVG do Metropolitan.
// Fonte: heightmap e zoneamento de assets/maps/metropolitan e os mesmos
// blockouts que o jogo desenha (game-core). +x é leste, +z é sul.

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  buildAirportBlockout,
  type MetroSlab,
  type MetroSlabKind,
} from "../../packages/game-core/src/world/metroAirport.ts";
import {
  buildBridgesBlockout,
  buildMetroCheckpoint,
} from "../../packages/game-core/src/world/metroBridges.ts";
import { buildCoastalBlockout } from "../../packages/game-core/src/world/metroCoastal.ts";
import {
  buildDowntownBlockout,
  type MetroBuilding,
  type MetroBuildingKind,
} from "../../packages/game-core/src/world/metroDowntown.ts";
import {
  METRO_CIRCLE_R,
  METRO_GRID_N,
  METRO_H_MAX,
  METRO_STEP,
  decodeMetroHeights,
  type MetroTerrainData,
} from "../../packages/game-core/src/world/metroGrid.ts";
import { buildHarborBlockout } from "../../packages/game-core/src/world/metroHarbor.ts";
import { buildFinancialBlockout } from "../../packages/game-core/src/world/metroFinancial.ts";
import { buildResidentialBlockout } from "../../packages/game-core/src/world/metroResidential.ts";
import { buildIndustrialBlockout } from "../../packages/game-core/src/world/metroIndustrial.ts";
import { buildGreenBlockout, type MetroTree } from "../../packages/game-core/src/world/metroGreen.ts";
import { buildBridgeStays } from "../../packages/game-core/src/world/metroBridges.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DATA = join(ROOT, "assets", "maps", "metropolitan");

export const N = METRO_GRID_N;
export const R = METRO_CIRCLE_R;
export const STEP = METRO_STEP;

export const terrain: MetroTerrainData = {
  n: N,
  heights: decodeMetroHeights(
    new Uint8Array(gunzipSync(readFileSync(join(DATA, "heightmap_2049.u16.gz")))),
    N,
  ),
  zones: new Uint8Array(gunzipSync(readFileSync(join(DATA, "zoning_2049.u8.gz")))),
};

export interface RegionStats {
  code: number;
  id: string;
  name: string;
  plateau_m: number | null;
  cells: number;
  area_km2: number;
}

export const stats = JSON.parse(readFileSync(join(DATA, "metropolitan_terrain.json"), "utf8")) as {
  regions: RegionStats[];
};
export const commit = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();

export const downtown = buildDowntownBlockout(terrain);
export const airport = buildAirportBlockout(terrain);
export const harbor = buildHarborBlockout(terrain);
export const coastal = buildCoastalBlockout(terrain);
export const bridges = buildBridgesBlockout(terrain);
export const gates = buildMetroCheckpoint(bridges.bridges);
export const financial = buildFinancialBlockout(terrain);
export const residential = buildResidentialBlockout(terrain);
export const industrial = buildIndustrialBlockout(terrain);
export const green = buildGreenBlockout(terrain);
export const stays = buildBridgeStays(bridges.bridges);

/** Tree clump as a circle in plan. */
export function treeCircle(t: MetroTree): string {
  return `<circle cx="${f(t.x)}" cy="${f(t.z)}" r="${f(t.r)}" fill="#2f6b34"><title>Árvores · ${f(t.h)} m</title></circle>`;
}

/** Same palette as MetropolitanBlockoutMesh, so the SVG matches the test world. */
export const KIND_COLOR: Record<MetroBuildingKind, string> = {
  icon: "#e4e8ee",
  tower: "#8fa9c4",
  mid: "#8c9096",
  low: "#b8aa92",
  terminal: "#c6d4e2",
  control: "#f2f2f2",
  hangar: "#9a9184",
  warehouse: "#a39a8c",
  container: "#c0392b",
  crane: "#d9541e",
  ship: "#3d4a5c",
  superstructure: "#eeeeea",
  stadium: "#d8d4cc",
  canopy: "#f6f6f2",
  mast: "#6d7178",
  resort: "#f0e6d2",
  deck: "#5e6168",
  column: "#8a8d92",
  pylon: "#c4472f",
  cable: "#c4472f",
  arch: "#eceae4",
  office: "#d59a5a",
  apartment: "#e2cf86",
  house: "#d9b98f",
  school: "#c97b5c",
  factory: "#8a7766",
  silo: "#cfc8b8",
  chimney: "#9b5a48",
  tank: "#dedad2",
};
const CONTAINER_COLORS = ["#c0392b", "#2e6fb5", "#e67e22", "#27ae60", "#7f8c8d", "#d4ac0d"];
export const SLAB_COLOR: Record<MetroSlabKind, string> = {
  runway: "#3a3d42",
  taxiway: "#55585e",
  apron: "#8d9096",
  marking: "#f4f4f0",
  pier: "#7d7f84",
  pitch: "#3f8f3a",
  sand: "#e8d8a8",
  road: "#4a4d52",
  rail: "#5b4a3e",
  plaza: "#b9b3a6",
  lake: "#3f7fa8",
  trail: "#b89d72",
  breakwater: "#8e9196",
};
export const KIND_LABEL: Record<MetroBuildingKind, string> = {
  icon: "Ícone (260–450 m)",
  tower: "Torre comercial (80–200 m)",
  mid: "Prédio médio (30–78 m)",
  low: "Prédio baixo (18–40 m)",
  terminal: "Terminal",
  control: "Torre de controle",
  hangar: "Hangar / manutenção",
  warehouse: "Armazém",
  container: "Contêineres",
  crane: "Guindaste portuário",
  ship: "Navio",
  superstructure: "Ponte de comando",
  stadium: "Arquibancada",
  canopy: "Cobertura",
  mast: "Torre de iluminação",
  resort: "Resort (30–90 m)",
  deck: "Tabuleiro / rampa",
  column: "Pilar",
  pylon: "Torre / pilone",
  cable: "Cabo",
  arch: "Arco",
  office: "Escritório (60–200 m)",
  apartment: "Apartamentos (3–12 andares)",
  house: "Fileira de casas",
  school: "Escola",
  factory: "Fábrica / galpão",
  silo: "Silo",
  chimney: "Chaminé",
  tank: "Tanque",
};
export const SLAB_LABEL: Record<MetroSlabKind, string> = {
  runway: "Pista",
  taxiway: "Taxiway",
  apron: "Pátio / praça",
  marking: "Marcação",
  pier: "Píer / cais",
  pitch: "Campo",
  sand: "Areia",
  road: "Avenida",
  rail: "Ferrovia",
  plaza: "Praça corporativa",
  lake: "Lago",
  trail: "Trilha",
  breakwater: "Quebra-mar",
};

export const f = (v: number): string => (Math.round(v * 10) / 10).toString();
export const rgb = (c: readonly [number, number, number]): string => `rgb(${c[0]},${c[1]},${c[2]})`;
export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function containerColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return CONTAINER_COLORS[Math.abs(h) % CONTAINER_COLORS.length]!;
}

/** Inclusive grid index window. */
export interface GridBox {
  i0: number;
  i1: number;
  j0: number;
  j1: number;
}

export const FULL_GRID: GridBox = { i0: 0, i1: N - 1, j0: 0, j1: N - 1 };

export const gridX = (i: number): number => -R + i * STEP;

/**
 * Zonas como faixas horizontais por linha da grade, um path "d" por código.
 * Água (0) fica de fora: o fundo já é água.
 */
export function zoneRuns(S: number, box: GridBox = FULL_GRID): Map<number, string> {
  const cell = S * STEP;
  const byCode = new Map<number, string[]>();
  for (let j = box.j0; j <= box.j1; j += S) {
    let i = box.i0;
    while (i <= box.i1) {
      const code = terrain.zones[j * N + i]!;
      let i1 = i;
      while (i1 + S <= box.i1 && terrain.zones[j * N + i1 + S] === code) i1 += S;
      if (code !== 0) {
        const x0 = gridX(i) - cell / 2;
        const z0 = gridX(j) - cell / 2;
        const w = (i1 - i) * STEP + cell;
        const list = byCode.get(code) ?? [];
        // 2 m de sobra em cada faixa para não abrir fresta entre linhas vizinhas.
        list.push(`M${f(x0 - 1)} ${f(z0 - 1)}h${f(w + 2)}v${f(cell + 2)}h${f(-w - 2)}z`);
        byCode.set(code, list);
      }
      i = i1 + S;
    }
  }
  return new Map([...byCode.entries()].sort((a, b) => a[0] - b[0]).map(([c, d]) => [c, d.join("")]));
}

/** Curvas de nível por marching squares, um path "d" por nível. */
export function contourSegments(
  levels: readonly number[],
  S: number,
  box: GridBox = FULL_GRID,
): { level: number; d: string }[] {
  const ni = Math.floor((box.i1 - box.i0) / S) + 1;
  const nj = Math.floor((box.j1 - box.j0) / S) + 1;
  const h = new Float32Array(ni * nj);
  for (let j = 0; j < nj; j++) {
    for (let i = 0; i < ni; i++) {
      const k = (box.j0 + j * S) * N + box.i0 + i * S;
      h[j * ni + i] = (terrain.heights[k]! / 65535) * METRO_H_MAX;
    }
  }
  const X = (i: number): number => gridX(box.i0 + i * S);
  const Z = (j: number): number => gridX(box.j0 + j * S);
  const out: { level: number; d: string }[] = [];
  for (const L of levels) {
    const segs: string[] = [];
    for (let j = 0; j < nj - 1; j++) {
      for (let i = 0; i < ni - 1; i++) {
        const a = h[j * ni + i]!;
        const b = h[j * ni + i + 1]!;
        const c = h[(j + 1) * ni + i + 1]!;
        const d = h[(j + 1) * ni + i]!;
        const idx = (a >= L ? 8 : 0) | (b >= L ? 4 : 0) | (c >= L ? 2 : 0) | (d >= L ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const lerp = (p: number, q: number): number => (L - p) / (q - p);
        const top = (): [number, number] => [X(i + lerp(a, b)), Z(j)];
        const right = (): [number, number] => [X(i + 1), Z(j + lerp(b, c))];
        const bottom = (): [number, number] => [X(i + lerp(d, c)), Z(j + 1)];
        const left = (): [number, number] => [X(i), Z(j + lerp(a, d))];
        const pairs: [() => [number, number], () => [number, number]][] = [];
        switch (idx) {
          case 1: case 14: pairs.push([left, bottom]); break;
          case 2: case 13: pairs.push([bottom, right]); break;
          case 3: case 12: pairs.push([left, right]); break;
          case 4: case 11: pairs.push([top, right]); break;
          case 5: pairs.push([left, top], [bottom, right]); break;
          case 6: case 9: pairs.push([top, bottom]); break;
          case 7: case 8: pairs.push([left, top]); break;
          case 10: pairs.push([left, bottom], [top, right]); break;
        }
        for (const [p, q] of pairs) {
          const [x1, z1] = p();
          const [x2, z2] = q();
          segs.push(`M${f(x1)} ${f(z1)}L${f(x2)} ${f(z2)}`);
        }
      }
    }
    out.push({ level: L, d: segs.join("") });
  }
  return out;
}

export function slabRect(s: MetroSlab): string {
  return `<rect x="${f(s.x - s.w / 2)}" y="${f(s.z - s.d / 2)}" width="${f(s.w)}" height="${f(s.d)}" fill="${SLAB_COLOR[s.kind]}"/>`;
}

export function buildingRect(b: MetroBuilding): string {
  const fill = b.kind === "container" ? containerColor(b.id) : KIND_COLOR[b.kind];
  const rot = b.yaw ? ` transform="rotate(${f((-b.yaw * 180) / Math.PI)} ${f(b.x)} ${f(b.z)})"` : "";
  return `<rect x="${f(b.x - b.w / 2)}" y="${f(b.z - b.d / 2)}" width="${f(b.w)}" height="${f(b.d)}" fill="${fill}"${rot}><title>${esc(KIND_LABEL[b.kind])}: ${f(b.h)} m de altura, base ${f(b.base)} m</title></rect>`;
}

export function label(x: number, z: number, text: string, size: number, cls = "rotulo"): string {
  return `<text class="${cls}" x="${f(x)}" y="${f(z)}" font-size="${size}">${esc(text)}</text>`;
}
