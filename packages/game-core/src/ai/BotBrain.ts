/**
 * Enemy pilot AI (docs/bots-ia-v1.md). Pure: it reads what a pilot could see
 * (own jet, enemies, own lock, missiles coming at it) and returns the same
 * stick and buttons a player sends. The match server feeds that into the
 * normal flight and combat path, so a bot obeys every rule a human does.
 *
 * One behaviour at a time, by priority: stay inside the flight envelope,
 * defend against a missile, attack a target, patrol toward the fight.
 * Same seed and same views → same commands (tests replay matches).
 */
import { CRUISE_ALT } from "../constants";
import { Rng } from "../math/rng";
import { ARENA_HALF } from "../world/maps";

export type BotSkill = "easy" | "normal" | "hard";
export const BOT_SKILLS: readonly BotSkill[] = ["easy", "normal", "hard"];

export interface BotSkillProfile {
  /** Seconds before it notices a change (new target, a missile coming). */
  reactionSec: number;
  /** Aim wander, degrees (slow noise, not jitter). */
  aimErrorDeg: number;
  /** Strongest stick it uses (0..1): how hard it turns. */
  maxSteer: number;
  /** Chance it answers a missile with flares at all. */
  flareChance: number;
  /** Launches only inside this fraction of the missile's reach (>1 = wasteful shots). */
  fireRangeFrac: number;
  /** Seconds between two of its own missile shots. */
  fireIntervalSec: number;
  /** Gun: fires when the aim error is under this, degrees. */
  gunConeDeg: number;
}

export const BOT_SKILL_PROFILES: Record<BotSkill, BotSkillProfile> = {
  easy: {
    reactionSec: 0.6,
    aimErrorDeg: 4,
    maxSteer: 0.6,
    flareChance: 0.35,
    fireRangeFrac: 1.15,
    fireIntervalSec: 4,
    gunConeDeg: 1.6,
  },
  normal: {
    reactionSec: 0.35,
    aimErrorDeg: 2.2,
    maxSteer: 0.85,
    flareChance: 0.7,
    fireRangeFrac: 0.8,
    fireIntervalSec: 2.5,
    gunConeDeg: 2.4,
  },
  hard: {
    reactionSec: 0.15,
    aimErrorDeg: 1.1,
    maxSteer: 1,
    flareChance: 0.92,
    fireRangeFrac: 0.65,
    fireIntervalSec: 1.6,
    gunConeDeg: 3,
  },
};

export interface BotVec {
  x: number;
  y: number;
  z: number;
}

export interface BotContact {
  id: string;
  pos: BotVec;
  vel: BotVec;
}

export interface BotView {
  pos: BotVec;
  vel: BotVec;
  /** Unit nose direction. */
  nose: BotVec;
  speed: number;
  /** Cruise speed of this jet (afterburner below it when it needs energy). */
  baseSpeed: number;
  /** Enemies that can be locked and hit right now (alive, not spawn-protected). */
  enemies: BotContact[];
  /** Own radar lock. */
  lock: { phase: "none" | "acquiring" | "locked"; targetId: string | null };
  lockRange: number;
  missilesReady: number;
  /** Distance a missile flies before it runs out, m. */
  missileReach: number;
  flaresReady: number;
  /** Positions of missiles guided at this jet. */
  threats: BotVec[];
  hasGun: boolean;
  gunAmmo: number;
  /** Shells reach this far, m. */
  gunRange: number;
  /** Shell speed, m/s (lead). */
  gunSpeed: number;
}

export interface BotCommand {
  /** −1..1, positive turns right. */
  bank: number;
  /** −1..1, positive pushes the nose down. */
  pitch: number;
  afterburner: boolean;
  /** Missile pulse (one shot). */
  fire: boolean;
  /** Flare pulse. */
  flare: boolean;
  /** Cannon trigger held. */
  gun: boolean;
}

export type BotMode = "safety" | "defend" | "attack" | "patrol";

/** Below / above these altitudes it climbs / dives first, m. */
export const BOT_MIN_ALT = 500;
export const BOT_MAX_ALT = 7000;
/** Turns back toward the centre this far from the arena wall, m. */
const WALL_TURN = 2600;
/** Missiles closer than this are a threat, m. */
const THREAT_RANGE = 3000;
/** Flares only fool a seeker in this band (server rule: 80..900 m). */
const FLARE_MIN = 120;
const FLARE_MAX = 850;
/** A new target must score this much better to switch. */
const SWITCH_GAIN = 0.7;
/** Steepest climb / dive it asks for, rad. */
const MAX_ELEV = 0.95;

const len = (v: BotVec) => Math.hypot(v.x, v.y, v.z);
const sub = (a: BotVec, b: BotVec): BotVec => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const norm = (v: BotVec): BotVec => {
  const l = len(v);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l, z: v.z / l } : { x: 0, y: 0, z: -1 };
};
const dot = (a: BotVec, b: BotVec) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Angle between two directions, rad. */
export function angleBetween(a: BotVec, b: BotVec): number {
  return Math.acos(clamp(dot(norm(a), norm(b)), -1, 1));
}

export class BotBrain {
  readonly profile: BotSkillProfile;
  private readonly rng: Rng;
  private t = 0;
  private nextDecide = 0;
  private targetId: string | null = null;
  /** Target as perceived at the last decision (reaction delay comes from here). */
  private seen: BotContact | null = null;
  private seenAt = 0;
  /** Threat noticed at this time (null = no threat noticed yet). */
  private threatSince: number | null = null;
  private willFlare = false;
  private lastFlare = -99;
  private lastFire = -99;
  /** Slow aim wander, rad (two axes). */
  private wanderX = 0;
  private wanderY = 0;
  /** Personal flavour so a flight of bots is not a swarm of clones. */
  private readonly prefAlt: number;
  private readonly aggression: number;
  mode: BotMode = "patrol";

  constructor(
    readonly skill: BotSkill,
    seed: number,
  ) {
    this.profile = BOT_SKILL_PROFILES[skill];
    this.rng = new Rng(seed);
    this.prefAlt = CRUISE_ALT + (this.rng.next() - 0.5) * 1200;
    this.aggression = 0.85 + this.rng.next() * 0.3;
    this.nextDecide = this.rng.next() * this.profile.reactionSec;
  }

  /** Current target id (tests / diagnostics). */
  get target(): string | null {
    return this.targetId;
  }

  /** Forget everything (respawn). */
  reset(): void {
    this.targetId = null;
    this.seen = null;
    this.threatSince = null;
    this.willFlare = false;
    this.mode = "patrol";
  }

  think(v: BotView, dt: number): BotCommand {
    this.t += dt;
    const p = this.profile;
    // Aim wander: an Ornstein-Uhlenbeck walk, about one swing per two seconds.
    const sigma = (p.aimErrorDeg * Math.PI) / 180;
    const pull = Math.exp(-dt / 1.2);
    const kick = sigma * Math.sqrt(1 - pull * pull);
    this.wanderX = this.wanderX * pull + (this.rng.next() * 2 - 1) * kick * 1.7;
    this.wanderY = this.wanderY * pull + (this.rng.next() * 2 - 1) * kick * 1.7;

    if (this.t >= this.nextDecide) {
      this.nextDecide = this.t + p.reactionSec;
      this.decide(v);
    }

    const cmd: BotCommand = { bank: 0, pitch: 0, afterburner: false, fire: false, flare: false, gun: false };
    const threat = this.closestThreat(v);
    if (!threat) {
      this.threatSince = null;
    } else if (this.threatSince === null) {
      // Noticed after the reaction time; decide once whether flares get used.
      this.threatSince = this.t + p.reactionSec;
      this.willFlare = this.rng.next() < p.flareChance;
    }

    const safety = this.safetyHeading(v);
    let desired: BotVec;
    if (safety) {
      this.mode = "safety";
      desired = safety;
      cmd.afterburner = v.speed < v.baseSpeed * 0.95;
    } else if (threat && this.threatSince !== null && this.t >= this.threatSince) {
      this.mode = "defend";
      desired = this.beamHeading(v, threat.pos);
      cmd.afterburner = true;
      if (
        this.willFlare &&
        v.flaresReady > 0 &&
        threat.dist >= FLARE_MIN &&
        threat.dist <= FLARE_MAX &&
        this.t - this.lastFlare > 0.6
      ) {
        cmd.flare = true;
        this.lastFlare = this.t;
      }
    } else if (this.targetId && this.seen) {
      this.mode = "attack";
      desired = this.attack(v, cmd);
    } else {
      this.mode = "patrol";
      desired = this.patrolHeading(v);
      cmd.afterburner = v.speed < v.baseSpeed * 0.95;
    }

    this.steer(v, desired, cmd);
    return cmd;
  }

  // ── Decisions (every reactionSec) ───────────────────────────────────────

  private decide(v: BotView): void {
    let best: BotContact | null = null;
    let bestScore = Infinity;
    let current: BotContact | null = null;
    let currentScore = Infinity;
    for (const e of v.enemies) {
      const to = sub(e.pos, v.pos);
      const d = len(to);
      // Distance, plus a penalty for having to turn: the one ahead comes first.
      const score = d + angleBetween(v.nose, to) * 1800;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
      if (e.id === this.targetId) {
        current = e;
        currentScore = score;
      }
    }
    // Locked on: keep the target unless it is gone.
    const lockedOn = v.lock.phase !== "none" && v.lock.targetId === this.targetId && current;
    let pick = current;
    if (!lockedOn && best && (!current || bestScore < currentScore * SWITCH_GAIN)) pick = best;
    this.targetId = pick?.id ?? null;
    this.seen = pick ? { id: pick.id, pos: { ...pick.pos }, vel: { ...pick.vel } } : null;
    this.seenAt = this.t;
  }

  // ── Behaviours ──────────────────────────────────────────────────────────

  /** Out of the safe envelope: a heading back into it, else null. */
  private safetyHeading(v: BotView): BotVec | null {
    const low = v.pos.y < BOT_MIN_ALT;
    const high = v.pos.y > BOT_MAX_ALT;
    const nearWall = Math.max(Math.abs(v.pos.x), Math.abs(v.pos.z)) > ARENA_HALF - WALL_TURN;
    if (!low && !high && !nearWall) return null;
    let flat = { x: v.nose.x, z: v.nose.z };
    if (nearWall) flat = { x: -v.pos.x, z: -v.pos.z };
    const fl = Math.hypot(flat.x, flat.z) || 1;
    const elev = low ? 0.45 : high ? -0.35 : 0;
    const c = Math.cos(elev);
    return { x: (flat.x / fl) * c, y: Math.sin(elev), z: (flat.z / fl) * c };
  }

  /** Missile coming: turn to put it on the wing (beam), diving a little. */
  private beamHeading(v: BotView, missile: BotVec): BotVec {
    const to = sub(missile, v.pos);
    const flat = { x: to.x, z: to.z };
    const fl = Math.hypot(flat.x, flat.z) || 1;
    // The two perpendiculars; take the one closer to where the nose already points.
    const a = { x: -flat.z / fl, z: flat.x / fl };
    const sideSign = a.x * v.nose.x + a.z * v.nose.z >= 0 ? 1 : -1;
    const elev = v.pos.y > BOT_MIN_ALT + 600 ? -0.25 : 0.1;
    const c = Math.cos(elev);
    return { x: a.x * sideSign * c, y: Math.sin(elev), z: a.z * sideSign * c };
  }

  private patrolHeading(v: BotView): BotVec {
    // Toward the middle of the arena, at its preferred altitude.
    const to = { x: -v.pos.x, y: this.prefAlt - v.pos.y, z: -v.pos.z };
    const flat = Math.hypot(to.x, to.z);
    if (flat < 1500) {
      // Already there: wide orbit.
      const ang = this.t * 0.08;
      return norm({ x: Math.cos(ang), y: clamp(to.y / 3000, -0.3, 0.3), z: Math.sin(ang) });
    }
    return norm({ x: to.x, y: clamp(to.y, -flat * 0.3, flat * 0.3), z: to.z });
  }

  /** Pursue the perceived target with lead; lock, launch and gun when it fits. */
  private attack(v: BotView, cmd: BotCommand): BotVec {
    const p = this.profile;
    const seen = this.seen!;
    // Where it thinks the target is: last sighting moved on by its velocity.
    const age = this.t - this.seenAt;
    const est = {
      x: seen.pos.x + seen.vel.x * age,
      y: seen.pos.y + seen.vel.y * age,
      z: seen.pos.z + seen.vel.z * age,
    };
    const to = sub(est, v.pos);
    const dist = len(to);
    const gunPhase = v.hasGun && v.gunAmmo > 0 && dist < v.gunRange * 1.4;
    // Lead: shell flight time with the gun, half a second of pursuit lead otherwise.
    const tLead = gunPhase ? dist / Math.max(1, v.gunSpeed + v.speed) : clamp(dist / 2500, 0, 1.2) * 0.6;
    const aim = {
      x: est.x + seen.vel.x * tLead,
      y: est.y + seen.vel.y * tLead,
      z: est.z + seen.vel.z * tLead,
    };
    let dir = norm(sub(aim, v.pos));
    dir = this.wander(dir);

    cmd.afterburner = dist > 2200 * this.aggression || v.speed < v.baseSpeed * 0.9;
    const real = v.enemies.find((e) => e.id === seen.id);
    const realDist = real ? len(sub(real.pos, v.pos)) : Infinity;
    // Missile: lock done on our target, inside our launch range, rails ready.
    if (
      v.lock.phase === "locked" &&
      v.lock.targetId === seen.id &&
      v.missilesReady > 0 &&
      realDist <= Math.min(v.lockRange * 1.05, v.missileReach) * p.fireRangeFrac &&
      this.t - this.lastFire >= p.fireIntervalSec
    ) {
      cmd.fire = true;
      this.lastFire = this.t;
    }
    // Gun: close and the nose on the lead point.
    if (real && v.hasGun && v.gunAmmo > 0 && realDist < v.gunRange) {
      const lead = {
        x: real.pos.x + real.vel.x * (realDist / Math.max(1, v.gunSpeed + v.speed)),
        y: real.pos.y + real.vel.y * (realDist / Math.max(1, v.gunSpeed + v.speed)),
        z: real.pos.z + real.vel.z * (realDist / Math.max(1, v.gunSpeed + v.speed)),
      };
      const err = angleBetween(v.nose, sub(lead, v.pos));
      cmd.gun = err < (p.gunConeDeg * Math.PI) / 180;
    }
    // Too close behind a slower target: ease off to stay behind it.
    if (dist < 350 && dot(v.nose, norm(to)) > 0.8) cmd.afterburner = false;
    // Keep away from the floor even while chasing.
    if (v.pos.y < BOT_MIN_ALT + 300 && dir.y < 0) dir = norm({ x: dir.x, y: 0.05, z: dir.z });
    return dir;
  }

  // ── Stick ───────────────────────────────────────────────────────────────

  private wander(d: BotVec): BotVec {
    // Rotate by the wander angles: yaw about world up, then a small pitch.
    const cy = Math.cos(this.wanderX);
    const sy = Math.sin(this.wanderX);
    const x = d.x * cy - d.z * sy;
    const z = d.x * sy + d.z * cy;
    return norm({ x, y: d.y + this.wanderY, z });
  }

  /** Turn the nose toward `want`: heading error → bank, climb error → pitch. */
  private steer(v: BotView, want: BotVec, cmd: BotCommand): void {
    const p = this.profile;
    const n = norm(v.nose);
    const d = norm(want);
    // Heading error, positive = target to the right (bank +1 turns right).
    const fx = n.x;
    const fz = n.z;
    const right = { x: -fz, z: fx };
    const yawErr = Math.atan2(d.x * right.x + d.z * right.z, d.x * fx + d.z * fz);
    const elevNose = Math.asin(clamp(n.y, -1, 1));
    let elevWant = clamp(Math.asin(clamp(d.y, -1, 1)), -MAX_ELEV, MAX_ELEV);
    // A target well behind: turn level first, climb later (no looping into the sea).
    if (Math.abs(yawErr) > 1.6) elevWant *= 0.3;
    const max = p.maxSteer * (this.mode === "defend" || this.mode === "safety" ? 1 : this.aggression);
    const lim = clamp(max, 0.2, 1);
    cmd.bank = clamp(yawErr * 2.4, -lim, lim);
    cmd.pitch = clamp(-(elevWant - elevNose) * 3, -lim, lim);
  }

  private closestThreat(v: BotView): { pos: BotVec; dist: number } | null {
    let best: { pos: BotVec; dist: number } | null = null;
    for (const m of v.threats) {
      const d = len(sub(m, v.pos));
      if (d > THREAT_RANGE) continue;
      if (!best || d < best.dist) best = { pos: m, dist: d };
    }
    return best;
  }
}

/** Short pilot names for bots (always shown with the BOT tag). */
export const BOT_NAMES: readonly string[] = [
  "VIPER",
  "GHOST",
  "RAPTOR",
  "FALCON",
  "HAWK",
  "COBRA",
  "TALON",
  "SABRE",
  "RAVEN",
  "HUNTER",
  "BLADE",
  "STORM",
];
