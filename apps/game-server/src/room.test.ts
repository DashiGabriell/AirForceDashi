import { describe, expect, it } from "vitest";
import {
  ARENA_HALF,
  ARENA_MARGIN,
  JetSimulation,
  Vec3,
  resolveLoadoutPerformance,
} from "@afd/game-core";
import { Btn, SIM_DT, SIM_HZ, type ServerMessage } from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { COUNTDOWN_SECONDS, Room, type Peer } from "./room";

function peer(id: string, inbox: ServerMessage[] = []): Peer & { inbox: ServerMessage[] } {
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

const last = <T extends ServerMessage["t"]>(p: { inbox: ServerMessage[] }, t: T) =>
  [...p.inbox].reverse().find((m) => m.t === t) as Extract<ServerMessage, { t: T }> | undefined;

function startedRoom() {
  const a = peer("a");
  const b = peer("b");
  const room = new Room("ABCDE", 2, a, { minPlayers: 2, seed: () => 7 });
  room.join(b);
  room.setReady("a", true);
  room.setReady("b", true);
  for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
  return { room, a, b };
}

describe("Room", () => {
  it("balances teams and refuses a full room", () => {
    const a = peer("a");
    const room = new Room("ABCDE", 2, a, { minPlayers: 2 });
    for (const id of ["b", "c", "d"]) expect(room.join(peer(id))).toBeNull();
    expect(room.join(peer("e"))).toBe("room_full");
    const teams = room.state().players.map((p) => p.team);
    expect(teams.filter((t) => t === 0)).toHaveLength(2);
    expect(teams.filter((t) => t === 1)).toHaveLength(2);
  });

  it("starts only when everyone is ready, then counts down to playing", () => {
    const a = peer("a");
    const b = peer("b");
    const room = new Room("ABCDE", 2, a, { minPlayers: 2, seed: () => 99 });
    room.setReady("a", true);
    expect(room.phase).toBe("lobby");
    room.join(b);
    room.setReady("b", true);
    expect(room.phase).toBe("countdown");
    const start = last(a, "start");
    expect(start?.match.seed).toBe(99);
    expect(Object.keys(start!.match.spawns).sort()).toEqual(["a", "b"]);
    // Opposite ends of the arena, noses toward the centre.
    expect(start!.match.spawns.a!.z).toBeLessThan(0);
    expect(start!.match.spawns.b!.z).toBeGreaterThan(0);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
    expect(room.phase).toBe("playing");
  });

  it("formation spawn puts everyone side by side, same heading", () => {
    const a = peer("a");
    const b = peer("b");
    const room = new Room("ABCDE", 2, a, { minPlayers: 2, spawnMode: "formation" });
    room.join(b);
    room.setReady("a", true);
    room.setReady("b", true);
    const { spawns } = last(a, "start")!.match;
    expect(spawns.a!.z).toBe(spawns.b!.z);
    expect(spawns.a!.heading).toBe(spawns.b!.heading);
    expect(Math.abs(spawns.a!.x - spawns.b!.x)).toBe(150);
  });

  it("cancels the countdown when a player leaves", () => {
    const a = peer("a");
    const room = new Room("ABCDE", 2, a, { minPlayers: 2 });
    room.join(peer("b"));
    room.setReady("a", true);
    room.setReady("b", true);
    room.leave("b");
    expect(room.phase).toBe("lobby");
    expect(room.hostId).toBe("a");
  });

  it("shares each pilot's portrait frame and decals (and none when not set)", () => {
    const a = peer("a");
    const b = {
      ...peer("b"),
      frameId: "frm_ouro",
      decals: [{ slot: "tail" as const, itemId: "dcl_raio" }],
    };
    const room = new Room("ABCDE", 2, a, { minPlayers: 2 });
    room.join(b);
    expect(room.state().players.find((p) => p.id === "b")!.frameId).toBe("frm_ouro");
    expect(room.state().players.find((p) => p.id === "b")!.decals).toEqual([
      { slot: "tail", itemId: "dcl_raio" },
    ]);
    expect(room.state().players.find((p) => p.id === "a")!.frameId).toBeUndefined();
    expect(room.state().players.find((p) => p.id === "a")!.decals).toBeUndefined();
  });

  it("shows each pilot's portrait and takes a new loadout only in the lobby", () => {
    const a = peer("a");
    const b = { ...peer("b"), avatarId: 3 };
    const room = new Room("ABCDE", 2, a, { minPlayers: 2 });
    room.join(b);
    expect(room.state().players.find((p) => p.id === "b")!.avatarId).toBe(3);
    const changed = room.setLoadout("a", {
      aircraft: Aircraft.F15_EAGLE,
      skinId: "factory",
      aaWeaponId: "aim-9-sidewinder",
      agWeaponId: "",
      gunAmmoId: "",
      avatarId: 5,
    });
    expect(changed).toBe(true);
    const seen = last(b, "room")!.room.players.find((p) => p.id === "a")!;
    expect(seen).toMatchObject({ aircraft: Aircraft.F15_EAGLE, avatarId: 5 });
    room.setReady("a", true);
    room.setReady("b", true);
    expect(room.phase).toBe("countdown");
    expect(
      room.setLoadout("a", {
        aircraft: Aircraft.F22_RAPTOR,
        skinId: "factory",
        aaWeaponId: "",
        agWeaponId: "",
        gunAmmoId: "",
        avatarId: 0,
      }),
    ).toBe(false);
    expect(room.state().players.find((p) => p.id === "a")!.aircraft).toBe(Aircraft.F15_EAGLE);
  });

  it("shows each pilot's level (killcam card) once known, and its updates in the lobby", () => {
    const a = peer("a");
    const b = { ...peer("b"), level: 12 };
    const room = new Room("ABCDE", 2, a, { minPlayers: 2 });
    room.join(b);
    expect(room.state().players.find((p) => p.id === "b")!.level).toBe(12);
    // Unknown (0 / missing) is left out rather than shown as level 0.
    expect(room.state().players.find((p) => p.id === "a")).not.toHaveProperty("level");
    room.setLoadout("b", {
      aircraft: Aircraft.F22_RAPTOR,
      skinId: "factory",
      aaWeaponId: "",
      agWeaponId: "",
      gunAmmoId: "",
      avatarId: 0,
      level: 13,
    });
    expect(last(a, "room")!.room.players.find((p) => p.id === "b")!.level).toBe(13);
  });

  it("hands host to the next player", () => {
    const room = new Room("ABCDE", 2, peer("a"), { minPlayers: 2 });
    room.join(peer("b"));
    room.leave("a");
    expect(room.hostId).toBe("b");
  });

  it("broadcasts snapshots with per-player ack", () => {
    const { room, a, b } = startedRoom();
    room.pushInputs("a", [
      { seq: 1, bank: 0, pitch: 0, buttons: 0 },
      { seq: 2, bank: 0, pitch: 0, buttons: 0 },
    ]);
    room.step();
    room.step();
    const snapA = last(a, "snap")!;
    const snapB = last(b, "snap")!;
    expect(snapA.snap.jets).toHaveLength(2);
    expect(snapA.snap.ack).toBe(2);
    expect(snapB.snap.ack).toBe(0);
  });

  it("ignores stale and duplicate input seqs", () => {
    const { room, a } = startedRoom();
    room.pushInputs("a", [{ seq: 5, bank: 1, pitch: 0, buttons: 0 }]);
    room.pushInputs("a", [
      { seq: 3, bank: -1, pitch: 0, buttons: 0 },
      { seq: 5, bank: -1, pitch: 0, buttons: 0 },
    ]);
    room.step();
    room.step();
    expect(last(a, "snap")!.snap.ack).toBe(5);
  });

  it("flies exactly like the client's fixed step for the same inputs", () => {
    const { room } = startedRoom();
    const server = room.jetOf("a")!;
    const client = new JetSimulation();
    const perf = resolveLoadoutPerformance(Aircraft.F22_RAPTOR, {
      aaWeaponId: "aim-9-sidewinder",
      agWeaponId: "jdam",
      gunAmmoId: "",
    });
    client.setHandling(perf.handling);
    client.resetPose(server.position.clone(), Math.PI, perf.handling.baseSpeed);
    // Same pose as the server's spawn (both built with resetPose).
    expect(client.position.x).toBe(server.position.x);

    const frames = Array.from({ length: 90 }, (_, i) => ({
      seq: i + 1,
      bank: Math.sin(i * 0.1),
      pitch: i < 45 ? -0.6 : 0.3,
      buttons: i % 20 < 10 ? Btn.AFTERBURNER : 0,
    }));
    for (const f of frames) {
      room.pushInputs("a", [f]);
      room.step();
      client.updateInput(
        SIM_DT,
        f.bank,
        f.pitch,
        (f.buttons & Btn.AFTERBURNER) !== 0,
        false,
      );
      client.integrate(SIM_DT);
      client.containBox(ARENA_HALF, ARENA_MARGIN, SIM_DT);
      client.tickTelemetry(SIM_DT);
    }
    expect(server.position.x).toBe(client.position.x);
    expect(server.position.y).toBe(client.position.y);
    expect(server.position.z).toBe(client.position.z);
    expect(server.position).not.toEqual(new Vec3(0, 0, 0));
  });

  it("keeps flying on the last input when packets stop, without repeating pulses", () => {
    const { room } = startedRoom();
    const jet = room.jetOf("a")!;
    room.pushInputs("a", [{ seq: 1, bank: 0, pitch: -1, buttons: Btn.FIRE }]);
    room.step();
    const y1 = jet.position.y;
    for (let i = 0; i < 10; i++) room.step();
    expect(jet.position.y).toBeGreaterThan(y1);
  });
});
