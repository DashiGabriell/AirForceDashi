import type { Aircraft } from "@afd/shared-types";
import {
  aircraftGun,
  gunById,
  gunDamagePerRound,
  gunHitRadiusMult,
  gunRoundsPerSecond,
  GUN_BASE_HIT_RADIUS,
  type GunId,
} from "../progress/guns";
import {
  DEFAULT_GUN_AMMO,
  gunAmmoById,
  isGunAmmoCompatible,
  type GunAmmoId,
} from "../progress/gunAmmo";

/**
 * Internal cannon (docs/canhao-aeronaves-todo-v1.md §4).
 *
 * The sim fires one *packet* per barrel per step holding every round of that
 * step (M61 at 30 Hz: 3 or 4 rounds). Packets fly ballistically and are hit
 * tested as swept segments against spheres, so nothing tunnels through a
 * target. Rendering spreads the rounds of a packet along its last step, so the
 * player still sees a continuous stream (§4.4). No randomness: dispersion is a
 * hit radius that grows with range, identical on client and server.
 */

/** Gravity on shells, m/s² (arcade, like the dumb-fire missile drop). */
export const GUN_DROP = 4;
/** Shots converge this far ahead of the nose (off-axis barrels, §Fase 4). */
export const GUN_CONVERGENCE = 600;
/** Single player rearm: idle seconds before it starts, fraction per second. */
export const GUN_REARM_DELAY = 6;
export const GUN_REARM_RATE = 0.1;

export type GunTargetKind = "air" | "drone" | "ground" | "practice";

export const GUN_TARGET_MULT: Record<GunTargetKind, number> = {
  air: 1,
  drone: 3,
  ground: 1,
  practice: 1,
};

/** Resolved cannon stats for one jet with its chosen ammunition. */
export interface GunCombatProfile {
  gunId: GunId;
  ammoId: GunAmmoId;
  /** Full magazine, rounds (all barrels). */
  rounds: number;
  barrels: 1 | 2;
  /** All barrels together. */
  roundsPerSecond: number;
  muzzleVelocity: number;
  /** Base damage per round (PvP health scale), before target multipliers. */
  damagePerRound: number;
  airMult: number;
  /** Gun groundMult × ammo groundMult. */
  groundMult: number;
  /** Radians of cone growth per metre of travel. */
  dispersion: number;
  hitRadiusMult: number;
  life: number;
  tracerEvery: number;
}

export function gunCombatFor(
  aircraft: Aircraft,
  ammoId?: string | null,
): GunCombatProfile | null {
  const mount = aircraftGun(aircraft);
  const gun = gunById(mount?.gunId);
  if (!mount || !gun) return null;
  const id = ammoId && isGunAmmoCompatible(gun, ammoId) ? (ammoId as GunAmmoId) : DEFAULT_GUN_AMMO;
  const ammo = gunAmmoById(id)!;
  return {
    gunId: gun.id,
    ammoId: id,
    rounds: mount.rounds,
    barrels: gun.barrels,
    roundsPerSecond: gunRoundsPerSecond(gun),
    muzzleVelocity: gun.muzzleVelocity * ammo.velocityMult,
    damagePerRound: gunDamagePerRound(gun),
    airMult: ammo.airMult,
    groundMult: gun.groundMult * ammo.groundMult,
    dispersion: gun.dispersionMrad / 1000,
    hitRadiusMult: gunHitRadiusMult(gun) * ammo.hitRadiusMult,
    life: gun.life,
    tracerEvery: ammo.tracerEvery,
  };
}

/** Damage multiplier of this profile against a target kind. */
export function gunTargetMult(p: GunCombatProfile, kind: GunTargetKind): number {
  const ammo = kind === "ground" ? p.groundMult : p.airMult;
  return GUN_TARGET_MULT[kind] * ammo;
}

export interface GunPacket {
  active: boolean;
  /** Increases per packet; lets the renderer keep tracer phase stable. */
  seq: number;
  barrel: number;
  rounds: number;
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds since it left the barrel. */
  age: number;
  /** Distance travelled from the muzzle, for the dispersion radius. */
  travel: number;
  /** Index of the first round in the magazine (tracer cadence). */
  firstRound: number;
}

export interface GunImpact {
  x: number;
  y: number;
  z: number;
  rounds: number;
  surface: "ground" | "water" | "building" | "target";
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface GunBox {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
}

export class GunSystem {
  readonly profile: GunCombatProfile | null;
  ammo: number;
  readonly packets: GunPacket[];
  /** Rounds that left the barrels on the last fire() call. */
  lastRounds = 0;
  private acc = 0;
  private wasHeld = false;
  private idle = 0;
  private seq = 0;
  private fired = 0;
  private rearmAcc = 0;

  constructor(profile: GunCombatProfile | null) {
    this.profile = profile;
    this.ammo = profile?.rounds ?? 0;
    const perBarrel = profile ? Math.ceil(profile.life * 30) + 4 : 0;
    const n = perBarrel * (profile?.barrels ?? 1);
    this.packets = Array.from({ length: n }, () => ({
      active: false,
      seq: 0,
      barrel: 0,
      rounds: 0,
      x: 0, y: 0, z: 0,
      px: 0, py: 0, pz: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0,
      travel: 0,
      firstRound: 0,
    }));
  }

  get hasGun(): boolean {
    return this.profile !== null;
  }

  get magazine(): number {
    return this.profile?.rounds ?? 0;
  }

  /** Full magazine again (respawn, restart). */
  refill(): void {
    this.ammo = this.magazine;
    this.acc = 0;
    this.idle = 0;
    this.rearmAcc = 0;
  }

  clear(): void {
    for (const p of this.packets) p.active = false;
    this.acc = 0;
    this.wasHeld = false;
    this.lastRounds = 0;
  }

  /**
   * One sim step of trigger. `muzzles` are world points (one per barrel);
   * shots aim from each muzzle at `aimPoint` (the convergence point ahead of
   * the nose) and inherit the jet's velocity. Returns rounds fired.
   */
  fire(
    dt: number,
    held: boolean,
    muzzles: readonly Vec3Like[],
    aimPoint: Vec3Like,
    jetVelocity: Vec3Like,
  ): number {
    this.lastRounds = 0;
    const p = this.profile;
    if (!p || !held || this.ammo <= 0 || muzzles.length === 0) {
      if (!held) {
        this.wasHeld = false;
        this.acc = 0;
      }
      if (!held || this.ammo <= 0) this.idle += dt;
      return 0;
    }
    // First press: the first round leaves on this very step.
    if (!this.wasHeld) this.acc = Math.max(this.acc, 1);
    this.wasHeld = true;
    this.idle = 0;
    this.rearmAcc = 0;

    this.acc += p.roundsPerSecond * dt;
    const total = Math.min(Math.floor(this.acc), this.ammo);
    this.acc -= Math.floor(this.acc);
    if (total <= 0) return 0;
    this.ammo -= total;
    this.lastRounds = total;

    const barrels = Math.min(p.barrels, muzzles.length);
    for (let b = 0; b < barrels; b++) {
      // Spread rounds over barrels; the first barrels take the remainder.
      const rounds = Math.floor(total / barrels) + (b < total % barrels ? 1 : 0);
      if (rounds <= 0) continue;
      const m = muzzles[b]!;
      let dx = aimPoint.x - m.x;
      let dy = aimPoint.y - m.y;
      let dz = aimPoint.z - m.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      dx /= len;
      dy /= len;
      dz /= len;
      const slot = this.packets.find((k) => !k.active);
      if (!slot) continue;
      slot.active = true;
      slot.seq = this.seq++;
      slot.barrel = b;
      slot.rounds = rounds;
      slot.x = slot.px = m.x;
      slot.y = slot.py = m.y;
      slot.z = slot.pz = m.z;
      slot.vx = jetVelocity.x + dx * p.muzzleVelocity;
      slot.vy = jetVelocity.y + dy * p.muzzleVelocity;
      slot.vz = jetVelocity.z + dz * p.muzzleVelocity;
      slot.age = 0;
      slot.travel = 0;
      slot.firstRound = this.fired;
      this.fired += rounds;
    }
    return this.lastRounds;
  }

  /** Single player rearm (docs §6.1): idle 6 s, then 10% of the magazine/s. */
  rearm(dt: number): void {
    const p = this.profile;
    if (!p || this.ammo >= p.rounds || this.idle < GUN_REARM_DELAY) return;
    this.rearmAcc += p.rounds * GUN_REARM_RATE * dt;
    const add = Math.floor(this.rearmAcc);
    if (add <= 0) return;
    this.rearmAcc -= add;
    this.ammo = Math.min(p.rounds, this.ammo + add);
  }

  /** 0..1 progress toward the rearm kicking in (HUD). 1 = rearming. */
  rearmReadiness(): number {
    if (!this.profile || this.ammo >= this.profile.rounds) return 0;
    return Math.min(1, this.idle / GUN_REARM_DELAY);
  }

  /**
   * Moves packets; retires them on the floor, water, buildings or end of life.
   * Returns surface impacts for VFX.
   */
  tick(
    dt: number,
    floorAt: (x: number, z: number) => number,
    waterLevel: number | null = null,
    buildings: readonly GunBox[] | null = null,
  ): GunImpact[] {
    const p = this.profile;
    const impacts: GunImpact[] = [];
    if (!p) return impacts;
    for (const k of this.packets) {
      if (!k.active) continue;
      k.px = k.x;
      k.py = k.y;
      k.pz = k.z;
      k.vy -= GUN_DROP * dt;
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      k.z += k.vz * dt;
      k.age += dt;
      k.travel += Math.hypot(k.x - k.px, k.y - k.py, k.z - k.pz);
      const floor = floorAt(k.x, k.z);
      if (waterLevel !== null && k.y <= waterLevel && floor <= waterLevel) {
        k.active = false;
        impacts.push({ x: k.x, y: waterLevel, z: k.z, rounds: k.rounds, surface: "water" });
        continue;
      }
      if (k.y <= floor) {
        k.active = false;
        impacts.push({ x: k.x, y: floor + 0.3, z: k.z, rounds: k.rounds, surface: "ground" });
        continue;
      }
      if (buildings?.length) {
        const hit = segmentBoxHit(k.px, k.py, k.pz, k.x, k.y, k.z, buildings);
        if (hit) {
          k.active = false;
          impacts.push({ ...hit, rounds: k.rounds, surface: "building" });
          continue;
        }
      }
      if (k.age >= p.life) k.active = false;
    }
    return impacts;
  }

  /** Hit radius of a packet right now (dispersion cone + aim help). */
  packetRadius(k: GunPacket): number {
    const p = this.profile;
    if (!p) return 0;
    return (GUN_BASE_HIT_RADIUS + k.travel * p.dispersion) * p.hitRadiusMult;
  }

  /**
   * Swept test of every live packet against a sphere (target centre + body
   * radius). Packets that hit are spent. Returns damage dealt (already with
   * the target and ammo multipliers) and the rounds that hit.
   */
  hitSphere(
    cx: number,
    cy: number,
    cz: number,
    bodyRadius: number,
    kind: GunTargetKind,
    onHit?: (k: GunPacket) => void,
  ): { damage: number; rounds: number } {
    const p = this.profile;
    if (!p) return { damage: 0, rounds: 0 };
    let rounds = 0;
    for (const k of this.packets) {
      if (!k.active) continue;
      const r = bodyRadius + this.packetRadius(k);
      if (segmentPointDist(k.px, k.py, k.pz, k.x, k.y, k.z, cx, cy, cz) > r) continue;
      rounds += k.rounds;
      onHit?.(k);
      k.active = false;
    }
    return { damage: rounds * p.damagePerRound * gunTargetMult(p, kind), rounds };
  }

  activeCount(): number {
    let n = 0;
    for (const k of this.packets) if (k.active) n++;
    return n;
  }
}

/**
 * Lead point for the HUD gun reticle: where to aim so shells fired now meet a
 * target moving at constant velocity. Iterates time of flight (3 passes).
 */
export function gunLeadPoint(
  shooter: Vec3Like,
  shooterVel: Vec3Like,
  target: Vec3Like,
  targetVel: Vec3Like,
  muzzleVelocity: number,
): { x: number; y: number; z: number; tof: number } {
  let tof = 0;
  let ax = target.x;
  let ay = target.y;
  let az = target.z;
  for (let i = 0; i < 3; i++) {
    ax = target.x + (targetVel.x - shooterVel.x) * tof;
    ay = target.y + (targetVel.y - shooterVel.y) * tof + 0.5 * GUN_DROP * tof * tof;
    az = target.z + (targetVel.z - shooterVel.z) * tof;
    const d = Math.hypot(ax - shooter.x, ay - shooter.y, az - shooter.z);
    tof = d / Math.max(1, muzzleVelocity);
  }
  return { x: ax, y: ay, z: az, tof };
}

export function segmentPointDist(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  px: number, py: number, pz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-9 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + abx * t - px, ay + aby * t - py, az + abz * t - pz);
}

function segmentBoxHit(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  boxes: readonly GunBox[],
): { x: number; y: number; z: number } | null {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let best = 1.0001;
  for (const b of boxes) {
    let tMin = 0;
    let tMax = 1;
    let miss = false;
    const axes: [number, number, number, number][] = [
      [dx, ax, b.cx - b.hx, b.cx + b.hx],
      [dy, ay, b.cy - b.hy, b.cy + b.hy],
      [dz, az, b.cz - b.hz, b.cz + b.hz],
    ];
    for (const [d, o, mn, mx] of axes) {
      if (Math.abs(d) < 1e-9) {
        if (o < mn || o > mx) {
          miss = true;
          break;
        }
        continue;
      }
      let t1 = (mn - o) / d;
      let t2 = (mx - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) {
        miss = true;
        break;
      }
    }
    if (!miss && tMin < best) best = tMin;
  }
  if (best > 1) return null;
  return { x: ax + dx * best, y: ay + dy * best, z: az + dz * best };
}
