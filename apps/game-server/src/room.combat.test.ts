import { describe, expect, it } from "vitest";
import { Btn, JetFlag, SIM_HZ, type ServerMessage } from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { COUNTDOWN_SECONDS, Room, type Peer, type RoomOptions } from "./room";
import { RESPAWN_SEC, SPAWN_PROTECT_SEC } from "./combat";

type TestPeer = Peer & { inbox: ServerMessage[] };

function peer(id: string): TestPeer {
  const inbox: ServerMessage[] = [];
  return {
    id,
    callsign: id.toUpperCase(),
    aircraft: Aircraft.F22_RAPTOR,
    skinId: "factory",
    aaWeaponId: "aim-9-sidewinder",
    agWeaponId: "jdam",
    gunAmmoId: "",
    avatarId: 0,
    send: (m) => inbox.push(m),
    inbox,
  };
}

const all = <T extends ServerMessage["t"]>(p: TestPeer, t: T) =>
  p.inbox.filter((m) => m.t === t) as Extract<ServerMessage, { t: T }>[];
const lastSnap = (p: TestPeer) => all(p, "snap").at(-1)!.snap;

/** a (team 0) and b (team 1) head-on, 8 km apart, playing. */
function duel(opts: Partial<RoomOptions> = {}) {
  const a = peer("a");
  const b = peer("b");
  const room = new Room("ABCDE", 2, a, {
    minPlayers: 2,
    seed: () => 7,
    ...opts,
  });
  room.join(b);
  room.setReady("a", true);
  room.setReady("b", true);
  for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
  expect(room.phase).toBe("playing");
  const seq = { a: 0, b: 0 };
  /** One tick; `buttons` per player for this frame. */
  const tick = (buttons: { a?: number; b?: number } = {}) => {
    room.pushInputs("a", [
      { seq: ++seq.a, bank: 0, pitch: 0, buttons: buttons.a ?? 0 },
    ]);
    room.pushInputs("b", [
      { seq: ++seq.b, bank: 0, pitch: 0, buttons: buttons.b ?? 0 },
    ]);
    room.step();
  };
  /** a fires whenever its lock is complete, until b dies (or `maxSec`). */
  const huntB = (maxSec = 30) => {
    for (let i = 0; i < maxSec * SIM_HZ; i++) {
      const locked = room.combatOf("a")!.lock.state.phase === "locked";
      tick({ a: locked ? Btn.FIRE : 0 });
      if (!room.combatOf("b")!.alive || room.phase !== "playing") return i;
    }
    return -1;
  };
  /**
   * `who` holds the gun with the other jet kept 500 m down its nose (a pilot
   * on target), until the other dies (or `maxSec`).
   */
  const gunfight = (who: "a" | "b", maxSec = 10) => {
    const other = who === "a" ? "b" : "a";
    for (let i = 0; i < maxSec * SIM_HZ; i++) {
      const me = room.jetOf(who)!;
      const n = me.basis.nose();
      room.jetOf(other)!.position.set(
        me.position.x + n.x * 500,
        me.position.y + n.y * 500,
        me.position.z + n.z * 500,
      );
      tick({ [who]: Btn.GUN });
      if (!room.combatOf(other)!.alive || room.phase !== "playing") return i;
    }
    return -1;
  };
  return { room, a, b, tick, huntB, gunfight };
}

describe("Room combat", () => {
  it("locks an enemy along the nose, fires guided missiles and scores the kill", () => {
    const { room, a, b, huntB } = duel();
    const ticks = huntB();
    expect(ticks).toBeGreaterThan(0);
    const cb = room.combatOf("b")!;
    expect(cb.alive).toBe(false);
    expect(cb.deaths).toBe(1);
    expect(room.combatOf("a")!.kills).toBe(1);
    expect(room.teamScore).toEqual([1, 0]);
    const kill = all(b, "kill").at(-1)!.kill;
    expect(kill).toMatchObject({
      killerId: "a",
      victimId: "b",
      weaponId: "aim-9-sidewinder",
    });
    // Stamped with the server tick, so the killcam can line it up with snapshots.
    expect(kill.tick).toBeGreaterThan(0);
    expect(kill.tick).toBeLessThanOrEqual(lastSnap(a).tick);
    // Everyone sees it in the snapshot too.
    const jb = lastSnap(a).jets.find((j) => j.id === "b")!;
    expect(jb.flags & JetFlag.DEAD).toBeTruthy();
    expect(jb.health).toBe(0);
    expect(jb.deaths).toBe(1);
    expect(lastSnap(a).score).toEqual([1, 0]);
  });

  it("missiles show up in snapshots with owner and target", () => {
    const { room, a, tick } = duel();
    let seen = false;
    for (let i = 0; i < 30 * SIM_HZ && !seen; i++) {
      const locked = room.combatOf("a")!.lock.state.phase === "locked";
      tick({ a: locked ? Btn.FIRE : 0 });
      const m = lastSnap(a).missiles[0];
      if (m) {
        expect(m.owner).toBe("a");
        expect(m.target).toBe("b");
        seen = true;
      }
    }
    expect(seen).toBe(true);
  });

  it("a hit missile is gone, and a dead jet is neither flown nor hit", () => {
    const { room, huntB, tick } = duel();
    huntB();
    expect(room.liveMissiles.every((m) => m.target !== "b")).toBe(true);
    const p = room.jetOf("b")!.position;
    const frozen = { x: p.x, y: p.y, z: p.z };
    for (let i = 0; i < SIM_HZ; i++) tick();
    const q = room.jetOf("b")!.position;
    expect({ x: q.x, y: q.y, z: q.z }).toEqual(frozen);
    // Inputs are still acked while dead, so the client's queue does not grow.
    const sb = room.combatOf("b")!;
    expect(sb.deaths).toBe(1);
  });

  it("respawns at the team spawn with full rails and spawn protection", () => {
    const { room, b, huntB, tick } = duel();
    huntB();
    for (let i = 0; i < RESPAWN_SEC * SIM_HZ + 1; i++) tick();
    const cb = room.combatOf("b")!;
    expect(cb.alive).toBe(true);
    expect(cb.health).toBe(1);
    expect(cb.arsenal.ready).toBe(cb.arsenal.profile.maxReady);
    expect(cb.protectLeft).toBeGreaterThan(0);
    expect(room.jetOf("b")!.position.z).toBeGreaterThan(3000);
    expect(
      lastSnap(b).jets.find((j) => j.id === "b")!.flags & JetFlag.PROTECTED,
    ).toBeTruthy();
    // Nobody can lock a protected jet.
    expect(room.combatOf("a")!.lock.state.targetId).not.toBe("b");
    for (let i = 0; i < SPAWN_PROTECT_SEC * SIM_HZ + 1; i++) tick();
    expect(room.combatOf("b")!.protectLeft).toBe(0);
  });

  it("firing ends spawn protection early", () => {
    const { room, huntB, tick } = duel();
    huntB();
    for (let i = 0; i < RESPAWN_SEC * SIM_HZ + 1; i++) tick();
    expect(room.combatOf("b")!.protectLeft).toBeGreaterThan(0);
    tick({ b: Btn.FIRE });
    expect(room.combatOf("b")!.protectLeft).toBe(0);
  });

  it("flares pull a guided missile off", () => {
    const { room, tick } = duel();
    // a locks and fires once.
    for (let i = 0; i < 30 * SIM_HZ; i++) {
      const locked = room.combatOf("a")!.lock.state.phase === "locked";
      tick({ a: locked ? Btn.FIRE : 0 });
      if (room.liveMissiles.length) break;
    }
    expect(room.liveMissiles).toHaveLength(1);
    // b dumps flares as the missile closes in.
    for (let i = 0; i < 10 * SIM_HZ && room.liveMissiles.length; i++) {
      const m = room.liveMissiles[0]!;
      const jb = room.jetOf("b")!.position;
      const d = Math.hypot(m.x - jb.x, m.y - jb.y, m.z - jb.z);
      tick({ b: d < 700 ? Btn.FLARE : 0 });
      if (room.liveMissiles[0]?.decoy) break;
    }
    expect(room.liveMissiles[0]?.target).toBe("");
    expect(room.liveMissiles[0]?.spoofed).toBe("b");
    for (let i = 0; i < 6 * SIM_HZ; i++) tick();
    expect(room.combatOf("b")!.health).toBe(1);
  });

  it("allies are never locked or hit", () => {
    const a = peer("a");
    const c = peer("c");
    // Solo-team test room: a and c both on team 0 (formation, same heading).
    const room = new Room("ABCDE", 2, a, {
      minPlayers: 1,
      spawnMode: "formation",
      seed: () => 1,
    });
    room.join(peer("x"));
    room.leave("x");
    room.join(c);
    room.setTeam("c", 0);
    room.setReady("a", true);
    room.setReady("c", true);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
    expect(room.phase).toBe("playing");
    let seq = 0;
    for (let i = 0; i < 5 * SIM_HZ; i++) {
      seq++;
      room.pushInputs("a", [{ seq, bank: 0, pitch: 0, buttons: Btn.FIRE | Btn.GUN }]);
      room.pushInputs("c", [{ seq, bank: 0, pitch: 0, buttons: 0 }]);
      room.step();
      expect(room.combatOf("a")!.lock.state.targetId).toBeNull();
    }
    expect(room.combatOf("c")!.health).toBe(1);
  });

  it("ends on the kill limit, then goes back to the lobby with nobody ready", () => {
    const { room, a, huntB } = duel({ killLimit: 1, endScreenSec: 2 });
    huntB();
    expect(room.phase).toBe("ended");
    const end = all(a, "end").at(-1)!.result;
    expect(end).toMatchObject({ winner: 0, reason: "kills", score: [1, 0] });
    expect(end.players.find((p) => p.id === "a")).toMatchObject({
      kills: 1,
      deaths: 0,
      abandoned: false,
    });
    for (let i = 0; i < 2 * SIM_HZ; i++) room.step();
    expect(room.phase).toBe("lobby");
    expect(room.state().players.every((p) => !p.ready)).toBe(true);
  });

  it("ends on the clock: equal score is a draw", () => {
    const { room, a, tick } = duel({ timeLimitSec: 2 });
    for (let i = 0; i < 2 * SIM_HZ; i++) tick();
    expect(room.phase).toBe("ended");
    expect(all(a, "end").at(-1)!.result).toMatchObject({
      winner: null,
      reason: "time",
      score: [0, 0],
    });
  });

  it("a team that leaves forfeits; the leaver is flagged abandoned", () => {
    const { room, a, tick } = duel();
    tick();
    room.leave("b");
    expect(room.phase).toBe("ended");
    const end = all(a, "end").at(-1)!.result;
    expect(end).toMatchObject({ winner: 0, reason: "forfeit" });
    expect(end.players.find((p) => p.id === "b")).toMatchObject({
      abandoned: true,
    });
  });

  it("snapshots carry the clock and the shooter's lock", () => {
    const { room, a, tick } = duel({ timeLimitSec: 300 });
    tick();
    expect(lastSnap(a).timeLeft).toBeLessThanOrEqual(300);
    for (let i = 0; i < 30 * SIM_HZ; i++) {
      tick();
      if (room.combatOf("a")!.lock.state.phase === "locked") break;
    }
    const ja = lastSnap(a).jets.find((j) => j.id === "a")!;
    expect(ja.lockId).toBe("b");
    expect(ja.flags & JetFlag.LOCKED).toBeTruthy();
  });

  it("the gun kills head-on with no lock, at the real rate; kill is gun:<id>", () => {
    const { room, a, b, gunfight } = duel();
    expect(gunfight("a")).toBeGreaterThan(0);
    expect(room.combatOf("b")!.alive).toBe(false);
    expect(room.combatOf("a")!.kills).toBe(1);
    expect(all(b, "kill").at(-1)!.kill).toMatchObject({
      killerId: "a",
      victimId: "b",
      weaponId: "gun:m61a2",
    });
    // The shooter hears about its hits (throttled), the victim does not.
    expect(all(a, "hit").length).toBeGreaterThan(0);
    expect(all(a, "hit").every((h) => h.target === "b" && h.dmg > 0)).toBe(true);
    expect(all(b, "hit")).toHaveLength(0);
    // F-22: 480 rounds, about 100 per second; under a second of hits kills.
    const ammo = room.combatOf("a")!.gun.ammo;
    expect(ammo).toBeLessThan(480);
    expect(ammo).toBeGreaterThan(300);
  });

  it("snapshots carry the gun flag while firing and the magazine", () => {
    const { a, tick } = duel();
    tick({ a: Btn.GUN });
    const ja = lastSnap(a).jets.find((j) => j.id === "a")!;
    expect(ja.flags & JetFlag.GUN).toBeTruthy();
    expect(ja.gunAmmo).toBeLessThan(480);
    expect(ja.gunAmmo).toBeGreaterThan(470);
    tick();
    expect(lastSnap(a).jets.find((j) => j.id === "a")!.flags & JetFlag.GUN).toBe(0);
  });

  it("the magazine lasts one life: no rearm, full again after respawn", () => {
    const { room, tick, gunfight } = duel();
    for (let i = 0; i < 6 * SIM_HZ; i++) tick({ a: Btn.GUN });
    expect(room.combatOf("a")!.gun.ammo).toBe(0);
    for (let i = 0; i < 2 * SIM_HZ; i++) tick();
    expect(room.combatOf("a")!.gun.ammo).toBe(0);
    expect(gunfight("b")).toBeGreaterThan(0);
    for (let i = 0; i < RESPAWN_SEC * SIM_HZ + 1; i++) tick();
    expect(room.combatOf("a")!.alive).toBe(true);
    expect(room.combatOf("a")!.gun.ammo).toBe(480);
  });

  it("firing the gun ends spawn protection", () => {
    const { room, huntB, tick } = duel();
    huntB();
    for (let i = 0; i < RESPAWN_SEC * SIM_HZ + 1; i++) tick();
    expect(room.combatOf("b")!.protectLeft).toBeGreaterThan(0);
    tick({ b: Btn.GUN });
    expect(room.combatOf("b")!.protectLeft).toBe(0);
  });

  it("a jet without a gun ignores the trigger", () => {
    const a = peer("a");
    a.aircraft = Aircraft.B2;
    const b = peer("b");
    const room = new Room("ABCDE", 2, a, { minPlayers: 2, seed: () => 7 });
    room.join(b);
    room.setReady("a", true);
    room.setReady("b", true);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
    room.pushInputs("a", [{ seq: 1, bank: 0, pitch: 0, buttons: Btn.GUN }]);
    room.step();
    const ja = lastSnap(a).jets.find((j) => j.id === "a")!;
    expect(ja.gunAmmo).toBe(0);
    expect(ja.flags & JetFlag.GUN).toBe(0);
  });
});

describe("Room free aim (mira no mouse)", () => {
  const deg = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
    const la = Math.hypot(a.x, a.y, a.z);
    const lb = Math.hypot(b.x, b.y, b.z);
    return (Math.acos(Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb))) * 180) / Math.PI;
  };

  /** a fires one missile with this aim offset; angle (deg) between it and a's nose. */
  const shotAngle = (ax: number, ay: number) => {
    const { room, a, tick } = duel();
    tick();
    const n = room.jetOf("a")!.basis.nose();
    room.pushInputs("a", [{ seq: 1000, bank: 0, pitch: 0, buttons: Btn.FIRE, ax, ay }]);
    room.pushInputs("b", [{ seq: 1000, bank: 0, pitch: 0, buttons: 0 }]);
    room.step();
    const m = lastSnap(a).missiles.find((x) => x.owner === "a")!;
    expect(m).toBeDefined();
    return deg({ x: m.vx, y: m.vy, z: m.vz }, n);
  };

  it("an unaimed missile leaves along the nose", () => {
    expect(shotAngle(0, 0)).toBeLessThan(1);
  });

  it("the missile leaves toward the aim offset, at most the cone", () => {
    expect(shotAngle(1, 0)).toBeGreaterThan(13);
    expect(shotAngle(1, 0)).toBeLessThan(17);
    // A tampered client asking for far more stays at the cone's edge.
    expect(shotAngle(50, -50)).toBeLessThan(17);
  });

  it("the cannon hits a jet off the nose only when aimed at it", () => {
    const run = (ax: number) => {
      const { room } = duel();
      let seq = 0;
      for (let i = 0; i < 3 * SIM_HZ; i++) {
        const me = room.jetOf("a")!;
        const b = me.basis;
        // 12 degrees right of the nose, 500 m out.
        const t = (12 * Math.PI) / 180;
        const dx = -b.z.x * Math.cos(t) + b.x.x * Math.sin(t);
        const dy = -b.z.y * Math.cos(t) + b.x.y * Math.sin(t);
        const dz = -b.z.z * Math.cos(t) + b.x.z * Math.sin(t);
        room.jetOf("b")!.position.set(
          me.position.x + dx * 500,
          me.position.y + dy * 500,
          me.position.z + dz * 500,
        );
        seq++;
        room.pushInputs("a", [{ seq, bank: 0, pitch: 0, buttons: Btn.GUN, ax, ay: 0 }]);
        room.pushInputs("b", [{ seq, bank: 0, pitch: 0, buttons: 0 }]);
        room.step();
      }
      return room.combatOf("b")!.health;
    };
    expect(run(0)).toBe(1);
    expect(run(12 / 15)).toBeLessThan(1);
  });
});
