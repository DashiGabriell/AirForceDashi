import { describe, expect, it } from "vitest";
import { SIM_HZ, type ServerMessage } from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { Lobby, QUICK_TEAM_SIZE } from "./lobby";
import {
  COUNTDOWN_SECONDS,
  QUICK_AWAY_HOLD_SEC,
  QUICK_FILL_SEC,
  QUICK_START_SEC,
  type Peer,
  type Room,
} from "./room";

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

const run = (room: Room, sec: number) => {
  for (let i = 0; i < Math.round(sec * SIM_HZ); i++) room.step();
};
const bots = (room: Room) => room.state().players.filter((p) => p.bot);
const lobby = (extra: object = {}) => new Lobby({ minPlayers: 2, seed: () => 1, ...extra });

describe("quick match: finding a room", () => {
  it("opens a quick room when there is none, and the next player lands in it", () => {
    const l = lobby();
    const first = l.quick(peer("a"));
    expect(first.created).toBe(true);
    expect(first.room.state()).toMatchObject({
      quick: true,
      public: true,
      teamSize: QUICK_TEAM_SIZE,
      startsIn: QUICK_FILL_SEC,
    });
    const second = l.quick(peer("b"));
    expect(second).toEqual({ room: first.room, created: false });
    expect(first.room.state().players.map((p) => p.team).sort()).toEqual([0, 1]);
  });

  it("never enters a private room", () => {
    const l = lobby();
    const mine = l.create(peer("a"), 4);
    expect(mine.state().public).toBeUndefined();
    expect(l.quick(peer("b")).room).not.toBe(mine);
  });

  it("picks the open room with the most people", () => {
    const l = lobby();
    l.create(peer("a"), 4, "public");
    const busy = l.create(peer("b"), 4, "public");
    busy.join(peer("c"));
    expect(l.quick(peer("d")).room).toBe(busy);
  });

  it("skips rooms that are full or already playing", () => {
    const l = lobby();
    const room = l.quick(peer("a")).room;
    for (const id of ["b", "c", "d"]) l.quick(peer(id));
    expect(room.humans).toBe(4);
    const other = l.quick(peer("e"));
    expect(other.created).toBe(true);
    run(other.room, QUICK_FILL_SEC);
    expect(other.room.phase).toBe("countdown");
    expect(l.quick(peer("f")).room).not.toBe(other.room);
  });
});

describe("quick room: starting by itself", () => {
  it("alone, fills with bots after the wait and starts", () => {
    const a = peer("a");
    const { room } = lobby().quick(a);
    run(room, QUICK_FILL_SEC - 1);
    expect(room.phase).toBe("lobby");
    expect(room.state().startsIn).toBe(1);
    expect(bots(room)).toHaveLength(0);
    run(room, 1);
    expect(room.phase).toBe("countdown");
    expect(bots(room)).toHaveLength(3);
    expect(a.inbox.some((m) => m.t === "start")).toBe(true);
    expect(room.state().startsIn).toBeUndefined();
  });

  it("with people on both sides starts sooner and without bots", () => {
    const l = lobby();
    const { room } = l.quick(peer("a"));
    run(room, 5);
    l.quick(peer("b"));
    expect(room.state().startsIn).toBe(QUICK_START_SEC);
    run(room, QUICK_START_SEC / 2);
    // More pilots do not push the start away.
    l.quick(peer("c"));
    expect(room.state().startsIn).toBe(QUICK_START_SEC / 2);
    run(room, QUICK_START_SEC / 2);
    expect(room.phase).toBe("countdown");
    expect(bots(room)).toHaveLength(0);
  });

  it("'start now' needs every person, and skips the wait", () => {
    const l = lobby();
    const { room } = l.quick(peer("a"));
    l.quick(peer("b"));
    room.setReady("a", true);
    expect(room.phase).toBe("lobby");
    room.setReady("b", true);
    expect(room.phase).toBe("countdown");
  });

  it("nobody owns it: no adding or removing bots", () => {
    const { room } = lobby().quick(peer("a"));
    expect(room.addBot("a", 1, "easy")).toBe("not_host");
    expect(room.removeBot("a", "a")).toBe("not_host");
  });

  it("an opponent leaving in the countdown sends it back to waiting", () => {
    const l = lobby();
    const { room } = l.quick(peer("a"));
    l.quick(peer("b"));
    run(room, QUICK_START_SEC);
    expect(room.phase).toBe("countdown");
    l.leave(room, "b");
    expect(room.phase).toBe("lobby");
    expect(room.state().startsIn).toBe(QUICK_FILL_SEC);
  });

  it("the hangar holds the clock, but not for ever", () => {
    const { room } = lobby().quick(peer("a"));
    room.setAway("a", true);
    run(room, QUICK_AWAY_HOLD_SEC);
    expect(room.state().startsIn).toBe(QUICK_FILL_SEC);
    run(room, QUICK_FILL_SEC);
    expect(room.phase).toBe("countdown");
  });

  it("alone after a match, waits for a click before playing bots again", () => {
    const { room } = lobby({ timeLimitSec: 30, endScreenSec: 1 }).quick(peer("a"));
    room.setReady("a", true);
    run(room, COUNTDOWN_SECONDS + 30 + 1 + 1);
    expect(room.phase).toBe("lobby");
    expect(bots(room)).toHaveLength(0);
    expect(room.state().startsIn).toBeUndefined();
    run(room, QUICK_FILL_SEC * 2);
    expect(room.phase).toBe("lobby");
    room.setReady("a", true);
    expect(room.phase).toBe("countdown");
  });

  it("does not start while the server is shutting down", () => {
    const { room } = lobby({ canStartMatch: () => false }).quick(peer("a"));
    run(room, QUICK_FILL_SEC);
    expect(room.phase).toBe("lobby");
    expect(bots(room)).toHaveLength(0);
  });
});
