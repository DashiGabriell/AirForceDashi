import {
  ARENA_HALF,
  ARENA_MARGIN,
  ARENA_SPAWN,
  CRUISE_ALT,
  JetSimulation,
  Vec3,
  basisToQuat,
  resolveLoadoutPerformance,
} from "@afd/game-core";
import {
  Btn,
  JetFlag,
  SIM_DT,
  SIM_HZ,
  type ErrorCode,
  type InputFrame,
  type JetSnapshot,
  type MatchStart,
  type PlayerId,
  type PlayerInfo,
  type RoomPhase,
  type RoomState,
  type ServerMessage,
  type TeamId,
  type TeamSize,
} from "@afd/net-protocol";
import type { Aircraft } from "@afd/shared-types";

/** A connected, authenticated player as the room sees it. */
export interface Peer {
  id: PlayerId;
  callsign: string;
  aircraft: number;
  skinId: string;
  aaWeaponId: string;
  agWeaponId: string;
  send: (msg: ServerMessage) => void;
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
  /** Consecutive ticks with no input to simulate. */
  starved: number;
}

export const COUNTDOWN_SECONDS = 5;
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
}

/**
 * One match: lobby → countdown → playing. Authoritative flight sim at SIM_HZ;
 * `step()` is driven by the server loop, one call per sim tick.
 */
export class Room {
  phase: RoomPhase = "lobby";
  hostId: PlayerId;
  /** Server ticks since the room was made. */
  tick = 0;
  private readonly slots = new Map<PlayerId, Slot>();
  private countdownLeft = 0;
  private match: MatchStart | null = null;

  constructor(
    readonly code: string,
    readonly teamSize: TeamSize,
    host: Peer,
    private readonly opts: RoomOptions,
  ) {
    this.hostId = host.id;
    this.join(host);
  }

  get size(): number {
    return this.slots.size;
  }

  get empty(): boolean {
    return this.slots.size === 0;
  }

  has(id: PlayerId): boolean {
    return this.slots.has(id);
  }

  /** Adds a player to the emptier team. Returns an error code on refusal. */
  join(peer: Peer): ErrorCode | null {
    if (this.slots.has(peer.id)) {
      this.slots.get(peer.id)!.peer = peer;
      this.broadcastRoom();
      return null;
    }
    if (this.phase !== "lobby") return "room_full";
    if (this.slots.size >= this.teamSize * 2) return "room_full";
    const team: TeamId = this.teamCount(0) <= this.teamCount(1) ? 0 : 1;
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
    });
    this.broadcastRoom();
    return null;
  }

  leave(id: PlayerId): void {
    if (!this.slots.delete(id)) return;
    if (this.hostId === id) {
      const next = this.slots.keys().next();
      if (!next.done) this.hostId = next.value;
    }
    if (this.phase === "countdown" && !this.canStart()) {
      this.phase = "lobby";
      this.match = null;
    }
    if (this.phase === "playing" && this.slots.size === 0) this.phase = "ended";
    this.broadcastRoom();
  }

  setReady(id: PlayerId, ready: boolean): void {
    const s = this.slots.get(id);
    if (!s || this.phase !== "lobby") return;
    s.ready = ready;
    if (this.canStart()) this.beginCountdown();
    this.broadcastRoom();
  }

  setTeam(id: PlayerId, team: TeamId): void {
    const s = this.slots.get(id);
    if (!s || this.phase !== "lobby" || s.team === team) return;
    if (this.teamCount(team) >= this.teamSize) return;
    s.team = team;
    s.ready = false;
    this.broadcastRoom();
  }

  /** Queue client inputs. Stale or duplicate seqs are ignored. */
  pushInputs(id: PlayerId, frames: InputFrame[]): void {
    const s = this.slots.get(id);
    if (!s || this.phase !== "playing") return;
    let newest = s.inputs.length ? s.inputs[s.inputs.length - 1]!.seq : s.ack;
    for (const f of frames) {
      if (f.seq <= newest) continue;
      s.inputs.push(f);
      newest = f.seq;
    }
    if (s.inputs.length > MAX_QUEUED_INPUTS) {
      s.inputs.splice(0, s.inputs.length - MAX_QUEUED_INPUTS);
    }
  }

  /** One sim tick. */
  step(): void {
    this.tick++;
    if (this.phase === "countdown") {
      if (--this.countdownLeft <= 0) {
        this.phase = "playing";
        this.broadcastRoom();
      }
      return;
    }
    if (this.phase !== "playing") return;
    for (const s of this.slots.values()) this.simulate(s);
    this.broadcastSnapshot();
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
        ready: s.ready,
      });
    }
    return {
      code: this.code,
      teamSize: this.teamSize,
      phase: this.phase,
      hostId: this.hostId,
      players,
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
    if (this.slots.size < Math.max(1, this.opts.minPlayers)) return false;
    for (const s of this.slots.values()) if (!s.ready) return false;
    // Solo test rooms (minPlayers 1) may start with one team empty.
    if (this.opts.minPlayers >= 2 && (this.teamCount(0) === 0 || this.teamCount(1) === 0)) {
      return false;
    }
    return true;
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
      s.inputs = [];
      s.ack = 0;
      s.last = { seq: 0, bank: 0, pitch: 0, buttons: 0 };
      s.budget = 0;
      s.starved = 0;
    }
    this.match = {
      seed: (this.opts.seed?.() ?? Math.random() * 2 ** 32) >>> 0,
      tick: this.tick + this.countdownLeft,
      mapId: "arena",
      spawns,
    };
    for (const s of this.slots.values()) s.peer.send({ t: "start", match: this.match });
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
   * Advance one player's jet for this tick: one step per queued input, within
   * the budget. With no input for STARVE_TICKS the server keeps the jet flying
   * on the last input (lag / tab hidden), and the client reconciles later.
   */
  private simulate(s: Slot): void {
    if (!s.jet) return;
    s.budget = Math.min(MAX_BUDGET, s.budget + 1);
    let stepped = false;
    while (s.budget >= 1 && s.inputs.length) {
      const f = s.inputs.shift()!;
      this.stepJet(s.jet, f);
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
      this.stepJet(s.jet, { ...s.last, buttons: s.last.buttons & ~PULSE_BUTTONS });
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
      const q = basisToQuat(jet.basis);
      const k = jet.getKinematics();
      let flags = 0;
      if (jet.afterburner) flags |= JetFlag.AFTERBURNER;
      if (jet.airbrake) flags |= JetFlag.AIRBRAKE;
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
        health: 1,
        flags,
      });
    }
    return jets;
  }

  private broadcastSnapshot(): void {
    const jets = this.snapshotJets();
    for (const s of this.slots.values()) {
      s.peer.send({ t: "snap", snap: { tick: this.tick, ack: s.ack, jets } });
    }
  }

  private broadcastRoom(): void {
    const room = this.state();
    for (const s of this.slots.values()) s.peer.send({ t: "room", room });
  }
}
