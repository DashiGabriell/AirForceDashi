import {
  PROTOCOL_VERSION,
  SnapshotBuffer,
  decodeServer,
  encodeClient,
  type ClientMessage,
  type ErrorCode,
  type InputFrame,
  type JetPose,
  type JetSnapshot,
  type MatchStart,
  type RoomState,
  type ServerMessage,
  type TeamId,
  type TeamSize,
} from "@afd/net-protocol";
import type { FlightNetLink } from "@afd/game-render";

export interface NetHello {
  token: string | null;
  callsign: string;
  aircraft: number;
  skinId: string;
  aaWeaponId: string;
  agWeaponId: string;
}

export interface NetClientEvents {
  room: (room: RoomState) => void;
  start: (match: MatchStart) => void;
  error: (code: ErrorCode, message?: string) => void;
  close: (code: number, reason: string) => void;
}

/** Local dev server; production goes through Caddy on the VPS (docs/multiplayer-tvt-v1.md). */
export const DEFAULT_SERVER_URL =
  (import.meta.env.VITE_GAME_SERVER_URL as string | undefined) ??
  (import.meta.env.PROD ? "wss://srv1975703.hstgr.cloud/afd/" : "ws://localhost:2567");

const PING_EVERY_MS = 2000;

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
  private readonly buffer = new SnapshotBuffer();
  private selfState: { ack: number; jet: JetSnapshot } | null = null;
  private readonly handlers: { [K in keyof NetClientEvents]: NetClientEvents[K][] } = {
    room: [],
    start: [],
    error: [],
    close: [],
  };
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  private constructor(private readonly ws: WebSocket) {}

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
      const client = new NetClient(ws);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error("Servidor não respondeu"));
      }, timeoutMs);
      ws.addEventListener("open", () => {
        client.send({ t: "hello", v: PROTOCOL_VERSION, ...hello });
      });
      ws.addEventListener("message", (e) => {
        const msg = decodeServer(String(e.data));
        if (!msg) return;
        if (msg.t === "welcome") {
          clearTimeout(timer);
          client.selfId = msg.id;
          client.startPing();
          resolve(client);
          return;
        }
        if (msg.t === "error" && !client.selfId) {
          clearTimeout(timer);
          reject(new Error(msg.message ?? msg.code));
          return;
        }
        client.onMessage(msg);
      });
      ws.addEventListener("close", (e) => {
        clearTimeout(timer);
        client.stopPing();
        if (!client.selfId) reject(new Error(`Conexão recusada (${e.code})`));
        for (const h of client.handlers.close) h(e.code, e.reason);
      });
    });
  }

  on<K extends keyof NetClientEvents>(event: K, fn: NetClientEvents[K]): () => void {
    const list = this.handlers[event] as NetClientEvents[K][];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  create(teamSize: TeamSize): void {
    this.send({ t: "create", teamSize });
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
  leave(): void {
    this.send({ t: "leave" });
  }
  close(): void {
    this.stopPing();
    this.ws.close(1000, "bye");
  }

  // ── FlightNetLink ──────────────────────────────────────────────────────

  get spawn(): FlightNetLink["spawn"] {
    return this.match?.spawns[this.selfId] ?? { x: 0, y: 2200, z: -4000, heading: Math.PI };
  }

  live = (): boolean => this.room?.phase === "playing";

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

  playerInfo = (id: string) => this.room?.players.find((p) => p.id === id);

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
        this.match = msg.match;
        this.buffer.clear();
        this.selfState = null;
        for (const h of this.handlers.start) h(msg.match);
        return;
      case "snap": {
        this.buffer.push(msg.snap, performance.now());
        const me = msg.snap.jets.find((j) => j.id === this.selfId);
        if (me) this.selfState = { ack: msg.snap.ack, jet: me };
        return;
      }
      case "pong": {
        const rtt = performance.now() - msg.c;
        this.rttMs = this.rttMs ? this.rttMs * 0.8 + rtt * 0.2 : rtt;
        return;
      }
      case "error":
        for (const h of this.handlers.error) h(msg.code, msg.message);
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
