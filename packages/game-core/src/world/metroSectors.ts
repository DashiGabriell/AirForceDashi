import type { MetroBuilding, MetroBuildingKind } from "./metroDowntown";

/**
 * Streaming sectors of the Metropolitan (Q9, B2). The 40 × 40 km layout is a
 * 10 × 10 grid of 4 × 4 km sectors. The 3 × 3 sectors around the jet carry
 * every volume; the rest show a light HLOD that keeps each region's skyline.
 */
export const METRO_SECTOR = 4000;
export const METRO_SECTOR_N = 10;
/** West/north edge of sector (0, 0). */
export const METRO_SECTOR_ORIGIN = -(METRO_SECTOR * METRO_SECTOR_N) / 2;
/** Sectors on each side of the centre sector that load full detail. */
export const METRO_DETAIL_RADIUS = 1;
/** The centre sector only moves after the jet is this far past its border, metres. */
export const METRO_SECTOR_HYSTERESIS = 500;
/** Ceiling for detailed instances in the 3 × 3 window, always-on included (Q14, revised). */
export const METRO_DETAIL_BUDGET = 2000;
/** Ceiling for HLOD proxies over the whole map. */
export const METRO_HLOD_BUDGET = 600;
/** Exact tallest volumes kept per sector in the HLOD. */
export const METRO_HLOD_TALL_PER_SECTOR = 6;
/** Side of the cells that merge the remaining volumes into one proxy, metres. */
export const METRO_HLOD_CELL = 1400;

export interface SectorCoord {
  i: number;
  j: number;
}

/** Landmarks, Downtown towers (they carry ad panels) and bridges stay loaded everywhere. */
const ALWAYS_ON: ReadonlySet<MetroBuildingKind> = new Set<MetroBuildingKind>([
  "icon",
  "tower",
  "stadium",
  "canopy",
  "mast",
  "control",
  "deck",
  "column",
  "pylon",
  "cable",
  "arch",
]);

export function isAlwaysOn(b: Pick<MetroBuilding, "kind">): boolean {
  return ALWAYS_ON.has(b.kind);
}

function clampIndex(v: number): number {
  return v < 0 ? 0 : v >= METRO_SECTOR_N ? METRO_SECTOR_N - 1 : v;
}

/** Sector holding world (x, z), clamped to the grid. */
export function metroSectorOf(x: number, z: number): SectorCoord {
  return {
    i: clampIndex(Math.floor((x - METRO_SECTOR_ORIGIN) / METRO_SECTOR)),
    j: clampIndex(Math.floor((z - METRO_SECTOR_ORIGIN) / METRO_SECTOR)),
  };
}

export function metroSectorKey(s: SectorCoord): number {
  return s.j * METRO_SECTOR_N + s.i;
}

/**
 * Centre sector for this frame. It follows the jet, but only switches once
 * the jet is METRO_SECTOR_HYSTERESIS past the current sector's border, so a
 * flight along a border does not reload the window every frame.
 */
export function nextMetroSectorCentre(
  current: SectorCoord | null,
  x: number,
  z: number,
  hysteresis = METRO_SECTOR_HYSTERESIS,
): SectorCoord {
  const here = metroSectorOf(x, z);
  if (!current) return here;
  const x0 = METRO_SECTOR_ORIGIN + current.i * METRO_SECTOR - hysteresis;
  const z0 = METRO_SECTOR_ORIGIN + current.j * METRO_SECTOR - hysteresis;
  const span = METRO_SECTOR + 2 * hysteresis;
  const inside = x >= x0 && x <= x0 + span && z >= z0 && z <= z0 + span;
  return inside ? current : here;
}

/** Keys of the detail window around a centre sector. */
export function metroDetailWindow(
  centre: SectorCoord,
  radius = METRO_DETAIL_RADIUS,
): Set<number> {
  const out = new Set<number>();
  for (let j = centre.j - radius; j <= centre.j + radius; j++) {
    for (let i = centre.i - radius; i <= centre.i + radius; i++) {
      if (i < 0 || j < 0 || i >= METRO_SECTOR_N || j >= METRO_SECTOR_N) continue;
      out.add(j * METRO_SECTOR_N + i);
    }
  }
  return out;
}

export interface MetroSectorIndex<T> {
  /** Shown at every distance. */
  always: T[];
  /** Streamed items by sector key. */
  bySector: Map<number, T[]>;
}

/** Splits items by the sector of their centre. Always-on items go apart. */
export function indexMetroSectors<T extends { x: number; z: number }>(
  items: readonly T[],
  always: (item: T) => boolean = () => false,
): MetroSectorIndex<T> {
  const bySector = new Map<number, T[]>();
  const out: T[] = [];
  for (const item of items) {
    if (always(item)) {
      out.push(item);
      continue;
    }
    const k = metroSectorKey(metroSectorOf(item.x, item.z));
    let list = bySector.get(k);
    if (!list) bySector.set(k, (list = []));
    list.push(item);
  }
  return { always: out, bySector };
}

/** Streamed items inside a detail window. */
export function metroWindowItems<T>(index: MetroSectorIndex<T>, window: ReadonlySet<number>): T[] {
  const out: T[] = [];
  for (const k of window) {
    const list = index.bySector.get(k);
    if (list) for (const item of list) out.push(item);
  }
  return out;
}

/** Group prefix of an id ("res-house-3-4" → "res"), so HLOD cells never merge regions. */
function groupOf(id: string): string {
  const dash = id.indexOf("-");
  return dash < 0 ? id : id.slice(0, dash);
}

/**
 * Far proxies for one sector: its tallest volumes exactly as they are, then the
 * rest merged per 1 km cell and region into one box over their footprints, at
 * their mean height and covering their summed footprint area. Deterministic.
 */
export function buildSectorHlod(items: readonly MetroBuilding[]): MetroBuilding[] {
  const sorted = [...items].sort((a, b) => b.h - a.h || (a.id < b.id ? -1 : 1));
  const tall = sorted.slice(0, METRO_HLOD_TALL_PER_SECTOR);
  const rest = sorted.slice(METRO_HLOD_TALL_PER_SECTOR);
  const out: MetroBuilding[] = tall.map((b) => ({ ...b, id: `hlod-${b.id}` }));
  const cells = new Map<string, MetroBuilding[]>();
  for (const b of rest) {
    const key = `${groupOf(b.id)}:${Math.floor(b.x / METRO_HLOD_CELL)}:${Math.floor(b.z / METRO_HLOD_CELL)}`;
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(b);
  }
  for (const key of [...cells.keys()].sort()) {
    const list = cells.get(key)!;
    if (list.length < 3) continue;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let area = 0;
    let hSum = 0;
    let base = Infinity;
    for (const b of list) {
      x0 = Math.min(x0, b.x - b.w / 2);
      x1 = Math.max(x1, b.x + b.w / 2);
      z0 = Math.min(z0, b.z - b.d / 2);
      z1 = Math.max(z1, b.z + b.d / 2);
      area += b.w * b.d;
      hSum += b.h * b.w * b.d;
      base = Math.min(base, b.base);
    }
    const bw = x1 - x0;
    const bd = z1 - z0;
    // Shrink the box to the built area, so a sparse cell does not read as a solid slab.
    const fill = Math.min(1, Math.sqrt(area / (bw * bd)));
    out.push({
      id: `hlod-${key}`,
      kind: list[0]!.kind,
      x: (x0 + x1) / 2,
      z: (z0 + z1) / 2,
      w: bw * fill,
      d: bd * fill,
      h: hSum / area,
      base,
    });
  }
  return out;
}

/** HLOD proxies of every sector, by sector key. */
export function buildMetroHlod(index: MetroSectorIndex<MetroBuilding>): Map<number, MetroBuilding[]> {
  const out = new Map<number, MetroBuilding[]>();
  for (const [k, list] of index.bySector) out.set(k, buildSectorHlod(list));
  return out;
}
