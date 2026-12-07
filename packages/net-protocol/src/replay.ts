import type { KillEvent, MissileSnapshot, PlayerId, Snapshot } from "./index";
import { SIM_HZ } from "./index";
import { blend, pose, type JetPose } from "./interp";

/** Killcam: seconds of replay before the kill. */
export const KILLCAM_BEFORE_SEC = 5;
/** Killcam: seconds of replay after the kill (the explosion). */
export const KILLCAM_AFTER_SEC = 1;
/** History kept, seconds: the clip window plus slack for late packets. */
const KEEP_SEC = KILLCAM_BEFORE_SEC + KILLCAM_AFTER_SEC + 2;

/** The few seconds around the local player's death, server snapshots only. */
export interface KillcamClip {
  kill: KillEvent;
  /** Server tick of the kill. */
  killTick: number;
  /** First and last tick of the replay (inclusive). */
  fromTick: number;
  toTick: number;
  /** Snapshots in tick order, all within [fromTick, toTick]. */
  snaps: readonly Snapshot[];
}

/** Everything drawn at one (fractional) tick of a replay. */
export interface ReplayFrame {
  tick: number;
  /** Every jet, the victim included. */
  jets: JetPose[];
  missiles: MissileSnapshot[];
}

/**
 * Keeps the last seconds of server snapshots and, when the local player is
 * shot down, cuts the killcam clip once the snapshots after the kill are in.
 * Pure and tick-based (no timers), so it is tested on its own.
 */
export class ReplayRecorder {
  private readonly snaps: Snapshot[] = [];
  private pending: { kill: KillEvent; killTick: number } | null = null;

  constructor(public selfId: PlayerId) {}

  /** Adds a snapshot; returns the clip when this one completes it. */
  push(snap: Snapshot): KillcamClip | null {
    const last = this.snaps[this.snaps.length - 1];
    if (last && snap.tick <= last.tick) return null;
    this.snaps.push(snap);
    const oldest = snap.tick - KEEP_SEC * SIM_HZ;
    while (this.snaps.length && this.snaps[0]!.tick < oldest) this.snaps.shift();
    const p = this.pending;
    if (!p || snap.tick < p.killTick + KILLCAM_AFTER_SEC * SIM_HZ) return null;
    this.pending = null;
    return this.clip(p.kill, p.killTick);
  }

  /**
   * A kill event. Only our own death by someone else's hand starts a clip
   * (a crash has nobody to film). A newer death replaces a pending one.
   */
  onKill(kill: KillEvent): void {
    if (kill.victimId !== this.selfId) return;
    if (!kill.killerId || kill.killerId === this.selfId) {
      this.pending = null;
      return;
    }
    const newest = this.snaps[this.snaps.length - 1]?.tick ?? 0;
    this.pending = { kill, killTick: kill.tick ?? newest };
  }

  clear(): void {
    this.snaps.length = 0;
    this.pending = null;
  }

  private clip(kill: KillEvent, killTick: number): KillcamClip | null {
    const fromTick = killTick - KILLCAM_BEFORE_SEC * SIM_HZ;
    const toTick = killTick + KILLCAM_AFTER_SEC * SIM_HZ;
    const snaps = this.snaps.filter((s) => s.tick >= fromTick && s.tick <= toTick);
    // Under ~1 s of history (joined late, long stall): nothing worth replaying.
    if (snaps.length < 2 || snaps[snaps.length - 1]!.tick - snaps[0]!.tick < SIM_HZ) {
      return null;
    }
    return {
      kill,
      killTick,
      fromTick: snaps[0]!.tick,
      toTick: snaps[snaps.length - 1]!.tick,
      snaps,
    };
  }
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Jets and missiles of `clip` at fractional server tick `tick` (clamped to the clip). */
export function sampleClip(clip: KillcamClip, tick: number): ReplayFrame {
  const s = clip.snaps;
  const t = Math.min(clip.toTick, Math.max(clip.fromTick, tick));
  let i = 1;
  while (i < s.length - 1 && s[i]!.tick < t) i++;
  const a = s[i - 1]!;
  const b = s[i]!;
  const k = b.tick > a.tick ? Math.min(1, Math.max(0, (t - a.tick) / (b.tick - a.tick))) : 1;

  const jets: JetPose[] = [];
  const near = k < 0.5 ? a : b;
  for (const jb of b.jets) {
    const ja = a.jets.find((j) => j.id === jb.id);
    if (ja) jets.push(blend(ja, jb, k));
    else if (near === b) jets.push(pose(jb));
  }
  if (near === a) {
    for (const ja of a.jets) if (!b.jets.some((j) => j.id === ja.id)) jets.push(pose(ja));
  }

  // Missiles in both snapshots glide; one that appears or vanishes switches at mid-step.
  const missiles: MissileSnapshot[] = [];
  for (const mb of b.missiles) {
    const ma = a.missiles.find((m) => m.id === mb.id);
    if (ma) {
      missiles.push({
        ...mb,
        px: lerp(ma.px, mb.px, k),
        py: lerp(ma.py, mb.py, k),
        pz: lerp(ma.pz, mb.pz, k),
        vx: lerp(ma.vx, mb.vx, k),
        vy: lerp(ma.vy, mb.vy, k),
        vz: lerp(ma.vz, mb.vz, k),
      });
    } else if (near === b) missiles.push(mb);
  }
  if (near === a) {
    for (const ma of a.missiles) if (!b.missiles.some((m) => m.id === ma.id)) missiles.push(ma);
  }
  return { tick: t, jets, missiles };
}
