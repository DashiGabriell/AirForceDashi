import { SIM_HZ, type KillcamClip } from "@afd/net-protocol";

/** Slow motion starts this long before the kill, seconds of replay. */
export const SLOW_BEFORE_SEC = 0.25;
/** …and lasts until this long after it. */
export const SLOW_AFTER_SEC = 0.35;
/** Playback speed inside the slow-motion window. */
export const SLOW_SPEED = 0.4;

/**
 * How a killcam clip maps to real time: normal speed, a slow-motion window
 * around the kill, normal speed again. Ticks are server ticks.
 */
export interface KillcamTimeline {
  /** First tick played (later than the clip's start when the budget is short). */
  startTick: number;
  /** Slow-motion window [slowFrom, slowTo). */
  slowFrom: number;
  slowTo: number;
  endTick: number;
  /** Speed inside the window (1 = no slow motion). */
  slowSpeed: number;
}

const wallOf = (ticks: number, speed = 1) => ticks / SIM_HZ / speed;

/** Real seconds the whole timeline takes. */
export function timelineLength(t: KillcamTimeline): number {
  return (
    wallOf(t.slowFrom - t.startTick) +
    wallOf(t.slowTo - t.slowFrom, t.slowSpeed) +
    wallOf(t.endTick - t.slowTo)
  );
}

/**
 * Plans the playback of `clip` in at most `budgetSec` real seconds (the time
 * left before the respawn). The replay is cut from the start, never at the
 * kill; if even the kill does not fit in slow motion, it plays at normal speed.
 */
export function planTimeline(clip: KillcamClip, budgetSec: number): KillcamTimeline {
  const endTick = clip.toTick;
  const kill = Math.min(endTick, Math.max(clip.fromTick, clip.killTick));
  const slowFrom = Math.max(clip.fromTick, kill - SLOW_BEFORE_SEC * SIM_HZ);
  const slowTo = Math.min(endTick, kill + SLOW_AFTER_SEC * SIM_HZ);
  const budget = Math.max(0, budgetSec);
  const tail = wallOf(slowTo - slowFrom, SLOW_SPEED) + wallOf(endTick - slowTo);
  if (tail <= budget) {
    // Spend what is left before the slow window on the run-up.
    const lead = Math.min(slowFrom - clip.fromTick, (budget - tail) * SIM_HZ);
    return { startTick: slowFrom - lead, slowFrom, slowTo, endTick, slowSpeed: SLOW_SPEED };
  }
  const startTick = Math.max(clip.fromTick, endTick - budget * SIM_HZ);
  return { startTick, slowFrom: startTick, slowTo: startTick, endTick, slowSpeed: 1 };
}

/** Server tick shown `wallSec` real seconds into the playback (clamped to the end). */
export function tickAt(t: KillcamTimeline, wallSec: number): number {
  let w = Math.max(0, wallSec);
  const lead = wallOf(t.slowFrom - t.startTick);
  if (w <= lead) return t.startTick + w * SIM_HZ;
  w -= lead;
  const slow = wallOf(t.slowTo - t.slowFrom, t.slowSpeed);
  if (w <= slow) return t.slowFrom + w * SIM_HZ * t.slowSpeed;
  w -= slow;
  return Math.min(t.endTick, t.slowTo + w * SIM_HZ);
}

/** Playback speed at server tick `tick` (for effects that should slow down too). */
export function speedAt(t: KillcamTimeline, tick: number): number {
  return tick >= t.slowFrom && tick < t.slowTo ? t.slowSpeed : 1;
}
