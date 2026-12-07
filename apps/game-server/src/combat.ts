/**
 * PvP combat rules for the match server (Fase 3). Pure: no sockets, no room,
 * so every rule here is unit-tested on its own.
 *
 * The flight model never crashes a jet (auto pull-up above the floor, soft
 * arena walls), so in TvT the only way to die is a missile. That is the same
 * as single player and is on purpose.
 */
import type { MissileFireProfile } from "@afd/game-core";
import type { PlayerId } from "@afd/net-protocol";

/** Seconds between two shots, on top of the rails running dry. */
export const FIRE_COOLDOWN = 0.35;
/** PvP hits do 55% of the weapon's PvE damage: two hits kill. */
export const PVP_DAMAGE_SCALE = 0.55;
/** Jet body radius added to the missile's hit radius, metres. */
export const JET_RADIUS = 8;
/**
 * Gun damage in PvP. The gun table (game-core guns.ts) is already on the PvP
 * scale (M61 ≈ 1.2 health/s on target), so no extra cut.
 */
export const GUN_PVP_DAMAGE_SCALE = 1;
/** At most one `hit` message per shooter in this window, seconds. */
export const GUN_HIT_MSG_SEC = 0.1;
/** Seeker turn rate, rad/s (same as the single-player missile). */
export const MISSILE_TURN = 2.4;
/** Dumb-fire drop, m/s². */
export const DUMB_DROP = 4;
/** Long enough for the victim's killcam (~1 s explosion + 6 s replay). */
export const RESPAWN_SEC = 7;
/** Invulnerable and unlockable after a respawn; firing ends it early. */
export const SPAWN_PROTECT_SEC = 3;
/** Flares only fool a seeker in this distance band and when it is closing. */
export const FLARE_MIN_DIST = 80;
export const FLARE_MAX_DIST = 900;
export const FLARE_CLOSING = 0.35;

export interface Point {
  x: number;
  y: number;
  z: number;
}

export interface PvpMissile {
  id: number;
  owner: PlayerId;
  /** Owner's team: no friendly fire, and the kill counts for it even if the owner left. */
  team: 0 | 1;
  /** Player the seeker is on; "" = dumb fire or lost (decoyed). */
  target: PlayerId;
  weaponId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  damage: number;
  hitRadius: number;
  /** Fooled by flares: chases this point and then flies straight. */
  decoy: Point | null;
  /**
   * The player whose flares fooled it. The seeker now sees only the flare, so
   * its fuse ignores that jet even if the dive passes close by.
   */
  spoofed: PlayerId;
}

/** Rails + rearm + shot cooldown for one jet. */
export class Arsenal {
  ready: number;
  private rearmLeft = 0;
  private cooldownLeft = 0;

  constructor(readonly profile: MissileFireProfile) {
    this.ready = profile.maxReady;
  }

  /** Spends one missile if one is ready and the cooldown is over. */
  tryFire(): boolean {
    if (this.ready <= 0 || this.cooldownLeft > 0) return false;
    this.ready--;
    this.cooldownLeft = FIRE_COOLDOWN;
    if (this.rearmLeft <= 0) this.rearmLeft = this.profile.rearm;
    return true;
  }

  tick(dt: number): void {
    this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    if (this.ready >= this.profile.maxReady) {
      this.rearmLeft = 0;
      return;
    }
    this.rearmLeft -= dt;
    if (this.rearmLeft <= 0) {
      this.ready++;
      this.rearmLeft =
        this.ready < this.profile.maxReady ? this.profile.rearm : 0;
    }
  }

  refill(): void {
    this.ready = this.profile.maxReady;
    this.rearmLeft = 0;
    this.cooldownLeft = 0;
  }
}

/** A missile leaving the rails along the nose, with the jet's speed added. */
export function launchMissile(
  id: number,
  owner: PlayerId,
  team: 0 | 1,
  target: PlayerId,
  weaponId: string,
  profile: MissileFireProfile,
  pos: Point,
  nose: Point,
  jetSpeed: number,
): PvpMissile {
  const speed = profile.speed + Math.max(0, jetSpeed);
  return {
    id,
    owner,
    team,
    target,
    weaponId,
    // Start a little ahead of the nose so it does not hit its own jet.
    x: pos.x + nose.x * 14,
    y: pos.y + nose.y * 14,
    z: pos.z + nose.z * 14,
    vx: nose.x * speed,
    vy: nose.y * speed,
    vz: nose.z * speed,
    life: profile.life,
    damage: profile.damage * PVP_DAMAGE_SCALE,
    hitRadius: profile.hitRadius,
    decoy: null,
    spoofed: "",
  };
}

/** What the seeker sees of its target this tick. */
export interface SeekerView {
  pos: Point;
  /** Target's flare window is open and has a decoy cloud. */
  decoy: Point | null;
}

/**
 * Turns the seeker (target or decoy), then moves the missile one step.
 * `view` is null when the target is gone (dead, left, protected): the missile
 * then flies on straight.
 */
export function stepMissile(
  m: PvpMissile,
  dt: number,
  view: SeekerView | null,
): void {
  let aim: Point | null = null;
  if (m.decoy) {
    aim = m.decoy;
  } else if (m.target && view) {
    aim = view.pos;
    if (view.decoy) {
      const dx = view.pos.x - m.x;
      const dy = view.pos.y - m.y;
      const dz = view.pos.z - m.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > FLARE_MIN_DIST && dist < FLARE_MAX_DIST) {
        const speed = Math.hypot(m.vx, m.vy, m.vz) || 1;
        const closing = (m.vx * dx + m.vy * dy + m.vz * dz) / (speed * dist);
        if (closing > FLARE_CLOSING) {
          m.decoy = { ...view.decoy };
          m.spoofed = m.target;
          m.target = "";
          aim = m.decoy;
        }
      }
    }
  } else if (m.target) {
    m.target = "";
  }

  if (aim) {
    turnToward(m, aim, MISSILE_TURN * dt);
    // Past the decoy: it has no more pull.
    if (
      m.decoy &&
      Math.hypot(m.decoy.x - m.x, m.decoy.y - m.y, m.decoy.z - m.z) < 30
    ) {
      m.decoy = null;
    }
  } else {
    m.vy -= DUMB_DROP * dt;
  }
  m.x += m.vx * dt;
  m.y += m.vy * dt;
  m.z += m.vz * dt;
  m.life -= dt;
}

function turnToward(m: PvpMissile, aim: Point, maxStep: number): void {
  const dx = aim.x - m.x;
  const dy = aim.y - m.y;
  const dz = aim.z - m.z;
  const dlen = Math.hypot(dx, dy, dz);
  if (dlen < 1e-3) return;
  const speed = Math.hypot(m.vx, m.vy, m.vz) || 1;
  const cx = m.vx / speed;
  const cy = m.vy / speed;
  const cz = m.vz / speed;
  const wx = dx / dlen;
  const wy = dy / dlen;
  const wz = dz / dlen;
  const dot = Math.max(-1, Math.min(1, cx * wx + cy * wy + cz * wz));
  const ang = Math.acos(dot);
  const t = ang < 1e-4 ? 1 : Math.min(1, maxStep / ang);
  let nx = cx + (wx - cx) * t;
  let ny = cy + (wy - cy) * t;
  let nz = cz + (wz - cz) * t;
  const n = Math.hypot(nx, ny, nz) || 1;
  nx /= n;
  ny /= n;
  nz /= n;
  m.vx = nx * speed;
  m.vy = ny * speed;
  m.vz = nz * speed;
}

/**
 * Closest distance between point `p` and the segment a→b. Missiles move ~45 m
 * per tick, so testing only the end point would let them tunnel through jets.
 */
export function segmentPointDistance(a: Point, b: Point, p: Point): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (len2 > 1e-9) {
    t = ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2;
    t = Math.max(0, Math.min(1, t));
  }
  return Math.hypot(
    a.x + abx * t - p.x,
    a.y + aby * t - p.y,
    a.z + abz * t - p.z,
  );
}

/**
 * Did the missile's path this tick (from `from` to its current position)
 * pass within reach of a jet that moved from `jetFrom` to `jetTo`? Uses the
 * relative motion, so two fast things crossing still collide.
 */
export function missileHits(
  m: PvpMissile,
  from: Point,
  jetFrom: Point,
  jetTo: Point,
): boolean {
  // In the jet's frame: the jet sits still at jetTo, the missile moves by
  // (its own motion − the jet's motion).
  const relFrom = {
    x: from.x + (jetTo.x - jetFrom.x),
    y: from.y + (jetTo.y - jetFrom.y),
    z: from.z + (jetTo.z - jetFrom.z),
  };
  return segmentPointDistance(relFrom, m, jetTo) <= m.hitRadius + JET_RADIUS;
}

export type MatchEndReason = "kills" | "time" | "forfeit";

/** Who won, if anyone, from team scores. Null winner = draw. */
export function decideWinner(score: [number, number]): 0 | 1 | null {
  if (score[0] > score[1]) return 0;
  if (score[1] > score[0]) return 1;
  return null;
}
