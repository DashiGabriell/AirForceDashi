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
import { startGameServer, type GameServerHandle } from "./server";

const ORIGINS = /^https?:\/\/localhost(:\d+)?$/;
let server: GameServerHandle | null = null;
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = null;
});

async function boot(auth: Authenticator = devAuthenticator(), minPlayers = 2) {
  server = await startGameServer({ port: 0, auth, minPlayers, allowedOrigins: ORIGINS });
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
    expect(server!.lobby.stats()).toEqual({ rooms: 1, players: 2 });

    // Fast-forward the countdown instead of waiting 5 s of wall clock.
    const room = server!.lobby.get(created.room.code)!;
    while (room.phase === "countdown") room.step();
    a.send({ t: "input", frames: [{ seq: 1, bank: 0.5, pitch: 0, buttons: 0 }] });
    let snap = await a.next("snap");
    while (snap.snap.ack < 1) snap = await a.next("snap");
    expect(snap.snap.jets).toHaveLength(2);

    b.ws.close();
    await b.closed;
    await new Promise((r) => setTimeout(r, 50));
    expect(server!.lobby.stats()).toEqual({ rooms: 1, players: 1 });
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
