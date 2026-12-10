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
  type MatchReward,
  type ServerMessage,
} from "@afd/net-protocol";
import { gunForAircraft, isGunAmmoCompatible, isWeaponCompatible } from "@afd/game-core";
import type { Aircraft } from "@afd/shared-types";
import type { Authenticator, Identity } from "./auth";
import { Lobby } from "./lobby";
import type { MatchReporter } from "./rewards";
import type { Peer, Room, RoomMatchReport, RoomMatchStart } from "./room";
import { turnIceServers, type TurnConfig } from "./turn";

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
  /** Build id shown on /health (commit hash in the VPS bundle). */
  version?: string;
  /** Open sockets allowed from one IP (default 12). */
  maxConnsPerIp?: number;
  /** Open sockets allowed in total (default 500). */
  maxConns?: number;
  /**
   * Take the client IP from X-Forwarded-For (last entry, the one the proxy
   * added). Only behind a proxy that sets it (Caddy on the VPS); otherwise a
   * client could pick its own IP and dodge the per-IP limit.
   */
  trustProxy?: boolean;
  /** Logs a `stats` line this often while anyone is connected. 0/unset = never. */
  statsIntervalSec?: number;
  /** TURN for voice: each player gets short-lived credentials after `welcome`. */
  turn?: TurnConfig | null;
  log?: (event: string, data?: Record<string, unknown>) => void;
}

export const DEFAULT_RECONNECT_SEC = 20;
export const DEFAULT_MAX_CONNS_PER_IP = 12;
export const DEFAULT_MAX_CONNS = 500;

export interface GameServerHandle {
  port: number;
  lobby: Lobby;
  /**
   * Graceful stop: no new matches, waits (up to `maxMs`) for the ones under
   * way to end and their rewards to be sent, then closes every socket.
   * Resolves with how many matches were still running when time ran out.
   */
  drain: (maxMs: number) => Promise<number>;
  /** Hard stop: closes everything now. */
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
/** WebSocket close code for "server restarting" (RFC 6455 1012). */
const CLOSE_RESTART = 1012;
/** At most one `ip_limited` log per IP in this window. */
const IP_LOG_WINDOW_MS = 60_000;
/** Input frames dropped (queue overflow) within this window before it is logged. */
const INPUT_FLOOD_FRAMES = 90;
const INPUT_FLOOD_WINDOW_MS = 10_000;

interface Conn {
  ws: WebSocket;
  ip: string;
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
  hello: { aircraft: number; aaWeaponId: string; agWeaponId: string; gunAmmoId?: string },
): boolean {
  if (!who.aircraft.includes(hello.aircraft)) return false;
  const aircraft = hello.aircraft as Aircraft;
  if (hello.aaWeaponId && !isWeaponCompatible(hello.aaWeaponId, aircraft, "aa")) return false;
  if (hello.agWeaponId && !isWeaponCompatible(hello.agWeaponId, aircraft, "ag")) return false;
  // Gun ammo is free (D12 open): "" = the gun's default; anything else must fit the gun.
  if (hello.gunAmmoId && !isGunAmmoCompatible(gunForAircraft(aircraft), hello.gunAmmoId)) {
    return false;
  }
  return true;
}

/**
 * Client IP for the per-IP limit. Behind a trusted proxy, the last
 * X-Forwarded-For entry (the proxy appends the address it saw).
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const raw = req.headers["x-forwarded-for"];
    const list = (Array.isArray(raw) ? raw.join(",") : raw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const last = list[list.length - 1];
    if (last) return last;
  }
  return req.socket.remoteAddress ?? "unknown";
}

export async function startGameServer(opts: GameServerOptions): Promise<GameServerHandle> {
  const log = opts.log ?? (() => {});
  const reconnectMs = Math.max(0, opts.reconnectSec ?? DEFAULT_RECONNECT_SEC) * 1000;
  const maxPerIp = Math.max(1, opts.maxConnsPerIp ?? DEFAULT_MAX_CONNS_PER_IP);
  const maxConns = Math.max(1, opts.maxConns ?? DEFAULT_MAX_CONNS);
  const trustProxy = opts.trustProxy ?? false;
  const startedAt = Date.now();
  /** Shutting down: matches under way finish, no new ones start. */
  let draining = false;
  /** Match reports still being sent to the API (a stop waits for them). */
  let pendingReports = 0;
  /** Open sockets per client IP. */
  const perIp = new Map<string, number>();
  const ipLogged = new Map<string, number>();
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
    const humans = r.players.filter((p) => !p.bot).map((p) => p.id);
    // Whoever is still online hears what they got (leavers included); anyone
    // the economy did not pay hears that too, so the result screen stops waiting.
    const deliver = (rewards: Map<string, MatchReward> | null) => {
      for (const id of humans) {
        const c = byPlayer.get(id);
        if (!c) continue;
        const reward = rewards?.get(id);
        send(c, reward ? { t: "reward", reward } : { t: "reward_none", matchId: r.matchId });
      }
    };
    if (!opts.reportMatch) {
      deliver(null);
      return;
    }
    pendingReports++;
    void opts
      .reportMatch(report)
      .catch((e: unknown) => {
        log("reward_error", { matchId: r.matchId, error: String(e) });
        return null;
      })
      .then((rewards) => {
        pendingReports--;
        if (rewards) log("rewards", { matchId: r.matchId, paid: rewards.size });
        deliver(rewards);
      });
  };

  const onMatchStart = (m: RoomMatchStart) => log("match_start", { ...m });

  const lobby = new Lobby({
    minPlayers: opts.minPlayers,
    onMatchStart,
    canStartMatch: () => !draining,
    spawnMode: opts.spawnMode ?? "versus",
    killLimit: opts.killLimit,
    timeLimitSec: opts.timeLimitSec,
    endScreenSec: opts.endScreenSec,
    onMatchEnd,
  });

  const http: Server = createServer((req, res) => {
    if (req.url === "/health" || req.url === "/") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          version: opts.version ?? "dev",
          protocol: PROTOCOL_VERSION,
          simHz: SIM_HZ,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          draining,
          conns: wss.clients.size,
          ...lobby.stats(),
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_PAYLOAD,
    verifyClient: (
      { req }: { req: IncomingMessage },
      done: (ok: boolean, code?: number, message?: string) => void,
    ) => {
      // Browsers always send Origin; non-browser tools may omit it.
      const origin = req.headers.origin;
      if (origin && !opts.allowedOrigins.test(origin)) return done(false, 401);
      if (wss.clients.size >= maxConns) {
        log("server_full", { conns: wss.clients.size });
        return done(false, 503, "server full");
      }
      const ip = clientIp(req, trustProxy);
      const open = perIp.get(ip) ?? 0;
      if (open >= maxPerIp) {
        const now = Date.now();
        if (now - (ipLogged.get(ip) ?? 0) >= IP_LOG_WINDOW_MS) {
          ipLogged.set(ip, now);
          log("ip_limited", { ip, open, max: maxPerIp });
        }
        return done(false, 429, "too many connections");
      }
      done(true);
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
    loadout: { aircraft: number; aaWeaponId: string; agWeaponId: string; gunAmmoId?: string },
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
        gunAmmoId: msg.gunAmmoId,
        avatarId: msg.avatarId ?? 0,
        frameId: msg.frameId ?? "",
        decals: msg.decals ?? [],
        level: msg.level ?? 0,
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
      if (opts.turn) send(c, { t: "ice", servers: turnIceServers(opts.turn, who.playerId) });
      if (c.room) {
        c.room.sendStateTo(who.playerId);
        log("player_resumed", { player: who.playerId, code: c.room.code });
      } else {
        log("hello", { player: who.playerId });
      }
      return;
    }

    const peer = c.peer;
    // Shutting down: the matches under way finish, nothing new starts.
    const opens = msg.t === "create" || msg.t === "join" || msg.t === "quick";
    if (draining && (opens || (msg.t === "ready" && msg.ready))) {
      fail(c, "draining");
      return;
    }
    switch (msg.t) {
      case "hello":
        return;
      case "create": {
        leaveRoom(c);
        c.room = lobby.create(peer, msg.teamSize, msg.public ? "public" : "private");
        log("room_create", { code: c.room.code, player: peer.id, kind: c.room.kind });
        return;
      }
      case "quick": {
        leaveRoom(c);
        const { room, created } = lobby.quick(peer);
        c.room = room;
        log(created ? "room_create" : "room_join", { code: room.code, player: peer.id, kind: room.kind, quick: true });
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
      case "voice":
        // Kept on the peer, so it follows the player into the next room.
        peer.voiceTeam = msg.team;
        peer.voiceProx = msg.prox;
        c.room?.setVoice(peer.id, msg.team, msg.prox);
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
    if (msg.t === "rtc") {
      // Dropped quietly when no link allows it (it may have just closed).
      room.relayRtc(peer.id, msg.to, msg.kind, msg.data);
      return;
    }
    if (msg.t === "add_bot" || msg.t === "remove_bot") {
      const err =
        msg.t === "add_bot" ? room.addBot(peer.id, msg.team, msg.skill) : room.removeBot(peer.id, msg.id);
      if (err) fail(c, err);
      else log(msg.t, { code: room.code, player: peer.id, ...(msg.t === "add_bot" ? { skill: msg.skill } : { bot: msg.id }) });
      return;
    }
    if (msg.t === "ready") room.setReady(peer.id, msg.ready);
    else if (msg.t === "away") room.setAway(peer.id, msg.away);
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

  wss.on("connection", (ws, req) => {
    const ip = clientIp(req, trustProxy);
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    const c: Conn = {
      ws,
      ip,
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
      const left = (perIp.get(c.ip) ?? 1) - 1;
      if (left > 0) perIp.set(c.ip, left);
      else perIp.delete(c.ip);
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

  // Usage in the logs (docker logs afd-game), only while someone is around.
  const statsMs = Math.max(0, opts.statsIntervalSec ?? 0) * 1000;
  const statsTimer = statsMs
    ? setInterval(() => {
        const s = lobby.stats();
        if (wss.clients.size === 0 && s.rooms === 0) return;
        log("stats", { conns: wss.clients.size, ips: perIp.size, ...s, parked: parked.size });
      }, statsMs)
    : null;
  statsTimer?.unref();
  // Old entries of the per-IP log throttle.
  const ipLogSweep = setInterval(() => {
    const cutoff = Date.now() - IP_LOG_WINDOW_MS;
    for (const [ip, t] of ipLogged) if (t < cutoff) ipLogged.delete(ip);
  }, IP_LOG_WINDOW_MS);
  ipLogSweep.unref();

  await new Promise<void>((resolve) => http.listen(opts.port, resolve));
  const port = (http.address() as AddressInfo).port;
  log("listening", { port });

  let closed = false;
  const close = async (code?: number) => {
    if (closed) return;
    closed = true;
    running = false;
    if (timer) clearTimeout(timer);
    if (statsTimer) clearInterval(statsTimer);
    clearInterval(ipLogSweep);
    for (const p of parked.values()) clearTimeout(p.timer);
    parked.clear();
    for (const ws of wss.clients) {
      if (code) ws.close(code, "server restart");
      else ws.terminate();
    }
    // Sockets that ignore the close frame are cut after a moment.
    if (code) {
      await new Promise((r) => setTimeout(r, 300));
      for (const ws of wss.clients) ws.terminate();
    }
    await new Promise<void>((r) => wss.close(() => r()));
    await new Promise<void>((r) => http.close(() => r()));
  };

  const drain = async (maxMs: number): Promise<number> => {
    if (closed) return 0;
    draining = true;
    const t0 = Date.now();
    const deadline = t0 + Math.max(0, maxMs);
    const busy = () => lobby.stats().live + (pendingReports > 0 ? 1 : 0);
    log("drain_start", { live: lobby.stats().live, maxSec: Math.round(maxMs / 1000) });
    // Players in a lobby room hear it now (their "ready" would be refused anyway).
    for (const c of byPlayer.values()) {
      if (!c.room || !c.room.live) send(c, { t: "error", code: "draining" });
    }
    while (busy() > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
    }
    const cut = lobby.stats().live;
    log("drain_done", { waitedSec: Math.round((Date.now() - t0) / 1000), cutShort: cut });
    await close(CLOSE_RESTART);
    return cut;
  };

  return { port, lobby, drain, close: () => close() };
}
