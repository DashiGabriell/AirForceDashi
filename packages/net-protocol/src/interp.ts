import type { JetSnapshot, PlayerId, Snapshot } from "./index";
import { INTERP_DELAY_MS, SIM_DT } from "./index";

/** A remote jet as it should be drawn this frame. */
export interface JetPose {
  id: PlayerId;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  flags: number;
  health: number;
}

/** Snapshots kept: ~1 s at 30 Hz. */
const KEEP = 32;
/** Max extrapolation past the newest snapshot before holding still, ms. */
const MAX_EXTRAPOLATE_MS = 120;
/** How fast the clock offset may grow back after a fast packet (per snapshot). */
const OFFSET_RELAX = 0.02;

interface Entry {
  tick: number;
  jets: Map<PlayerId, JetSnapshot>;
}

/**
 * Remote-jet interpolation. Snapshots are stamped with the server tick; the
 * buffer maps local time to server ticks and renders INTERP_DELAY_MS in the
 * past, so there are (almost) always two snapshots to blend between.
 *
 * Clock: offset = receiveTime − tick·step. Packets that arrive early pull the
 * offset down at once (least-delayed path wins); late ones only relax it up
 * slowly, so jitter does not shake the render clock.
 */
export class SnapshotBuffer {
  private readonly entries: Entry[] = [];
  private offset: number | null = null;
  private readonly stepMs = SIM_DT * 1000;

  constructor(private readonly delayMs = INTERP_DELAY_MS) {}

  push(snap: Snapshot, recvMs: number): void {
    const last = this.entries[this.entries.length - 1];
    if (last && snap.tick <= last.tick) return;
    const jets = new Map<PlayerId, JetSnapshot>();
    for (const j of snap.jets) jets.set(j.id, j);
    this.entries.push({ tick: snap.tick, jets });
    if (this.entries.length > KEEP) this.entries.shift();
    const observed = recvMs - snap.tick * this.stepMs;
    if (this.offset === null || observed < this.offset) this.offset = observed;
    else this.offset += (observed - this.offset) * OFFSET_RELAX;
  }

  /** Server tick (fractional) to draw at local time `nowMs`. */
  renderTick(nowMs: number): number {
    if (this.offset === null) return 0;
    return (nowMs - this.offset - this.delayMs) / this.stepMs;
  }

  /** Interpolated poses of every jet except `skip` (the local, predicted one). */
  sample(nowMs: number, skip?: PlayerId): JetPose[] {
    const n = this.entries.length;
    if (!n) return [];
    const t = this.renderTick(nowMs);
    let a = this.entries[0]!;
    let b = a;
    if (t <= a.tick) {
      b = a;
    } else {
      for (let i = 1; i < n; i++) {
        const e = this.entries[i]!;
        if (e.tick >= t) {
          a = this.entries[i - 1]!;
          b = e;
          break;
        }
        a = e;
        b = e;
      }
    }
    const out: JetPose[] = [];
    if (a === b) {
      // Past the newest snapshot: dead-reckon a little on velocity, then hold.
      const aheadMs = Math.min(MAX_EXTRAPOLATE_MS, Math.max(0, (t - a.tick) * this.stepMs));
      const dt = aheadMs / 1000;
      for (const j of a.jets.values()) {
        if (j.id === skip) continue;
        out.push({
          ...pose(j),
          px: j.px + j.vx * dt,
          py: j.py + j.vy * dt,
          pz: j.pz + j.vz * dt,
        });
      }
      return out;
    }
    const k = (t - a.tick) / (b.tick - a.tick);
    for (const jb of b.jets.values()) {
      if (jb.id === skip) continue;
      const ja = a.jets.get(jb.id);
      out.push(ja ? blend(ja, jb, k) : pose(jb));
    }
    return out;
  }

  clear(): void {
    this.entries.length = 0;
    this.offset = null;
  }
}

/** A snapshot jet as a drawable pose. */
export function pose(j: JetSnapshot): JetPose {
  return {
    id: j.id,
    px: j.px,
    py: j.py,
    pz: j.pz,
    qx: j.qx,
    qy: j.qy,
    qz: j.qz,
    qw: j.qw,
    vx: j.vx,
    vy: j.vy,
    vz: j.vz,
    flags: j.flags,
    health: j.health,
  };
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Position/velocity lerp + quaternion nlerp along the short arc (33 ms apart). */
export function blend(a: JetSnapshot, b: JetSnapshot, k: number): JetPose {
  const sign = a.qx * b.qx + a.qy * b.qy + a.qz * b.qz + a.qw * b.qw < 0 ? -1 : 1;
  let qx = lerp(a.qx, b.qx * sign, k);
  let qy = lerp(a.qy, b.qy * sign, k);
  let qz = lerp(a.qz, b.qz * sign, k);
  let qw = lerp(a.qw, b.qw * sign, k);
  const len = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= len;
  qy /= len;
  qz /= len;
  qw /= len;
  return {
    id: b.id,
    px: lerp(a.px, b.px, k),
    py: lerp(a.py, b.py, k),
    pz: lerp(a.pz, b.pz, k),
    qx,
    qy,
    qz,
    qw,
    vx: lerp(a.vx, b.vx, k),
    vy: lerp(a.vy, b.vy, k),
    vz: lerp(a.vz, b.vz, k),
    flags: k < 0.5 ? a.flags : b.flags,
    health: lerp(a.health, b.health, k),
  };
}
