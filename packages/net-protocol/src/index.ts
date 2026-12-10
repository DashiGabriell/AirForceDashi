/**
 * Wire protocol shared by the web client and apps/game-server.
 * No DOM, no Three, no Node: plain data + encode/decode.
 *
 * v1 is JSON text frames. Snapshots use positional arrays to stay small; the
 * encode/decode functions are the only place that knows the layout, so the
 * transport can move to binary later without touching callers.
 * Plan: docs/multiplayer-tvt-v1.md.
 */

/** Bump on any breaking change; server refuses mismatched clients. */
export const PROTOCOL_VERSION = 5;

/** Fixed simulation rate shared by client prediction and the server loop. */
export const SIM_HZ = 30;
export const SIM_DT = 1 / SIM_HZ;
/** Server → client snapshot rate (every Nth sim tick). */
export const SNAPSHOT_EVERY = 1;
/** Remote jets render this far in the past, to always have two snapshots to blend. */
export const INTERP_DELAY_MS = 100;

export const ROOM_CODE_LENGTH = 5;
export const MAX_TEAM_SIZE = 4;

export type TeamId = 0 | 1;
export type TeamSize = 2 | 4;
export type PlayerId = string;

// ── Input ────────────────────────────────────────────────────────────────

/** Button bits in {@link InputFrame.buttons}. */
export const Btn = {
  AFTERBURNER: 1 << 0,
  AIRBRAKE: 1 << 1,
  FIRE: 1 << 2,
  FLARE: 1 << 3,
  BARREL_ROLL: 1 << 4,
  /** Cannon trigger held (cannon selected). Sent on every frame it is held. */
  GUN: 1 << 5,
} as const;

/**
 * One sim tick of player intent. `bank`/`pitch` are the resolved steer axes
 * (keys + mouse already merged), clamped to -1..1.
 */
export interface InputFrame {
  /** Client sequence number, increases by 1 per sim tick. */
  seq: number;
  bank: number;
  pitch: number;
  buttons: number;
  /**
   * Free aim ("mira no mouse"): weapons offset from the nose, -1..1 of the
   * aim cone to the right (`ax`) and up (`ay`). Absent / 0 = along the nose.
   */
  ax?: number;
  ay?: number;
}

// ── Players / jets ───────────────────────────────────────────────────────

/** Enemy AI difficulty (docs/bots-ia-v1.md). */
export type BotSkill = "easy" | "normal" | "hard";

export type NetDecalSlot = "tail" | "nose" | "fuselage" | "wing_wide" | "wing_square";

export interface PlayerDecal {
  slot: NetDecalSlot;
  itemId: string;
}

export interface PlayerInfo {
  id: PlayerId;
  callsign: string;
  team: TeamId;
  /** `Aircraft` enum value from @afd/shared-types. */
  aircraft: number;
  skinId: string;
  /** Pilot portrait (0..5); 0 when an older client did not send one. */
  avatarId: number;
  /** Portrait frame (published cosmetic id, "frm_…"); missing = none. */
  frameId?: string;
  /** Equipped decals on this aircraft (max 5); missing/empty = none. */
  decals?: PlayerDecal[];
  /** Pilot level (cosmetic, client-reported); missing for bots and older clients. */
  level?: number;
  ready: boolean;
  /** Set on AI pilots added by the room host: their difficulty. */
  bot?: BotSkill;
}

/** Bits in {@link JetSnapshot.flags}. */
export const JetFlag = {
  AFTERBURNER: 1 << 0,
  AIRBRAKE: 1 << 1,
  DEAD: 1 << 2,
  /** Flare window open (decoys hot): draw the dump on this jet. */
  FLARES: 1 << 3,
  /** Just respawned: cannot be locked or hit for a few seconds. */
  PROTECTED: 1 << 4,
  /** The lock in {@link JetSnapshot.lockId} is complete (a shot will guide). */
  LOCKED: 1 << 5,
  /** The cannon fired on this tick: draw muzzle flash and tracers on this jet. */
  GUN: 1 << 6,
} as const;

/** Replicated jet state. Orientation is a unit quaternion (x, y, z, w). */
export interface JetSnapshot {
  id: PlayerId;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  /** Scalar airspeed (differs from |v| under airbrake sink). */
  speed: number;
  /** Smoothed steer axes (bank, pitch) — needed for an exact rewind. */
  sx: number;
  sy: number;
  /** Barrel-roll phase in rad, -1 when not rolling. */
  roll: number;
  /** 0..1 */
  health: number;
  flags: number;
  /** Missiles ready on the rails. */
  missiles: number;
  /** Flares ready. */
  flares: number;
  /** Seconds until respawn (0 while alive). */
  respawn: number;
  /** Kills this match. */
  kills: number;
  /** Deaths this match. */
  deaths: number;
  /** Player this jet is locking ("" = none). Complete when flags has LOCKED. */
  lockId: PlayerId;
  /** 0..1 lock progress on {@link lockId}. */
  lockProgress: number;
  /** Cannon rounds left (0 on jets without a gun). */
  gunAmmo: number;
}

/** A live missile. `target` is "" for an unguided (dumb-fire) shot. */
export interface MissileSnapshot {
  id: number;
  owner: PlayerId;
  target: PlayerId;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Someone went down. `killerId` is null for a crash with nobody to credit. */
export interface KillEvent {
  killerId: PlayerId | null;
  victimId: PlayerId;
  /**
   * Weapon id from the killer's loadout ("" when there is no killer). Cannon
   * kills use `gun:<gunId>` (e.g. `gun:m61a2`).
   */
  weaponId: string;
  /** Match time in seconds. */
  time: number;
  /**
   * Server tick of the kill (same clock as {@link Snapshot.tick}): the killcam
   * centres its replay on it. Older servers leave it out.
   */
  tick?: number;
}

export interface MatchPlayerResult {
  id: PlayerId;
  callsign: string;
  team: TeamId;
  kills: number;
  deaths: number;
  /** Left before the end (Fase 5 uses it for the abandon penalty). */
  abandoned: boolean;
  /** AI pilot (no account, no reward). */
  bot?: boolean;
  /** Missiles that left the rail. Absent on older servers. */
  missiles?: number;
}

export interface MatchResult {
  /** Same id as {@link MatchStart.matchId}; the economy pays each player once per id. */
  matchId: string;
  /** Winning team, or null for a draw. */
  winner: TeamId | null;
  /** kills: a team reached the kill limit · time: clock ran out · forfeit: a team left. */
  reason: "kills" | "time" | "forfeit";
  /** Team kills [team 0, team 1]. */
  score: [number, number];
  durationSec: number;
  players: MatchPlayerResult[];
}

// ── Voice ────────────────────────────────────────────────────────────────

/**
 * Voice is WebRTC peer to peer; the game server only relays the signaling and
 * decides who may talk to whom (team radio, or enemies close enough).
 */
export type VoiceChannel = "team" | "prox";

/** What the WebRTC signaling message carries. */
export type RtcKind = "offer" | "answer" | "ice";

/** A STUN/TURN server for RTCPeerConnection (same shape as RTCIceServer). */
export interface IceServerInfo {
  urls: string[];
  username?: string;
  credential?: string;
}

/** Largest `data` of an `rtc` message (an SDP offer is ~3–6 KB). */
export const MAX_RTC_DATA = 12 * 1024;

/** Enemies hear each other inside this distance (metres)… */
export const VOICE_PROX_OPEN_M = 3000;
/** …and stay connected until they are this far apart (no flapping at the edge). */
export const VOICE_PROX_CLOSE_M = 3600;

/**
 * One allowed voice connection, as one of its two ends sees it. The peer with
 * `initiator` sends the offer. `gen` grows when either end reconnects: a new
 * `gen` means drop the old connection and negotiate again.
 */
export interface VoiceLink {
  id: PlayerId;
  ch: VoiceChannel;
  initiator: boolean;
  gen: number;
}

// ── Messages ─────────────────────────────────────────────────────────────

export type ClientMessage =
  | {
      t: "hello";
      v: number;
      /** Supabase access token (validated by the server). Null = guest in dev. */
      token: string | null;
      callsign: string;
      aircraft: number;
      skinId: string;
      /** Loadout ids: the server needs them for the same handling the client flies. */
      aaWeaponId: string;
      agWeaponId: string;
      /** Cannon ammunition id ("" on jets without a gun). */
      gunAmmoId: string;
      /** Pilot portrait (0..5). Optional: older clients leave it out. */
      avatarId?: number;
      /** Portrait frame ("frm_…"; "" / missing = none). */
      frameId?: string;
      /** Equipped decals on this aircraft (max 5). */
      decals?: PlayerDecal[];
      /** Pilot level shown to the others (cosmetic). 0 / missing = unknown. */
      level?: number;
    }
  /** Change jet/weapons/portrait while waiting in a room (lobby phase only). */
  | {
      t: "loadout";
      aircraft: number;
      skinId: string;
      aaWeaponId: string;
      agWeaponId: string;
      gunAmmoId: string;
      avatarId: number;
      /** Portrait frame ("frm_…"; "" / missing = none). */
      frameId?: string;
      /** Equipped decals on this aircraft (max 5). */
      decals?: PlayerDecal[];
      /** Pilot level (it can go up between matches). 0 / missing = unknown. */
      level?: number;
    }
  /** `public`: quick match may send strangers to this room. Default: code only. */
  | { t: "create"; teamSize: TeamSize; public?: boolean }
  | { t: "join"; code: string }
  /** Quick match: the fullest open room in lobby, or a new one that starts by itself. */
  | { t: "quick" }
  /** Quick room only: off at the hangar, which holds the automatic start for a while. */
  | { t: "away"; away: boolean }
  | { t: "leave" }
  | { t: "ready"; ready: boolean }
  | { t: "team"; team: TeamId }
  /** Room host, lobby only: an AI pilot on `team`. */
  | { t: "add_bot"; team: TeamId; skill: BotSkill }
  /** Room host, lobby only: takes an AI pilot out. */
  | { t: "remove_bot"; id: PlayerId }
  | { t: "input"; frames: InputFrame[] }
  | { t: "ping"; c: number }
  /** Voice opt-ins. Both default to off; kept while the socket lives. */
  | { t: "voice"; team: boolean; prox: boolean }
  /** WebRTC signaling for `to` (relayed only while a voice link allows it). */
  | { t: "rtc"; to: PlayerId; kind: RtcKind; data: string };

export type RoomPhase = "lobby" | "countdown" | "playing" | "ended";

export interface RoomState {
  code: string;
  teamSize: TeamSize;
  phase: RoomPhase;
  hostId: PlayerId;
  players: PlayerInfo[];
  /** Open to quick match (public and quick rooms). */
  public?: boolean;
  /** Made by quick match: nobody runs it, it starts by itself. */
  quick?: boolean;
  /** Quick room in lobby: seconds to the automatic start (missing = waiting for a person to ask). */
  startsIn?: number;
}

export interface MatchStart {
  /** Unique per match, made by the server (rewards are keyed on it). */
  matchId: string;
  /** Seed for every seeded system (flares etc.). */
  seed: number;
  /** Server tick the match starts on. */
  tick: number;
  mapId: "arena";
  spawns: Record<PlayerId, { x: number; y: number; z: number; heading: number }>;
  /** First team to this many kills wins. */
  killLimit: number;
  /** Match length in seconds; the higher score wins when it runs out. */
  timeLimitSec: number;
}

export interface Snapshot {
  tick: number;
  /** Last input seq the server applied for the receiving player. */
  ack: number;
  jets: JetSnapshot[];
  missiles: MissileSnapshot[];
  /** Team kills [team 0, team 1]. */
  score: [number, number];
  /** Seconds left on the match clock. */
  timeLeft: number;
}

export type ErrorCode =
  | "version"
  | "auth"
  | "room_not_found"
  | "room_full"
  | "bad_message"
  | "not_in_room"
  /** hello pediu um jato que o jogador não tem, ou arma incompatível com o jato. */
  | "loadout"
  /** O servidor vai reiniciar: termina as partidas em andamento, mas não começa novas. */
  | "draining"
  /** Só o dono da sala pode fazer isso (adicionar ou remover bots). */
  | "not_host";

/** What the economy paid this player for the last match (sent after `end`). */
export interface MatchReward {
  matchId: string;
  won: boolean;
  credits: number;
  xp: number;
  /** Credits taken for leaving before the end. */
  penalty: number;
  /** Wallet credits after the grant. */
  balance: number;
}

export type ServerMessage =
  | {
      t: "welcome";
      id: PlayerId;
      simHz: number;
      /**
       * True when the player was put back in the room it dropped from
       * (reconnection within the grace period). Older servers leave it out.
       */
      resumed?: boolean;
    }
  | { t: "room"; room: RoomState }
  | { t: "left" }
  | { t: "start"; match: MatchStart }
  | { t: "snap"; snap: Snapshot }
  | { t: "pong"; c: number; s: number }
  | { t: "error"; code: ErrorCode; message?: string }
  | { t: "kill"; kill: KillEvent }
  | { t: "end"; result: MatchResult }
  | { t: "reward"; reward: MatchReward }
  /**
   * Nothing will be paid to this player for `matchId` (rewards off, the
   * economy could not be reached, or no account): stop waiting for `reward`.
   */
  | { t: "reward_none"; matchId: string }
  /** Your cannon hit `target` for `dmg` health (shooter only, throttled). */
  | { t: "hit"; target: PlayerId; dmg: number }
  /**
   * STUN/TURN servers for voice, with short-lived TURN credentials (sent after
   * `welcome` when the server has TURN set up). Clients that get a TURN server
   * route proximity voice only through it, so enemies never see their IP.
   */
  | { t: "ice"; servers: IceServerInfo[] }
  /** Every voice connection this player may have now (full list, sent on change). */
  | { t: "voice_links"; links: VoiceLink[] }
  /** WebRTC signaling from `from`. */
  | { t: "rtc"; from: PlayerId; kind: RtcKind; data: string };

// ── Encoding ─────────────────────────────────────────────────────────────

/** Rounding keeps JSON short: cm for position, 1e-4 for quaternion. */
const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

type PackedJet = [
  string,
  number, number, number,
  number, number, number, number,
  number, number, number,
  number, number, number, number,
  number,
  number,
  number, number, number, number, number,
  string, number,
  number,
];
const PACKED_JET_LEN = 25;
/** Indexes of the string fields in a packed jet. */
const PACKED_JET_STRINGS = new Set([0, 22]);

function packJet(j: JetSnapshot): PackedJet {
  return [
    j.id,
    r2(j.px), r2(j.py), r2(j.pz),
    r4(j.qx), r4(j.qy), r4(j.qz), r4(j.qw),
    r2(j.vx), r2(j.vy), r2(j.vz),
    r2(j.speed), r4(j.sx), r4(j.sy), r4(j.roll),
    r4(j.health),
    j.flags,
    j.missiles, j.flares, r2(j.respawn), j.kills, j.deaths,
    j.lockId, r2(j.lockProgress),
    j.gunAmmo,
  ];
}

function unpackJet(a: unknown): JetSnapshot | null {
  if (!Array.isArray(a) || a.length !== PACKED_JET_LEN) return null;
  for (let i = 0; i < PACKED_JET_LEN; i++) {
    if (typeof a[i] !== (PACKED_JET_STRINGS.has(i) ? "string" : "number")) return null;
  }
  const n = a as PackedJet;
  return {
    id: n[0],
    px: n[1], py: n[2], pz: n[3],
    qx: n[4], qy: n[5], qz: n[6], qw: n[7],
    vx: n[8], vy: n[9], vz: n[10],
    speed: n[11], sx: n[12], sy: n[13], roll: n[14],
    health: n[15],
    flags: n[16],
    missiles: n[17], flares: n[18], respawn: n[19], kills: n[20], deaths: n[21],
    lockId: n[22], lockProgress: n[23],
    gunAmmo: n[24],
  };
}

type PackedMissile = [number, string, string, number, number, number, number, number, number];

const packMissile = (m: MissileSnapshot): PackedMissile => [
  m.id, m.owner, m.target,
  r2(m.px), r2(m.py), r2(m.pz),
  r2(m.vx), r2(m.vy), r2(m.vz),
];

function unpackMissile(a: unknown): MissileSnapshot | null {
  if (!Array.isArray(a) || a.length !== 9) return null;
  if (typeof a[1] !== "string" || typeof a[2] !== "string") return null;
  for (const i of [0, 3, 4, 5, 6, 7, 8]) if (typeof a[i] !== "number") return null;
  const n = a as PackedMissile;
  return {
    id: n[0], owner: n[1], target: n[2],
    px: n[3], py: n[4], pz: n[5],
    vx: n[6], vy: n[7], vz: n[8],
  };
}

/**
 * The input exactly as the server will see it after encode → decode. The client
 * must simulate this, not the raw stick, or prediction drifts from the server.
 */
export function quantizeInput(f: InputFrame): InputFrame {
  const q = (v: number) => r4(Math.max(-1, Math.min(1, v)));
  const out: InputFrame = {
    seq: Math.trunc(f.seq),
    bank: q(f.bank),
    pitch: q(f.pitch),
    buttons: f.buttons & 0xff,
  };
  const ax = q(f.ax ?? 0);
  const ay = q(f.ay ?? 0);
  if (ax !== 0 || ay !== 0) {
    out.ax = ax;
    out.ay = ay;
  }
  return out;
}

/** [seq, bank, pitch, buttons], plus [ax, ay] when the weapons aim off the nose. */
type PackedInput = number[];

const packInput = (f: InputFrame): PackedInput => {
  const ax = r4(f.ax ?? 0);
  const ay = r4(f.ay ?? 0);
  const base = [f.seq, r4(f.bank), r4(f.pitch), f.buttons];
  return ax !== 0 || ay !== 0 ? [...base, ax, ay] : base;
};

function unpackInput(a: unknown): InputFrame | null {
  if (!Array.isArray(a) || (a.length !== 4 && a.length !== 6)) return null;
  if (!a.every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  const [seq = 0, bank = 0, pitch = 0, buttons = 0, ax = 0, ay = 0] = a as number[];
  const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));
  const f: InputFrame = {
    seq: Math.trunc(seq),
    bank: clamp1(bank),
    pitch: clamp1(pitch),
    buttons: buttons & 0xff,
  };
  if (ax !== 0 || ay !== 0) {
    f.ax = clamp1(ax);
    f.ay = clamp1(ay);
  }
  return f;
}

export function encodeClient(msg: ClientMessage): string {
  if (msg.t === "input") {
    return JSON.stringify({ t: "input", f: msg.frames.map(packInput) });
  }
  return JSON.stringify(msg);
}

export function encodeServer(msg: ServerMessage): string {
  if (msg.t === "snap") {
    const { tick, ack, jets, missiles, score, timeLeft } = msg.snap;
    return JSON.stringify({
      t: "snap",
      k: tick,
      a: ack,
      j: jets.map(packJet),
      m: missiles.map(packMissile),
      s: score,
      l: Math.ceil(timeLeft),
    });
  }
  return JSON.stringify(msg);
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const MAX_FRAME_BYTES = 16 * 1024;
/** Pilot portraits the client ships (ids 0..MAX_AVATAR_ID). */
export const MAX_AVATAR_ID = 5;

function avatarIdOf(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.min(MAX_AVATAR_ID, Math.max(0, Math.trunc(v)));
}

/** Portrait frame id from an untrusted frame: a published cosmetic id or "". */
export const FRAME_ID_RE = /^frm_[a-z0-9][a-z0-9_-]{1,47}$/;
function frameIdOf(v: unknown): string {
  return typeof v === "string" && FRAME_ID_RE.test(v) ? v : "";
}

/** Decal id from an untrusted frame: published cosmetic id "dcl_…". */
export const DECAL_ID_RE = /^dcl_[a-z0-9][a-z0-9_-]{1,47}$/;
const DECAL_SLOTS = new Set<NetDecalSlot>([
  "tail",
  "nose",
  "fuselage",
  "wing_wide",
  "wing_square",
]);
function decalsOf(v: unknown): PlayerDecal[] {
  if (!Array.isArray(v)) return [];
  const out: PlayerDecal[] = [];
  const seen = new Set<string>();
  for (const raw of v) {
    if (out.length >= 5) break;
    if (!isObj(raw)) continue;
    const slot = raw.slot;
    const itemId = raw.itemId;
    if (
      typeof slot === "string" &&
      DECAL_SLOTS.has(slot as NetDecalSlot) &&
      !seen.has(slot) &&
      typeof itemId === "string" &&
      DECAL_ID_RE.test(itemId)
    ) {
      seen.add(slot);
      out.push({ slot: slot as NetDecalSlot, itemId });
    }
  }
  return out;
}

/** Highest pilot level a client may report. */
export const MAX_PILOT_LEVEL = 999;

/** Pilot level from an untrusted frame: whole number 0..MAX_PILOT_LEVEL (0 = unknown). */
function levelOf(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.min(MAX_PILOT_LEVEL, Math.max(0, Math.trunc(v)));
}

export function isBotSkill(v: unknown): v is BotSkill {
  return v === "easy" || v === "normal" || v === "hard";
}

/** Cannon ammo id: short string; anything else is "" (the server checks it). */
function gunAmmoIdOf(v: unknown): string {
  return typeof v === "string" ? v.slice(0, 16) : "";
}

/**
 * Parse an untrusted client frame. Returns null for anything malformed;
 * the server answers `bad_message` and may drop the socket.
 */
export function decodeClient(raw: string): ClientMessage | null {
  if (raw.length > MAX_FRAME_BYTES) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(m) || typeof m.t !== "string") return null;
  switch (m.t) {
    case "hello":
      if (typeof m.v !== "number") return null;
      if (m.token !== null && typeof m.token !== "string") return null;
      if (typeof m.callsign !== "string" || typeof m.skinId !== "string") return null;
      if (typeof m.aircraft !== "number") return null;
      if (typeof m.aaWeaponId !== "string" || typeof m.agWeaponId !== "string") return null;
      return {
        t: "hello",
        v: m.v,
        token: m.token,
        callsign: m.callsign.slice(0, 16),
        aircraft: Math.trunc(m.aircraft),
        skinId: m.skinId.slice(0, 32),
        aaWeaponId: m.aaWeaponId.slice(0, 48),
        agWeaponId: m.agWeaponId.slice(0, 48),
        gunAmmoId: gunAmmoIdOf(m.gunAmmoId),
        avatarId: avatarIdOf(m.avatarId),
        frameId: frameIdOf(m.frameId),
        decals: decalsOf(m.decals),
        level: levelOf(m.level),
      };
    case "loadout":
      if (typeof m.skinId !== "string" || typeof m.aircraft !== "number") return null;
      if (typeof m.aaWeaponId !== "string" || typeof m.agWeaponId !== "string") return null;
      return {
        t: "loadout",
        aircraft: Math.trunc(m.aircraft),
        skinId: m.skinId.slice(0, 32),
        aaWeaponId: m.aaWeaponId.slice(0, 48),
        agWeaponId: m.agWeaponId.slice(0, 48),
        gunAmmoId: gunAmmoIdOf(m.gunAmmoId),
        avatarId: avatarIdOf(m.avatarId),
        frameId: frameIdOf(m.frameId),
        decals: decalsOf(m.decals),
        level: levelOf(m.level),
      };
    case "create":
      if (m.teamSize !== 2 && m.teamSize !== 4) return null;
      return {
        t: "create",
        teamSize: m.teamSize,
        ...(m.public === true ? { public: true } : {}),
      };
    case "quick":
      return { t: "quick" };
    case "away":
      return typeof m.away === "boolean" ? { t: "away", away: m.away } : null;
    case "join":
      return typeof m.code === "string"
        ? { t: "join", code: m.code.toUpperCase().slice(0, ROOM_CODE_LENGTH) }
        : null;
    case "leave":
      return { t: "leave" };
    case "ready":
      return typeof m.ready === "boolean" ? { t: "ready", ready: m.ready } : null;
    case "team":
      return m.team === 0 || m.team === 1 ? { t: "team", team: m.team } : null;
    case "add_bot":
      if (m.team !== 0 && m.team !== 1) return null;
      return isBotSkill(m.skill) ? { t: "add_bot", team: m.team, skill: m.skill } : null;
    case "remove_bot":
      return typeof m.id === "string" && m.id.length > 0 && m.id.length <= 64
        ? { t: "remove_bot", id: m.id }
        : null;
    case "input": {
      if (!Array.isArray(m.f) || m.f.length > SIM_HZ) return null;
      const frames: InputFrame[] = [];
      for (const raw of m.f) {
        const f = unpackInput(raw);
        if (!f) return null;
        frames.push(f);
      }
      return { t: "input", frames };
    }
    case "ping":
      return typeof m.c === "number" ? { t: "ping", c: m.c } : null;
    case "voice":
      return typeof m.team === "boolean" && typeof m.prox === "boolean"
        ? { t: "voice", team: m.team, prox: m.prox }
        : null;
    case "rtc":
      if (typeof m.to !== "string" || m.to.length === 0 || m.to.length > 64) return null;
      if (m.kind !== "offer" && m.kind !== "answer" && m.kind !== "ice") return null;
      if (typeof m.data !== "string" || m.data.length > MAX_RTC_DATA) return null;
      return { t: "rtc", to: m.to, kind: m.kind, data: m.data };
    default:
      return null;
  }
}

/** Parse a server frame (trusted peer, light checks). */
export function decodeServer(raw: string): ServerMessage | null {
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(m) || typeof m.t !== "string") return null;
  if (m.t === "snap") {
    if (typeof m.k !== "number" || typeof m.a !== "number" || !Array.isArray(m.j)) {
      return null;
    }
    const jets: JetSnapshot[] = [];
    for (const raw of m.j) {
      const j = unpackJet(raw);
      if (j) jets.push(j);
    }
    const missiles: MissileSnapshot[] = [];
    for (const raw of Array.isArray(m.m) ? m.m : []) {
      const ms = unpackMissile(raw);
      if (ms) missiles.push(ms);
    }
    const sc = Array.isArray(m.s) ? m.s : [];
    const score: [number, number] = [Number(sc[0]) || 0, Number(sc[1]) || 0];
    const timeLeft = typeof m.l === "number" ? m.l : 0;
    return { t: "snap", snap: { tick: m.k, ack: m.a, jets, missiles, score, timeLeft } };
  }
  return m as ServerMessage;
}

/** Random room code without look-alike characters (no 0/O, 1/I). */
export function makeRoomCode(rand: () => number = Math.random): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    s += abc[Math.floor(rand() * abc.length)];
  }
  return s;
}

export { SnapshotBuffer, type JetPose } from "./interp";
export {
  KILLCAM_AFTER_SEC,
  KILLCAM_BEFORE_SEC,
  ReplayRecorder,
  sampleClip,
  type KillcamClip,
  type ReplayFrame,
} from "./replay";
