import { describe, expect, it } from "vitest";
import { SnapshotBuffer } from "./interp";
import { SIM_DT, type JetSnapshot, type Snapshot } from "./index";

const STEP = SIM_DT * 1000;

function jet(id: string, px: number, vx = 300): JetSnapshot {
  return {
    id,
    px,
    py: 2200,
    pz: 0,
    qx: 0,
    qy: 0,
    qz: 0,
    qw: 1,
    vx,
    vy: 0,
    vz: 0,
    speed: 300,
    sx: 0,
    sy: 0,
    roll: -1,
    health: 1,
    flags: 0,
    missiles: 4,
    flares: 6,
    respawn: 0,
    kills: 0,
    deaths: 0,
    gunAmmo: 480,
    lockId: "",
    lockProgress: 0,
  };
}

/** Jet "r" moves 10 m per tick; jet "me" is the local player. */
const snap = (tick: number): Snapshot => ({
  tick,
  ack: 0,
  jets: [jet("r", tick * 10), jet("me", 0)],
  missiles: [],
  score: [0, 0],
  timeLeft: 600,
});

describe("SnapshotBuffer", () => {
  it("renders 100 ms in the past, blending between snapshots", () => {
    const buf = new SnapshotBuffer(100);
    // Snapshots arrive with a steady 40 ms latency.
    for (let k = 0; k <= 30; k++) buf.push(snap(k), k * STEP + 40);
    const now = 30 * STEP + 40;
    const poses = buf.sample(now, "me");
    expect(poses.map((p) => p.id)).toEqual(["r"]);
    // 100 ms = 3 ticks back from the newest (tick 30) → tick 27 → x = 270.
    expect(poses[0]!.px).toBeCloseTo(270, 5);
    // Halfway between two ticks.
    expect(buf.sample(now + STEP / 2, "me")[0]!.px).toBeCloseTo(275, 5);
  });

  it("is not shaken by jitter: late packets barely move the clock", () => {
    const buf = new SnapshotBuffer(100);
    for (let k = 0; k <= 30; k++) {
      const jitter = k % 3 === 0 ? 60 : 0;
      buf.push(snap(k), k * STEP + 40 + jitter);
    }
    const t = buf.renderTick(30 * STEP + 40);
    expect(t).toBeGreaterThan(26.5);
    expect(t).toBeLessThan(27.5);
  });

  it("extrapolates briefly past the newest snapshot, then holds", () => {
    const buf = new SnapshotBuffer(0);
    buf.push(snap(0), 0);
    buf.push(snap(1), STEP);
    // 50 ms after tick 1 with no new data: 300 m/s × 0.05 s = 15 m ahead.
    expect(buf.sample(STEP + 50)[0]!.px).toBeCloseTo(10 + 15, 5);
    // Way later: capped at 120 ms of dead reckoning.
    expect(buf.sample(STEP + 5000)[0]!.px).toBeCloseTo(10 + 36, 5);
  });

  it("takes the short arc when blending quaternions", () => {
    const buf = new SnapshotBuffer(0);
    const a = jet("r", 0);
    const b = { ...jet("r", 0), qw: -1 }; // same rotation, opposite sign
    buf.push({ tick: 0, ack: 0, jets: [a], missiles: [], score: [0, 0], timeLeft: 0 }, 0);
    buf.push({ tick: 1, ack: 0, jets: [b], missiles: [], score: [0, 0], timeLeft: 0 }, STEP);
    const p = buf.sample(STEP / 2)[0]!;
    expect(Math.abs(p.qw)).toBeCloseTo(1, 6);
  });

  it("drops out-of-order snapshots", () => {
    const buf = new SnapshotBuffer(0);
    buf.push(snap(5), 5 * STEP);
    buf.push(snap(4), 5 * STEP + 1);
    expect(buf.sample(5 * STEP)[0]!.px).toBeCloseTo(50, 5);
  });
});
