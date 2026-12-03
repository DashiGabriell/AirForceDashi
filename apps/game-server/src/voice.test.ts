import { describe, expect, it } from "vitest";
import { VOICE_PROX_CLOSE_M, VOICE_PROX_OPEN_M, type ServerMessage } from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { COUNTDOWN_SECONDS, Room, type Peer } from "./room";
import { computeVoiceLinks, pairKey, type VoiceMember } from "./voice";
import { SIM_HZ } from "@afd/net-protocol";

const m = (id: string, team: 0 | 1, x: number | null, want = { team: true, prox: true }): VoiceMember => ({
  id,
  team,
  wantTeam: want.team,
  wantProx: want.prox,
  pos: x === null ? null : { x, y: 2000, z: 0 },
});

describe("computeVoiceLinks", () => {
  it("links teammates who both opted in to team radio, at any distance", () => {
    const links = computeVoiceLinks([m("a", 0, 0), m("b", 0, 20000), m("c", 0, null)], new Map());
    expect(links.get(pairKey("a", "b"))).toBe("team");
    expect(links.get(pairKey("a", "c"))).toBe("team");
    const off = computeVoiceLinks([m("a", 0, 0), m("b", 0, 0, { team: false, prox: true })], new Map());
    expect(off.size).toBe(0);
  });

  it("links enemies only when both opted in, both flying and close", () => {
    const near = VOICE_PROX_OPEN_M - 10;
    expect(computeVoiceLinks([m("a", 0, 0), m("b", 1, near)], new Map()).get(pairKey("a", "b"))).toBe("prox");
    expect(computeVoiceLinks([m("a", 0, 0), m("b", 1, VOICE_PROX_OPEN_M + 10)], new Map()).size).toBe(0);
    expect(computeVoiceLinks([m("a", 0, 0), m("b", 1, null)], new Map()).size).toBe(0);
    const shy = m("b", 1, near, { team: true, prox: false });
    expect(computeVoiceLinks([m("a", 0, 0), shy], new Map()).size).toBe(0);
  });

  it("keeps an open proximity link until the wider close distance", () => {
    const between = (VOICE_PROX_OPEN_M + VOICE_PROX_CLOSE_M) / 2;
    const members = [m("a", 0, 0), m("b", 1, between)];
    expect(computeVoiceLinks(members, new Map()).size).toBe(0);
    const open = new Map([[pairKey("a", "b"), "prox" as const]]);
    expect(computeVoiceLinks(members, open).get(pairKey("a", "b"))).toBe("prox");
    const far = [m("a", 0, 0), m("b", 1, VOICE_PROX_CLOSE_M + 10)];
    expect(computeVoiceLinks(far, open).size).toBe(0);
  });
});

function peer(id: string): Peer & { inbox: ServerMessage[] } {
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
    send: (msg) => inbox.push(msg),
    inbox,
  };
}

const lastLinks = (p: { inbox: ServerMessage[] }) =>
  ([...p.inbox].reverse().find((x) => x.t === "voice_links") as Extract<ServerMessage, { t: "voice_links" }> | undefined)
    ?.links;

/** 2v2: a, c on team 0; b, d on team 1 (join balances teams). */
function room2v2(playing: boolean) {
  const [a, b, c, d] = ["a", "b", "c", "d"].map(peer) as [ReturnType<typeof peer>, ReturnType<typeof peer>, ReturnType<typeof peer>, ReturnType<typeof peer>];
  const room = new Room("ABCDE", 2, a, { minPlayers: 4, seed: () => 1 });
  for (const p of [b, c, d]) room.join(p);
  if (playing) {
    for (const p of [a, b, c, d]) room.setReady(p.id, true);
    for (let i = 0; i < COUNTDOWN_SECONDS * SIM_HZ; i++) room.step();
  }
  return { room, a, b, c, d };
}

describe("Room voice", () => {
  it("opens team radio in the lobby and tells both ends who offers", () => {
    const { room, a, c } = room2v2(false);
    expect(room.state().players.find((p) => p.id === "c")!.team).toBe(0);
    room.setVoice("a", true, false);
    expect(lastLinks(a)).toBeUndefined();
    room.setVoice("c", true, false);
    expect(lastLinks(a)).toEqual([{ id: "c", ch: "team", initiator: true, gen: 0 }]);
    expect(lastLinks(c)).toEqual([{ id: "a", ch: "team", initiator: false, gen: 0 }]);
    room.setVoice("c", false, false);
    expect(lastLinks(a)).toEqual([]);
  });

  it("relays signaling only along an open link", () => {
    const { room, a, b, c } = room2v2(false);
    room.setVoice("a", true, true);
    room.setVoice("c", true, true);
    room.setVoice("b", true, true);
    expect(room.relayRtc("a", "c", "offer", "sdp")).toBe(true);
    expect(c.inbox.at(-1)).toEqual({ t: "rtc", from: "a", kind: "offer", data: "sdp" });
    // An enemy in the lobby is not flying: no proximity link, nothing relayed.
    expect(room.relayRtc("a", "b", "offer", "sdp")).toBe(false);
    expect(b.inbox.some((x) => x.t === "rtc")).toBe(false);
    expect(room.relayRtc("a", "zz", "ice", "x")).toBe(false);
  });

  it("opens and closes proximity voice as enemies fly close and apart", () => {
    const { room, a, b } = room2v2(true);
    expect(room.phase).toBe("playing");
    room.setVoice("a", false, true);
    room.setVoice("b", false, true);
    const pa = room.jetOf("a")!.position;
    const pb = room.jetOf("b")!.position;
    pb.set(pa.x + VOICE_PROX_OPEN_M - 500, pa.y, pa.z);
    room.setVoice("a", false, true);
    expect(lastLinks(a)).toEqual([{ id: "b", ch: "prox", initiator: true, gen: 0 }]);
    expect(room.relayRtc("b", "a", "answer", "sdp")).toBe(true);
    pb.set(pa.x + VOICE_PROX_CLOSE_M + 2000, pa.y, pa.z);
    room.setVoice("a", false, true);
    expect(lastLinks(a)).toEqual([]);
    expect(lastLinks(b)).toEqual([]);
  });

  it("re-checks proximity on its own every few ticks", () => {
    const { room, a } = room2v2(true);
    room.setVoice("a", false, true);
    room.setVoice("b", false, true);
    const pa = room.jetOf("a")!.position;
    room.jetOf("b")!.position.set(pa.x + 1000, pa.y, pa.z);
    for (let i = 0; i < 15; i++) room.step();
    expect(lastLinks(a)?.map((l) => l.ch)).toEqual(["prox"]);
  });

  it("bumps the generation when a player reconnects", () => {
    const { room, a, c } = room2v2(false);
    room.setVoice("a", true, false);
    room.setVoice("c", true, false);
    const fresh: ServerMessage[] = [];
    room.reattach("c", (msg) => fresh.push(msg));
    expect(lastLinks(a)).toEqual([{ id: "c", ch: "team", initiator: true, gen: 1 }]);
    expect(lastLinks({ inbox: fresh })).toEqual([{ id: "a", ch: "team", initiator: false, gen: 1 }]);
  });

  it("drops links of a player who leaves", () => {
    const { room, a } = room2v2(false);
    room.setVoice("a", true, false);
    room.setVoice("c", true, false);
    room.leave("c");
    expect(lastLinks(a)).toEqual([]);
  });
});
