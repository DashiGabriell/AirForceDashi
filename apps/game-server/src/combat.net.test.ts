import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import {
  Btn,
  JetFlag,
  PROTOCOL_VERSION,
  decodeServer,
  encodeClient,
  type ServerMessage,
} from "@afd/net-protocol";
import { Aircraft } from "@afd/shared-types";
import { devAuthenticator } from "./auth";
import { startGameServer, type GameServerHandle } from "./server";

/**
 * Fase 3 end to end over real sockets: two headless pilots fly head-on, one
 * fires on a server lock, the other is shot down. Both get the kill, the
 * match ends on the kill limit and the room goes back to the lobby.
 */
let server: GameServerHandle | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

async function pilot(port: number, name: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const inbox: ServerMessage[] = [];
  ws.on("message", (d) => {
    const m = decodeServer(d.toString());
    if (m) inbox.push(m);
  });
  await new Promise((r) => ws.once("open", r));
  const send = (m: Parameters<typeof encodeClient>[0]) => ws.send(encodeClient(m));
  send({
    t: "hello",
    v: PROTOCOL_VERSION,
    token: null,
    callsign: name,
    aircraft: Aircraft.F22_RAPTOR,
    skinId: "factory",
    aaWeaponId: "aim-9-sidewinder",
    agWeaponId: "jdam",
    gunAmmoId: "",
  });
  const until = async <T extends ServerMessage["t"]>(t: T, ms = 5000) => {
    const t0 = Date.now();
    for (;;) {
      const m = inbox.find((x) => x.t === t);
      if (m) return m as Extract<ServerMessage, { t: T }>;
      if (Date.now() - t0 > ms) throw new Error(`${name}: no ${t}`);
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  const welcome = await until("welcome");
  const sync = async (c: number) => {
    send({ t: "ping", c });
    const t0 = Date.now();
    while (!inbox.some((m) => m.t === "pong" && m.c === c)) {
      if (Date.now() - t0 > 5000) throw new Error(`${name}: no pong`);
      await new Promise((r) => setImmediate(r));
    }
  };
  return { ws, send, inbox, until, sync, id: welcome.id };
}

describe("combat over the network", () => {
  it("lock → fire → kill → match end → back to lobby", async () => {
    server = await startGameServer({
      port: 0,
      auth: devAuthenticator(),
      minPlayers: 2,
      killLimit: 1,
      endScreenSec: 0.5,
      allowedOrigins: /.*/,
    });
    const a = await pilot(server.port, "ALPHA");
    const b = await pilot(server.port, "BRAVO");
    a.send({ t: "create", teamSize: 2 });
    const code = (await a.until("room")).room.code;
    b.send({ t: "join", code });
    await b.until("room");
    a.send({ t: "ready", ready: true });
    b.send({ t: "ready", ready: true });
    await a.until("start");
    const room = server.lobby.get(code)!;
    while (room.phase === "countdown") room.step();

    // Drive the server by hand (fast-forward): 4 input frames per message,
    // then 4 ticks. A ping after the input proves the server has the frames
    // (one socket is ordered), so a tick never races the network. Paced to
    // stay under the server's per-socket message limit.
    let seq = 0;
    for (let batch = 0; batch < 300 && room.phase === "playing"; batch++) {
      const snap = [...a.inbox].reverse().find((m) => m.t === "snap");
      const me = snap?.t === "snap" ? snap.snap.jets.find((j) => j.id === a.id) : undefined;
      const fire = me && me.flags & JetFlag.LOCKED ? Btn.FIRE : 0;
      const fa = [];
      const fb = [];
      for (let k = 0; k < 4; k++) {
        seq++;
        fa.push({ seq, bank: 0, pitch: 0, buttons: k === 0 ? fire : 0 });
        fb.push({ seq, bank: 0, pitch: 0, buttons: 0 });
      }
      a.send({ t: "input", frames: fa });
      b.send({ t: "input", frames: fb });
      await Promise.all([a.sync(batch), b.sync(batch), new Promise((r) => setTimeout(r, 20))]);
      for (let k = 0; k < 4; k++) room.step();
    }

    const kill = await b.until("kill");
    expect(kill.kill).toMatchObject({ killerId: a.id, victimId: b.id });
    await a.until("kill");
    const end = await a.until("end");
    expect(end.result).toMatchObject({ winner: 0, reason: "kills", score: [1, 0] });
    expect(end.result.players.find((p) => p.id === a.id)?.kills).toBe(1);
    // Guided missiles were in the snapshots with owner and target.
    const sawMissile = a.inbox.some(
      (m) => m.t === "snap" && m.snap.missiles.some((x) => x.owner === a.id && x.target === b.id),
    );
    expect(sawMissile).toBe(true);
    for (let i = 0; i < 20; i++) room.step();
    expect(room.phase).toBe("lobby");
    a.ws.close();
    b.ws.close();
  }, 30000);
});
