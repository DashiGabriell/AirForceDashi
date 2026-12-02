/**
 * Seeded PRNG (mulberry32). Same seed → same sequence on every client and on
 * the match server, so gameplay randomness can be replayed or decided by the
 * server instead of diverging per machine (multiplayer, docs/multiplayer-tvt-v1.md).
 */
export class Rng {
  private s: number;

  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0;
  }

  /** Re-seed (e.g. with the seed the server sends at match start). */
  seed(seed: number): void {
    this.s = seed >>> 0;
  }

  /** Current internal state, to snapshot and restore. */
  get state(): number {
    return this.s;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

/** Seed from the wall clock, for solo play where reproducibility does not matter. */
export function timeSeed(): number {
  return (Date.now() ^ (performance.now() * 1000)) >>> 0;
}
