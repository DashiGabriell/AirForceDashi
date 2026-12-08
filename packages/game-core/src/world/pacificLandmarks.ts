/**
 * Authored landmarks of the Pacific map: the carrier at anchor, the North Radar
 * station and the lighthouse. Positions only; the meshes live in game-render.
 */

/** Carrier at anchor in open water west of Dashi AFB (~900 m from any shore). */
export const CARRIER = {
  x: -6800,
  z: -1000,
  /** Bow direction as a yaw about +Y (0 = bow toward -Z). Bow west, stern to the base. */
  yaw: Math.PI / 2,
  /** Flight deck, metres. */
  length: 330,
  deckWidth: 76,
  /** Hull beam at the waterline. */
  beam: 40,
  /** Flight deck above the sea. */
  deckY: 19,
} as const;

/** Radome and lattice antenna on the summit of the south island. */
export const NORTH_RADAR = { x: 600, z: 5200 } as const;

/** Lighthouse on the low headland east of the main island's south cove. */
export const LIGHTHOUSE = { x: -1920, z: 2400 } as const;

/** Carrier-local (lx along the bow, lz to starboard) to world XZ. */
export function carrierWorld(lx: number, lz: number): { x: number; z: number } {
  // Bow direction for yaw θ is (-sin θ, -cos θ); starboard is its right-hand side.
  const s = Math.sin(CARRIER.yaw);
  const c = Math.cos(CARRIER.yaw);
  const bowX = -s;
  const bowZ = -c;
  const stbX = -bowZ;
  const stbZ = bowX;
  return { x: CARRIER.x + bowX * lx + stbX * lz, z: CARRIER.z + bowZ * lx + stbZ * lz };
}
