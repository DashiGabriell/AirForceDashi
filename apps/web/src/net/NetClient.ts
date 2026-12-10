import {
  PROTOCOL_VERSION,
  ReplayRecorder,
  SnapshotBuffer,
  decodeServer,
  encodeClient,
  type ClientMessage,
  type ErrorCode,
  type IceServerInfo,
  type InputFrame,
  type JetPose,
  type BotSkill,
  type JetSnapshot,
  type KillEvent,
  type KillcamClip,
  type MatchResult,
  type MatchReward,
  type MatchStart,
  type PlayerDecal,
  type PlayerId,
  type RoomState,
  type RtcKind,
  type VoiceLink,
  type ServerMessage,
  type TeamId,
  type TeamSize,
} from "@afd/net-protocol";
import type { FlightNetLink, NetCombatView } from "@afd/game-render";
import { resolveDecalLooks } from "../api/publishedCosmetics";

export interface NetHello {
  token: string | null;
  callsign: string;
  aircraft: number;
  skinId: string;
  aaWeaponId: string;
  agWeaponId: string;
  /** Gun ammo (GunAmmoId), "" = the gun's default. */
  gunAmmoId: string;
  /** Pilot portrait shown to the others in the room. */
  avatarId: number;
  /** Portrait frame ("frm_…"; "" = none), shown to the others. */
  frameId: string;
  /** Equipped decals on this aircraft (max 5). */
  decals?: PlayerDecal[];
  /** Pilot level shown to the others (killcam card). */
  level: number;
}

/** Jet, weapons and portrait; sent again after a trip to the hangar. */
export type NetLoadout = Omit<NetHello, "token" | "callsign">;

export interface NetClientEvents {
  room: (room: RoomState) => void;
  start: (match: MatchStart) => void;
  /** Match over (the room goes back to lobby a few seconds later). */
  end: (result: MatchResult) => void;
  /** What the economy paid for the last match (a moment after `end`). */
  reward: (reward: MatchReward) => void;
  /** Nothing will be paid for this match (rewards off or the economy unreachable). */
  rewardNone: (matchId: string) => void;
  error: (code: ErrorCode, message?: string) => void;
  /** Connection lost mid-match: true while trying to get back, false when that ends. */
  reconnecting: (on: boolean) => void;
  /** Back online after a drop; `inRoom` false when the slot was already gone. */
  resumed: (inRoom: boolean) => void;
  close: (code: number, reason: string) => void;
  /** Voice connections the server allows now (full list). */
  voiceLinks: (links: VoiceLink[]) => void;
  /** WebRTC signaling from another player. */
  rtc: (from: PlayerId, kind: RtcKind, data: string) => void;
}

/** Local dev server; production goes through Caddy on the VPS (docs/multiplayer-tvt-v1.md). */
export const DEFAULT_SERVER_URL =
  (import.meta.env.VITE_GAME_SERVER_URL as string | undefined) ??
  (import.meta.env.PROD ? "wss://srv1975703.hstgr.cloud/afd/" : "ws://localhost:2567");

const PING_EVERY_MS = 2000;
/** Close codes where trying again is pointless: we left, or the server refused us. */
const NO_RETRY = new Set([1000, 4000, 4001, 4002, 4003, 4008]);
/** Keep trying a bit less than the server keeps the slot (20 s). */
const RECONNECT_WINDOW_MS = 18_000;
const RECONNECT_EVERY_MS = 1500;
/** One attempt (socket + hello + welcome) may take this long. */
const ATTEMPT_TIMEOUT_MS = 5000;

/** Handshake in progress on a socket: who hears the outcome. */
interface Handshake {
  ok: (welcome: Extract<ServerMessage, { t: "welcome" }>) => void;
  fail: (code: number, message: string) => void;
}

/**
 * WebSocket client for the match server. Also the FlightNetLink the flight
 * scene uses for prediction (own jet) and interpolation (everyone else).
 */
export class NetClient implements FlightNetLink {
  selfId = "";
  room: RoomState | null = null;
  match: MatchStart | null = null;
  /** Smoothed round-trip time, ms. */
  rttMs = 0;
  /** Result of the last finished match. */
  result: MatchResult | null = null;
  /** What the last match paid (null until the server says). */
  reward: MatchReward | null = null;
  /** True while getting back after a drop mid-match (the jet is held). */
  reconnecting = false;
  /** STUN/TURN from the server (TURN credentials are short-lived); null = none sent. */
  iceServers: IceServerInfo[] | null = null;
  private view: NetCombatView | null = null;
  private kills: KillEvent[] = [];
  private hits: { target: string; dmg: number }[] = [];
  private readonly buffer = new SnapshotBuffer();
  /** Last seconds of snapshots, for the killcam. */
  private readonly replay = new ReplayRecorder("");
  /** Killcam clip of our last death, until the scene takes it. */
  private killcam: KillcamClip | null = null;
  private selfState: { ack: number; jet: JetSnapshot } | null = null;
  private readonly handlers: { [K in keyof NetClientEvents]: NetClientEvents[K][] } = {
    room: [],
    start: [],
    end: [],
    reward: [],
    rewardNone: [],
    error: [],
    reconnecting: [],
    resumed: [],
    close: [],
    voiceLinks: [],
    rtc: [],
  };
  /** Voice opt-ins, sent again after a reconnection. */
  private voicePrefs = { team: false, prox: false };
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** close() was called: never reconnect. */
  private closing = false;

  private constructor(
    private readonly url: string,
    private hello: NetHello,
    private ws: WebSocket,
  ) {}

  /** Opens the socket, sends hello and resolves after `welcome`. */
  static connect(url: string, hello: NetHello, timeoutMs = 6000): Promise<NetClient> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        reject(e);
        return;
      }
      const client = new NetClient(url, hello, ws);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Servidor não respondeu"));
      }, timeoutMs);
      client.attach(ws, {
        ok: () => {
          clearTimeout(timer);
          resolve(client);
        },
        fail: (code, message) => {
          clearTimeout(timer);
          reject(new Error(message || `Conexão recusada (${code})`));
        },
      });
    });
  }

  /** Wires a socket: hello on open, `hs` hears welcome or refusal, then normal traffic. */
  private attach(ws: WebSocket, hs: Handshake | null): void {
    let pending = hs;
    let welcomed = false;
    ws.addEventListener("open", () => {
      if (ws === this.ws) this.send({ t: "hello", v: PROTOCOL_VERSION, ...this.hello });
    });
    ws.addEventListener("message", (e) => {
      if (ws !== this.ws) return;
      const msg = decodeServer(String(e.data));
      if (!msg) return;
      if (msg.t === "welcome") {
        welcomed = true;
        this.selfId = msg.id;
        this.startPing();
        const p = pending;
        pending = null;
        p?.ok(msg);
        return;
      }
      if (msg.t === "error" && !welcomed && pending) {
        const p = pending;
        pending = null;
        p.fail(0, msg.message ?? msg.code);
        return;
      }
      this.onMessage(msg);
    });
    ws.addEventListener("close", (e) => {
      if (ws !== this.ws) return;
      this.stopPing();
      if (pending) {
        const p = pending;
        pending = null;
        p.fail(e.code, "");
        return;
      }
      if (!welcomed) return;
      const midMatch = this.room?.phase === "countdown" || this.room?.phase === "playing";
      if (!this.closing && midMatch && !NO_RETRY.has(e.code)) {
        this.startReconnect(e.code, e.reason);
        return;
      }
      this.emitClose(e.code, e.reason);
    });
  }

  /** Mid-match drop: hold the jet and try again until the server's grace runs out. */
  private startReconnect(code: number, reason: string): void {
    this.reconnecting = true;
    for (const h of this.handlers.reconnecting) h(true);
    const deadline = Date.now() + RECONNECT_WINDOW_MS;
    const giveUp = (c: number, r: string) => {
      this.reconnecting = false;
      for (const h of this.handlers.reconnecting) h(false);
      this.emitClose(c, r);
    };
    const attempt = () => {
      this.retryTimer = null;
      if (this.closing) return;
      if (Date.now() > deadline) {
        giveUp(code, reason || "reconnect");
        return;
      }
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch {
        this.retryTimer = setTimeout(attempt, RECONNECT_EVERY_MS);
        return;
      }
      this.ws = ws;
      const timer = setTimeout(() => ws.close(), ATTEMPT_TIMEOUT_MS);
      this.attach(ws, {
        ok: (welcome) => {
          clearTimeout(timer);
          this.reconnecting = false;
          for (const h of this.handlers.reconnecting) h(false);
          if (!welcome.resumed) {
            // The slot is gone (grace over, or the server restarted).
            this.room = null;
            this.match = null;
          }
          if (this.voicePrefs.team || this.voicePrefs.prox) {
            this.send({ t: "voice", ...this.voicePrefs });
          }
          for (const h of this.handlers.resumed) h(!!welcome.resumed);
        },
        fail: (c) => {
          clearTimeout(timer);
          // Refused (login, loadout, replaced): no point in trying again.
          if (NO_RETRY.has(c) && c !== 1000) {
            giveUp(c, "refused");
            return;
          }
          this.retryTimer = setTimeout(attempt, RECONNECT_EVERY_MS);
        },
      });
    };
    attempt();
  }

  private emitClose(code: number, reason: string): void {
    for (const h of this.handlers.close) h(code, reason);
  }

  on<K extends keyof NetClientEvents>(event: K, fn: NetClientEvents[K]): () => void {
    const list = this.handlers[event] as NetClientEvents[K][];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /** `isPublic`: quick match may send strangers to the room. */
  create(teamSize: TeamSize, isPublic = false): void {
    this.send({ t: "create", teamSize, ...(isPublic ? { public: true } : {}) });
  }
  /** Any open room in lobby, or a new one that starts by itself. */
  quick(): void {
    this.send({ t: "quick" });
  }
  /** Quick room: off at the hangar, which holds the automatic start for a while. */
  setAway(away: boolean): void {
    this.send({ t: "away", away });
  }
  join(code: string): void {
    this.send({ t: "join", code });
  }
  setReady(ready: boolean): void {
    this.send({ t: "ready", ready });
  }
  setTeam(team: TeamId): void {
    this.send({ t: "team", team });
  }
  /** Room host, lobby only: an AI pilot on `team`. */
  addBot(team: TeamId, skill: BotSkill): void {
    this.send({ t: "add_bot", team, skill });
  }
  /** Room host, lobby only: takes an AI pilot out. */
  removeBot(id: PlayerId): void {
    this.send({ t: "remove_bot", id });
  }
  leave(): void {
    this.send({ t: "leave" });
  }
  /** New loadout while waiting in the room (the server re-checks ownership). */
  setLoadout(loadout: NetLoadout): void {
    // A reconnection says hello with the current loadout.
    this.hello = { ...this.hello, ...loadout };
    this.send({ t: "loadout", ...loadout });
  }
  /** Voice opt-ins (the server decides who may talk to whom from these). */
  setVoice(team: boolean, prox: boolean): void {
    this.voicePrefs = { team, prox };
    this.send({ t: "voice", team, prox });
  }
  /** WebRTC signaling for `to` (dropped by the server if no link allows it). */
  sendRtc(to: PlayerId, kind: RtcKind, data: string): void {
    this.send({ t: "rtc", to, kind, data });
  }
  /** False once the connection is gone for good (true while reconnecting). */
  get open(): boolean {
    return !this.closing && (this.reconnecting || this.ws.readyState === WebSocket.OPEN);
  }
  close(): void {
    this.closing = true;
    this.reconnecting = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.stopPing();
    this.ws.close(1000, "bye");
  }

  // ── FlightNetLink ──────────────────────────────────────────────────────

  get spawn(): FlightNetLink["spawn"] {
    return this.match?.spawns[this.selfId] ?? { x: 0, y: 2200, z: -4000, heading: Math.PI };
  }

  /** False while reconnecting too: the scene holds the jet until the server is back. */
  live = (): boolean => this.room?.phase === "playing" && !this.reconnecting;

  sendInputs = (frames: InputFrame[]): void => {
    // Larger catch-ups (tab was hidden) go in chunks the server accepts.
    for (let i = 0; i < frames.length; i += 30) {
      this.send({ t: "input", frames: frames.slice(i, i + 30) });
    }
  };

  takeSelfState = (): { ack: number; jet: JetSnapshot } | null => {
    const s = this.selfState;
    this.selfState = null;
    return s;
  };

  sampleRemotes = (nowMs: number): JetPose[] => this.buffer.sample(nowMs, this.selfId);

  playerInfo = (id: string) => {
    const p = this.room?.players.find((x) => x.id === id);
    if (!p) return undefined;
    const { decals: rawDecals, ...rest } = p;
    const resolved = rawDecals?.length ? resolveDecalLooks(rawDecals) : [];
    return resolved.length ? { ...rest, decals: resolved } : rest;
  };

  combat = (): NetCombatView | null => this.view;

  takeHits = (): { target: string; dmg: number }[] => {
    const h = this.hits;
    this.hits = [];
    return h;
  };

  takeKillcam = (): KillcamClip | null => {
    const c = this.killcam;
    this.killcam = null;
    return c;
  };

  takeKills = (): KillEvent[] => {
    const k = this.kills;
    this.kills = [];
    return k;
  };

  // ── internals ──────────────────────────────────────────────────────────

  private send(msg: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(encodeClient(msg));
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.t) {
      case "room":
        this.room = msg.room;
        for (const h of this.handlers.room) h(msg.room);
        return;
      case "left":
        this.room = null;
        this.match = null;
        return;
      case "start":
        // Back after a drop, same match: keep the buffers and the scene going.
        if (msg.match.matchId && msg.match.matchId === this.match?.matchId) {
          this.match = msg.match;
          return;
        }
        this.match = msg.match;
        this.reward = null;
        this.buffer.clear();
        this.replay.clear();
        this.killcam = null;
        this.selfState = null;
        this.view = null;
        this.kills = [];
        this.hits = [];
        this.result = null;
        for (const h of this.handlers.start) h(msg.match);
        return;
      case "snap": {
        this.buffer.push(msg.snap, performance.now());
        const clip = this.replay.push(msg.snap);
        if (clip) this.killcam = clip;
        const me = msg.snap.jets.find((j) => j.id === this.selfId);
        if (me) this.selfState = { ack: msg.snap.ack, jet: me };
        this.view = {
          self: me ?? null,
          jets: msg.snap.jets,
          missiles: msg.snap.missiles,
          atMs: performance.now(),
          score: msg.snap.score,
          timeLeft: msg.snap.timeLeft,
        };
        return;
      }
      case "hit":
        this.hits.push({ target: msg.target, dmg: msg.dmg });
        if (this.hits.length > 32) this.hits.shift();
        return;
      case "kill":
        this.replay.selfId = this.selfId;
        this.replay.onKill(msg.kill);
        this.kills.push(msg.kill);
        if (this.kills.length > 32) this.kills.shift();
        return;
      case "end":
        this.result = msg.result;
        for (const h of this.handlers.end) h(msg.result);
        return;
      case "reward":
        this.reward = msg.reward;
        for (const h of this.handlers.reward) h(msg.reward);
        return;
      case "reward_none":
        for (const h of this.handlers.rewardNone) h(msg.matchId);
        return;
      case "pong": {
        const rtt = performance.now() - msg.c;
        this.rttMs = this.rttMs ? this.rttMs * 0.8 + rtt * 0.2 : rtt;
        return;
      }
      case "error":
        for (const h of this.handlers.error) h(msg.code, msg.message);
        return;
      case "ice":
        this.iceServers = msg.servers;
        return;
      case "voice_links":
        for (const h of this.handlers.voiceLinks) h(msg.links);
        return;
      case "rtc":
        for (const h of this.handlers.rtc) h(msg.from, msg.kind, msg.data);
        return;
      default:
        return;
    }
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = setInterval(
      () => this.send({ t: "ping", c: performance.now() }),
      PING_EVERY_MS,
    );
  }

  private stopPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }
}
