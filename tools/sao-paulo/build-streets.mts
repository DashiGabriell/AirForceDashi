// Gera as ruas pintadas no chão de São Paulo (campo de distância 4096²).
// Uso: npx tsx tools/sao-paulo/build-streets.mts
//
// Entradas: source/osm-streets-major.json e source/osm-streets-minor.json
// (fetch-osm.mts, saída `out skel geom`). Saída: streets_4096.u8.gz, com o
// filtro de linha de `encodeSpStreetRows` antes do gzip.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { SP_HALF, spGeoToWorld } from "../../packages/game-core/src/world/saoPaulo.ts";
import {
  SP_STREET_HW,
  SP_STREET_TEX,
  buildSpStreetField,
  encodeSpStreetRows,
  type SpStreetLine,
} from "../../packages/game-core/src/world/saoPauloStreets.ts";
import { OUT, SRC, log } from "./common.mts";

type GeomWay = { type: string; geometry?: Array<{ lat: number; lon: number } | null> };

function load(name: "major" | "minor"): SpStreetLine[] {
  const f = join(SRC, `osm-streets-${name}.json`);
  if (!existsSync(f)) throw new Error(`falta ${f}: rode fetch-osm.mts --only=streets-major,streets-minor`);
  const dump = JSON.parse(readFileSync(f, "utf8")) as { elements: GeomWay[] };
  const lines: SpStreetLine[] = [];
  const lim = SP_HALF + 100;
  for (const el of dump.elements) {
    if (el.type !== "way" || !el.geometry) continue;
    let pts: Array<[number, number]> = [];
    const flush = () => {
      if (pts.length >= 2) lines.push({ pts, hw: SP_STREET_HW[name] });
      pts = [];
    };
    for (const g of el.geometry) {
      if (!g) {
        flush();
        continue;
      }
      const p = spGeoToWorld(g.lat, g.lon);
      pts.push([p.x, p.z]);
    }
    flush();
  }
  // Fora do quadrado: some (o campo só cobre ±SP_HALF).
  return lines.filter((l) => l.pts.some(([x, z]) => Math.abs(x) < lim && Math.abs(z) < lim));
}

const t0 = performance.now();
const major = load("major");
const minor = load("minor");
const km = (ls: SpStreetLine[]) =>
  ls.reduce((s, l) => s + l.pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - l.pts[i]![0], p[1] - l.pts[i]![1]), 0), 0) / 1000;
log(`ruas: ${major.length} principais (${km(major).toFixed(0)} km), ${minor.length} residenciais (${km(minor).toFixed(0)} km)`);
const field = buildSpStreetField([...minor, ...major]);
const gz = gzipSync(encodeSpStreetRows(field), { level: 9 });
const file = join(OUT, `streets_${SP_STREET_TEX}.u8.gz`);
writeFileSync(file, gz);
let inside = 0;
for (const v of field) if (v < 128) inside++;
log(
  `streets_${SP_STREET_TEX}.u8.gz: ${(gz.length / 1048576).toFixed(2)} MB, ${((100 * inside) / field.length).toFixed(1)} % dos texels na rua, ` +
    `${((performance.now() - t0) / 1000).toFixed(1)} s`,
);
