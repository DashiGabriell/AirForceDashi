import { describe, expect, it } from "vitest";
import {
  KILLCAM_AFTER_SEC,
  KILLCAM_BEFORE_SEC,
  ReplayRecorder,
  sampleClip,
} from "./replay";
import { SIM_HZ, type JetSnapshot, type KillEvent, type Snapshot } from "./index";

function jet(id: string, px: number): JetSnapshot {
  return {
    id, px, py: 2000, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 300, vy: 0, vz: 0,
    speed: 300, sx: 0, sy: 0, roll: -1, health: 1, flags: 0, missiles: 4, flares: 6,
    respawn: 0, kills: 0, deaths: 0, gunAmmo: 480, lockId: "", lockProgress: 0,
  };
}

/** Killer "k" flies 10 m per tick; a missile (id 7) exists on ticks 100..149. */
const snap = (tick: number): Snapshot => ({
  tick,
  ack: 0,
  jets: [jet("k", tick * 10), jet("me", 0)],
  missiles:
    tick >= 100 && tick < 150
      ? [{ id: 7, owner: "k", target: "me", px: tick * 20, py: 2000, pz: 0, vx: 600, vy: 0, vz: 0 }]
      : [],
  score: [0, 0],
  timeLeft: 600,
});

const kill = (over: Partial<KillEvent> = {}): KillEvent => ({
  killerId: "k",
  victimId: "me",
  weaponId: "aim-9-sidewinder",
  time: 10,
  tick: 300,
  ...over,
});

describe("ReplayRecorder", () => {
  it("cuts 5 s before and 1 s after our death once the after-snapshots are in", () => {
    const rec = new ReplayRecorder("me");
    for (let t = 0; t <= 300; t++) expect(rec.push(snap(t))).toBeNull();
    rec.onKill(kill());
    const after = 300 + KILLCAM_AFTER_SEC * SIM_HZ;
    for (let t = 301; t < after; t++) expect(rec.push(snap(t))).toBeNull();
    const clip = rec.push(snap(after))!;
    expect(clip).not.toBeNull();
    expect(clip.killTick).toBe(300);
    expect(clip.fromTick).toBe(300 - KILLCAM_BEFORE_SEC * SIM_HZ);
    expect(clip.toTick).toBe(after);
    expect(clip.snaps.length).toBe(clip.toTick - clip.fromTick + 1);
    // Only once.
    expect(rec.push(snap(after + 1))).toBeNull();
  });

  it("ignores other players' deaths, crashes and self-kills", () => {
    const rec = new ReplayRecorder("me");
    for (let t = 0; t <= 300; t++) rec.push(snap(t));
    rec.onKill(kill({ victimId: "x" }));
    rec.onKill(kill({ killerId: null, weaponId: "" }));
    rec.onKill(kill({ killerId: "me" }));
    for (let t = 301; t <= 400; t++) expect(rec.push(snap(t))).toBeNull();
  });

  it("falls back to the newest snapshot when the server sent no tick", () => {
    const rec = new ReplayRecorder("me");
    for (let t = 0; t <= 250; t++) rec.push(snap(t));
    const { tick: _omit, ...noTick } = kill();
    rec.onKill(noTick);
    let clip = null;
    for (let t = 251; !clip && t < 400; t++) clip = rec.push(snap(t));
    expect(clip!.killTick).toBe(250);
  });

  it("cuts a short clip from what it has, and none under a second", () => {
    const rec = new ReplayRecorder("me");
    for (let t = 295; t <= 300; t++) rec.push(snap(t));
    rec.onKill(kill());
    let clip = null;
    for (let t = 301; t <= 330; t++) clip ??= rec.push(snap(t));
    // 295..330 is just over a second: still a (short) clip.
    expect(clip!.fromTick).toBe(295);
    const rec2 = new ReplayRecorder("me");
    rec2.onKill(kill({ tick: 300 }));
    for (let t = 310; t <= 340; t++) expect(rec2.push(snap(t))).toBeNull();
  });
});

describe("sampleClip", () => {
  // Killed on tick 130: the clip spans ticks 0..160.
  const rec = new ReplayRecorder("me");
  let clip = null;
  for (let t = 0; !clip && t <= 400; t++) {
    if (t === 131) rec.onKill(kill({ tick: 130 }));
    clip = rec.push(snap(t));
  }
  const c2 = clip;

  it("blends jets between snapshots", () => {
    const f = sampleClip(c2!, 120.5);
    expect(f.jets.find((j) => j.id === "k")!.px).toBeCloseTo(1205, 5);
    expect(f.jets.map((j) => j.id).sort()).toEqual(["k", "me"]);
  });

  it("glides missiles and drops them once gone", () => {
    expect(sampleClip(c2!, 120.5).missiles[0]!.px).toBeCloseTo(2410, 5);
    expect(sampleClip(c2!, 149.2).missiles).toHaveLength(1);
    expect(sampleClip(c2!, 149.8).missiles).toHaveLength(0);
    expect(sampleClip(c2!, 99.2).missiles).toHaveLength(0);
    expect(sampleClip(c2!, 99.8).missiles).toHaveLength(1);
  });

  it("clamps to the clip", () => {
    expect(sampleClip(c2!, -50).tick).toBe(c2!.fromTick);
    expect(sampleClip(c2!, 9999).tick).toBe(c2!.toTick);
  });
});
