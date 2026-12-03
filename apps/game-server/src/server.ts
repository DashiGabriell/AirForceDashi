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
import type { MatchReporter } from "./rewards";
import type { Peer, Room, RoomMatchReport } from "./room";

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
  /**
   * Seconds a player who drops mid-match keeps the slot (the server flies the
   * jet on the last input meanwhile). 0 = leave at once. Default 20.
   */
  reconnectSec?: number;
  /** Sends finished matches to the economy (production). Unset = no rewards. */
  reportMatch?: MatchReporter;
  log?: (event: string, data?: Record<string, unknown>) => void;
}

export const DEFAULT_RECONNECT_SEC = 20;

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
/** Input frames dropped (queue overflow) within this window before it is logged. */
const INPUT_FLOOD_FRAMES = 90;
const INPUT_FLOOD_WINDOW_MS = 10_000;

interface Conn {
  ws: WebSocket;
  peer: Peer | null;
  /** Who the hello authenticated as (re-checked on in-room loadout changes). */
  who: Identity | null;
  /** Token from hello, to ask the API again when a loadout is refused. */
  token: string | null;
  /** Input frames dropped for overflow in the current window (flood log). */
  inputDrops: number;
  dropWindowStart: number;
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
  const reconnectMs = Math.max(0, opts.reconnectSec ?? DEFAULT_RECONNECT_SEC) * 1000;
  /** One live socket per player: a second login kicks the first. */
  const byPlayer = new Map<string, Conn>();
  /** Players who dropped mid-match: slot kept until the timer fires. */
  const parked = new Map<string, { room: Room; timer: NodeJS.Timeout }>();

  const onMatchEnd = (report: RoomMatchReport) => {
    const r = report.result;
    log("match_end", {
      code: report.code,
      matchId: r.matchId,
      winner: r.winner,
      reason: r.reason,
      score: r.score,
      durationSec: r.durationSec,
      players: r.players.length,
      abandoned: r.players.filter((p) => p.abandoned).map((p) => p.id),
    });
    if (!opts.reportMatch) return;
    void opts.reportMatch(report).then((rewards) => {
      if (!rewards) return;
      log("rewards", { matchId: r.matchId, paid: rewards.size });
      // Whoever is still online hears what they got (leavers included).
      for (const [id, reward] of rewards) {
        const c = byPlayer.get(id);
        if (c) send(c, { t: "reward", reward });
      }
    });
  };

  const lobby = new Lobby({
    minPlayers: opts.minPlayers,
    spawnMode: opts.spawnMode ?? "versus",
    killLimit: opts.killLimit,
    timeLimitSec: opts.timeLimitSec,
    endScreenSec: opts.endScreenSec,
    onMatchEnd,
  });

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

  /**
   * Socket gone. Mid-match the slot is kept for `reconnectSec` (the jet keeps
   * flying on its last input); otherwise the player leaves the room at once.
   */
  const dropConn = (c: Conn) => {
    const room = c.room;
    const id = c.peer?.id;
    c.room = null;
    if (!room || !id) return;
    const live = room.phase === "countdown" || room.phase === "playing";
    if (!live || reconnectMs <= 0) {
      lobby.leave(room, id);
      return;
    }
    const timer = setTimeout(() => {
      if (parked.get(id)?.room !== room) return;
      parked.delete(id);
      lobby.leave(room, id);
      log("reconnect_timeout", { player: id, code: room.code });
    }, reconnectMs);
    parked.set(id, { room, timer });
    log("player_dropped", { player: id, code: room.code });
  };

  /** Loadout check; on a refusal asks the API again (the jet may be new). */
  const checkLoadout = async (
    c: Conn,
    loadout: { aircraft: number; aaWeaponId: string; agWeaponId: string },
  ): Promise<boolean> => {
    if (c.who && loadoutAllowed(c.who, loadout)) return true;
    if (!c.peer && !c.who) return false;
    const fresh = await opts.auth(c.token, c.peer?.callsign ?? c.who?.callsign ?? "", { fresh: true });
    if (!fresh || fresh.playerId !== c.who?.playerId) return false;
    c.who = fresh;
    return loadoutAllowed(fresh, loadout);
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
      c.token = msg.token;
      c.who = await opts.auth(msg.token, msg.callsign);
      const ok = c.who ? await checkLoadout(c, msg) : false;
      c.authing = false;
      const who = c.who;
      if (c.ws.readyState !== WebSocket.OPEN) return;
      if (!who) {
        fail(c, "auth");
        c.ws.close(4001, "auth");
        return;
      }
      // The client picks the jet and weapons; the server only flies what the player owns.
      if (!ok) {
        log("loadout_refused", { player: who.playerId, aircraft: msg.aircraft });
        fail(c, "loadout");
        c.ws.close(4003, "loadout");
        return;
      }
      // Coming back: from a socket still half-open (take its room over) or
      // from the grace period after a drop.
      let resume: Room | null = null;
      const prev = byPlayer.get(who.playerId);
      if (prev && prev !== c) {
        resume = prev.room;
        prev.room = null;
        prev.ws.close(4002, "replaced");
      }
      const wasParked = parked.get(who.playerId);
      if (wasParked) {
        clearTimeout(wasParked.timer);
        parked.delete(who.playerId);
        resume = wasParked.room;
      }
      byPlayer.set(who.playerId, c);
      const fresh: Peer = {
        id: who.playerId,
        callsign: who.callsign.slice(0, 16),
        aircraft: msg.aircraft,
        skinId: msg.skinId,
        aaWeaponId: msg.aaWeaponId,
        agWeaponId: msg.agWeaponId,
        avatarId: msg.avatarId ?? 0,
        send: (m) => send(c, m),
      };
      c.peer = fresh;
      const kept = resume ? resume.reattach(who.playerId, fresh.send) : null;
      if (resume && kept) {
        c.peer = kept;
        c.room = resume;
        // Between matches the hello's loadout wins (it was just checked).
        if (resume.phase === "lobby") {
          const { id: _id, callsign: _cs, send: _send, ...loadout } = fresh;
          resume.setLoadout(who.playerId, loadout);
        }
      }
      send(c, { t: "welcome", id: who.playerId, simHz: SIM_HZ, resumed: !!c.room });
      if (c.room) {
        c.room.sendStateTo(who.playerId);
        log("player_resumed", { player: who.playerId, code: c.room.code });
      } else {
        log("hello", { player: who.playerId });
      }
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
      if (!(await checkLoadout(c, msg))) {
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
    else if (msg.t === "input") {
      const dropped = room.pushInputs(peer.id, msg.frames);
      if (dropped) noteInputDrops(c, dropped);
    }
  };

  /** Logs (once per window) a player whose client keeps running ahead of real time. */
  const noteInputDrops = (c: Conn, n: number) => {
    const now = Date.now();
    if (now - c.dropWindowStart >= INPUT_FLOOD_WINDOW_MS) {
      c.dropWindowStart = now;
      c.inputDrops = 0;
    }
    const before = c.inputDrops;
    c.inputDrops += n;
    if (before < INPUT_FLOOD_FRAMES && c.inputDrops >= INPUT_FLOOD_FRAMES) {
      log("input_flood", { player: c.peer?.id, dropped: c.inputDrops, windowSec: INPUT_FLOOD_WINDOW_MS / 1000 });
    }
  };

  wss.on("connection", (ws) => {
    const c: Conn = {
      ws,
      peer: null,
      who: null,
      token: null,
      inputDrops: 0,
      dropWindowStart: Date.now(),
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
        if (c.windowCount === MAX_MSGS_PER_SEC + 1) {
          log("rate_limited", { player: c.peer?.id ?? null, perSec: MAX_MSGS_PER_SEC });
        }
        ws.close(4008, "rate");
        return;
      }
      const msg = isBinary ? null : decodeClient(data.toString());
      if (!msg) {
        fail(c, "bad_message");
        if (++c.strikes >= MAX_STRIKES) {
          log("bad_messages", { player: c.peer?.id ?? null, strikes: c.strikes });
          ws.close(4003, "bad messages");
        }
        return;
      }
      handle(c, msg).catch((err) => {
        log("handler_error", { error: String(err) });
      });
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      dropConn(c);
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
      for (const p of parked.values()) clearTimeout(p.timer);
      parked.clear();
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((r) => wss.close(() => r()));
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}
