import type { PlaceOfInterest } from "./places";

/** Height samples on a square grid, row-major (z rows, x columns). */
export interface MapHeightfield {
  /** Samples per side. */
  readonly res: number;
  /** Metres at u16 = 0. */
  readonly hmin: number;
  /** Metres at u16 = 65535. */
  readonly hmax: number;
  readonly u16: Uint16Array;
}

export interface MapSpawn {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** Axis-aligned airbase pad. Inside it, low ground reads as CITY and procedural blocks give way to the authored base. */
export interface MapAirbase {
  readonly x: number;
  readonly z: number;
  readonly halfX: number;
  readonly halfZ: number;
}

export interface MapVillage {
  readonly x: number;
  readonly z: number;
  /** Metres. Inside it, low ground reads as SUBURB. */
  readonly radius: number;
}

/** A disc kept free of micro-relief (a summit pad, a landmark's footing). */
export interface MapFlatDisc {
  readonly x: number;
  readonly z: number;
  /** Metres. Fully flat inside, relief fades in over the next 150 m. */
  readonly radius: number;
}

/** Finer ground on top of the baked grid. See `relief.ts`. */
export interface MapRelief {
  /** Catmull-Rom between grid samples instead of bilinear. */
  readonly bicubic: boolean;
  /** Micro-relief amplitude on the high slopes, metres. 0 = none. */
  readonly detail: number;
  /** Extra flat zones; the airbase pad and the village are always flat. */
  readonly flat?: readonly MapFlatDisc[];
  /** Volcanic summit: the ground shader paints basalt and cinder around it. */
  readonly volcano?: MapFlatDisc;
}

/**
 * Everything that makes one playable map different from another.
 * Sea level, flight physics and HUD stay global; they are not part of a map.
 */
export interface MapDefinition {
  readonly id: string;
  /** Side of the square playfield, metres. Outside it is open water. */
  readonly worldSize: number;
  readonly spawn: MapSpawn;
  readonly heightfield: MapHeightfield;
  readonly village: MapVillage;
  readonly places: readonly PlaceOfInterest[];
  /** Authored airbase, if the map has one baked into its terrain. */
  readonly airbase?: MapAirbase;
  /** Smoother interpolation and micro-relief. Absent = plain bilinear grid. */
  readonly relief?: MapRelief;
  /** Authored houses on the village disc (`village.ts`) instead of region blocks. */
  readonly villageHouses?: boolean;
}
