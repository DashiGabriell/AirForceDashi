// Leitura do Copernicus GLO-30 para a grade 2049² de São Paulo (§6.2, passos 1–2).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fromFile } from "geotiff";
import {
  SP_GRID_N,
  SP_H_MAX,
  spWorldToGeo,
} from "../../packages/game-core/src/world/saoPaulo.ts";
import { gaussianBlur, morphOpen, nodeX } from "../../packages/game-core/src/world/saoPauloRaster.ts";
import { SRC, log } from "./common.mts";
import { demTiles } from "./fetch-dem.mts";

export const DEM_CLEAN = { openRadiusNodes: 4, blurSigmaNodes: 1 };

interface Tile {
  name: string;
  w: number;
  n: number;
  resX: number;
  resY: number;
  width: number;
  height: number;
  data: Float32Array;
  nodata: number | null;
}

async function loadTile(name: string): Promise<Tile> {
  const file = join(SRC, `${name}.tif`);
  if (!existsSync(file)) throw new Error(`falta ${file}: rode fetch-dem.mts`);
  const tif = await fromFile(file);
  const img = await tif.getImage();
  const [w, , , n] = img.getBoundingBox();
  const [resX, resY] = img.getResolution();
  const ras = (await img.readRasters({ interleave: true })) as unknown as Float32Array;
  const nd = img.getGDALNoData();
  return {
    name,
    w: w!,
    n: n!,
    resX: resX!,
    resY: Math.abs(resY!),
    width: img.getWidth(),
    height: img.getHeight(),
    data: Float32Array.from(ras),
    nodata: nd,
  };
}

/** Bilinear em coordenadas geográficas, pixel como área (centro em +0,5). */
function sampleTile(t: Tile, lat: number, lon: number): number | null {
  const fx = (lon - t.w) / t.resX - 0.5;
  const fy = (t.n - lat) / t.resY - 0.5;
  if (fx < -0.5 || fy < -0.5 || fx > t.width - 0.5 || fy > t.height - 0.5) return null;
  const x0 = Math.max(0, Math.min(t.width - 2, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(t.height - 2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx - x0));
  const ty = Math.max(0, Math.min(1, fy - y0));
  const g = (x: number, y: number) => t.data[y * t.width + x]!;
  const v =
    g(x0, y0) * (1 - tx) * (1 - ty) +
    g(x0 + 1, y0) * tx * (1 - ty) +
    g(x0, y0 + 1) * (1 - tx) * ty +
    g(x0 + 1, y0 + 1) * tx * ty;
  return v;
}

/** Grade crua (metros) amostrada do DEM. Falha em nodata ou fora de 0…H_MAX. */
export async function loadRawGrid(): Promise<Float32Array> {
  const tiles: Tile[] = [];
  for (const name of demTiles()) tiles.push(await loadTile(name));
  const n = SP_GRID_N;
  const g = { n };
  const out = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = nodeX(g, j);
    for (let i = 0; i < n; i++) {
      const x = nodeX(g, i);
      const { lat, lon } = spWorldToGeo(x, z);
      let v: number | null = null;
      for (const t of tiles) {
        v = sampleTile(t, lat, lon);
        if (v !== null) break;
      }
      if (v === null || !Number.isFinite(v) || v < 0 || v > SP_H_MAX) {
        throw new Error(`DEM inválido em i=${i} j=${j} lon=${lon} lat=${lat}: ${v}`);
      }
      out[j * n + i] = v;
    }
  }
  log(`DEM amostrado: ${tiles.map((t) => t.name).join(", ")}`);
  return out;
}

export function cleanGrid(raw: Float32Array, p = DEM_CLEAN): Float32Array {
  return gaussianBlur(morphOpen(raw, SP_GRID_N, p.openRadiusNodes), SP_GRID_N, p.blurSigmaNodes);
}
