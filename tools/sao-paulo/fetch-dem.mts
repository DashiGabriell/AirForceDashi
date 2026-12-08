// Baixa o(s) tile(s) Copernicus GLO-30 que cobrem o quadrado de São Paulo (§5 S1).
// Uso: npx tsx tools/sao-paulo/fetch-dem.mts
// Fonte: bucket público copernicus-dem-30m (AWS Open Data).

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fromFile } from "geotiff";
import { spBBox } from "../../packages/game-core/src/world/saoPaulo.ts";
import { SRC, log } from "./common.mts";

const BUCKET = "https://copernicus-dem-30m.s3.amazonaws.com";

export function tileName(latTile: number, lonTile: number): string {
  const ns = latTile < 0 ? "S" : "N";
  const ew = lonTile < 0 ? "W" : "E";
  const la = String(Math.abs(latTile)).padStart(2, "0");
  const lo = String(Math.abs(lonTile)).padStart(3, "0");
  return `Copernicus_DSM_COG_10_${ns}${la}_00_${ew}${lo}_00_DEM`;
}

export function demTiles(): string[] {
  const bb = spBBox();
  const names = new Set<string>();
  for (const lat of [bb.south, bb.north]) {
    for (const lon of [bb.west, bb.east]) names.add(tileName(Math.floor(lat), Math.floor(lon)));
  }
  return [...names];
}

async function main() {
  mkdirSync(SRC, { recursive: true });
  const bb = spBBox();
  for (const name of demTiles()) {
    const file = join(SRC, `${name}.tif`);
    if (!existsSync(file)) {
      const url = `${BUCKET}/${name}/${name}.tif`;
      log(`baixando ${url}`);
      const res = await fetch(url, { headers: { "User-Agent": "afd-map-tools" } });
      if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    } else log(`cache: ${file}`);
    const tif = await fromFile(file);
    const img = await tif.getImage();
    const [w, s, e, n] = img.getBoundingBox();
    log(`${name}: bbox lon ${w}…${e}, lat ${s}…${n}, ${img.getWidth()}×${img.getHeight()}`);
    const covers = (lat: number, lon: number) => lat >= s! && lat <= n! && lon >= w! && lon <= e!;
    const corners = [
      [bb.south, bb.west],
      [bb.south, bb.east],
      [bb.north, bb.west],
      [bb.north, bb.east],
    ] as const;
    const missing = corners.filter(([la, lo]) => !covers(la, lo));
    if (missing.length) log(`  aviso: cantos fora deste tile: ${JSON.stringify(missing)}`);
    await tif.close?.();
  }
  log("ok");
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("fetch-dem.mts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
