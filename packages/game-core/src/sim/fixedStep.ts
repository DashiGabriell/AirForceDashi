/**
 * Fixed-timestep accumulator. Render frames feed variable `dt`; the sim
 * advances in whole `step` increments, and `alpha` (0..1) says how far the
 * frame sits between the last two sim states, for render interpolation.
 *
 * Same step on the client and the match server keeps prediction and the
 * authoritative sim in lockstep (docs/multiplayer-tvt-v1.md, Fase 0).
 */
export class FixedStepper {
  private acc = 0;

  constructor(
    readonly step: number,
    /** Cap per frame so a long hitch does not spiral; extra time is dropped. */
    readonly maxSteps = 5,
  ) {}

  /** Returns how many sim steps to run for this frame. */
  advance(dt: number): number {
    if (!(dt > 0)) return 0;
    this.acc += dt;
    let n = Math.floor(this.acc / this.step);
    if (n > this.maxSteps) {
      n = this.maxSteps;
      this.acc = 0;
      return n;
    }
    this.acc -= n * this.step;
    return n;
  }

  /** Fraction of a step left in the accumulator (render blend factor). */
  get alpha(): number {
    return Math.min(1, Math.max(0, this.acc / this.step));
  }

  reset(): void {
    this.acc = 0;
  }
}
