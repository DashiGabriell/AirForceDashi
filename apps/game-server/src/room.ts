import {
  ARENA_HALF,
  ARENA_MARGIN,
  ARENA_SPAWN,
  BOT_NAMES,
  BotBrain,
  CRUISE_ALT,
  CountermeasureSystem,
  GUN_CONVERGENCE,
  GunSystem,
  JetSimulation,
  TargetLockTracker,
  Vec3,
  aimDirection,
  basisToQuat,
  defaultLoadoutFor,
  gunMuzzlesWorld,
  normalizeGunAmmo,
  resolveLoadoutPerformance,
  sensorFor,
  type BotView,
  type LockCandidate,
} from "@afd/game-core";
import {
  Btn,
  JetFlag,
  type BotSkill,
  SIM_DT,
  SIM_HZ,
  type ErrorCode,
  type InputFrame,
  type JetSnapshot,
  type KillEvent,
  type MatchPlayerResult,
  type MatchResult,
  type MatchStart,
  type MissileSnapshot,
  type PlayerId,
  type PlayerInfo,
  type RoomPhase,
  type RoomState,
  type ServerMessage,
  type TeamId,
  type TeamSize,
  type RtcKind,
  type VoiceChannel,
  type VoiceLink,
} from "@afd/net-protocol";
import { computeVoiceLinks, pairKey, type VoiceMember } from "./voice";
import { randomUUID } from "node:crypto";
import type { Aircraft } from "@afd/shared-types";
import {
  Arsenal,
  GUN_HIT_MSG_SEC,
  GUN_PVP_DAMAGE_SCALE,
  JET_RADIUS,
  RESPAWN_SEC,
  SPAWN_PROTECT_SEC,
  decideWinner,
  launchMissile,
  missileHits,
  stepMissile,
  type MatchEndReason,
  type Point,
  type PvpMissile,
} from "./combat";

/** A connected, authenticated player as the room sees it. */
export interface Peer {
  id: PlayerId;
  callsign: string;
  aircraft: number;
  skinId: string;
  aaWeaponId: string;
  agWeaponId: string;
  /** Gun ammo (GunAmmoId); "" or unknown = the gun's default. */
  gunAmmoId: string;
  avatarId: number;
  /** Portrait frame ("frm_…"; "" = none). */
  frameId?: string;
  /** Equipped decals on this aircraft (max 5). */
  decals?: import("@afd/net-protocol").PlayerDecal[];
  /** Pilot level the client reported (cosmetic); 0 = unknown. */
  level?: number;
  /** Voice opt-ins (off unless the client sends `voice`). */
  voiceTeam?: boolean;
  voiceProx?: boolean;
  /** AI pilot added by the host: its difficulty. Bots have no socket and no account. */
  bot?: BotSkill;
  send: (msg: ServerMessage) => void;
}

/** What a player may change while waiting in the room. */
export type PeerLoadout = Pick<
  Peer,
  "aircraft" | "skinId" | "aaWeaponId" | "agWeaponId" | "gunAmmoId" | "avatarId" | "frameId" | "decals" | "level"
>;

interface Spawn {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** Per-player combat state for one match. */
interface Combat {
  arsenal: Arsenal;
  flares: CountermeasureSystem;
  lock: TargetLockTracker;
  health: number;
  alive: boolean;
  /** Seconds until respawn while dead. */
  respawnLeft: number;
  /** Seconds of spawn protection left. */
  protectLeft: number;
  kills: number;
  deaths: number;
  /** Missiles that left the rail this match (profile; not a reward). */
  missiles: number;
  spawn: Spawn;
  baseSpeed: number;
  /** Pulses seen in this tick's input frames. */
  wantFire: boolean;
  /** Free-aim offset of the frame that pulled the missile trigger. */
  fireAx: number;
  fireAy: number;
  wantFlare: boolean;
  /** Internal gun: real magazine per life, no rearm (D4). */
  gun: GunSystem;
  /** Trigger + muzzle pose of each step flown this tick (shells leave per step). */
  gunSteps: GunStep[];
  /** Rounds left the barrels this tick (JetFlag.GUN). */
  gunFiring: boolean;
  /** Gun damage dealt since the last `hit` message, and to whom. */
  hitDmg: number;
  hitTarget: PlayerId;
  hitCooldown: number;
}

/** One flown step as the gun sees it: pose before the step, trigger held. */
interface GunStep {
  held: boolean;
  muzzles: Point[];
  aim: Point;
  vel: Point;
}

interface Slot {
  peer: Peer;
  team: TeamId;
  ready: boolean;
  jet: JetSimulation | null;
  /** Inputs received but not yet simulated, oldest first. */
  inputs: InputFrame[];
  /** Last simulated input: repeated when the queue runs dry (packet loss). */
  last: InputFrame;
  /** Highest input seq simulated (sent back as `ack`). */
  ack: number;
  /** Steps this player may still take (refills 1 per tick, capped): speed-hack guard. */
  budget: number;
  /** Consecutive ticks without input to simulate. */
  starved: number;
  combat: Combat | null;
  /** Grows on every reconnection: voice links to this player are renegotiated. */
  voiceEpoch: number;
  /** AI pilot's brain, made at each countdown (null for humans). */
  brain: BotBrain | null;
  /** Radar lock range of a bot's jet, m (what its brain plans launches with). */
  botLockRange: number;
  /** Quick room: the player is at the hangar. */
  away: boolean;
}

export const COUNTDOWN_SECONDS = 5;
/** Quick room with people on one side only: after this, bots fill it. */
export const QUICK_FILL_SEC = 30;
/** Quick room with people on both sides: starts after this. */
export const QUICK_START_SEC = 10;
/** Longest players at the hangar can hold a quick room's start (per lobby stay). */
export const QUICK_AWAY_HOLD_SEC = 60;
/** Difficulty of the bots that fill a quick room. */
const QUICK_BOT_SKILL: BotSkill = "normal";
/** Proximity voice is re-checked this often (ticks; 15 = 0.5 s). */
export const VOICE_CHECK_TICKS = 15;
/** Inputs buffered beyond this are dropped (client running ahead / flooding). */
const MAX_QUEUED_INPUTS = 8;
/** Lateral spread between wingmen at spawn, metres. */
const SPAWN_SPREAD = 220;
/** Gap between jets in the "formation" test spawn, metres. */
const FORMATION_SPREAD = 150;
/**
 * Max steps one player may bank. Inputs are simulated as they arrive (one step
 * each), so a late packet does not desync the client; the budget refills at
 * SIM_HZ, so nobody can fly faster than real time.
 */
const MAX_BUDGET = 4;
/** Ticks without input before the server flies the jet on its own (~200 ms). */
const STARVE_TICKS = 6;
/** Edge-triggered buttons: applied once, never repeated on a dry queue. */
const PULSE_BUTTONS = Btn.FIRE | Btn.FLARE | Btn.BARREL_ROLL;
/** Held buttons that must not repeat on a dry queue (no firing on stale input). */
const STALE_DROP = PULSE_BUTTONS | Btn.GUN;
/** Fighters a bot may fly (all can lock air targets). */
const BOT_AIRCRAFT: readonly Aircraft[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export interface RoomOptions {
  /** Players needed (all ready, both teams filled) to start. 1 = solo test. */
  minPlayers: number;
  /**
   * "versus": teams at opposite ends, noses to the centre (the match).
   * "formation": everyone side by side, same heading (visual test: you see the
   * other jets right away).
   */
  spawnMode?: "versus" | "formation";
  seed?: () => number;
  /** First team to this many kills wins (default 10). */
  killLimit?: number | undefined;
  /** Match length in seconds (default 600). */
  timeLimitSec?: number | undefined;
  /** Seconds the result screen stays before the room goes back to lobby (default 8). */
  endScreenSec?: number | undefined;
  /** Makes the match id (default: random UUID). */
  newMatchId?: (() => string) | undefined;
  /** Called once per finished match, with each player's jet (for the economy report). */
  onMatchEnd?: ((report: RoomMatchReport) => void) | undefined;
  /** Called when a countdown begins (the match id is fixed from here). */
  onMatchStart?: ((info: RoomMatchStart) => void) | undefined;
  /** False while the server is shutting down: rooms may not start a new match. */
  canStartMatch?: (() => boolean) | undefined;
}

/** A match that just began its countdown (for the logs). */
export interface RoomMatchStart {
  code: string;
  matchId: string;
  teamSize: TeamSize;
  players: number;
  /** Of `players`, how many are bots. */
  bots: number;
}

/** A finished match as the server hands it to the economy. */
export interface RoomMatchReport {
  code: string;
  /** Every player, bots included (flagged `bot`); the economy only pays humans. */
  result: MatchResult;
  /** `Aircraft` each player flew (leavers included). */
  aircraft: Record<PlayerId, number>;
  /** AI pilots that took part. */
  bots: number;
  /** Bot kills of each human (they pay less than kills of people). */
  botKills: Record<PlayerId, number>;
}

export const DEFAULT_KILL_LIMIT = 10;
export const DEFAULT_TIME_LIMIT_SEC = 600;
export const DEFAULT_END_SCREEN_SEC = 8;

/**
 * "private": joined by code only. "public": also found by quick match, run by
 * its host. "quick": made by quick match, starts by itself.
 */
export type RoomKind = "private" | "public" | "quick";

/**
 * One match: lobby → countdown → playing → ended → lobby. Authoritative
 * flight and combat at SIM_HZ; `step()` is driven by the server loop, one call
 * per sim tick.
 *
 * Order of one playing tick (fixed, so results never depend on player order):
 * 1. inputs → flight (each input frame is one step; FIRE/FLARE pulses collected)
 * 2. locks (nose cone, alive and unprotected enemies only)
 * 3. shots (lock complete → guided on that player, else dumb fire)
 * 3b. guns (shells per flown step, swept hits on enemies, no friendly fire)
 * 4. flares (deploy, decoy window) and rearm
 * 5. missiles (seek, flare diversion, swept hit test, damage)
 * 6. deaths → respawn timers, spawn protection
 * 7. victory (kill limit, clock, a team left)
 * 8. snapshot
 */
export class Room {
  phase: RoomPhase = "lobby";
  hostId: PlayerId;
  /** Server ticks since the room was made. */
  tick = 0;
  private readonly slots = new Map<PlayerId, Slot>();
  private countdownLeft = 0;
  private match: MatchStart | null = null;
  /** Ticks spent in "playing" this match. */
  private playTicks = 0;
  /** Ticks left on the result screen. */
  private endLeft = 0;
  private missiles: PvpMissile[] = [];
  private nextMissileId = 1;
  private score: [number, number] = [0, 0];
  /** Players who left mid-match (result keeps them, flagged abandoned). */
  private departed: MatchPlayerResult[] = [];
  /** Jet each player started the match with (leavers keep theirs for the report). */
  private matchAircraft: Record<PlayerId, number> = {};
  private readonly killLimit: number;
  private readonly timeLimitSec: number;
  private readonly endScreenTicks: number;
  /** Allowed voice links, by pairKey. */
  private voice = new Map<string, VoiceChannel>();
  /** Last `voice_links` sent to each player (JSON), to send only changes. */
  private voiceSent = new Map<PlayerId, string>();
  /** Numbering of bot ids in this room. */
  private botSeq = 0;
  /** Bots in the match under way (count at the countdown). */
  private matchBots = 0;
  /** Bots each player shot down this match. */
  private botKills = new Map<PlayerId, number>();
  /** Quick room: ticks to the automatic start; null = waits for someone to ask. */
  private autoTicks: number | null = QUICK_FILL_SEC * SIM_HZ;
  /** Quick room: both teams had a person at the last check. */
  private autoBothSides = false;
  /** Quick room: ticks the hangar may still hold the start. */
  private awayHoldTicks = QUICK_AWAY_HOLD_SEC * SIM_HZ;

  constructor(
    readonly code: string,
    readonly teamSize: TeamSize,
    host: Peer,
    private readonly opts: RoomOptions,
    readonly kind: RoomKind = "private",
  ) {
    this.hostId = host.id;
    this.killLimit = opts.killLimit ?? DEFAULT_KILL_LIMIT;
    this.timeLimitSec = opts.timeLimitSec ?? DEFAULT_TIME_LIMIT_SEC;
    this.endScreenTicks = Math.round((opts.endScreenSec ?? DEFAULT_END_SCREEN_SEC) * SIM_HZ);
    this.join(host);
  }

  get size(): number {
    return this.slots.size;
  }

  /** No human left (bots alone never keep a room open). */
  get empty(): boolean {
    return this.humanCount() === 0;
  }

  /** Humans in the room. */
  get humans(): number {
    return this.humanCount();
  }

  /** AI pilots in the room. */
  get bots(): number {
    return this.slots.size - this.humanCount();
  }

  /** A match is under way (countdown or playing). */
  get live(): boolean {
    return this.phase === "countdown" || this.phase === "playing";
  }

  has(id: PlayerId): boolean {
    return this.slots.has(id);
  }

  /** Quick match may send someone here: open, in lobby, with a seat for a person. */
  get joinableByQuick(): boolean {
    return this.kind !== "private" && this.phase === "lobby" && this.humanCount() < this.teamSize * 2;
  }

  /** Adds a player to the emptier team. Returns an error code on refusal. */
  join(peer: Peer): ErrorCode | null {
    if (this.slots.has(peer.id)) {
      this.slots.get(peer.id)!.peer = peer;
      this.broadcastRoom();
      return null;
    }
    if (this.phase !== "lobby") return "room_full";
    let team: TeamId = this.teamCount(0) <= this.teamCount(1) ? 0 : 1;
    if (this.slots.size >= this.teamSize * 2) {
      // Full, but a bot can give its seat to a person (lobby only).
      const seat = this.botToReplace();
      if (!seat) return "room_full";
      this.slots.delete(seat.peer.id);
      team = seat.team;
    }
    this.slots.set(peer.id, {
      peer,
      team,
      ready: false,
      jet: null,
      inputs: [],
      last: { seq: 0, bank: 0, pitch: 0, buttons: 0 },
      ack: 0,
      budget: 0,
      starved: 0,
      combat: null,
      voiceEpoch: 0,
      brain: null,
      botLockRange: 0,
      away: false,
    });
    this.syncQuickTimer();
    this.broadcastRoom();
    this.refreshVoice();
    return null;
  }

  /**
   * Host only, lobby only: an AI pilot joins `team` (always ready). Returns an
   * error code on refusal.
   */
  addBot(by: PlayerId, team: TeamId, skill: BotSkill): ErrorCode | null {
    // Quick rooms have no owner: they bring their own bots.
    if (this.kind === "quick" || by !== this.hostId || !this.slots.has(by)) return "not_host";
    if (this.phase !== "lobby") return "room_full";
    if (this.teamCount(team) >= this.teamSize) return "room_full";
    this.seatBot(team, skill);
    this.lineupChanged();
    return null;
  }

  private seatBot(team: TeamId, skill: BotSkill): void {
    const n = ++this.botSeq;
    const used = new Set([...this.slots.values()].map((s) => s.peer.callsign));
    // Always "BOT-…": every screen that shows a callsign shows it is a bot.
    const name = BOT_NAMES.map((x) => `BOT-${x}`).find((x) => !used.has(x)) ?? `BOT-${n}`;
    const aircraft = BOT_AIRCRAFT[(n * 7 + this.code.charCodeAt(0)) % BOT_AIRCRAFT.length]!;
    const loadout = defaultLoadoutFor(aircraft);
    const peer: Peer = {
      id: `bot-${this.code}-${n}`,
      callsign: name,
      aircraft,
      skinId: "factory",
      aaWeaponId: loadout.aaWeaponId,
      agWeaponId: loadout.agWeaponId,
      gunAmmoId: loadout.gunAmmoId ?? "",
      avatarId: n % 6,
      bot: skill,
      send: () => {},
    };
    this.slots.set(peer.id, {
      peer,
      team,
      ready: true,
      jet: null,
      inputs: [],
      last: { seq: 0, bank: 0, pitch: 0, buttons: 0 },
      ack: 0,
      budget: 0,
      starved: 0,
      combat: null,
      voiceEpoch: 0,
      brain: null,
      botLockRange: sensorFor(aircraft).lockRange,
      away: false,
    });
  }

  /** Host only, lobby only: takes a bot out. */
  removeBot(by: PlayerId, botId: PlayerId): ErrorCode | null {
    if (this.kind === "quick" || by !== this.hostId || !this.slots.has(by)) return "not_host";
    const s = this.slots.get(botId);
    if (!s?.peer.bot) return "bad_message";
    if (this.phase !== "lobby") return "room_full";
    this.slots.delete(botId);
    this.lineupChanged();
    return null;
  }

  /** Bots changed: people confirm the new line-up (no match starts by surprise). */
  private lineupChanged(): void {
    for (const s of this.slots.values()) if (!s.peer.bot) s.ready = false;
    this.broadcastRoom();
  }

  /** The bot whose seat a joining person takes: on the team with fewer people. */
  private botToReplace(): Slot | null {
    let pick: Slot | null = null;
    let pickHumans = Infinity;
    for (const s of this.slots.values()) {
      if (!s.peer.bot) continue;
      const humans = this.humansOn(s.team);
      if (humans < pickHumans) {
        pick = s;
        pickHumans = humans;
      }
    }
    return pick;
  }

  private humanCount(): number {
    let n = 0;
    for (const s of this.slots.values()) if (!s.peer.bot) n++;
    return n;
  }

  private humansOn(team: TeamId): number {
    let n = 0;
    for (const s of this.slots.values()) if (!s.peer.bot && s.team === team) n++;
    return n;
  }

  leave(id: PlayerId): void {
    const gone = this.slots.get(id);
    if (!gone) return;
    if (this.phase === "playing" && gone.combat) {
      this.departed.push({
        id,
        callsign: gone.peer.callsign,
        team: gone.team,
        kills: gone.combat.kills,
        deaths: gone.combat.deaths,
        abandoned: true,
        ...(gone.combat.missiles > 0 ? { missiles: gone.combat.missiles } : {}),
      });
    }
    this.slots.delete(id);
    this.voiceSent.delete(id);
    // Bots never play on their own: the last person out takes them along.
    if (this.humanCount() === 0) {
      for (const [bid, b] of this.slots) if (b.peer.bot) this.slots.delete(bid);
    }
    if (this.hostId === id) {
      // Never a bot: only a person can add or remove bots.
      for (const [hid, h] of this.slots) {
        if (!h.peer.bot) {
          this.hostId = hid;
          break;
        }
      }
    }
    if (this.phase === "countdown" && !this.canStart()) {
      this.phase = "lobby";
      this.match = null;
      if (this.kind === "quick") this.resetQuickLobby(QUICK_FILL_SEC);
    }
    this.syncQuickTimer();
    if (this.phase === "playing") this.checkVictory();
    this.broadcastRoom();
    this.refreshVoice();
  }

  setReady(id: PlayerId, ready: boolean): void {
    const s = this.slots.get(id);
    if (!s || this.phase !== "lobby") return;
    s.ready = ready;
    if (this.kind === "quick") {
      // Everyone here ready: no need to wait for the clock.
      if (this.everyPersonReady()) this.startQuick();
    } else if (this.canStart()) {
      this.beginCountdown();
    }
    this.broadcastRoom();
  }

  /** Quick room: a player went to the hangar, or came back. */
  setAway(id: PlayerId, away: boolean): void {
    const s = this.slots.get(id);
    if (!s || this.kind !== "quick" || this.phase !== "lobby") return;
    s.away = away;
    if (away) s.ready = false;
    this.broadcastRoom();
  }

  /**
   * New jet/weapons/portrait from the hangar. Only before the countdown: the
   * match spawns with whatever the slot holds then. Returns false if refused.
   */
  setLoadout(id: PlayerId, loadout: PeerLoadout): boolean {
    const s = this.slots.get(id);
    if (!s || this.phase !== "lobby") return false;
    Object.assign(s.peer, loadout);
    this.broadcastRoom();
    return true;
  }

  /**
   * A player who dropped comes back on a new socket: same slot, same jet,
   * same score. Input tracking restarts (a reloaded client counts from seq 1).
   * Returns the slot's peer, now sending to `send`; null if not in the room.
   */
  reattach(id: PlayerId, send: Peer["send"]): Peer | null {
    const s = this.slots.get(id);
    if (!s) return null;
    s.peer.send = send;
    s.inputs = [];
    s.ack = 0;
    s.last = { seq: 0, bank: s.last.bank, pitch: s.last.pitch, buttons: s.last.buttons & ~PULSE_BUTTONS };
    s.budget = 0;
    s.away = false;
    // The old socket's WebRTC connections are gone: everyone negotiates again.
    s.voiceEpoch++;
    this.voiceSent.delete(id);
    this.refreshVoice();
    return s.peer;
  }

  /** Room state (and the running match) to one player, e.g. after a reconnection. */
  sendStateTo(id: PlayerId): void {
    const s = this.slots.get(id);
    if (!s) return;
    s.peer.send({ t: "room", room: this.state() });
    if (this.match && (this.phase === "countdown" || this.phase === "playing")) {
      s.peer.send({ t: "start", match: this.match });
    }
  }

  setTeam(id: PlayerId, team: TeamId): void {
    const s = this.slots.get(id);
    if (!s || this.phase !== "lobby" || s.team === team) return;
    if (this.teamCount(team) >= this.teamSize) return;
    s.team = team;
    s.ready = false;
    this.syncQuickTimer();
    this.broadcastRoom();
    this.refreshVoice();
  }

  /**
   * Queue client inputs. Stale or duplicate seqs are ignored. Returns how many
   * frames were thrown away because the queue overflowed (a client running
   * ahead of real time); the server logs players who do it a lot.
   */
  pushInputs(id: PlayerId, frames: InputFrame[]): number {
    const s = this.slots.get(id);
    if (!s || this.phase !== "playing") return 0;
    let newest = s.inputs.length ? s.inputs[s.inputs.length - 1]!.seq : s.ack;
    for (const f of frames) {
      if (f.seq <= newest) continue;
      s.inputs.push(f);
      newest = f.seq;
    }
    if (s.inputs.length > MAX_QUEUED_INPUTS) {
      const dropped = s.inputs.length - MAX_QUEUED_INPUTS;
      s.inputs.splice(0, dropped);
      return dropped;
    }
    return 0;
  }

  /** Voice opt-ins changed for a player in this room. */
  setVoice(id: PlayerId, team: boolean, prox: boolean): void {
    const s = this.slots.get(id);
    if (!s) return;
    s.peer.voiceTeam = team;
    s.peer.voiceProx = prox;
    this.refreshVoice();
  }

  /**
   * Passes WebRTC signaling from one player to another, only while a voice
   * link between them is open. Returns false when it was not relayed.
   */
  relayRtc(from: PlayerId, to: PlayerId, kind: RtcKind, data: string): boolean {
    if (from === to || !this.voice.has(pairKey(from, to))) return false;
    const target = this.slots.get(to);
    if (!target) return false;
    target.peer.send({ t: "rtc", from, kind, data });
    return true;
  }

  /** Voice links of a player right now (tests / diagnostics). */
  voiceLinksOf(id: PlayerId): VoiceLink[] {
    const me = this.slots.get(id);
    if (!me) return [];
    const links: VoiceLink[] = [];
    for (const o of this.slots.values()) {
      if (o === me) continue;
      const ch = this.voice.get(pairKey(id, o.peer.id));
      if (!ch) continue;
      links.push({ id: o.peer.id, ch, initiator: id < o.peer.id, gen: me.voiceEpoch + o.voiceEpoch });
    }
    links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return links;
  }

  /** Recomputes who may talk to whom and tells each player whose list changed. */
  private refreshVoice(): void {
    const flying = this.phase === "playing";
    const members: VoiceMember[] = [];
    for (const s of this.slots.values()) {
      const p = s.jet?.position;
      members.push({
        id: s.peer.id,
        team: s.team,
        wantTeam: !!s.peer.voiceTeam,
        wantProx: !!s.peer.voiceProx,
        pos: flying && p && s.combat?.alive ? { x: p.x, y: p.y, z: p.z } : null,
      });
    }
    this.voice = computeVoiceLinks(members, this.voice);
    for (const s of this.slots.values()) {
      const links = this.voiceLinksOf(s.peer.id);
      const json = JSON.stringify(links);
      const sent = this.voiceSent.get(s.peer.id);
      // Nothing to say to someone who never had a link and still has none.
      if (sent === json || (sent === undefined && links.length === 0)) continue;
      this.voiceSent.set(s.peer.id, json);
      s.peer.send({ t: "voice_links", links });
    }
  }

  /** One sim tick (see the class doc for the order). */
  step(): void {
    this.tick++;
    if (this.tick % VOICE_CHECK_TICKS === 0) this.refreshVoice();
    if (this.phase === "countdown") {
      if (--this.countdownLeft <= 0) {
        this.phase = "playing";
        this.playTicks = 0;
        this.broadcastRoom();
      }
      return;
    }
    if (this.phase === "ended") {
      if (--this.endLeft <= 0) this.backToLobby();
      return;
    }
    if (this.phase === "lobby" && this.kind === "quick") this.stepQuickLobby();
    if (this.phase !== "playing") return;
    this.playTicks++;

    for (const s of this.slots.values()) if (s.brain) this.driveBot(s);
    const before = new Map<PlayerId, Point>();
    for (const s of this.slots.values()) {
      if (s.jet) before.set(s.peer.id, { x: s.jet.position.x, y: s.jet.position.y, z: s.jet.position.z });
      this.simulate(s);
    }
    for (const s of this.slots.values()) this.stepLock(s);
    for (const s of this.slots.values()) this.stepFire(s);
    for (const s of this.slots.values()) this.stepGun(s);
    for (const s of this.slots.values()) this.stepFlaresAndRearm(s);
    this.stepMissiles(before);
    for (const s of this.slots.values()) this.stepLife(s);
    this.checkVictory();
    this.broadcastSnapshot();
  }

  /** Seconds left on the match clock. */
  get timeLeft(): number {
    return Math.max(0, this.timeLimitSec - this.playTicks / SIM_HZ);
  }

  /** Team kills [team 0, team 1]. */
  get teamScore(): [number, number] {
    return [this.score[0], this.score[1]];
  }

  /** Live missiles (tests / diagnostics). */
  get liveMissiles(): readonly PvpMissile[] {
    return this.missiles;
  }

  /** Combat view of a player (tests / diagnostics). */
  combatOf(id: PlayerId): Readonly<Combat> | null {
    return this.slots.get(id)?.combat ?? null;
  }

  state(): RoomState {
    const players: PlayerInfo[] = [];
    for (const s of this.slots.values()) {
      players.push({
        id: s.peer.id,
        callsign: s.peer.callsign,
        team: s.team,
        aircraft: s.peer.aircraft,
        skinId: s.peer.skinId,
        avatarId: s.peer.avatarId,
        ...(s.peer.frameId ? { frameId: s.peer.frameId } : {}),
        ...(s.peer.decals?.length ? { decals: s.peer.decals } : {}),
        ...(s.peer.level ? { level: s.peer.level } : {}),
        ready: s.ready,
        ...(s.peer.bot ? { bot: s.peer.bot } : {}),
      });
    }
    return {
      code: this.code,
      teamSize: this.teamSize,
      phase: this.phase,
      hostId: this.hostId,
      players,
      ...(this.kind !== "private" ? { public: true } : {}),
      ...(this.kind === "quick" ? { quick: true } : {}),
      ...(this.kind === "quick" && this.phase === "lobby" && this.autoTicks !== null
        ? { startsIn: Math.ceil(this.autoTicks / SIM_HZ) }
        : {}),
    };
  }

  /** Current jet of a player (tests / diagnostics). */
  jetOf(id: PlayerId): JetSimulation | null {
    return this.slots.get(id)?.jet ?? null;
  }

  private teamCount(team: TeamId): number {
    let n = 0;
    for (const s of this.slots.values()) if (s.team === team) n++;
    return n;
  }

  private canStart(): boolean {
    if (this.opts.canStartMatch && !this.opts.canStartMatch()) return false;
    if (this.slots.size < Math.max(1, this.opts.minPlayers)) return false;
    // A room of bots alone never starts: someone has to be there to play.
    if (this.humanCount() === 0) return false;
    // Quick rooms start on their clock, ready or not.
    if (this.kind !== "quick") {
      for (const s of this.slots.values()) if (!s.ready) return false;
    }
    // Solo test rooms (minPlayers 1) may start with one team empty.
    if (this.opts.minPlayers >= 2 && (this.teamCount(0) === 0 || this.teamCount(1) === 0)) {
      return false;
    }
    return true;
  }

  private everyPersonReady(): boolean {
    for (const s of this.slots.values()) if (!s.peer.bot && !s.ready) return false;
    return this.humanCount() > 0;
  }

  private peopleOnBothSides(): boolean {
    return this.humansOn(0) > 0 && this.humansOn(1) > 0;
  }

  /**
   * Quick room: the clock changes only when "people on both sides" changes, so
   * more pilots arriving never push the start further away.
   */
  private syncQuickTimer(): void {
    if (this.kind !== "quick" || this.phase !== "lobby") return;
    const both = this.peopleOnBothSides();
    if (both === this.autoBothSides) return;
    this.autoBothSides = both;
    this.autoTicks = (both ? QUICK_START_SEC : QUICK_FILL_SEC) * SIM_HZ;
  }

  private stepQuickLobby(): void {
    if (this.autoTicks === null) return;
    if (this.awayHoldTicks > 0 && [...this.slots.values()].some((s) => s.away)) {
      this.awayHoldTicks--;
      return;
    }
    if (--this.autoTicks <= 0) {
      this.startQuick();
      this.broadcastRoom();
    } else if (this.autoTicks % SIM_HZ === 0) {
      this.broadcastRoom();
    }
  }

  /**
   * Starts a quick room now. Bots only come in when one side has no person:
   * with people on both sides the match stays human (and pays in full).
   */
  private startQuick(): void {
    if (!this.peopleOnBothSides()) {
      for (const team of [0, 1] as const) {
        while (this.teamCount(team) < this.teamSize) this.seatBot(team, QUICK_BOT_SKILL);
      }
    }
    if (this.canStart()) {
      this.beginCountdown();
      return;
    }
    // Could not start (server shutting down): try again later.
    this.resetQuickLobby(QUICK_FILL_SEC);
  }

  /** Quick room back to waiting: bots out, nobody ready, new clock (null = on request). */
  private resetQuickLobby(waitSec: number | null): void {
    for (const [id, s] of this.slots) {
      if (s.peer.bot) this.slots.delete(id);
      else s.ready = false;
    }
    this.autoBothSides = this.peopleOnBothSides();
    this.autoTicks = waitSec === null ? null : waitSec * SIM_HZ;
    this.awayHoldTicks = QUICK_AWAY_HOLD_SEC * SIM_HZ;
  }

  private beginCountdown(): void {
    this.phase = "countdown";
    this.countdownLeft = COUNTDOWN_SECONDS * SIM_HZ;
    const spawns: MatchStart["spawns"] = {};
    const perTeam: [number, number] = [0, 0];
    const formation = this.opts.spawnMode === "formation";
    let k = 0;
    for (const s of this.slots.values()) {
      const i = formation ? k++ : perTeam[s.team]++;
      // Fan out left/right of the lead: 0, +1, -1, +2 …
      const fan = (i % 2 === 1 ? 1 : -1) * Math.ceil(i / 2);
      const side = s.team === 0 ? -1 : 1;
      const spawn = formation
        ? {
            // Line abreast, 150 m apart, all flying +z from the team-A end.
            x: ARENA_SPAWN.x + fan * FORMATION_SPREAD,
            y: CRUISE_ALT,
            z: -Math.abs(ARENA_SPAWN.z),
            heading: ARENA_SPAWN.heading,
          }
        : {
            x: ARENA_SPAWN.x + fan * SPAWN_SPREAD,
            y: CRUISE_ALT,
            z: side * Math.abs(ARENA_SPAWN.z),
            // Noses toward the centre: team 0 flies +z, team 1 flies -z.
            heading: s.team === 0 ? ARENA_SPAWN.heading : 0,
          };
      spawns[s.peer.id] = spawn;
      s.jet = this.makeJet(s.peer, spawn);
      s.combat = null;
      s.inputs = [];
      s.ack = 0;
      s.last = { seq: 0, bank: 0, pitch: 0, buttons: 0 };
      s.budget = 0;
      s.starved = 0;
    }
    const seed = (this.opts.seed?.() ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
    this.matchAircraft = {};
    for (const s of this.slots.values()) this.matchAircraft[s.peer.id] = s.peer.aircraft;
    this.match = {
      matchId: this.opts.newMatchId?.() ?? randomUUID(),
      seed,
      tick: this.tick + this.countdownLeft,
      mapId: "arena",
      spawns,
      killLimit: this.killLimit,
      timeLimitSec: this.timeLimitSec,
    };
    this.missiles = [];
    this.nextMissileId = 1;
    this.score = [0, 0];
    this.departed = [];
    this.playTicks = 0;
    let i = 0;
    this.matchBots = 0;
    this.botKills = new Map();
    for (const s of this.slots.values()) {
      // Each player's flare scatter has its own stream, derived from the match seed.
      s.combat = this.makeCombat(s.peer, spawns[s.peer.id]!, (seed + ++i * 0x9e3779b1) >>> 0);
      s.brain = s.peer.bot ? new BotBrain(s.peer.bot, (seed ^ Math.imul(i, 0x85ebca6b)) >>> 0) : null;
      if (s.peer.bot) this.matchBots++;
      s.peer.send({ t: "start", match: this.match });
    }
    this.opts.onMatchStart?.({
      code: this.code,
      matchId: this.match.matchId,
      teamSize: this.teamSize,
      players: this.slots.size,
      bots: this.matchBots,
    });
  }

  private makeCombat(peer: Peer, spawn: Spawn, flareSeed: number): Combat {
    const aircraft = peer.aircraft as Aircraft;
    const perf = resolveLoadoutPerformance(aircraft, {
      aaWeaponId: peer.aaWeaponId,
      agWeaponId: peer.agWeaponId,
      gunAmmoId: normalizeGunAmmo(aircraft, peer.gunAmmoId),
    });
    const lock = new TargetLockTracker();
    lock.setProfile(sensorFor(aircraft));
    return {
      arsenal: new Arsenal(perf.aaCombat),
      flares: new CountermeasureSystem(flareSeed),
      lock,
      health: 1,
      alive: true,
      respawnLeft: 0,
      protectLeft: 0,
      kills: 0,
      deaths: 0,
      missiles: 0,
      spawn,
      baseSpeed: perf.handling.baseSpeed,
      wantFire: false,
      fireAx: 0,
      fireAy: 0,
      wantFlare: false,
      gun: new GunSystem(perf.gunCombat),
      gunSteps: [],
      gunFiring: false,
      hitDmg: 0,
      hitTarget: "",
      hitCooldown: 0,
    };
  }

  private makeJet(
    peer: Peer,
    spawn: { x: number; y: number; z: number; heading: number },
  ): JetSimulation {
    const jet = new JetSimulation();
    const perf = resolveLoadoutPerformance(peer.aircraft as Aircraft, {
      aaWeaponId: peer.aaWeaponId,
      agWeaponId: peer.agWeaponId,
    });
    jet.setHandling(perf.handling);
    jet.resetPose(new Vec3(spawn.x, spawn.y, spawn.z), spawn.heading, perf.handling.baseSpeed);
    return jet;
  }

  /**
   * A bot's turn: its brain reads the match as a pilot would and queues one
   * input frame, which then goes through the same flight and combat path as a
   * person's input.
   */
  private driveBot(s: Slot): void {
    const brain = s.brain!;
    const jet = s.jet;
    const c = s.combat;
    if (!jet || !c) return;
    if (!c.alive) {
      brain.reset();
      return;
    }
    const enemies: BotView["enemies"] = [];
    for (const o of this.slots.values()) {
      if (o.team === s.team || !this.targetable(o)) continue;
      const p = o.jet!.position;
      const v = o.jet!.velocity;
      enemies.push({ id: o.peer.id, pos: { x: p.x, y: p.y, z: p.z }, vel: { x: v.x, y: v.y, z: v.z } });
    }
    const threats: BotView["threats"] = [];
    for (const m of this.missiles) {
      if (m.target === s.peer.id && !m.decoy) threats.push({ x: m.x, y: m.y, z: m.z });
    }
    const lock = c.lock.state;
    const gp = c.gun.profile;
    const nose = jet.basis.nose();
    const cmd = brain.think(
      {
        pos: { x: jet.position.x, y: jet.position.y, z: jet.position.z },
        vel: { x: jet.velocity.x, y: jet.velocity.y, z: jet.velocity.z },
        nose: { x: nose.x, y: nose.y, z: nose.z },
        speed: jet.speed,
        baseSpeed: c.baseSpeed,
        enemies,
        lock: { phase: lock.phase, targetId: lock.targetId },
        lockRange: s.botLockRange,
        missilesReady: c.arsenal.ready,
        missileReach: c.arsenal.profile.speed * c.arsenal.profile.life,
        flaresReady: c.flares.ready,
        threats,
        hasGun: c.gun.hasGun,
        gunAmmo: c.gun.ammo,
        gunRange: gp ? gp.muzzleVelocity * gp.life * 0.75 : 0,
        gunSpeed: gp ? gp.muzzleVelocity : 1,
      },
      SIM_DT,
    );
    let buttons = 0;
    if (cmd.afterburner) buttons |= Btn.AFTERBURNER;
    if (cmd.fire) buttons |= Btn.FIRE;
    if (cmd.flare) buttons |= Btn.FLARE;
    if (cmd.gun) buttons |= Btn.GUN;
    const newest = s.inputs.length ? s.inputs[s.inputs.length - 1]!.seq : s.ack;
    s.inputs.push({ seq: newest + 1, bank: cmd.bank, pitch: cmd.pitch, buttons });
  }

  /**
   * Advance one player's jet for this tick: one step per queued input, within
   * the budget. With no input for STARVE_TICKS the server keeps the jet flying
   * on the last input (lag / tab hidden), and the client reconciles later.
   * FIRE / FLARE pulses of every simulated frame are collected for this tick.
   * A dead jet is not flown, but its inputs are still acked.
   */
  private simulate(s: Slot): void {
    if (!s.jet) return;
    const c = s.combat;
    if (c && !c.alive) {
      const lastIn = s.inputs[s.inputs.length - 1];
      if (lastIn) s.ack = lastIn.seq;
      s.inputs = [];
      s.starved = 0;
      s.budget = 0;
      return;
    }
    s.budget = Math.min(MAX_BUDGET, s.budget + 1);
    let stepped = false;
    while (s.budget >= 1 && s.inputs.length) {
      const f = s.inputs.shift()!;
      if (c) this.noteGunStep(s, c, (f.buttons & Btn.GUN) !== 0, f);
      this.stepJet(s.jet, f);
      if (c && f.buttons & Btn.FIRE) {
        c.wantFire = true;
        c.fireAx = f.ax ?? 0;
        c.fireAy = f.ay ?? 0;
      }
      if (c && f.buttons & Btn.FLARE) c.wantFlare = true;
      s.last = f;
      s.ack = f.seq;
      s.budget--;
      stepped = true;
    }
    if (stepped) {
      s.starved = 0;
      return;
    }
    if (++s.starved > STARVE_TICKS) {
      if (c) this.noteGunStep(s, c, false, s.last);
      this.stepJet(s.jet, { ...s.last, buttons: s.last.buttons & ~STALE_DROP });
      s.budget = Math.max(0, s.budget - 1);
    }
  }

  /** Same order as FlightScene's fixed step (stepJet), so prediction matches. */
  private stepJet(jet: JetSimulation, f: InputFrame): void {
    jet.updateInput(
      SIM_DT,
      f.bank,
      f.pitch,
      (f.buttons & Btn.AFTERBURNER) !== 0,
      (f.buttons & Btn.AIRBRAKE) !== 0,
    );
    if (f.buttons & Btn.BARREL_ROLL) jet.triggerBarrelRoll();
    jet.integrate(SIM_DT);
    jet.containBox(ARENA_HALF, ARENA_MARGIN, SIM_DT);
    jet.tickTelemetry(SIM_DT);
  }

  private snapshotJets(): JetSnapshot[] {
    const jets: JetSnapshot[] = [];
    for (const s of this.slots.values()) {
      const jet = s.jet;
      if (!jet) continue;
      const c = s.combat;
      const q = basisToQuat(jet.basis);
      const k = jet.getKinematics();
      let flags = 0;
      if (jet.afterburner) flags |= JetFlag.AFTERBURNER;
      if (jet.airbrake) flags |= JetFlag.AIRBRAKE;
      if (c) {
        if (!c.alive) flags |= JetFlag.DEAD;
        if (c.flares.windowOpen) flags |= JetFlag.FLARES;
        if (c.protectLeft > 0) flags |= JetFlag.PROTECTED;
        if (c.lock.state.phase === "locked") flags |= JetFlag.LOCKED;
        if (c.gunFiring) flags |= JetFlag.GUN;
      }
      jets.push({
        id: s.peer.id,
        px: jet.position.x,
        py: jet.position.y,
        pz: jet.position.z,
        qx: q.x,
        qy: q.y,
        qz: q.z,
        qw: q.w,
        vx: jet.velocity.x,
        vy: jet.velocity.y,
        vz: jet.velocity.z,
        speed: k.speed,
        sx: k.steerX,
        sy: k.steerY,
        roll: k.rollAnim,
        health: c ? c.health : 1,
        flags,
        missiles: c ? c.arsenal.ready : 0,
        flares: c ? c.flares.ready : 0,
        respawn: c && !c.alive ? c.respawnLeft : 0,
        kills: c ? c.kills : 0,
        deaths: c ? c.deaths : 0,
        lockId: c?.lock.state.targetId ?? "",
        lockProgress: c ? c.lock.state.progress : 0,
        gunAmmo: c ? c.gun.ammo : 0,
      });
    }
    return jets;
  }

  private snapshotMissiles(): MissileSnapshot[] {
    return this.missiles.map((m) => ({
      id: m.id,
      owner: m.owner,
      target: m.target,
      px: m.x,
      py: m.y,
      pz: m.z,
      vx: m.vx,
      vy: m.vy,
      vz: m.vz,
    }));
  }

  private broadcastSnapshot(): void {
    const jets = this.snapshotJets();
    const missiles = this.snapshotMissiles();
    const score = this.teamScore;
    const timeLeft = this.timeLeft;
    for (const s of this.slots.values()) {
      s.peer.send({ t: "snap", snap: { tick: this.tick, ack: s.ack, jets, missiles, score, timeLeft } });
    }
  }

  private broadcast(msg: ServerMessage): void {
    for (const s of this.slots.values()) s.peer.send(msg);
  }

  private broadcastRoom(): void {
    this.broadcast({ t: "room", room: this.state() });
  }

  // ── Combat ────────────────────────────────────────────────────────────────

  /** Can `s` be locked or hit right now? */
  private targetable(s: Slot): boolean {
    return !!s.jet && !!s.combat && s.combat.alive && s.combat.protectLeft <= 0;
  }

  /**
   * Radar lock along where the weapons point (the nose, or the free-aim
   * offset of the last input). Allies, the dead and the spawn-protected are invisible.
   */
  private stepLock(s: Slot): void {
    const c = s.combat;
    if (!s.jet || !c) return;
    if (!c.alive) {
      c.lock.clear();
      return;
    }
    const candidates: LockCandidate[] = [];
    for (const o of this.slots.values()) {
      if (o === s || o.team === s.team || !this.targetable(o)) continue;
      const p = o.jet!.position;
      candidates.push({ id: o.peer.id, kind: "aa", x: p.x, y: p.y, z: p.z });
    }
    const look = aimDirection(s.jet.basis, s.last.ax ?? 0, s.last.ay ?? 0);
    c.lock.tick(SIM_DT, s.jet.position, look, candidates);
  }

  /** FIRE pulse: guided on the locked player when the lock is complete, else dumb fire. */
  private stepFire(s: Slot): void {
    const c = s.combat;
    if (!c) return;
    const want = c.wantFire;
    c.wantFire = false;
    if (!want || !s.jet || !c.alive || !c.arsenal.tryFire()) return;
    c.missiles += 1;
    // Shooting ends spawn protection: no free hits from behind the shield.
    c.protectLeft = 0;
    const lock = c.lock.state;
    const target = lock.phase === "locked" && lock.targetId ? lock.targetId : "";
    this.missiles.push(
      launchMissile(
        this.nextMissileId++,
        s.peer.id,
        s.team,
        target,
        s.peer.aaWeaponId,
        c.arsenal.profile,
        s.jet.position,
        aimDirection(s.jet.basis, c.fireAx, c.fireAy),
        s.jet.speed,
      ),
    );
  }

  /** Records the pose a step starts from, for the gun (same as FlightScene). */
  private noteGunStep(s: Slot, c: Combat, held: boolean, f: InputFrame): void {
    if (!s.jet || !c.gun.hasGun) return;
    const jet = s.jet;
    const ax = f.ax ?? 0;
    const ay = f.ay ?? 0;
    const { muzzles, aim } = gunMuzzlesWorld(
      s.peer.aircraft as Aircraft,
      jet.position,
      jet.basis,
      GUN_CONVERGENCE,
      ax !== 0 || ay !== 0 ? aimDirection(jet.basis, ax, ay) : undefined,
    );
    c.gunSteps.push({
      held,
      muzzles,
      aim,
      vel: { x: jet.velocity.x, y: jet.velocity.y, z: jet.velocity.z },
    });
  }

  /**
   * Gun: one fire + move per flown step (so the shell stream matches the
   * client's prediction), swept hits on alive, unprotected enemies. Allies are
   * never hit. Firing ends spawn protection, like a missile.
   */
  private stepGun(s: Slot): void {
    const c = s.combat;
    if (!c) return;
    const steps = c.gunSteps;
    c.gunSteps = [];
    c.gunFiring = false;
    c.hitCooldown = Math.max(0, c.hitCooldown - SIM_DT);
    if (!c.gun.hasGun) return;
    if (!c.alive) {
      c.gun.clear();
      return;
    }
    // A starved tick flies no step: shells still move one step.
    const run = steps.length
      ? steps
      : [{ held: false, muzzles: [], aim: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 } }];
    for (const st of run) {
      const fired = c.gun.fire(SIM_DT, st.held, st.muzzles, st.aim, st.vel);
      if (fired > 0) {
        c.gunFiring = true;
        c.protectLeft = 0;
      }
      c.gun.tick(SIM_DT, () => 0);
      for (const o of this.slots.values()) {
        if (o === s || o.team === s.team || !this.targetable(o)) continue;
        const p = o.jet!.position;
        const r = c.gun.hitSphere(p.x, p.y, p.z, JET_RADIUS, "air");
        if (r.rounds <= 0) continue;
        const dmg = r.damage * GUN_PVP_DAMAGE_SCALE;
        c.hitDmg += dmg;
        c.hitTarget = o.peer.id;
        this.damage(o, dmg, s.peer.id, s.team, `gun:${c.gun.profile!.gunId}`);
      }
    }
    if (c.hitDmg > 0 && c.hitCooldown <= 0) {
      s.peer.send({ t: "hit", target: c.hitTarget, dmg: Math.round(c.hitDmg * 1000) / 1000 });
      c.hitDmg = 0;
      c.hitCooldown = GUN_HIT_MSG_SEC;
    }
  }

  private stepFlaresAndRearm(s: Slot): void {
    const c = s.combat;
    if (!c) return;
    const want = c.wantFlare;
    c.wantFlare = false;
    if (want && s.jet && c.alive) {
      const p = s.jet.position;
      const v = s.jet.velocity;
      c.flares.tryDeploy({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z });
    }
    c.flares.tick(SIM_DT);
    if (c.alive) c.arsenal.tick(SIM_DT);
  }

  /** Seek, move, then a swept hit test against every enemy of the shooter. */
  private stepMissiles(before: Map<PlayerId, Point>): void {
    const kept: PvpMissile[] = [];
    for (const m of this.missiles) {
      const from = { x: m.x, y: m.y, z: m.z };
      const t = m.target ? this.slots.get(m.target) : undefined;
      const view =
        t && this.targetable(t)
          ? {
              pos: t.jet!.position,
              decoy: t.combat!.flares.windowOpen ? t.combat!.flares.decoyPoint() : null,
            }
          : null;
      stepMissile(m, SIM_DT, view);

      let hit: Slot | null = null;
      for (const o of this.slots.values()) {
        if (o.team === m.team || o.peer.id === m.spoofed || !this.targetable(o)) continue;
        const jetTo = o.jet!.position;
        const jetFrom = before.get(o.peer.id) ?? jetTo;
        if (missileHits(m, from, jetFrom, jetTo)) {
          hit = o;
          break;
        }
      }
      if (hit) {
        this.damage(hit, m.damage, m.owner, m.team, m.weaponId);
        continue;
      }
      // Spent, or into the sea.
      if (m.life <= 0 || m.y <= 0) continue;
      kept.push(m);
    }
    this.missiles = kept;
  }

  private damage(
    victim: Slot,
    amount: number,
    ownerId: PlayerId,
    team: TeamId,
    weaponId: string,
  ): void {
    const c = victim.combat!;
    if (!c.alive) return;
    c.health = Math.max(0, c.health - amount);
    if (c.health > 1e-6) return;
    c.health = 0;
    c.alive = false;
    c.deaths++;
    c.respawnLeft = RESPAWN_SEC;
    c.lock.clear();
    c.gun.clear();
    c.gunSteps = [];
    c.gunFiring = false;
    victim.jet?.velocity.set(0, 0, 0);
    this.score[team]++;
    if (victim.peer.bot && victim.peer.id !== ownerId) {
      this.botKills.set(ownerId, (this.botKills.get(ownerId) ?? 0) + 1);
    }
    const killer = this.slots.get(ownerId);
    if (killer?.combat) killer.combat.kills++;
    else {
      const gone = this.departed.find((d) => d.id === ownerId);
      if (gone) gone.kills++;
    }
    const kill: KillEvent = {
      killerId: ownerId,
      victimId: victim.peer.id,
      weaponId,
      time: Math.round((this.playTicks / SIM_HZ) * 10) / 10,
      tick: this.tick,
    };
    this.broadcast({ t: "kill", kill });
  }

  /** Respawn countdown and spawn protection. */
  private stepLife(s: Slot): void {
    const c = s.combat;
    if (!c) return;
    if (c.alive) {
      c.protectLeft = Math.max(0, c.protectLeft - SIM_DT);
      return;
    }
    c.respawnLeft -= SIM_DT;
    if (c.respawnLeft > 1e-6) return;
    c.respawnLeft = 0;
    c.alive = true;
    c.health = 1;
    c.protectLeft = SPAWN_PROTECT_SEC;
    c.arsenal.refill();
    // TvT (D4): the gun's magazine lasts one life and is full again on respawn.
    c.gun.clear();
    c.gun.refill();
    c.flares.ready = Math.max(c.flares.ready, c.flares.state.maxReady);
    c.lock.clear();
    const sp = c.spawn;
    s.jet?.resetPose(new Vec3(sp.x, sp.y, sp.z), sp.heading, c.baseSpeed);
    s.inputs = [];
    s.last = { seq: s.ack, bank: 0, pitch: 0, buttons: 0 };
    s.starved = 0;
  }

  // ── Match end ─────────────────────────────────────────────────────────────

  private checkVictory(): void {
    if (this.phase !== "playing") return;
    if (this.opts.minPlayers >= 2 && (this.teamCount(0) === 0 || this.teamCount(1) === 0)) {
      if (this.slots.size === 0) {
        this.endMatch(null, "forfeit");
        return;
      }
      this.endMatch(this.teamCount(0) > 0 ? 0 : 1, "forfeit");
      return;
    }
    if (this.score[0] >= this.killLimit || this.score[1] >= this.killLimit) {
      this.endMatch(decideWinner(this.score), "kills");
      return;
    }
    if (this.playTicks >= this.timeLimitSec * SIM_HZ) {
      this.endMatch(decideWinner(this.score), "time");
    }
  }

  private endMatch(winner: TeamId | null, reason: MatchEndReason): void {
    this.phase = "ended";
    this.endLeft = this.endScreenTicks;
    this.missiles = [];
    const players: MatchPlayerResult[] = [];
    for (const s of this.slots.values()) {
      const missiles = s.combat?.missiles ?? 0;
      players.push({
        id: s.peer.id,
        callsign: s.peer.callsign,
        team: s.team,
        kills: s.combat?.kills ?? 0,
        deaths: s.combat?.deaths ?? 0,
        abandoned: false,
        ...(missiles > 0 ? { missiles } : {}),
        ...(s.peer.bot ? { bot: true } : {}),
      });
    }
    players.push(...this.departed);
    const result: MatchResult = {
      matchId: this.match?.matchId ?? "",
      winner,
      reason,
      score: this.teamScore,
      durationSec: Math.round(this.playTicks / SIM_HZ),
      players,
    };
    this.lastResult = result;
    this.broadcast({ t: "end", result });
    this.broadcastRoom();
    // Everyone left a match against bots: nobody to pay and nobody let down.
    if (this.matchBots > 0 && this.humanCount() === 0) return;
    this.opts.onMatchEnd?.({
      code: this.code,
      result,
      aircraft: { ...this.matchAircraft },
      bots: this.matchBots,
      botKills: Object.fromEntries(this.botKills),
    });
  }

  /** Result of the last finished match (tests / Fase 5 rewards). */
  lastResult: MatchResult | null = null;

  /** After the result screen: everyone back in the lobby, not ready. */
  private backToLobby(): void {
    this.phase = "lobby";
    this.match = null;
    this.missiles = [];
    this.departed = [];
    for (const s of this.slots.values()) {
      // Bots are always ready; people choose again.
      s.ready = !!s.peer.bot;
      s.jet = null;
      s.combat = null;
      s.brain = null;
      s.inputs = [];
    }
    if (this.kind === "quick") {
      // Alone, another match against bots takes a click: an idle tab never farms.
      this.resetQuickLobby(null);
      if (this.autoBothSides) this.autoTicks = QUICK_FILL_SEC * SIM_HZ;
    }
    this.broadcastRoom();
  }
}
