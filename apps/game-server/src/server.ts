import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import {
  PROTOCOL_VERSION,
  SIM_DT,
  SIM_HZ,
  decodeClient,
  encodeServer,
  type ClientMessage,
  type ErrorCode,
  type ServerMessage,
} from "@afd/net-protocol";
import { isWeaponCompatible } from "@afd/game-core";
import type { Aircraft } from "@afd/shared-types";
import type { Authenticator, Identity } from "./auth";
import { Lobby } from "./lobby";
import type { Peer, Room } from "./room";

export interface GameServerOptions {
  port: number;
  auth: Authenticator;
  minPlayers: number;
  spawnMode?: "versus" | "formation";
  /** Match rules (defaults: 10 kills, 600 s, 8 s result screen). */
  killLimit?: number;
  timeLimitSec?: number;
  endScreenSec?: number;
  allowedOrigins: RegExp;
  log?: (event: string, data?: Record<string, unknown>) => void;
}

export interface GameServerHandle {
  port: number;
  lobby: Lobby;
  close: () => Promise<void>;
}

/** Hard cap on one frame; a 30-frame input batch is ~1 KB. */
const MAX_PAYLOAD = 16 * 1024;
/** Messages per second per socket before it is dropped (input is ~30/s). */
const MAX_MSGS_PER_SEC = 120;
/** Malformed messages tolerated before the socket is dropped. */
const MAX_STRIKES = 10;
/** Seconds to send `hello` after connecting. */
const HELLO_TIMEOUT_MS = 5000;

interface Conn {
  ws: WebSocket;
  peer: Peer | null;
  /** Who the hello authenticated as (re-checked on in-room loadout changes). */
  who: Identity | null;
  room: Room | null;
  authing: boolean;
  strikes: number;
  windowStart: number;
  windowCount: number;
}

/**
 * The jet must be one the player owns, and each weapon must be one that fits
 * that jet. An empty weapon id means "none" and is always allowed.
 */
export function loadoutAllowed(
  who: Identity,
  hello: { aircraft: number; aaWeaponId: string; agWeaponId: string },
): boolean {
  if (!who.aircraft.includes(hello.aircraft)) return false;
  const aircraft = hello.aircraft as Aircraft;
  if (hello.aaWeaponId && !isWeaponCompatible(hello.aaWeaponId, aircraft, "aa")) return false;
  if (hello.agWeaponId && !isWeaponCompatible(hello.agWeaponId, aircraft, "ag")) return false;
  return true;
}

export async function startGameServer(opts: GameServerOptions): Promise<GameServerHandle> {
  const log = opts.log ?? (() => {});
  const lobby = new Lobby({
    minPlayers: opts.minPlayers,
    spawnMode: opts.spawnMode ?? "versus",
    killLimit: opts.killLimit,
    timeLimitSec: opts.timeLimitSec,
    endScreenSec: opts.endScreenSec,
  });
  /** One live socket per player: a second login kicks the first. */
  const byPlayer = new Map<string, Conn>();

  const http: Server = createServer((req, res) => {
    if (req.url === "/health" || req.url === "/") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, simHz: SIM_HZ, ...lobby.stats() }));
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_PAYLOAD,
    verifyClient: ({ req }: { req: IncomingMessage }) => {
      // Browsers always send Origin; non-browser tools may omit it.
      const origin = req.headers.origin;
      return !origin || opts.allowedOrigins.test(origin);
    },
  });

  const send = (c: Conn, msg: ServerMessage) => {
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(encodeServer(msg));
  };
  const fail = (c: Conn, code: ErrorCode, message?: string) =>
    send(c, message ? { t: "error", code, message } : { t: "error", code });

  const leaveRoom = (c: Conn) => {
    if (c.room && c.peer) lobby.leave(c.room, c.peer.id);
    c.room = null;
  };

  const handle = async (c: Conn, msg: ClientMessage) => {
    if (msg.t === "ping") {
      send(c, { t: "pong", c: msg.c, s: Date.now() });
      return;
    }
    if (!c.peer) {
      if (msg.t !== "hello" || c.authing) {
        fail(c, "auth", "send hello first");
        return;
      }
      if (msg.v !== PROTOCOL_VERSION) {
        fail(c, "version", `server speaks v${PROTOCOL_VERSION}`);
        c.ws.close(4000, "version");
        return;
      }
      c.authing = true;
      const who = await opts.auth(msg.token, msg.callsign);
      c.authing = false;
      if (c.ws.readyState !== WebSocket.OPEN) return;
      if (!who) {
        fail(c, "auth");
        c.ws.close(4001, "auth");
        return;
      }
      // The client picks the jet and weapons; the server only flies what the player owns.
      if (!loadoutAllowed(who, msg)) {
        log("loadout_refused", { player: who.playerId, aircraft: msg.aircraft });
        fail(c, "loadout");
        c.ws.close(4003, "loadout");
        return;
      }
      const prev = byPlayer.get(who.playerId);
      if (prev && prev !== c) {
        leaveRoom(prev);
        prev.ws.close(4002, "replaced");
      }
      byPlayer.set(who.playerId, c);
      c.peer = {
        id: who.playerId,
        callsign: who.callsign.slice(0, 16),
        aircraft: msg.aircraft,
        skinId: msg.skinId,
        aaWeaponId: msg.aaWeaponId,
        agWeaponId: msg.agWeaponId,
        avatarId: msg.avatarId ?? 0,
        send: (m) => send(c, m),
      };
      c.who = who;
      send(c, { t: "welcome", id: who.playerId, simHz: SIM_HZ });
      log("hello", { player: who.playerId });
      return;
    }

    const peer = c.peer;
    switch (msg.t) {
      case "hello":
        return;
      case "create": {
        leaveRoom(c);
        c.room = lobby.create(peer, msg.teamSize);
        log("room_create", { code: c.room.code, player: peer.id });
        return;
      }
      case "join": {
        const room = lobby.get(msg.code);
        if (!room) {
          fail(c, "room_not_found");
          return;
        }
        if (c.room !== room) leaveRoom(c);
        const err = room.join(peer);
        if (err) {
          fail(c, err);
          return;
        }
        c.room = room;
        log("room_join", { code: room.code, player: peer.id });
        return;
      }
      case "leave":
        leaveRoom(c);
        send(c, { t: "left" });
        return;
      default:
        break;
    }

    const room = c.room;
    if (!room) {
      fail(c, "not_in_room");
      return;
    }
    if (msg.t === "loadout") {
      // Same ownership check as hello; a refusal keeps the old loadout and the socket.
      if (!c.who || !loadoutAllowed(c.who, msg)) {
        log("loadout_refused", { player: peer.id, aircraft: msg.aircraft });
        fail(c, "loadout");
        return;
      }
      const { t: _t, ...loadout } = msg;
      if (!room.setLoadout(peer.id, loadout)) fail(c, "loadout", "match already started");
      return;
    }
    if (msg.t === "ready") room.setReady(peer.id, msg.ready);
    else if (msg.t === "team") room.setTeam(peer.id, msg.team);
    else if (msg.t === "input") room.pushInputs(peer.id, msg.frames);
  };

  wss.on("connection", (ws) => {
    const c: Conn = {
      ws,
      peer: null,
      who: null,
      room: null,
      authing: false,
      strikes: 0,
      windowStart: Date.now(),
      windowCount: 0,
    };
    const helloTimer = setTimeout(() => {
      if (!c.peer) ws.close(4001, "hello timeout");
    }, HELLO_TIMEOUT_MS);

    ws.on("message", (data: RawData, isBinary: boolean) => {
      const now = Date.now();
      if (now - c.windowStart >= 1000) {
        c.windowStart = now;
        c.windowCount = 0;
      }
      if (++c.windowCount > MAX_MSGS_PER_SEC) {
        ws.close(4008, "rate");
        return;
      }
      const msg = isBinary ? null : decodeClient(data.toString());
      if (!msg) {
        fail(c, "bad_message");
        if (++c.strikes >= MAX_STRIKES) ws.close(4003, "bad messages");
        return;
      }
      handle(c, msg).catch((err) => {
        log("handler_error", { error: String(err) });
      });
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      leaveRoom(c);
      if (c.peer && byPlayer.get(c.peer.id) === c) byPlayer.delete(c.peer.id);
    });
    ws.on("error", () => {});
  });

  // Fixed-rate sim loop with drift correction (setInterval alone drifts on Node).
  const stepMs = SIM_DT * 1000;
  let next = performance.now();
  let timer: NodeJS.Timeout | null = null;
  let running = true;
  const loop = () => {
    if (!running) return;
    const now = performance.now();
    // After a long stall (GC, host steal), skip ahead instead of bursting.
    if (now - next > 1000) next = now;
    while (next <= now) {
      lobby.step();
      next += stepMs;
    }
    timer = setTimeout(loop, Math.max(0, next - performance.now()));
  };
  loop();

  await new Promise<void>((resolve) => http.listen(opts.port, resolve));
  const port = (http.address() as AddressInfo).port;
  log("listening", { port });

  return {
    port,
    lobby,
    close: async () => {
      running = false;
      if (timer) clearTimeout(timer);
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}
