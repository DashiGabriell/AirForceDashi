import {
  SP_GRID_N,
  SP_STREET_TEX,
  checkSpManifest,
  decodeSpStreetRows,
  decodeSpHeights,
  decodeSpZones,
  type SpBuilding,
  type SpRoads,
  type SpRunway,
  type SpTerrainData,
  type SpWater,
} from "@afd/game-core";

const BASE = "/maps/sao-paulo";
/** Muda junto com os dados publicados, para o navegador não usar cache velho. */
const VERSION = "v=4";

export interface SaoPauloData {
  terrain: SpTerrainData;
  buildings: SpBuilding[];
  roads: SpRoads;
  water: SpWater;
  runways: SpRunway[];
  /** Campo das ruas (4096², um byte por texel), ou null se não foi pedido. */
  streets: Uint8Array | null;
}

/** Baixa um .gz e devolve os bytes inflados (o Vite às vezes já inflou). */
async function fetchGunzip(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`São Paulo: ${url} respondeu ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const inflated = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(inflated).arrayBuffer());
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`São Paulo: ${url} respondeu ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`São Paulo: ${url} não é JSON válido`);
  }
}

/** Baixa os arquivos do mapa em paralelo e confere o contrato antes de decodificar. */
export async function loadSaoPaulo(opts: { streets?: boolean } = {}): Promise<SaoPauloData> {
  const manifest = await fetchJson<unknown>(`${BASE}/manifest.json?${VERSION}`);
  const bad = checkSpManifest(manifest);
  if (bad.length) throw new Error(`São Paulo: dados incompatíveis (${bad.join("; ")})`);
  const [hBytes, zBytes, wBytes, fBytes, buildings, roads, water, runways, sBytes] = await Promise.all([
    fetchGunzip(`${BASE}/heightmap_2049.u16.gz?${VERSION}`),
    fetchGunzip(`${BASE}/zones_2049.u8.gz?${VERSION}`),
    fetchGunzip(`${BASE}/waterlevel_2049.u16.gz?${VERSION}`),
    fetchGunzip(`${BASE}/waterflow_2049.u8.gz?${VERSION}`),
    fetchJson<SpBuilding[]>(`${BASE}/buildings.json?${VERSION}`),
    fetchJson<SpRoads>(`${BASE}/roads.json?${VERSION}`),
    fetchJson<SpWater>(`${BASE}/water.json?${VERSION}`),
    fetchJson<SpRunway[]>(`${BASE}/runways.json?${VERSION}`),
    opts.streets === false ? Promise.resolve(null) : fetchGunzip(`${BASE}/streets_${SP_STREET_TEX}.u8.gz?${VERSION}`),
  ]);
  if (sBytes && sBytes.byteLength !== SP_STREET_TEX * SP_STREET_TEX) {
    throw new Error(`São Paulo: ruas com ${sBytes.byteLength} bytes, esperado ${SP_STREET_TEX * SP_STREET_TEX}`);
  }
  const n = SP_GRID_N;
  if (fBytes.byteLength !== n * n) throw new Error(`São Paulo: correnteza com ${fBytes.byteLength} bytes, esperado ${n * n}`);
  // Nível 0 codificado decodifica como 0 exato (sem água).
  const level = decodeSpHeights(wBytes, n);
  return {
    terrain: { n, heights: decodeSpHeights(hBytes, n), zones: decodeSpZones(zBytes, n), water: level, flow: fBytes },
    buildings,
    roads,
    water,
    runways,
    streets: sBytes ? decodeSpStreetRows(sBytes) : null,
  };
}
