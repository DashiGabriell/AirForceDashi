import { AIRPORT_CENTER, AIRPORT_CODE } from "./metroAirport";
import { DOWNTOWN_CENTER } from "./metroDowntown";
import { FINANCIAL_CODE } from "./metroFinancial";
import { metroZoneAt, type MetroTerrainData } from "./metroGrid";
import { HARBOR_CODE } from "./metroHarbor";
import { INDUSTRIAL_CODE, RAIL_X } from "./metroIndustrial";
import { RESIDENTIAL_CODE } from "./metroResidential";

/**
 * Metropolitan road network (B16). Roads are painted into the terrain through
 * a mask texture, not built as geometry, so they cost no draw call and no
 * instance. Streets follow the gaps the region grids already keep free;
 * highways link the airport to Downtown, Downtown to the west and east
 * bridges, and the Industrial Zone to the Harbor.
 */

export type MetroRoadKind = "street" | "avenue" | "highway";

/** One straight road before clipping: runs along x (`axis: "x"`, fixed z) or along z. */
export interface MetroRoadLine {
  id: string;
  kind: MetroRoadKind;
  axis: "x" | "z";
  /** The fixed coordinate: z for an x road, x for a z road. */
  at: number;
  /** Start and end along the axis, from < to. */
  from: number;
  to: number;
  /** Painted asphalt width, metres. */
  width: number;
  /** Paint only on this zone; null = any land (highways). */
  zone: number | null;
}

/** A painted, axis-aligned piece of road after clipping to its zone and to land. */
export interface MetroRoad {
  id: string;
  kind: MetroRoadKind;
  x: number;
  z: number;
  /** Size along x and along z. */
  w: number;
  d: number;
}

/** Painted widths. The gaps between blocks are wider; the rest reads as kerb and pavement. */
export const METRO_ROAD_WIDTH = {
  downtownStreet: 44,
  downtownAvenue: 110,
  financialStreet: 50,
  residentialStreet: 20,
  industrialStreet: 26,
  harborService: 22,
  highway: 32,
} as const;

/** Probe spacing along a road when clipping it, metres. */
const CLIP_STEP = 20;

// Region grids. They mirror the generators (metroDowntown, metroFinancial,
// metroResidential, metroIndustrial); the road tests check no volume sits on a road.
const DOWNTOWN_PITCH = 240;
const DOWNTOWN_AVENUE_EXTRA = 80;
const DOWNTOWN_GRID_HALF = 16;
const DOWNTOWN_REACH = 4000;
const DOWNTOWN_CODE = 1;

const FIN = { x0: 3900, x1: 9700, z0: -8400, z1: 1500, pitch: 270 } as const;
const RES = { x0: -20000, x1: -5000, z0: -15000, z1: 700, pitch: 300 } as const;
const IND = { x0: 5600, x1: 20000, z0: -20000, z1: -7400, pitch: 640 } as const;
/** Industrial lots near the freight line are left empty; no street runs down that corridor. */
const IND_RAIL_CORRIDOR = 384;

/** Highway waypoints (see the B16 entry of the plan). */
export const METRO_HIGHWAY = {
  /** Gap between the middle and east hangars, out of the apron toward Downtown. */
  airportGateX: -689,
  airportApronZ: AIRPORT_CENTER.z + 900,
  airportTurnZ: -11500,
  /** Downtown's north–south main avenue. */
  downtownAvenueX: DOWNTOWN_CENTER.x,
  downtownJoinZ: -8900,
  /** Downtown's east–west main avenue, across both bridges. */
  bridgeAvenueZ: DOWNTOWN_CENTER.z,
  /** Residential street the west bridge road ends on. */
  westEndX: -5600,
  westJoinX: -4300,
  /** Financial street the east bridge road ends on. */
  eastEndX: 4980,
  eastJoinX: 3500,
  /** Beside the freight line, in the corridor the Industrial lots keep clear. */
  freightX: RAIL_X - 140,
  freightNorthZ: -18400,
  harborEntryZ: -3500,
  /** Service road behind the Harbor warehouses. */
  harborServiceX: 18360,
  harborServiceZ0: -6300,
  harborServiceZ1: -600,
} as const;

function gridLines(
  prefix: string,
  kind: MetroRoadKind,
  axis: "x" | "z",
  first: number,
  pitch: number,
  count: number,
  from: number,
  to: number,
  width: number,
  zone: number,
  skip?: (at: number) => boolean,
): MetroRoadLine[] {
  const out: MetroRoadLine[] = [];
  for (let k = 0; k < count; k++) {
    const at = first + k * pitch;
    if (skip?.(at)) continue;
    out.push({ id: `${prefix}-${axis}${Math.round(at)}`, kind, axis, at, from, to, width, zone });
  }
  return out;
}

/** Lines between the Downtown blocks: the two 150 m main avenues and 70 m streets either side. */
function downtownLines(): MetroRoadLine[] {
  const out: MetroRoadLine[] = [];
  const W = METRO_ROAD_WIDTH;
  for (const axis of ["x", "z"] as const) {
    // A road along x sits at a fixed z, so its offset is from the centre z.
    const centre = axis === "x" ? DOWNTOWN_CENTER.z : DOWNTOWN_CENTER.x;
    const along = axis === "x" ? DOWNTOWN_CENTER.x : DOWNTOWN_CENTER.z;
    out.push({
      id: `dt-avenue-${axis}`,
      kind: "avenue",
      axis,
      at: centre,
      from: along - DOWNTOWN_REACH,
      to: along + DOWNTOWN_REACH,
      width: W.downtownAvenue,
      zone: DOWNTOWN_CODE,
    });
    for (let k = 1; k <= DOWNTOWN_GRID_HALF; k++) {
      for (const s of [-1, 1]) {
        const at = centre + s * (k * DOWNTOWN_PITCH + DOWNTOWN_AVENUE_EXTRA / 2);
        out.push({
          id: `dt-street-${axis}${Math.round(at)}`,
          kind: "street",
          axis,
          at,
          from: along - DOWNTOWN_REACH,
          to: along + DOWNTOWN_REACH,
          width: W.downtownStreet,
          zone: DOWNTOWN_CODE,
        });
      }
    }
  }
  return out;
}

/** Street lines of a regular block grid: one on every block boundary, both directions. */
function blockGrid(
  prefix: string,
  g: { x0: number; x1: number; z0: number; z1: number; pitch: number },
  width: number,
  zone: number,
  skipX?: (x: number) => boolean,
): MetroRoadLine[] {
  // Blocks are centred at x0 + pitch/2 + k·pitch while the centre stays under x1.
  const nx = Math.ceil((g.x1 - g.x0 - g.pitch / 2) / g.pitch) + 1;
  const nz = Math.ceil((g.z1 - g.z0 - g.pitch / 2) / g.pitch) + 1;
  const xEnd = g.x0 + nx * g.pitch;
  const zEnd = g.z0 + nz * g.pitch;
  return [
    ...gridLines(prefix, "street", "z", g.x0, g.pitch, nx + 1, g.z0, zEnd, width, zone, skipX),
    ...gridLines(prefix, "street", "x", g.z0, g.pitch, nz + 1, g.x0, xEnd, width, zone),
  ];
}

function highwayLine(
  id: string,
  axis: "x" | "z",
  at: number,
  a: number,
  b: number,
  width: number = METRO_ROAD_WIDTH.highway,
  kind: MetroRoadKind = "highway",
  zone: number | null = null,
): MetroRoadLine {
  // Overlap the corners by half a width so turns are fully paved.
  const pad = width / 2;
  return { id, kind, axis, at, from: Math.min(a, b) - pad, to: Math.max(a, b) + pad, width, zone };
}

/** The three highway routes the plan fixed (B16). */
export function metroHighwayLines(): MetroRoadLine[] {
  const H = METRO_HIGHWAY;
  return [
    // Airport → Downtown.
    highwayLine("hw-airport-gate", "z", H.airportGateX, H.airportApronZ, H.airportTurnZ),
    highwayLine("hw-airport-turn", "x", H.airportTurnZ, H.airportGateX, H.downtownAvenueX),
    highwayLine("hw-airport-downtown", "z", H.downtownAvenueX, H.airportTurnZ, H.downtownJoinZ),
    // Downtown → west and east bridges, on to the first street past each bridge.
    highwayLine("hw-bridge-west", "x", H.bridgeAvenueZ, H.westEndX, H.westJoinX),
    highwayLine("hw-bridge-east", "x", H.bridgeAvenueZ, H.eastJoinX, H.eastEndX),
    // Harbor → Industrial.
    highwayLine("hw-freight", "z", H.freightX, H.freightNorthZ, H.harborEntryZ),
    highwayLine("hw-harbor-entry", "x", H.harborEntryZ, H.freightX, H.harborServiceX),
    highwayLine(
      "harbor-service",
      "z",
      H.harborServiceX,
      H.harborServiceZ0,
      H.harborServiceZ1,
      METRO_ROAD_WIDTH.harborService,
      "street",
      HARBOR_CODE,
    ),
  ];
}

/** Every road line of the map, before clipping. Fixed, no randomness. */
export function metroRoadLines(): MetroRoadLine[] {
  const W = METRO_ROAD_WIDTH;
  return [
    ...downtownLines(),
    ...blockGrid("fin", FIN, W.financialStreet, FINANCIAL_CODE),
    ...blockGrid("res", RES, W.residentialStreet, RESIDENTIAL_CODE),
    ...blockGrid("ind", IND, W.industrialStreet, INDUSTRIAL_CODE, (x) =>
      Math.abs(x - RAIL_X) < IND_RAIL_CORRIDOR,
    ),
    ...metroHighwayLines(),
  ];
}

/** True when a road may be painted at (x, z): on its zone, or on any land for a highway. */
function paintable(t: MetroTerrainData, line: MetroRoadLine, x: number, z: number): boolean {
  const zone = metroZoneAt(t, x, z);
  return line.zone === null ? zone !== 0 : zone === line.zone;
}

/**
 * Cuts a line into the pieces that lie on its zone (or on land, for a highway):
 * a step counts when its centre and both edges qualify. Consecutive steps merge.
 */
export function clipMetroRoad(t: MetroTerrainData, line: MetroRoadLine): MetroRoad[] {
  const out: MetroRoad[] = [];
  const steps = Math.max(1, Math.round((line.to - line.from) / CLIP_STEP));
  const step = (line.to - line.from) / steps;
  const half = line.width / 2;
  let runStart = -1;
  const flush = (end: number): void => {
    if (runStart < 0) return;
    const a = line.from + runStart * step;
    const b = line.from + end * step;
    const mid = (a + b) / 2;
    const len = b - a;
    out.push(
      line.axis === "x"
        ? { id: `${line.id}-${out.length}`, kind: line.kind, x: mid, z: line.at, w: len, d: line.width }
        : { id: `${line.id}-${out.length}`, kind: line.kind, x: line.at, z: mid, w: line.width, d: len },
    );
    runStart = -1;
  };
  for (let s = 0; s < steps; s++) {
    const u = line.from + (s + 0.5) * step;
    let ok = true;
    for (const off of [-half, 0, half]) {
      const x = line.axis === "x" ? u : line.at + off;
      const z = line.axis === "x" ? line.at + off : u;
      if (!paintable(t, line, x, z)) {
        ok = false;
        break;
      }
    }
    if (ok && runStart < 0) runStart = s;
    if (!ok) flush(s);
  }
  flush(steps);
  return out;
}

/** The painted road pieces of the whole map. Deterministic for a given terrain. */
export function buildMetroRoads(t: MetroTerrainData): MetroRoad[] {
  return metroRoadLines().flatMap((line) => clipMetroRoad(t, line));
}

/** Mask coverage a fully covered pixel gets, by kind (the shader darkens highways more). */
export const METRO_ROAD_LEVEL: Readonly<Record<MetroRoadKind, number>> = {
  street: 200,
  avenue: 200,
  highway: 255,
};

/** Area and resolution of the road mask: 10 m per pixel over the built-up part of the map. */
export const METRO_ROAD_MASK_AREA = {
  x0: -20480,
  z0: -20480,
  /** Pixel size, metres. */
  cell: 10,
  w: 4096,
  h: 2253,
} as const;

/** Road coverage on a grid, one byte per pixel, row-major (z rows, x columns). */
export interface MetroRoadMask {
  x0: number;
  z0: number;
  cell: number;
  w: number;
  h: number;
  data: Uint8Array;
}

/**
 * Paints the road pieces into a coverage mask with exact edge coverage, so the
 * GPU's linear filtering draws smooth kerbs. Overlaps keep the larger value.
 */
export function rasterizeMetroRoads(
  roads: readonly MetroRoad[],
  area: Omit<MetroRoadMask, "data"> = METRO_ROAD_MASK_AREA,
): MetroRoadMask {
  const { x0, z0, cell, w, h } = area;
  const data = new Uint8Array(w * h);
  for (const r of roads) {
    const level = METRO_ROAD_LEVEL[r.kind];
    const ax = r.x - r.w / 2;
    const bx = r.x + r.w / 2;
    const az = r.z - r.d / 2;
    const bz = r.z + r.d / 2;
    const i0 = Math.max(0, Math.floor((ax - x0) / cell));
    const i1 = Math.min(w - 1, Math.floor((bx - x0) / cell));
    const j0 = Math.max(0, Math.floor((az - z0) / cell));
    const j1 = Math.min(h - 1, Math.floor((bz - z0) / cell));
    for (let j = j0; j <= j1; j++) {
      const pz0 = z0 + j * cell;
      const cz = Math.min(bz, pz0 + cell) - Math.max(az, pz0);
      if (cz <= 0) continue;
      for (let i = i0; i <= i1; i++) {
        const px0 = x0 + i * cell;
        const cx = Math.min(bx, px0 + cell) - Math.max(ax, px0);
        if (cx <= 0) continue;
        const v = Math.round((level * cx * cz) / (cell * cell));
        const k = j * w + i;
        if (v > data[k]!) data[k] = v;
      }
    }
  }
  return { x0, z0, cell, w, h, data };
}

/** Mask value at a world point (nearest pixel), 0 outside the mask. */
export function metroRoadMaskAt(mask: MetroRoadMask, x: number, z: number): number {
  const i = Math.floor((x - mask.x0) / mask.cell);
  const j = Math.floor((z - mask.z0) / mask.cell);
  if (i < 0 || j < 0 || i >= mask.w || j >= mask.h) return 0;
  return mask.data[j * mask.w + i]!;
}

/** Zone code a road line paints on, for labels and tests. */
export const METRO_ROAD_ZONES = {
  downtown: DOWNTOWN_CODE,
  airport: AIRPORT_CODE,
  financial: FINANCIAL_CODE,
  residential: RESIDENTIAL_CODE,
  industrial: INDUSTRIAL_CODE,
  harbor: HARBOR_CODE,
} as const;
