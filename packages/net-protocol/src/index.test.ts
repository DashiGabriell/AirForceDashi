import { describe, expect, it } from "vitest";
import {
  Btn,
  JetFlag,
  PROTOCOL_VERSION,
  decodeClient,
  MAX_RTC_DATA,
  decodeServer,
  encodeClient,
  encodeServer,
  makeRoomCode,
  quantizeInput,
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
  missiles: 4,
  flares: 6,
  respawn: 0,
  kills: 2,
  deaths: 1,
  lockId: "p2",
  lockProgress: 0.666,
  gunAmmo: 412,
};

describe("net-protocol", () => {
  it("round-trips a snapshot with rounding", () => {
    const raw = encodeServer({
      t: "snap",
      snap: {
        tick: 42,
        ack: 7,
        jets: [jet],
        missiles: [
          { id: 9, owner: "p1", target: "p2", px: 1.234, py: 2, pz: 3, vx: 10, vy: 0, vz: -1300.444 },
        ],
        score: [3, 1],
        timeLeft: 431.2,
      },
    });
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
    expect(j.missiles).toBe(4);
    expect(j.kills).toBe(2);
    expect(j.lockId).toBe("p2");
    expect(j.lockProgress).toBeCloseTo(0.67, 2);
    expect(j.gunAmmo).toBe(412);
    expect(msg.snap.missiles).toEqual([
      { id: 9, owner: "p1", target: "p2", px: 1.23, py: 2, pz: 3, vx: 10, vy: 0, vz: -1300.44 },
    ]);
    expect(msg.snap.score).toEqual([3, 1]);
    expect(msg.snap.timeLeft).toBe(432);
  });

  it("drops malformed packed jets and missiles", () => {
    const msg = decodeServer(
      JSON.stringify({ t: "snap", k: 1, a: 0, j: [["x", 1, 2]], m: [[1, "a"]], s: [1, 2], l: 9 }),
    );
    expect(msg?.t).toBe("snap");
    if (msg?.t !== "snap") return;
    expect(msg.snap.jets).toEqual([]);
    expect(msg.snap.missiles).toEqual([]);
  });

  it("passes kill and end events through", () => {
    const kill = { t: "kill" as const, kill: { killerId: "a", victimId: "b", weaponId: "aim120", time: 12 } };
    expect(decodeServer(encodeServer(kill))).toEqual(kill);
    const end = {
      t: "end" as const,
      result: {
        matchId: "m-1",
        winner: 0 as const,
        reason: "kills" as const,
        score: [10, 4] as [number, number],
        durationSec: 300,
        players: [{ id: "a", callsign: "A", team: 0 as const, kills: 10, deaths: 4, abandoned: false }],
      },
    };
    expect(decodeServer(encodeServer(end))).toEqual(end);
  });

  it("round-trips the reward and a resumed welcome", () => {
    const reward = {
      t: "reward" as const,
      reward: { matchId: "m-1", won: true, credits: 190, xp: 145, penalty: 0, balance: 690 },
    };
    expect(decodeServer(encodeServer(reward))).toEqual(reward);
    const welcome = { t: "welcome" as const, id: "p", simHz: 30, resumed: true };
    expect(decodeServer(encodeServer(welcome))).toEqual(welcome);
  });

  it("parses the avatar in hello and the in-room loadout, clamped", () => {
    const base = {
      t: "hello",
      v: 3,
      token: null,
      callsign: "A",
      aircraft: 0,
      skinId: "factory",
      aaWeaponId: "",
      agWeaponId: "",
      gunAmmoId: "",
    };
    expect(decodeClient(JSON.stringify({ ...base, avatarId: 4 }))).toMatchObject({ avatarId: 4 });
    expect(decodeClient(JSON.stringify(base))).toMatchObject({ avatarId: 0 });
    expect(decodeClient(JSON.stringify({ ...base, avatarId: 99 }))).toMatchObject({ avatarId: 5 });
    const { v: _v, token: _t, callsign: _c, ...rest } = base;
    expect(decodeClient(JSON.stringify({ ...rest, t: "loadout", avatarId: 2.7 }))).toEqual({
      ...rest,
      t: "loadout",
      avatarId: 2,
      frameId: "",
      decals: [],
      level: 0,
    });
    expect(decodeClient(JSON.stringify({ t: "loadout", aircraft: "x" }))).toBeNull();
  });

  it("parses the portrait frame: only published ids (frm_…), else empty", () => {
    const base = {
      t: "hello", v: 3, token: null, callsign: "A", aircraft: 0, skinId: "factory",
      aaWeaponId: "", agWeaponId: "", gunAmmoId: "",
    };
    expect(decodeClient(JSON.stringify({ ...base, frameId: "frm_ouro" }))).toMatchObject({ frameId: "frm_ouro" });
    expect(decodeClient(JSON.stringify(base))).toMatchObject({ frameId: "" });
    expect(decodeClient(JSON.stringify({ ...base, frameId: "frame_steel" }))).toMatchObject({ frameId: "" });
    expect(decodeClient(JSON.stringify({ ...base, frameId: "frm_<script>" }))).toMatchObject({ frameId: "" });
    expect(decodeClient(JSON.stringify({ ...base, frameId: 7 }))).toMatchObject({ frameId: "" });
    const { v: _v, token: _t, callsign: _c, ...rest } = base;
    expect(decodeClient(JSON.stringify({ ...rest, t: "loadout", frameId: "frm_azul-2" }))).toMatchObject({ frameId: "frm_azul-2" });
  });

  it("parses decals in hello and loadout: valid dcl_… and known slot, max 5, drops invalid", () => {
    const base = {
      t: "hello", v: 5, token: null, callsign: "A", aircraft: 0, skinId: "factory",
      aaWeaponId: "", agWeaponId: "", gunAmmoId: "",
    };
    const decals = [
      { slot: "tail", itemId: "dcl_raio" },
      { slot: "tail", itemId: "dcl_duplicado" },
      { slot: "invalido", itemId: "dcl_x" },
      { slot: "nose", itemId: "frm_nao_eh_decal" },
      { slot: "fuselage", itemId: "dcl_tubarao-2" },
    ];
    expect(decodeClient(JSON.stringify({ ...base, decals }))).toMatchObject({
      decals: [
        { slot: "tail", itemId: "dcl_raio" },
        { slot: "fuselage", itemId: "dcl_tubarao-2" },
      ],
    });
    const { v: _v, token: _t, callsign: _c, ...rest } = base;
    expect(decodeClient(JSON.stringify({ ...rest, t: "loadout", decals: [{ slot: "wing_wide", itemId: "dcl_faixa" }] }))).toMatchObject({
      decals: [{ slot: "wing_wide", itemId: "dcl_faixa" }],
    });
  });

  it("parses the pilot level in hello and loadout, clamped to a whole 0..999", () => {
    const base = {
      t: "hello", v: 3, token: null, callsign: "A", aircraft: 0, skinId: "factory",
      aaWeaponId: "", agWeaponId: "", gunAmmoId: "",
    };
    expect(decodeClient(JSON.stringify({ ...base, level: 12 }))).toMatchObject({ level: 12 });
    expect(decodeClient(JSON.stringify(base))).toMatchObject({ level: 0 });
    expect(decodeClient(JSON.stringify({ ...base, level: 1e9 }))).toMatchObject({ level: 999 });
    expect(decodeClient(JSON.stringify({ ...base, level: -3 }))).toMatchObject({ level: 0 });
    expect(decodeClient(JSON.stringify({ ...base, level: "7" }))).toMatchObject({ level: 0 });
    const { v: _v, token: _t, callsign: _c, ...rest } = base;
    expect(decodeClient(JSON.stringify({ ...rest, t: "loadout", level: 8.9 }))).toMatchObject({
      level: 8,
    });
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

  it("carries the free-aim offset only when it is off the nose, clamped", () => {
    const raw = encodeClient({
      t: "input",
      frames: [
        { seq: 1, bank: 0, pitch: 0, buttons: 0, ax: 0.5, ay: -0.25 },
        { seq: 2, bank: 0, pitch: 0, buttons: 0, ax: 0, ay: 0 },
      ],
    });
    expect(JSON.parse(raw).f).toEqual([
      [1, 0, 0, 0, 0.5, -0.25],
      [2, 0, 0, 0],
    ]);
    expect(decodeClient(raw)).toEqual({
      t: "input",
      frames: [
        { seq: 1, bank: 0, pitch: 0, buttons: 0, ax: 0.5, ay: -0.25 },
        { seq: 2, bank: 0, pitch: 0, buttons: 0 },
      ],
    });
    const cheat = decodeClient(JSON.stringify({ t: "input", f: [[1, 0, 0, 0, 9, -9]] }));
    expect(cheat).toEqual({ t: "input", frames: [{ seq: 1, bank: 0, pitch: 0, buttons: 0, ax: 1, ay: -1 }] });
    expect(decodeClient(JSON.stringify({ t: "input", f: [[1, 0, 0, 0, 0.5]] }))).toBeNull();
    expect(quantizeInput({ seq: 1, bank: 0, pitch: 0, buttons: 0, ax: 0.123456, ay: 0 })).toEqual({
      seq: 1, bank: 0, pitch: 0, buttons: 0, ax: 0.1235, ay: 0,
    });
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
        gunAmmoId: "hei",
      }),
    );
    expect(hello).toMatchObject({
      t: "hello",
      callsign: "A-VERY-LONG-CALL",
      aircraft: 3,
      gunAmmoId: "hei",
    });
    expect(decodeClient(JSON.stringify({ t: "join", code: "ab3cdzz" }))).toEqual({
      t: "join",
      code: "AB3CD",
    });
  });

  it("carries the cannon: GUN button, GUN flag, ammo id and hit event", () => {
    const raw = encodeClient({
      t: "input",
      frames: [{ seq: 1, bank: 0, pitch: 0, buttons: Btn.GUN | Btn.FIRE }],
    });
    const back = decodeClient(raw);
    expect(back).toEqual({
      t: "input",
      frames: [{ seq: 1, bank: 0, pitch: 0, buttons: Btn.GUN | Btn.FIRE }],
    });
    expect(JetFlag.GUN & (JetFlag.LOCKED | JetFlag.PROTECTED | JetFlag.DEAD)).toBe(0);
    // A hello without an ammo id (or with junk) decodes to "": the server checks it.
    const noAmmo = decodeClient(
      JSON.stringify({
        t: "hello", v: PROTOCOL_VERSION, token: null, callsign: "A", aircraft: 0,
        skinId: "factory", aaWeaponId: "", agWeaponId: "", gunAmmoId: 7,
      }),
    );
    expect(noAmmo).toMatchObject({ gunAmmoId: "" });
    const hit = { t: "hit" as const, target: "p2", dmg: 0.25 };
    expect(decodeServer(encodeServer(hit))).toEqual(hit);
    expect(PROTOCOL_VERSION).toBe(5);
  });

  it("makes readable room codes", () => {
    const code = makeRoomCode();
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]+$/);
  });
  it("decodes voice opt-ins and WebRTC signaling, refusing oversize data", () => {
    expect(decodeClient(JSON.stringify({ t: "voice", team: true, prox: false }))).toEqual({
      t: "voice",
      team: true,
      prox: false,
    });
    expect(decodeClient(JSON.stringify({ t: "voice", team: 1, prox: false }))).toBeNull();
    const rtc = { t: "rtc", to: "p2", kind: "ice", data: "{}" };
    expect(decodeClient(JSON.stringify(rtc))).toEqual(rtc);
    expect(decodeClient(JSON.stringify({ ...rtc, kind: "bye" }))).toBeNull();
    expect(decodeClient(JSON.stringify({ ...rtc, to: "" }))).toBeNull();
    expect(decodeClient(JSON.stringify({ ...rtc, data: "x".repeat(MAX_RTC_DATA + 1) }))).toBeNull();
  });
});

describe("quick match messages", () => {
  it("decodes quick, away and the public flag of create", () => {
    expect(decodeClient(JSON.stringify({ t: "quick" }))).toEqual({ t: "quick" });
    expect(decodeClient(JSON.stringify({ t: "away", away: true }))).toEqual({ t: "away", away: true });
    expect(decodeClient(JSON.stringify({ t: "away", away: 1 }))).toBeNull();
    expect(decodeClient(JSON.stringify({ t: "create", teamSize: 2, public: true }))).toEqual({
      t: "create",
      teamSize: 2,
      public: true,
    });
    // Anything but `true` keeps the room private.
    expect(decodeClient(JSON.stringify({ t: "create", teamSize: 4, public: "yes" }))).toEqual({
      t: "create",
      teamSize: 4,
    });
  });
});
