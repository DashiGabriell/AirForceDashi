import { describe, expect, it } from "vitest";
import {
  Btn,
  decodeClient,
  decodeServer,
  encodeClient,
  encodeServer,
  makeRoomCode,
  ROOM_CODE_LENGTH,
  SIM_HZ,
  type JetSnapshot,
} from "./index";

const jet: JetSnapshot = {
  id: "p1",
  px: 1234.5678,
  py: 2200.001,
  pz: -4000.129,
  qx: 0.123456,
  qy: -0.5,
  qz: 0,
  qw: 0.857,
  vx: 0,
  vy: -1.5,
  vz: -310.444,
  speed: 312.5,
  sx: 0.25,
  sy: -0.1,
  roll: -1,
  health: 1,
  flags: 3,
};

describe("net-protocol", () => {
  it("round-trips a snapshot with rounding", () => {
    const raw = encodeServer({ t: "snap", snap: { tick: 42, ack: 7, jets: [jet] } });
    const msg = decodeServer(raw);
    expect(msg?.t).toBe("snap");
    if (msg?.t !== "snap") return;
    expect(msg.snap.tick).toBe(42);
    expect(msg.snap.ack).toBe(7);
    const j = msg.snap.jets[0]!;
    expect(j.id).toBe("p1");
    expect(j.px).toBeCloseTo(1234.57, 2);
    expect(j.qx).toBeCloseTo(0.1235, 4);
    expect(j.flags).toBe(3);
  });

  it("round-trips and clamps input frames", () => {
    const raw = encodeClient({
      t: "input",
      frames: [{ seq: 5, bank: 0.25, pitch: -1, buttons: Btn.FIRE | Btn.AFTERBURNER }],
    });
    expect(decodeClient(raw)).toEqual({
      t: "input",
      frames: [{ seq: 5, bank: 0.25, pitch: -1, buttons: Btn.FIRE | Btn.AFTERBURNER }],
    });
    const cheat = decodeClient(JSON.stringify({ t: "input", f: [[1, 9, -9, 0]] }));
    expect(cheat).toEqual({ t: "input", frames: [{ seq: 1, bank: 1, pitch: -1, buttons: 0 }] });
  });

  it("rejects malformed client frames", () => {
    expect(decodeClient("not json")).toBeNull();
    expect(decodeClient(JSON.stringify({ t: "nope" }))).toBeNull();
    expect(decodeClient(JSON.stringify({ t: "create", teamSize: 3 }))).toBeNull();
    expect(decodeClient(JSON.stringify({ t: "input", f: [[1, "x", 0, 0]] }))).toBeNull();
    const flood = Array.from({ length: SIM_HZ + 1 }, (_, i) => [i, 0, 0, 0]);
    expect(decodeClient(JSON.stringify({ t: "input", f: flood }))).toBeNull();
    expect(decodeClient("x".repeat(20000))).toBeNull();
  });

  it("sanitizes hello and join", () => {
    const hello = decodeClient(
      encodeClient({
        t: "hello",
        v: 1,
        token: null,
        callsign: "A-VERY-LONG-CALLSIGN-NAME",
        aircraft: 3.7,
        skinId: "factory",
        aaWeaponId: "aim-9-sidewinder",
        agWeaponId: "jdam",
      }),
    );
    expect(hello).toMatchObject({ t: "hello", callsign: "A-VERY-LONG-CALL", aircraft: 3 });
    expect(decodeClient(JSON.stringify({ t: "join", code: "ab3cdzz" }))).toEqual({
      t: "join",
      code: "AB3CD",
    });
  });

  it("makes readable room codes", () => {
    const code = makeRoomCode();
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]+$/);
  });
});
