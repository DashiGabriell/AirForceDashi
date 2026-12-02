import type { Basis } from "../math/basis";
import type { Vec3 } from "../math/vec3";
import type { JetKinematics, JetSimState, JetSimulation } from "../jet/JetSimulation";

/** Position error (m) the client tolerates before rewinding. */
export const RECONCILE_POS_EPS = 0.05;
/** Orientation error (1 - |dot| of nose vectors) tolerated before rewinding. */
export const RECONCILE_NOSE_EPS = 1e-5;
/** Predicted ticks kept; older ones can no longer be corrected. ~4 s at 30 Hz. */
const MAX_HISTORY = 120;

interface Entry<I> {
  seq: number;
  input: I;
  state: JetSimState;
}

export interface AuthoritativeJet {
  position: Vec3;
  basis: Basis;
  velocity: Vec3;
  kinematics?: JetKinematics;
}

export interface ReconcileResult {
  /** Distance between prediction and server at the acked tick, metres. */
  error: number;
  /** True when the jet was rewound and the pending inputs replayed. */
  corrected: boolean;
  /** Inputs replayed after the correction. */
  replayed: number;
}

/**
 * Client-side prediction for the local jet. After each fixed step the caller
 * records (input, resulting state). When the server acks a seq, the predicted
 * state for that seq is compared with the server's; on a mismatch the jet is
 * rewound to it, snapped to the server, and every later input is re-simulated
 * with `replay` (the same step function the client runs every tick).
 */
export class JetPredictor<I extends { seq: number }> {
  private history: Entry<I>[] = [];
  private lastAck = 0;

  get pending(): number {
    return this.history.length;
  }

  record(jet: JetSimulation, input: I): void {
    const recycled = this.history.length >= MAX_HISTORY ? this.history.shift()!.state : undefined;
    this.history.push({ seq: input.seq, input, state: jet.saveState(recycled) });
  }

  reconcile(
    jet: JetSimulation,
    ack: number,
    server: AuthoritativeJet,
    replay: (input: I) => void,
  ): ReconcileResult {
    const none = { error: 0, corrected: false, replayed: 0 };
    if (ack <= this.lastAck) return none;
    this.lastAck = ack;
    let i = 0;
    while (i < this.history.length && this.history[i]!.seq < ack) i++;
    this.history.splice(0, i);
    const at = this.history[0];
    if (!at || at.seq !== ack) return none;

    const predicted = at.state;
    const error = predicted.position.clone().addScaled(server.position, -1).length();
    const pn = predicted.basis.nose().normalized();
    const sn = server.basis.nose().normalized();
    const noseErr = 1 - Math.abs(pn.dot(sn));
    this.history.shift();
    if (error <= RECONCILE_POS_EPS && noseErr <= RECONCILE_NOSE_EPS) return { ...none, error };

    jet.loadState(predicted);
    jet.applyAuthoritative(server.position, server.basis, server.velocity, server.kinematics);
    for (const e of this.history) {
      replay(e.input);
      jet.saveState(e.state);
    }
    return { error, corrected: true, replayed: this.history.length };
  }

  reset(): void {
    this.history = [];
    this.lastAck = 0;
  }
}
