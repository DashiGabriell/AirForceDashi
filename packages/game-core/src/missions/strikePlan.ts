/**
 * Enemy targets of the Pacific Attack mode: AA sites on the outer islands,
 * patrol boats in the channels and a truck convoy on the south road. Each level
 * names which ones it sends (1–3, as `attackDef` counts them).
 *
 * Before this, Attack picked the tallest procedural buildings near the spawn,
 * which on the Pacific meant the player's own hangars.
 */

export type StrikeKind = "aa" | "ship" | "truck";

export interface StrikePoint {
  x: number;
  z: number;
}

export interface StrikeSpec {
  id: string;
  kind: StrikeKind;
  /** Fixed position, or the start of the route. */
  x: number;
  z: number;
  /** Facing (yaw about +Y, 0 = toward -Z) for fixed targets. */
  yaw: number;
  /** Route for moving targets. Ships loop it; trucks drive it back and forth. */
  path?: readonly StrikePoint[];
  /** Metres per second along the route. */
  speed?: number;
  /** Metres along the route at the start (spaces a convoy out). */
  offset?: number;
}

/** Footprint and height of each kind, metres. */
export const STRIKE_SIZE: Record<StrikeKind, { w: number; h: number; d: number }> = {
  aa: { w: 16, h: 7, d: 16 },
  ship: { w: 9, h: 11, d: 38 },
  truck: { w: 3.4, h: 4, d: 10 },
};

/** Which kinds fire flak at the player. */
export const STRIKE_FIRES: Record<StrikeKind, boolean> = {
  aa: true,
  ship: true,
  truck: false,
};

// Fixed AA sites.
const AA_WEST_CHAIN: StrikeSpec = { id: "aa-west-chain", kind: "aa", x: -5200, z: 4100, yaw: 0.4 };
const AA_WEST_CHAIN_B: StrikeSpec = { id: "aa-west-chain-b", kind: "aa", x: -4700, z: 3700, yaw: 1.2 };
const AA_WEST_CHAIN_C: StrikeSpec = { id: "aa-west-chain-c", kind: "aa", x: -5600, z: 4600, yaw: 2.1 };
const AA_EAST_ISLAND: StrikeSpec = { id: "aa-east-island", kind: "aa", x: 6200, z: -250, yaw: -0.6 };
const AA_SE_RIDGE: StrikeSpec = { id: "aa-se-ridge", kind: "aa", x: 4200, z: -4200, yaw: 0.9 };
const AA_NE_SUMMIT: StrikeSpec = { id: "aa-ne-summit", kind: "aa", x: 4900, z: -4700, yaw: 2.6 };

// Patrol boats: closed loops in open water.
const SOUTH_CHANNEL: readonly StrikePoint[] = [
  { x: 200, z: 2750 },
  { x: 2100, z: 2750 },
  { x: 2200, z: 3300 },
  { x: 1300, z: 3450 },
  { x: 200, z: 3300 },
];
const WEST_SOUND: readonly StrikePoint[] = [
  { x: -4300, z: 2650 },
  { x: -3000, z: 2700 },
  { x: -2800, z: 3500 },
  { x: -3500, z: 3700 },
];
const SHIP_SOUTH: StrikeSpec = {
  id: "ship-south-channel",
  kind: "ship",
  x: SOUTH_CHANNEL[0]!.x,
  z: SOUTH_CHANNEL[0]!.z,
  yaw: 0,
  path: SOUTH_CHANNEL,
  speed: 9,
};
const SHIP_SOUTH_B: StrikeSpec = { ...SHIP_SOUTH, id: "ship-south-channel-b", offset: 1900 };
const SHIP_WEST: StrikeSpec = {
  id: "ship-west-sound",
  kind: "ship",
  x: WEST_SOUND[0]!.x,
  z: WEST_SOUND[0]!.z,
  yaw: 0,
  path: WEST_SOUND,
  speed: 8,
};

// Convoy on the main island's south lowland, back and forth.
const SOUTH_ROAD: readonly StrikePoint[] = [
  { x: -2700, z: 1900 },
  { x: -2150, z: 2000 },
  { x: -1600, z: 2050 },
  { x: -1100, z: 2000 },
  { x: -650, z: 1950 },
];
const truck = (n: number): StrikeSpec => ({
  id: `truck-${n}`,
  kind: "truck",
  x: SOUTH_ROAD[0]!.x,
  z: SOUTH_ROAD[0]!.z,
  yaw: 0,
  path: SOUTH_ROAD,
  speed: 12,
  offset: 300 - n * 28,
});

/** Targets per Attack level (index 0 = level 1). Counts match `attackDef`. */
const LEVELS: readonly (readonly StrikeSpec[])[] = [
  [AA_WEST_CHAIN],
  [SHIP_SOUTH],
  [AA_EAST_ISLAND, SHIP_WEST],
  [truck(0), truck(1)],
  [AA_SE_RIDGE, AA_NE_SUMMIT],
  [SHIP_SOUTH, SHIP_SOUTH_B],
  [truck(0), truck(1), truck(2)],
  [AA_WEST_CHAIN, AA_WEST_CHAIN_B, AA_WEST_CHAIN_C],
  [AA_EAST_ISLAND, SHIP_SOUTH, truck(0)],
  [AA_SE_RIDGE, AA_NE_SUMMIT, SHIP_WEST],
];

export function strikePlan(level: number): readonly StrikeSpec[] {
  const lv = Math.min(LEVELS.length, Math.max(1, Math.floor(level)));
  return LEVELS[lv - 1]!;
}

/** Every distinct target any level uses (tests, previews). */
export function allStrikeSpecs(): StrikeSpec[] {
  const seen = new Map<string, StrikeSpec>();
  for (const l of LEVELS) for (const s of l) seen.set(s.id, s);
  return [...seen.values()];
}

/** Total length of a route; `loop` closes it back to the first point. */
export function routeLength(path: readonly StrikePoint[], loop: boolean): number {
  let len = 0;
  const n = loop ? path.length : path.length - 1;
  for (let i = 0; i < n; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % path.length]!;
    len += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return len;
}

/**
 * Position and facing `s` metres along a route. Loops wrap; open routes
 * ping-pong, turning around at each end.
 */
export function routeAt(
  path: readonly StrikePoint[],
  loop: boolean,
  s: number,
): { x: number; z: number; yaw: number } {
  const total = routeLength(path, loop);
  if (total <= 0) return { x: path[0]!.x, z: path[0]!.z, yaw: 0 };
  let d: number;
  let reverse = false;
  if (loop) {
    d = ((s % total) + total) % total;
  } else {
    const period = total * 2;
    const p = ((s % period) + period) % period;
    reverse = p > total;
    d = reverse ? period - p : p;
  }
  const n = loop ? path.length : path.length - 1;
  for (let i = 0; i < n; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % path.length]!;
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (d <= seg || i === n - 1) {
      const t = seg > 0 ? Math.min(1, d / seg) : 0;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      if (reverse) {
        dx = -dx;
        dz = -dz;
      }
      // yaw: 0 faces -Z, so forward (dx, dz) = (-sin yaw, -cos yaw).
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(-dx, -dz) };
    }
    d -= seg;
  }
  const last = path[path.length - 1]!;
  return { x: last.x, z: last.z, yaw: 0 };
}
