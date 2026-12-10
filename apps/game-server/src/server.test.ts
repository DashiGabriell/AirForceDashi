import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  PROTOCOL_VERSION,
  decodeServer,
  encodeClient,
  type ClientMessage,
  type ServerMessage,
} from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import {
  apiAuthenticator,
  devAuthenticator,
  parseOwnedAircraft,
  type Authenticator,
} from "./auth";
import type { MatchReward } from "@afd/net-protocol";
import type { RoomMatchReport } from "./room";
import { startGameServer, type GameServerHandle, type GameServerOptions } from "./server";

const ORIGINS = /^https?:\/\/localhost(:\d+)?$/;
let server: GameServerHandle | null = null;
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = null;
});

async function boot(
  auth: Authenticator = devAuthenticator(),
  minPlayers = 2,
  extra: Partial<GameServerOptions> = {},
) {
  server = await startGameServer({ port: 0, auth, minPlayers, allowedOrigins: ORIGINS, ...extra });
  return server;
}

interface TestClient {
  ws: WebSocket;
  inbox: ServerMessage[];
  send: (m: ClientMessage) => void;
  next: <T extends ServerMessage["t"]>(t: T, ms?: number) => Promise<Extract<ServerMessage, { t: T }>>;
  closed: Promise<number>;
}

async function connect(origin?: string): Promise<TestClient> {
  const ws = new WebSocket(
    `ws://127.0.0.1:${server!.port}`,
    origin ? { headers: { origin } } : {},
  );
  sockets.push(ws);
  const inbox: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.on("message", (d) => {
    const m = decodeServer(d.toString());
    if (m) inbox.push(m);
    for (const w of waiters.splice(0)) w();
  });
  const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
  await new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
    ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
  });
  return {
    ws,
    inbox,
    send: (m) => ws.send(encodeClient(m)),
    closed,
    next: (t, ms = 3000) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout waiting for ${t}`)), ms);
        const check = () => {
          const i = inbox.findIndex((m) => m.t === t);
          if (i >= 0) {
            clearTimeout(timer);
            resolve(inbox.splice(i, 1)[0] as never);
          } else waiters.push(check);
        };
        check();
      }),
  };
}

const hello = (token: string | null = null, callsign = "VIPER"): ClientMessage => ({
  t: "hello",
  v: PROTOCOL_VERSION,
  token,
  callsign,
  aircraft: 0,
  skinId: "factory",
  aaWeaponId: "aim-9-sidewinder",
  agWeaponId: "jdam",
  gunAmmoId: "",
});

describe("game server", () => {
  it("serves /health", async () => {
    const s = await boot();
    const res = await fetch(`http://127.0.0.1:${s.port}/health`);
    expect(await res.json()).toMatchObject({ ok: true, simHz: 30, rooms: 0, players: 0 });
  });

  it("rejects a foreign browser origin", async () => {
    await boot();
    await expect(connect("https://evil.example")).rejects.toThrow(/401/);
    const ok = await connect("http://localhost:5173");
    ok.send(hello());
    await ok.next("welcome");
  });

  it("hands out TURN credentials after welcome when TURN is set up", async () => {
    await boot(devAuthenticator(), 2, {
      turn: { secret: "x".repeat(32), urls: ["turn:h:3478?transport=udp"], ttlSec: 600 },
    });
    const c = await connect();
    c.send(hello("tok-turn"));
    const w = await c.next("welcome");
    const ice = await c.next("ice");
    const turn = ice.servers.find((s) => s.username);
    expect(turn?.urls).toEqual(["turn:h:3478?transport=udp"]);
    const [expiry, who] = (turn?.username ?? "").split(":");
    expect(who).toBe(w.id);
    expect(Number(expiry)).toBeGreaterThan(Date.now() / 1000);
  });

  it("sends no ice message without TURN", async () => {
    await boot();
    const c = await connect();
    c.send(hello());
    await c.next("welcome");
    await expect(c.next("ice", 300)).rejects.toThrow(/timeout/);
  });

  it("refuses an old protocol version", async () => {
    await boot();
    const c = await connect();
    c.send({ ...(hello() as Extract<ClientMessage, { t: "hello" }>), v: PROTOCOL_VERSION + 1 });
    expect((await c.next("error")).code).toBe("version");
    expect(await c.closed).toBe(4000);
  });

  it("plays a 1v1: create, join by code, ready, countdown, snapshots", async () => {
    await boot();
    const a = await connect();
    const b = await connect();
    a.send(hello(null, "ALPHA"));
    b.send(hello(null, "BRAVO"));
    const wa = await a.next("welcome");
    await b.next("welcome");

    a.send({ t: "create", teamSize: 2 });
    const created = await a.next("room");
    expect(created.room.hostId).toBe(wa.id);
    b.send({ t: "join", code: created.room.code.toLowerCase() });
    const joined = await b.next("room");
    expect(joined.room.players.map((p) => p.callsign).sort()).toEqual(["ALPHA", "BRAVO"]);

    a.send({ t: "ready", ready: true });
    b.send({ t: "ready", ready: true });
    const start = await a.next("start");
    expect(Object.keys(start.match.spawns)).toHaveLength(2);
    expect(server!.lobby.stats()).toEqual({ rooms: 1, players: 2, bots: 0, live: 1 });

    // Fast-forward the countdown instead of waiting 5 s of wall clock.
    const room = server!.lobby.get(created.room.code)!;
    while (room.phase === "countdown") room.step();
    a.send({ t: "input", frames: [{ seq: 1, bank: 0.5, pitch: 0, buttons: 0 }] });
    let snap = await a.next("snap");
    while (snap.snap.ack < 1) snap = await a.next("snap");
    expect(snap.snap.jets).toHaveLength(2);

    // Dropping mid-match keeps the slot for the reconnection grace period.
    b.ws.close();
    await b.closed;
    await new Promise((r) => setTimeout(r, 50));
    expect(server!.lobby.stats()).toEqual({ rooms: 1, players: 2, bots: 0, live: 1 });
    expect(room.phase).toBe("playing");
  });

  it("quick match: no code needed, two players meet in the same room", async () => {
    await boot();
    const a = await connect();
    const b = await connect();
    a.send(hello(null, "ALPHA"));
    b.send(hello(null, "BRAVO"));
    await a.next("welcome");
    await b.next("welcome");
    a.send({ t: "quick" });
    const first = await a.next("room");
    expect(first.room).toMatchObject({ quick: true, public: true });
    b.send({ t: "quick" });
    const second = await b.next("room");
    expect(second.room.code).toBe(first.room.code);
    expect(second.room.players).toHaveLength(2);
    expect(server!.lobby.stats()).toEqual({ rooms: 1, players: 2, bots: 0, live: 0 });
  });

  describe("reconnection", () => {
    /** a and b (fixed tokens, so dev auth gives the same ids again) in a running match. */
    async function match(extra: Partial<GameServerOptions> = {}) {
      await boot(devAuthenticator(), 2, extra);
      const a = await connect();
      const b = await connect();
      a.send(hello("tok-a", "ALPHA"));
      b.send(hello("tok-b", "BRAVO"));
      await a.next("welcome");
      const wb = await b.next("welcome");
      a.send({ t: "create", teamSize: 2 });
      const code = (await a.next("room")).room.code;
      b.send({ t: "join", code });
      await b.next("room");
      a.send({ t: "ready", ready: true });
      b.send({ t: "ready", ready: true });
      const start = await b.next("start");
      const room = server!.lobby.get(code)!;
      while (room.phase === "countdown") room.step();
      return { a, b, bId: wb.id, room, start };
    }

    it("a player who drops comes back to the same slot and match", async () => {
      const { b, bId, room, start } = await match();
      for (let i = 0; i < 30; i++) room.step();
      const before = room.combatOf(bId)!;
      b.ws.close();
      await b.closed;
      const b2 = await connect();
      b2.send(hello("tok-b", "BRAVO"));
      const w = await b2.next("welcome");
      expect(w).toMatchObject({ id: bId, resumed: true });
      expect((await b2.next("room")).room.phase).toBe("playing");
      expect((await b2.next("start")).match.matchId).toBe(start.match.matchId);
      // Same combat state, and a reloaded client counting from seq 1 is accepted.
      expect(room.combatOf(bId)).toBe(before);
      b2.send({ t: "input", frames: [{ seq: 1, bank: 0, pitch: 0, buttons: 0 }] });
      let snap = await b2.next("snap");
      while (snap.snap.ack < 1) snap = await b2.next("snap");
      expect(snap.snap.ack).toBe(1);
    });

    it("a second login while the old socket hangs takes the slot over", async () => {
      const { b, bId, room } = await match();
      const b2 = await connect();
      b2.send(hello("tok-b", "BRAVO"));
      expect(await b.closed).toBe(4002);
      expect(await b2.next("welcome")).toMatchObject({ id: bId, resumed: true });
      expect(room.has(bId)).toBe(true);
      expect(room.phase).toBe("playing");
    });

    it("after the grace period the slot is freed: the team forfeits, the leaver abandoned", async () => {
      const { a, b, bId } = await match({ reconnectSec: 0.2 });
      b.ws.close();
      await b.closed;
      const end = await a.next("end", 2000);
      expect(end.result.reason).toBe("forfeit");
      expect(end.result.players.find((p) => p.id === bId)).toMatchObject({ abandoned: true });
    });
  });

  it("reports the finished match and tells each player what they got", async () => {
    const reports: RoomMatchReport[] = [];
    const reportMatch = async (r: RoomMatchReport) => {
      reports.push(r);
      return new Map<string, MatchReward>(
        r.result.players.map((p) => [
          p.id,
          {
            matchId: r.result.matchId,
            won: r.result.winner === p.team,
            credits: p.abandoned ? 0 : 190,
            xp: 140,
            penalty: p.abandoned ? 25 : 0,
            balance: 500,
          },
        ]),
      );
    };
    await boot(devAuthenticator(), 2, { reportMatch });
    const a = await connect();
    const b = await connect();
    a.send(hello("tok-a", "ALPHA"));
    b.send(hello("tok-b", "BRAVO"));
    const wa = await a.next("welcome");
    const wb = await b.next("welcome");
    a.send({ t: "create", teamSize: 2 });
    const code = (await a.next("room")).room.code;
    b.send({ t: "join", code });
    await b.next("room");
    a.send({ t: "ready", ready: true });
    b.send({ t: "ready", ready: true });
    const start = await a.next("start");
    const room = server!.lobby.get(code)!;
    while (room.phase === "countdown") room.step();
    // b quits on purpose (pause menu): no grace period, the team forfeits.
    b.send({ t: "leave" });
    const end = await a.next("end");
    expect(end.result.matchId).toBe(start.match.matchId);
    const ra = (await a.next("reward")).reward;
    const rb = (await b.next("reward")).reward;
    expect(ra).toMatchObject({ matchId: start.match.matchId, won: true, credits: 190, penalty: 0 });
    expect(rb).toMatchObject({ won: false, credits: 0, penalty: 25 });
    expect(reports).toHaveLength(1);
    expect(reports[0]!.aircraft).toEqual({ [wa.id]: 0, [wb.id]: 0 });
    expect(reports[0]!.result.players.find((p) => p.id === wb.id)?.abandoned).toBe(true);
  });

  it.each([
    ["the economy could not be reached", async () => null],
    ["rewards are off", undefined],
  ] as const)("tells players nothing will be paid when %s", async (_why, reportMatch) => {
    await boot(devAuthenticator(), 2, reportMatch ? { reportMatch } : {});
    const a = await connect();
    const b = await connect();
    a.send(hello("tok-a", "ALPHA"));
    b.send(hello("tok-b", "BRAVO"));
    await a.next("welcome");
    await b.next("welcome");
    a.send({ t: "create", teamSize: 2 });
    const code = (await a.next("room")).room.code;
    b.send({ t: "join", code });
    await b.next("room");
    a.send({ t: "ready", ready: true });
    b.send({ t: "ready", ready: true });
    const start = await a.next("start");
    const room = server!.lobby.get(code)!;
    while (room.phase === "countdown") room.step();
    b.send({ t: "leave" });
    await a.next("end");
    expect((await a.next("reward_none")).matchId).toBe(start.match.matchId);
    expect((await b.next("reward_none")).matchId).toBe(start.match.matchId);
  });

  it("answers room_not_found and not_in_room", async () => {
    await boot();
    const c = await connect();
    c.send(hello());
    await c.next("welcome");
    c.send({ t: "join", code: "ZZZZZ" });
    expect((await c.next("error")).code).toBe("room_not_found");
    c.send({ t: "ready", ready: true });
    expect((await c.next("error")).code).toBe("not_in_room");
  });

  it("drops a socket that keeps sending garbage", async () => {
    await boot();
    const c = await connect();
    for (let i = 0; i < 12; i++) c.ws.send("{nope");
    expect(await c.closed).toBe(4003);
  });

  it("validates tokens against the API and kicks a duplicate login", async () => {
    const fakeFetch = (async (_url: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer good") {
        return new Response(
          JSON.stringify({
            playerId: "p-123",
            callsign: "REAL",
            aircraft: [{ aircraftId: "f22" }],
          }),
        );
      }
      return new Response("{}", { status: 401 });
    }) as typeof fetch;
    await boot(apiAuthenticator("http://api.test", fakeFetch));

    const bad = await connect();
    bad.send(hello("forged"));
    expect((await bad.next("error")).code).toBe("auth");
    expect(await bad.closed).toBe(4001);

    const first = await connect();
    first.send(hello("good", "IGNORED"));
    expect((await first.next("welcome")).id).toBe("p-123");
    first.send({ t: "create", teamSize: 2 });
    const room = await first.next("room");
    expect(room.room.players[0]!.callsign).toBe("REAL");

    const second = await connect();
    second.send(hello("good"));
    await second.next("welcome");
    expect(await first.closed).toBe(4002);
  });

  describe("loadout check", () => {
    const fleetFetch = (aircraft: Array<{ aircraftId: string }>) =>
      (async (_url: string, init?: RequestInit) => {
        const auth = new Headers(init?.headers).get("Authorization");
        if (auth !== "Bearer good") return new Response("{}", { status: 401 });
        return new Response(JSON.stringify({ playerId: "p-fleet", callsign: "FLEET", aircraft }));
      }) as typeof fetch;

    const loadoutHello = (over: Partial<Extract<ClientMessage, { t: "hello" }>>): ClientMessage => ({
      ...(hello("good") as Extract<ClientMessage, { t: "hello" }>),
      ...over,
    });

    it("refuses a jet the player does not own (4003 + error loadout)", async () => {
      await boot(apiAuthenticator("http://api.test", fleetFetch([{ aircraftId: "f22" }])));
      const c = await connect();
      c.send(loadoutHello({ aircraft: 1 })); // F-15 is not in the fleet
      expect((await c.next("error")).code).toBe("loadout");
      expect(await c.closed).toBe(4003);
    });

    it("refuses a weapon that does not fit the jet", async () => {
      await boot(apiAuthenticator("http://api.test", fleetFetch([{ aircraftId: "f22" }])));
      const c = await connect();
      c.send(loadoutHello({ agWeaponId: "jdam-b" })); // JDAM-B is B-2/F-15/F-35 only
      expect((await c.next("error")).code).toBe("loadout");
      expect(await c.closed).toBe(4003);
    });

    it("refuses gun ammo the jet's gun does not take", async () => {
      await boot(apiAuthenticator("http://api.test", fleetFetch([{ aircraftId: "f22" }])));
      const c = await connect();
      c.send(loadoutHello({ gunAmmoId: "laser" }));
      expect((await c.next("error")).code).toBe("loadout");
      expect(await c.closed).toBe(4003);
    });

    it("changes the loadout in the room without dropping the socket", async () => {
      await boot(apiAuthenticator("http://api.test", fleetFetch([{ aircraftId: "f22" }, { aircraftId: "f15" }])));
      const c = await connect();
      c.send(loadoutHello({ avatarId: 2 }));
      await c.next("welcome");
      c.send({ t: "create", teamSize: 2 });
      expect((await c.next("room")).room.players[0]!.avatarId).toBe(2);
      const change = {
        t: "loadout",
        aircraft: Aircraft.F15_EAGLE,
        skinId: "factory",
        aaWeaponId: "aim-9-sidewinder",
        agWeaponId: "",
        gunAmmoId: "",
        avatarId: 4,
      } as const;
      c.send(change);
      expect((await c.next("room")).room.players[0]).toMatchObject({
        aircraft: Aircraft.F15_EAGLE,
        avatarId: 4,
      });
      // A jet outside the fleet is refused, but the player stays connected and in the room.
      c.send({ ...change, aircraft: Aircraft.B2 });
      expect((await c.next("error")).code).toBe("loadout");
      c.send({ t: "ready", ready: true });
      const room = (await c.next("room")).room;
      expect(room.players[0]).toMatchObject({ aircraft: Aircraft.F15_EAGLE, ready: true });
      expect(c.ws.readyState).toBe(WebSocket.OPEN);
    });

    it("a jet bought while in the room is accepted despite the /me cache", async () => {
      const fleet = [{ aircraftId: "f22" }];
      let calls = 0;
      const live = (async (_url: string, init?: RequestInit) => {
        calls++;
        const auth = new Headers(init?.headers).get("Authorization");
        if (auth !== "Bearer good") return new Response("{}", { status: 401 });
        return new Response(JSON.stringify({ playerId: "p-buy", callsign: "BUY", aircraft: fleet }));
      }) as typeof fetch;
      await boot(apiAuthenticator("http://api.test", live));
      const c = await connect();
      c.send(loadoutHello({}));
      await c.next("welcome");
      c.send({ t: "create", teamSize: 2 });
      await c.next("room");
      fleet.push({ aircraftId: "f15" }); // bought in the hangar
      c.send({
        t: "loadout",
        aircraft: Aircraft.F15_EAGLE,
        skinId: "factory",
        aaWeaponId: "aim-9-sidewinder",
        agWeaponId: "",
        gunAmmoId: "",
        avatarId: 0,
      });
      expect((await c.next("room")).room.players[0]!.aircraft).toBe(Aircraft.F15_EAGLE);
      expect(calls).toBe(2);
    });

    it("accepts an owned jet with fitting weapons and an empty weapon slot", async () => {
      await boot(apiAuthenticator("http://api.test", fleetFetch([{ aircraftId: "f22" }])));
      const c = await connect();
      c.send(loadoutHello({ aaWeaponId: "", agWeaponId: "jdam" }));
      expect((await c.next("welcome")).id).toBe("p-fleet");
    });
  });
});

describe("parseOwnedAircraft", () => {
  it("maps /me aircraft ids to Aircraft values and drops unknown ids", () => {
    expect(parseOwnedAircraft([{ aircraftId: "f22" }, { aircraftId: "nope" }, {}])).toEqual([
      Aircraft.F22_RAPTOR,
    ]);
    expect(parseOwnedAircraft(undefined)).toEqual([]);
  });
});

describe("operations", () => {
  /** Raw socket with extra headers; resolves on open, rejects with the HTTP status. */
  const rawConnect = (headers: Record<string, string> = {}) =>
    new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server!.port}`, { headers });
      sockets.push(ws);
      ws.once("open", () => resolve(ws));
      ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
      ws.once("error", reject);
    });

  it("shows the build, protocol and drain state on /health", async () => {
    const s = await boot(devAuthenticator(), 2, { version: "abc1234" });
    const res = await fetch(`http://127.0.0.1:${s.port}/health`);
    expect(await res.json()).toMatchObject({
      ok: true,
      version: "abc1234",
      protocol: PROTOCOL_VERSION,
      draining: false,
      conns: 0,
      live: 0,
    });
  });

  it("caps open sockets per IP and frees the slot on close", async () => {
    await boot(devAuthenticator(), 2, { maxConnsPerIp: 2 });
    const first = await rawConnect();
    await rawConnect();
    await expect(rawConnect()).rejects.toThrow(/429/);
    const gone = new Promise((r) => first.once("close", r));
    first.close();
    await gone;
    await new Promise((r) => setTimeout(r, 20));
    await rawConnect();
  });

  it("behind a proxy, counts the X-Forwarded-For address the proxy added", async () => {
    await boot(devAuthenticator(), 2, { maxConnsPerIp: 1, trustProxy: true });
    await rawConnect({ "x-forwarded-for": "203.0.113.7" });
    // A forged first entry does not dodge the limit: the last one is the proxy's.
    await expect(rawConnect({ "x-forwarded-for": "1.2.3.4, 203.0.113.7" })).rejects.toThrow(/429/);
    await rawConnect({ "x-forwarded-for": "198.51.100.9" });
  });

  it("refuses everyone past the total cap", async () => {
    await boot(devAuthenticator(), 2, { maxConns: 1 });
    await rawConnect();
    await expect(rawConnect()).rejects.toThrow(/503/);
  });

  it("drains: the match under way finishes, nothing new starts, then 1012", async () => {
    const events: string[] = [];
    const s = await boot(devAuthenticator(), 2, { log: (e) => events.push(e) });
    const a = await connect();
    const b = await connect();
    const idle = await connect();
    a.send(hello("tok-a", "ALPHA"));
    b.send(hello("tok-b", "BRAVO"));
    idle.send(hello("tok-c", "CHARLIE"));
    await a.next("welcome");
    await b.next("welcome");
    await idle.next("welcome");
    a.send({ t: "create", teamSize: 2 });
    const code = (await a.next("room")).room.code;
    b.send({ t: "join", code });
    await b.next("room");
    a.send({ t: "ready", ready: true });
    b.send({ t: "ready", ready: true });
    await a.next("start");
    expect(events).toContain("match_start");
    const room = s.lobby.get(code)!;
    while (room.phase === "countdown") room.step();

    let done = false;
    const drained = s.drain(10_000).then((cut) => ((done = true), cut));
    expect((await idle.next("error")).code).toBe("draining");
    idle.send({ t: "create", teamSize: 2 });
    expect((await idle.next("error")).code).toBe("draining");
    const health = await (await fetch(`http://127.0.0.1:${s.port}/health`)).json();
    expect(health).toMatchObject({ draining: true, live: 1 });
    await new Promise((r) => setTimeout(r, 400));
    expect(done).toBe(false);

    // The match ends (b quits): the drain finishes and everyone hears 1012.
    b.send({ t: "leave" });
    await a.next("end");
    expect(await drained).toBe(0);
    expect(await a.closed).toBe(1012);
    expect(await idle.closed).toBe(1012);
    expect(events).toContain("drain_done");
  });

  it("drain gives up after the limit and reports the matches it cut", async () => {
    const s = await boot();
    const a = await connect();
    const b = await connect();
    a.send(hello("tok-a", "ALPHA"));
    b.send(hello("tok-b", "BRAVO"));
    await a.next("welcome");
    await b.next("welcome");
    a.send({ t: "create", teamSize: 2 });
    const code = (await a.next("room")).room.code;
    b.send({ t: "join", code });
    await b.next("room");
    a.send({ t: "ready", ready: true });
    b.send({ t: "ready", ready: true });
    await a.next("start");
    expect(await s.drain(300)).toBe(1);
    expect(await a.closed).toBe(1012);
  });
});
