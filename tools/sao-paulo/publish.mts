// Confere os dados de São Paulo e copia para apps/web/public/maps/sao-paulo/ (§6.8).
// Uso: npx tsx tools/sao-paulo/publish.mts
// Falha sem copiar nada se algum arquivo divergir do contrato ou do orçamento (§9).
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  SP_GRID_N,
  checkSpManifest,
  type SpBuilding,
  type SpRoads,
  type SpWater,
} from "../../packages/game-core/src/world/saoPaulo.ts";
import type { SpRunway } from "../../packages/game-core/src/world/saoPauloRunways.ts";
import { SP_STREET_TEX } from "../../packages/game-core/src/world/saoPauloStreets.ts";
import { OUT, PUBLIC, log } from "./common.mts";

const MB = 1024 * 1024;
const FILES: Array<[string, number]> = [
  ["manifest.json", 0.01 * MB],
  ["heightmap_2049.u16.gz", 7 * MB],
  ["zones_2049.u8.gz", 0.5 * MB],
  ["waterlevel_2049.u16.gz", 0.5 * MB],
  ["waterflow_2049.u8.gz", 0.5 * MB],
  ["buildings.json", 1.2 * MB],
  ["roads.json", 4 * MB],
  ["water.json", 3 * MB],
  ["runways.json", 0.05 * MB],
  ["map.png", 1.5 * MB],
  [`streets_${SP_STREET_TEX}.u8.gz`, 5 * MB],
];

function main() {
  const errors: string[] = [];
  for (const [f, max] of FILES) {
    const p = join(OUT, f);
    if (!existsSync(p)) {
      errors.push(`falta ${f}`);
      continue;
    }
    const size = statSync(p).size;
    log(`${f}: ${(size / MB).toFixed(2)} MB (limite ${(max / MB).toFixed(2)})`);
    if (size > max) errors.push(`${f} passa do orçamento`);
  }
  if (errors.length) throw new Error(errors.join("; "));

  const manifest = JSON.parse(readFileSync(join(OUT, "manifest.json"), "utf8")) as Record<string, number>;
  errors.push(...checkSpManifest(manifest));
  const n = SP_GRID_N;
  const sizes: Array<[string, number]> = [
    ["heightmap_2049.u16.gz", n * n * 2],
    ["zones_2049.u8.gz", n * n],
    ["waterlevel_2049.u16.gz", n * n * 2],
    ["waterflow_2049.u8.gz", n * n],
    [`streets_${SP_STREET_TEX}.u8.gz`, SP_STREET_TEX * SP_STREET_TEX],
  ];
  for (const [f, want] of sizes) {
    const got = gunzipSync(readFileSync(join(OUT, f))).byteLength;
    if (got !== want) errors.push(`${f}: ${got} bytes, esperado ${want}`);
  }
  const buildings = JSON.parse(readFileSync(join(OUT, "buildings.json"), "utf8")) as SpBuilding[];
  if (buildings.length !== manifest.buildingCount) errors.push(`buildings.json tem ${buildings.length}, manifest diz ${manifest.buildingCount}`);
  const roads = JSON.parse(readFileSync(join(OUT, "roads.json"), "utf8")) as SpRoads;
  for (const w of roads.ways) {
    if (w.nodes.length !== w.lift.length) errors.push(`via "${w.name}": lift e nodes com tamanhos diferentes`);
    for (const k of w.nodes) if (!roads.nodes[k]) errors.push(`via "${w.name}": nó ${k} não existe`);
    if (!(w.width >= 4 && w.width <= 40)) errors.push(`via "${w.name}": largura ${w.width}`);
    if (errors.length > 20) break;
  }
  const water = JSON.parse(readFileSync(join(OUT, "water.json"), "utf8")) as SpWater;
  for (const wall of water.walls) {
    if (wall.points.length !== wall.top.length || wall.points.length !== wall.bottom.length) errors.push("muro com arrays de tamanhos diferentes");
  }
  const runways = JSON.parse(readFileSync(join(OUT, "runways.json"), "utf8")) as SpRunway[];
  if (runways.length === 0) errors.push("runways.json sem pistas");
  for (const r of runways) {
    const ok = [r.width, r.ya, r.yb, ...r.a, ...r.b].every(Number.isFinite) && r.width >= 10 && r.width <= 100;
    if (!ok) errors.push(`pista "${r.ref}" inválida`);
  }
  if (errors.length) throw new Error(`publicação cancelada:\n- ${errors.slice(0, 30).join("\n- ")}`);

  mkdirSync(PUBLIC, { recursive: true });
  for (const [f] of FILES) copyFileSync(join(OUT, f), join(PUBLIC, f));
  log(`publicado em ${PUBLIC}`);
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
