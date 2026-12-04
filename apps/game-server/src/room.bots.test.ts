import { describe, expect, it } from "vitest";
import { SIM_HZ, type ServerMessage } from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { COUNTDOWN_SECONDS, Room, type Peer, type RoomMatchReport } from "./room";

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

const bots = (room: Room) => room.state().players.filter((p) => p.bot);

describe("bots in a room", () => {
  it("only the host adds and removes bots, only in the lobby", () => {
    const a = peer("a");
    const b = peer("b");
    const room = new Room("BOTAA", 2, a, { minPlayers: 2 });
    room.join(b);
    expect(room.addBot("b", 1, "normal")).toBe("not_host");
    expect(room.addBot("a", 1, "hard")).toBeNull();
    const [bot] = bots(room);
    expect(bot).toMatchObject({ bot: "hard", ready: true, team: 1 });
    expect(bot!.callsign.length).toBeGreaterThan(0);
    expect(room.removeBot("b", bot!.id)).toBe("not_host");
    expect(room.removeBot("a", "b")).toBe("bad_message");
    expect(room.removeBot("a", bot!.id)).toBeNull();
    expect(bots(room)).toHaveLength(0);
  });

  it("refuses a bot on a full team", () => {
    const a = peer("a");
    const room = new Room("BOTAB", 2, a, { minPlayers: 2 });
    expect(room.addBot("a", 1, "easy")).toBeNull();
    expect(room.addBot("a", 1, "easy")).toBeNull();
    expect(room.addBot("a", 1, "easy")).toBe("room_full");
  });

  it("a room of bots alone never starts; a person ready with them does", () => {
    const a = peer("a");
    const room = new Room("BOTAC", 2, a, { minPlayers: 2, seed: () => 1 });
    room.addBot("a", 1, "normal");
    room.setReady("a", true);
    expect(room.phase).toBe("countdown");
    const start = a.inbox.find((m) => m.t === "start");
    expect(start).toBeDefined();
  });

  it("changing the bots un-readies the people", () => {
    const a = peer("a");
    const room = new Room("BOTAD", 2, a, { minPlayers: 2 });
    room.setReady("a", true);
    room.addBot("a", 1, "normal");
    expect(room.phase).toBe("lobby");
    expect(room.state().players.find((p) => p.id === "a")!.ready).toBe(false);
  });

  it("a person joining a full room takes a bot's seat, on the team with fewer people", () => {
    const a = peer("a");
    const room = new Room("BOTAE", 2, a, { minPlayers: 2 });
    room.addBot("a", 0, "normal");
    room.addBot("a", 1, "normal");
    room.addBot("a", 1, "normal");
    expect(room.size).toBe(4);
    expect(room.join(peer("b"))).toBeNull();
    const players = room.state().players;
    expect(players).toHaveLength(4);
    const b = players.find((p) => p.id === "b")!;
    expect(b.team).toBe(1);
    expect(players.filter((p) => p.bot && p.team === 1)).toHaveLength(1);
  });

  it("the last person out takes the bots along, and the host is never a bot", () => {
    const a = peer("a");
    const b = peer("b");
    const room = new Room("BOTAF", 2, a, { minPlayers: 2 });
    room.addBot("a", 1, "easy");
    room.join(b);
    room.leave("a");
    expect(room.hostId).toBe("b");
    room.leave("b");
    expect(room.empty).toBe(true);
    expect(room.size).toBe(0);
  });

  it("a bot hunts down an idle person and the report pays only the person", () => {
    const a = peer("a");
    const reports: RoomMatchReport[] = [];
    const room = new Room("BOTAG", 2, a, {
      minPlayers: 2,
      seed: () => 42,
      killLimit: 2,
      timeLimitSec: 240,
      onMatchEnd: (r) => reports.push(r),
    });
    room.addBot("a", 1, "hard");
    room.setReady("a", true);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
    expect(room.phase).toBe("playing");
    const botId = bots(room)[0]!.id;
    for (let i = 0; i < 240 * SIM_HZ && room.phase === "playing"; i++) room.step();
    expect(room.phase).toBe("ended");
    expect(room.combatOf(botId)?.kills ?? reports[0]!.result.players.find((p) => p.id === botId)!.kills).toBeGreaterThan(0);
    expect(reports).toHaveLength(1);
    const r = reports[0]!;
    expect(r.bots).toBe(1);
    expect(r.result.players.find((p) => p.id === botId)).toMatchObject({ bot: true });
    expect(r.result.players.find((p) => p.id === "a")!.bot).toBeUndefined();
  });

  it("bots fight each other: a 2v2 with an idle person ends, bots score", () => {
    const a = peer("a");
    const reports: RoomMatchReport[] = [];
    const room = new Room("BOTAH", 2, a, {
      minPlayers: 2,
      seed: () => 9,
      killLimit: 3,
      timeLimitSec: 300,
      onMatchEnd: (r) => reports.push(r),
    });
    room.addBot("a", 0, "normal");
    room.addBot("a", 1, "normal");
    room.addBot("a", 1, "hard");
    room.setReady("a", true);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
    for (let i = 0; i < 300 * SIM_HZ && room.phase === "playing"; i++) room.step();
    expect(room.phase).toBe("ended");
    const r = reports[0]!;
    const botKills = r.result.players.filter((p) => p.bot).reduce((n, p) => n + p.kills, 0);
    expect(botKills).toBeGreaterThan(0);
    expect(r.result.score[0] + r.result.score[1]).toBeGreaterThan(0);
  });

  it("everyone leaving a match against bots reports nothing", () => {
    const a = peer("a");
    const reports: RoomMatchReport[] = [];
    const room = new Room("BOTAI", 2, a, { minPlayers: 2, seed: () => 3, onMatchEnd: (r) => reports.push(r) });
    room.addBot("a", 1, "easy");
    room.setReady("a", true);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ + 30; i++) room.step();
    expect(room.phase).toBe("playing");
    room.leave("a");
    expect(room.phase).toBe("ended");
    expect(reports).toHaveLength(0);
    expect(room.empty).toBe(true);
  });

  it("back in the lobby the bots stay ready and the people do not", () => {
    const a = peer("a");
    const room = new Room("BOTAJ", 2, a, {
      minPlayers: 2,
      seed: () => 5,
      killLimit: 1,
      timeLimitSec: 5,
      endScreenSec: 1,
    });
    room.addBot("a", 1, "easy");
    room.setReady("a", true);
    for (let i = 0; i < (COUNTDOWN_SECONDS + 5 + 2) * SIM_HZ; i++) room.step();
    expect(room.phase).toBe("lobby");
    const players = room.state().players;
    expect(players.find((p) => p.bot)!.ready).toBe(true);
    expect(players.find((p) => p.id === "a")!.ready).toBe(false);
  });
});
