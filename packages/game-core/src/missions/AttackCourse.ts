import { WATER_LEVEL } from "../constants";
import { buildingHitQuery } from "../world/buildingHit";
import { sampleHeight, solidFloor } from "../world/heightfield";
import type { MapDefinition } from "../world/mapDefinition";
import { PACIFIC_MAP } from "../world/pacificMap";
import {
  damageDestructible,
  promoteToDestructible,
  type DestructibleTarget,
} from "./DestructibleTarget";
import { attackDef, type AttackDef } from "./attackLevels";
import {
  STRIKE_FIRES,
  STRIKE_SIZE,
  routeAt,
  strikePlan,
  type StrikeSpec,
} from "./strikePlan";
import { proceduralStrikePlan, type StrikeSurface } from "./strikeField";

/** Onde o Ataque acontece: mapa com alvos desenhados ou chão de qualquer mundo. */
export interface AttackWorld {
  /** Heightfield do mapa (Pacific: alvos desenhados à mão). */
  map?: MapDefinition;
  /** Chão do mundo para gerar e assentar alvos em qualquer outro mapa. */
  surface?: StrikeSurface;
}

/** Superfície tirada de um heightfield (testes e mapas sem mundo próprio). */
export function heightfieldSurface(map: MapDefinition): StrikeSurface {
  return {
    floor: (x, z) => solidFloor(x, z, map),
    water: (x, z) => sampleHeight(x, z, map) < WATER_LEVEL - 0.5,
    blocked: () => false,
    inBounds: () => true,
  };
}

/** Flak shell speed, m/s (sets the fuse: distance / speed). */
const FLAK_SPEED = 850;
/** Guns open up inside this range of the jet, metres. */
export const FLAK_RANGE = 2300;
/** A burst this close to the jet costs one point of armour. */
export const FLAK_KILL_RADIUS = 22;
/** Bursts stay in `state.flak` this long, seconds (for the renderer). */
const FLAK_SHOW = 2.2;

export interface FlakBurst {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Seconds since it burst. */
  age: number;
  /** True when it cost armour. */
  hit: boolean;
}

/** Jet pose the guns aim at. */
export interface AttackJet {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface Mover {
  spec: StrikeSpec;
  loop: boolean;
  s: number;
}

interface Shell {
  fuse: number;
  x: number;
  y: number;
  z: number;
}

/** Small deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface AttackState {
  active: boolean;
  level: number;
  status: "IDLE" | "RUN" | "WIN" | "FAIL";
  destroyed: number;
  total: number;
  timeLeft: number;
  timeLimit: number;
  failReason: string | null;
  targets: DestructibleTarget[];
  /** Hits the jet can still take from flak; 0 = shot down. */
  armor: number;
  armorMax: number;
  /** Recent flak bursts (newest last). */
  flak: FlakBurst[];
}

export class AttackCourse {
  state: AttackState = {
    active: false,
    level: 1,
    status: "IDLE",
    destroyed: 0,
    total: 0,
    timeLeft: 0,
    timeLimit: 0,
    failReason: null,
    targets: [],
    armor: 0,
    armorMax: 0,
    flak: [],
  };

  private def: AttackDef | null = null;
  private finished = false;
  private map: MapDefinition = PACIFIC_MAP;
  private surface: StrikeSurface | null = null;
  private readonly movers = new Map<string, Mover>();
  private readonly cooldown = new Map<string, number>();
  private shells: Shell[] = [];
  private flakId = 0;
  private rand: () => number = rng(1);

  start(
    level: number,
    origin: { x: number; y: number; z: number },
    heading: number,
    world: AttackWorld = {},
  ): void {
    this.def = attackDef(level);
    this.finished = false;
    const map = world.map ?? PACIFIC_MAP;
    this.map = map;
    // O Pacific tem alvos desenhados; os outros mapas geram os seus no chão.
    const pacific = world.map ? world.map.id === PACIFIC_MAP.id : !world.surface;
    this.surface = pacific ? null : (world.surface ?? heightfieldSurface(map));
    this.movers.clear();
    this.cooldown.clear();
    this.shells = [];
    this.flakId = 0;
    this.rand = rng(0x5eed + this.def.level * 9973);
    const hp = this.def.hitsToDestroy;
    const specs = this.surface
      ? proceduralStrikePlan(this.def.level, { x: origin.x, z: origin.z, heading }, this.surface)
      : strikePlan(this.def.level);
    const targets = specs.map((spec) => this.spawnStrike(spec, hp));
    for (const t of targets) promoteToDestructible(t);
    const armorMax = this.def.level <= 3 ? 5 : 4;

    this.state = {
      active: true,
      level: this.def.level,
      status: "RUN",
      destroyed: 0,
      total: targets.length,
      timeLeft: this.def.timeLimitSec,
      timeLimit: this.def.timeLimitSec,
      failReason: null,
      targets,
      armor: armorMax,
      armorMax,
      flak: [],
    };
  }

  /**
   * Advances the clock, the moving targets and, when `jet` is given, the enemy
   * flak. Bursts age even after the mission ends so the last puffs fade out.
   */
  tick(dt: number, jet?: AttackJet): void {
    this.ageFlak(dt);
    if (!this.state.active || this.finished) return;
    this.moveTargets(dt);
    if (jet) this.stepFlak(dt, jet);
    if (this.finished) return;
    this.state.timeLeft -= dt;
    if (this.state.timeLeft <= 0) {
      this.fail("TIME");
    }
  }

  private spawnStrike(spec: StrikeSpec, hp: number): DestructibleTarget {
    const size = STRIKE_SIZE[spec.kind];
    const half = Math.max(size.w, size.d) * 0.5 * (spec.kind === "ship" ? 0.62 : 0.85);
    const t: DestructibleTarget = {
      id: `dt_${spec.id}`,
      buildingId: spec.id,
      aabb: { id: spec.id, cx: spec.x, cy: 0, cz: spec.z, hx: half, hy: size.h * 0.5, hz: half },
      w: size.w,
      h: size.h,
      d: size.d,
      yaw: spec.yaw,
      baseY: 0,
      hp,
      maxHp: hp,
      damageState: 0,
      promoted: false,
      destroyed: false,
      kind: spec.kind,
    };
    if (spec.path && spec.path.length >= 2) {
      this.movers.set(t.id, { spec, loop: spec.kind === "ship", s: spec.offset ?? 0 });
      this.place(t, this.movers.get(t.id)!);
    } else {
      this.settle(t, spec.x, spec.z);
    }
    return t;
  }

  /** Puts the target on the ground (or the sea) at (x, z). */
  private settle(t: DestructibleTarget, x: number, z: number): void {
    if (this.surface) {
      const y = this.surface.floor(x, z);
      t.baseY = t.kind === "ship" ? y - 2 : y;
    } else {
      t.baseY = t.kind === "ship" ? WATER_LEVEL - 2 : sampleHeight(x, z, this.map);
    }
    t.aabb.cx = x;
    t.aabb.cz = z;
    if (!t.destroyed) t.aabb.cy = t.baseY + t.aabb.hy;
    else t.aabb.cy = t.baseY;
  }

  private place(t: DestructibleTarget, m: Mover): void {
    const p = routeAt(m.spec.path!, m.loop, m.s);
    t.yaw = p.yaw;
    this.settle(t, p.x, p.z);
  }

  private moveTargets(dt: number): void {
    for (const t of this.state.targets) {
      if (t.destroyed) continue;
      const m = this.movers.get(t.id);
      if (!m) continue;
      m.s += (m.spec.speed ?? 0) * dt;
      this.place(t, m);
    }
  }

  private ageFlak(dt: number): void {
    const flak = this.state.flak;
    for (const b of flak) b.age += dt;
    if (flak.length && flak[0]!.age > FLAK_SHOW) {
      this.state.flak = flak.filter((b) => b.age <= FLAK_SHOW);
    }
  }

  private stepFlak(dt: number, jet: AttackJet): void {
    const lv = this.def?.level ?? 1;
    const t01 = (lv - 1) / 9;
    const interval = 3 - 1.4 * t01;
    const spread = 110 - 55 * t01;

    // Fuses run down; a burst near the jet costs armour.
    const live: Shell[] = [];
    for (const sh of this.shells) {
      sh.fuse -= dt;
      if (sh.fuse > 0) {
        live.push(sh);
        continue;
      }
      const hit =
        Math.hypot(sh.x - jet.x, sh.y - jet.y, sh.z - jet.z) <= FLAK_KILL_RADIUS;
      this.state.flak.push({ id: ++this.flakId, x: sh.x, y: sh.y, z: sh.z, age: 0, hit });
      if (hit && !this.finished) {
        this.state.armor = Math.max(0, this.state.armor - 1);
        if (this.state.armor <= 0) this.fail("SHOT_DOWN");
      }
    }
    this.shells = live;
    if (this.finished) return;

    // Live guns in range fire at where the jet will be, give or take the spread.
    for (const t of this.state.targets) {
      if (t.destroyed || !t.kind || !STRIKE_FIRES[t.kind]) continue;
      const gy = t.baseY + t.h;
      const dx = jet.x - t.aabb.cx;
      const dy = jet.y - gy;
      const dz = jet.z - t.aabb.cz;
      const dist = Math.hypot(dx, dy, dz);
      let cd = (this.cooldown.get(t.id) ?? this.rand() * interval) - dt;
      if (dist > FLAK_RANGE || dy < 25) {
        this.cooldown.set(t.id, Math.max(cd, 0.5));
        continue;
      }
      if (cd > 0) {
        this.cooldown.set(t.id, cd);
        continue;
      }
      // Ships fire a little slower than the dedicated AA sites.
      cd += interval * (t.kind === "ship" ? 1.35 : 1) * (0.8 + this.rand() * 0.4);
      this.cooldown.set(t.id, cd);
      const fuse = Math.min(3, Math.max(0.5, dist / FLAK_SPEED));
      // Uniform point in a sphere of radius `spread`.
      let ox = 0;
      let oy = 0;
      let oz = 0;
      do {
        ox = this.rand() * 2 - 1;
        oy = this.rand() * 2 - 1;
        oz = this.rand() * 2 - 1;
      } while (ox * ox + oy * oy + oz * oz > 1);
      this.shells.push({
        fuse,
        x: jet.x + jet.vx * fuse + ox * spread,
        y: jet.y + jet.vy * fuse + oy * spread,
        z: jet.z + jet.vz * fuse + oz * spread,
      });
    }
  }

  /** Segment hit against promoted (non-destroyed) targets. */
  tryHitSegment(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    damage = 1,
  ): { hit: boolean; target: DestructibleTarget | null; destroyed: boolean } {
    if (!this.state.active || this.finished) {
      return { hit: false, target: null, destroyed: false };
    }
    const boxes = this.state.targets
      .filter((t) => t.promoted && !t.destroyed)
      .map((t) => t.aabb);
    const hit = buildingHitQuery(
      { x: ax, y: ay, z: az },
      { x: bx, y: by, z: bz },
      boxes,
    );
    if (!hit) return { hit: false, target: null, destroyed: false };
    const t = this.state.targets.find((x) => x.buildingId === hit.id);
    if (!t || t.destroyed) return { hit: false, target: null, destroyed: false };
    const destroyed = damageDestructible(t, damage);
    if (destroyed) {
      this.state.destroyed += 1;
      this.checkWin();
    }
    return { hit: true, target: t, destroyed };
  }

  /**
   * Cannon impact: damages the target whose box holds the point (padded, since
   * shells stop on the face). Returns the target hit, if any.
   */
  damageAt(
    x: number,
    y: number,
    z: number,
    damage: number,
    pad = 1,
  ): { target: DestructibleTarget; destroyed: boolean } | null {
    if (!this.state.active || this.finished) return null;
    for (const t of this.state.targets) {
      if (!t.promoted || t.destroyed) continue;
      const b = t.aabb;
      if (
        Math.abs(x - b.cx) <= b.hx + pad &&
        Math.abs(y - b.cy) <= b.hy + pad &&
        Math.abs(z - b.cz) <= b.hz + pad
      ) {
        const destroyed = damageDestructible(t, damage);
        if (destroyed) {
          this.state.destroyed += 1;
          this.checkWin();
        }
        return { target: t, destroyed };
      }
    }
    return null;
  }

  tryBlast(x: number, y: number, z: number, radius = 22, damage = 1): number {
    if (!this.state.active || this.finished) return 0;
    let n = 0;
    for (const t of this.state.targets) {
      if (!t.promoted || t.destroyed) continue;
      const dist = Math.hypot(t.aabb.cx - x, t.aabb.cy - y, t.aabb.cz - z);
      if (dist <= radius + Math.max(t.aabb.hx, t.aabb.hz)) {
        const destroyed = damageDestructible(t, damage);
        n += 1;
        if (destroyed) this.state.destroyed += 1;
      }
    }
    if (n) this.checkWin();
    return n;
  }

  private checkWin(): void {
    if (this.finished) return;
    if (this.state.destroyed >= this.state.total && this.state.total > 0) {
      this.win();
    }
  }

  private win(): void {
    this.finished = true;
    this.state.active = false;
    this.state.status = "WIN";
  }

  private fail(reason: string): void {
    this.finished = true;
    this.state.active = false;
    this.state.status = "FAIL";
    this.state.failReason = reason;
  }
}
