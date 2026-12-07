import { describe, expect, it } from "vitest";
import { SIM_HZ, type KillcamClip } from "@afd/net-protocol";
import {
  SLOW_AFTER_SEC,
  SLOW_BEFORE_SEC,
  SLOW_SPEED,
  planTimeline,
  speedAt,
  tickAt,
  timelineLength,
} from "./killcamTimeline";

/** 5 s before and 1 s after a kill on tick 1000. */
const clip = {
  kill: { killerId: "k", victimId: "me", weaponId: "w", time: 30, tick: 1000 },
  killTick: 1000,
  fromTick: 1000 - 5 * SIM_HZ,
  toTick: 1000 + SIM_HZ,
  snaps: [],
} satisfies KillcamClip;

const slowWall = (SLOW_BEFORE_SEC + SLOW_AFTER_SEC) / SLOW_SPEED;
const fullLength = 6 - (SLOW_BEFORE_SEC + SLOW_AFTER_SEC) + slowWall;

describe("killcam timeline", () => {
  it("plays the whole clip with slow motion around the kill when there is time", () => {
    const t = planTimeline(clip, 99);
    expect(t.startTick).toBe(clip.fromTick);
    expect(t.endTick).toBe(clip.toTick);
    expect(t.slowFrom).toBeCloseTo(1000 - SLOW_BEFORE_SEC * SIM_HZ);
    expect(t.slowTo).toBeCloseTo(1000 + SLOW_AFTER_SEC * SIM_HZ);
    expect(timelineLength(t)).toBeCloseTo(fullLength, 6);
  });

  it("maps real time to ticks: normal, slowed, normal, then holds at the end", () => {
    const t = planTimeline(clip, 99);
    expect(tickAt(t, 0)).toBe(clip.fromTick);
    expect(tickAt(t, 1)).toBeCloseTo(clip.fromTick + SIM_HZ);
    const lead = (t.slowFrom - t.startTick) / SIM_HZ;
    // One real second into the slow window moves SLOW_SPEED seconds of replay.
    expect(tickAt(t, lead + 1)).toBeCloseTo(t.slowFrom + SIM_HZ * SLOW_SPEED);
    expect(speedAt(t, 1000)).toBe(SLOW_SPEED);
    expect(speedAt(t, clip.fromTick)).toBe(1);
    expect(tickAt(t, timelineLength(t))).toBeCloseTo(clip.toTick);
    expect(tickAt(t, 999)).toBe(clip.toTick);
    // Monotonic.
    let prev = -Infinity;
    for (let w = 0; w <= fullLength; w += 0.05) {
      const k = tickAt(t, w);
      expect(k).toBeGreaterThanOrEqual(prev);
      prev = k;
    }
  });

  it("cuts the run-up, never the kill, to fit the respawn", () => {
    const t = planTimeline(clip, 5);
    expect(timelineLength(t)).toBeCloseTo(5, 6);
    expect(t.startTick).toBeGreaterThan(clip.fromTick);
    expect(t.slowSpeed).toBe(SLOW_SPEED);
    expect(t.endTick).toBe(clip.toTick);
  });

  it("drops the slow motion when even the kill would not fit", () => {
    const t = planTimeline(clip, 1.5);
    expect(t.slowSpeed).toBe(1);
    expect(timelineLength(t)).toBeCloseTo(1.5, 6);
    expect(t.endTick).toBe(clip.toTick);
    expect(planTimeline(clip, -1).startTick).toBe(clip.toTick);
  });
});
