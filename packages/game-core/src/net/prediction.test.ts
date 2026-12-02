import { describe, expect, it } from "vitest";
import { JetSimulation } from "../jet/JetSimulation";
import { Vec3 } from "../math/vec3";
import { JetPredictor } from "./prediction";

const DT = 1 / 30;
interface Frame {
  seq: number;
  bank: number;
  pitch: number;
}

function step(jet: JetSimulation, f: Frame) {
  jet.updateInput(DT, f.bank, f.pitch, false, false);
  jet.integrate(DT);
  jet.containBox(16000, 1800, DT);
  jet.tickTelemetry(DT);
}

function fresh() {
  const jet = new JetSimulation();
  jet.resetPose(new Vec3(0, 2200, -4000), Math.PI);
  return jet;
}

const frames: Frame[] = Array.from({ length: 40 }, (_, i) => ({
  seq: i + 1,
  bank: Math.sin(i * 0.2) * 0.8,
  pitch: i < 20 ? -0.5 : 0.4,
}));

describe("JetPredictor", () => {
  it("saveState/loadState restores the sim exactly", () => {
    const a = fresh();
    for (const f of frames.slice(0, 10)) step(a, f);
    const snap = a.saveState();
    for (const f of frames.slice(10, 20)) step(a, f);
    const after = a.position.clone();
    a.loadState(snap);
    for (const f of frames.slice(10, 20)) step(a, f);
    expect(a.position).toEqual(after);
  });

  it("does nothing while prediction matches the server", () => {
    const client = fresh();
    const server = fresh();
    const p = new JetPredictor<Frame>();
    for (const f of frames.slice(0, 10)) {
      step(client, f);
      p.record(client, f);
      step(server, f);
    }
    const r = p.reconcile(client, 10, server, (f) => step(client, f));
    expect(r.corrected).toBe(false);
    expect(r.error).toBe(0);
  });

  it("rewinds and replays when the server disagrees, ending where the server will", () => {
    const client = fresh();
    const server = fresh();
    const p = new JetPredictor<Frame>();
    // Server missed input 5 and repeated input 4 instead (late packet).
    for (const f of frames) {
      step(client, f);
      p.record(client, f);
    }
    for (const f of frames.slice(0, 20)) {
      step(server, f.seq === 5 ? { ...frames[3]!, seq: 5 } : f);
    }
    const auth = {
      position: server.position,
      basis: server.basis,
      velocity: server.velocity,
      kinematics: server.getKinematics(),
    };
    const r = p.reconcile(client, 20, auth, (f) => step(client, f));
    expect(r.corrected).toBe(true);
    expect(r.error).toBeGreaterThan(0);
    expect(r.replayed).toBe(20);
    // Server keeps going with the real inputs 21..40: client must now agree exactly.
    for (const f of frames.slice(20)) step(server, f);
    expect(client.position.x).toBeCloseTo(server.position.x, 6);
    expect(client.position.y).toBeCloseTo(server.position.y, 6);
    expect(client.position.z).toBeCloseTo(server.position.z, 6);
  });

  it("ignores stale acks", () => {
    const client = fresh();
    const p = new JetPredictor<Frame>();
    for (const f of frames.slice(0, 5)) {
      step(client, f);
      p.record(client, f);
    }
    const far = fresh();
    far.position.set(999, 999, 999);
    expect(p.reconcile(client, 3, far, () => {}).corrected).toBe(true);
    expect(p.reconcile(client, 2, far, () => {}).corrected).toBe(false);
  });
});
