import {
  antidroneDef,
  DroneKind,
  type AntiDroneDef,
  type DroneKindId,
  type WaveDef,
} from "./antidroneLevels";

export interface DroneState {
  id: number;
  kind: DroneKindId;
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  dive: number;
  /** Altitude de cruzeiro antes do mergulho final. */
  cruiseY: number;
}

export interface AntiDroneState {
  active: boolean;
  level: number;
  status: "IDLE" | "RUN" | "WIN" | "FAIL";
  kills: number;
  total: number;
  alive: number;
  /** Drones que chegaram à base. */
  leaks: number;
  /** Mísseis de drone que acertaram o jogador (gastam o mesmo limite). */
  hits: number;
  /** Limite de vazamentos + acertos antes de falhar. */
  maxLeaks: number;
  failReason: "LEAK" | "HIT" | null;
  /** Onda atual (1…waves). */
  wave: number;
  waves: number;
  /** Ponto defendido, no chão. */
  base: { x: number; y: number; z: number };
  /** Distância horizontal do drone vivo mais perto da base (m), ou null. */
  threatDist: number | null;
  drones: DroneState[];
}

export interface AntiDroneStartOpts {
  /** Altura do chão sob o spawn: a base fica nela. */
  groundY?: number;
  /** Chão do mundo, para os drones não atravessarem o relevo. */
  floor?: (x: number, z: number) => number;
}

/** Um drone a menos que isso (3D) da base conta como vazamento. */
export const AD_LEAK_RADIUS = 55;
/** Folga mínima sobre o relevo no cruzeiro. */
const TERRAIN_CLEAR = 70;

/** Só os drones armados (Orlan e Lancet) travam e disparam no jogador. */
export function droneFiresSeeker(kind: DroneKindId): boolean {
  return kind !== DroneKind.GERAN;
}

/** Direções de chegada das ondas, em frações da abertura do nível. */
const SWEEP_PATTERN = [0, -1, 1, -0.5, 0.5, -0.75, 0.75];

export class AntiDroneCourse {
  state: AntiDroneState = emptyState();

  private def: AntiDroneDef | null = null;
  private waveDefs: WaveDef[] = [];
  private waveI = 0;
  private waveT = 0;
  private finished = false;
  private origin = { x: 0, y: 0, z: 0 };
  private heading = 0;
  private opts: AntiDroneStartOpts = {};
  private nextId = 1;

  start(
    level: number,
    origin: { x: number; y: number; z: number },
    heading: number,
    opts: AntiDroneStartOpts = {},
  ): void {
    this.def = antidroneDef(level);
    this.waveDefs = this.def.waves.map((w) => ({ ...w }));
    this.waveI = 0;
    this.waveT = 0;
    this.finished = false;
    this.origin = { ...origin };
    this.heading = heading;
    this.opts = opts;
    const baseY = opts.groundY ?? origin.y - 400;
    this.state = {
      ...emptyState(),
      active: true,
      level: this.def.level,
      status: "RUN",
      total: this.def.total,
      maxLeaks: this.def.maxLeaks,
      waves: this.waveDefs.length,
      base: { x: origin.x, y: baseY, z: origin.z },
    };
    this.spawnWave();
  }

  restart(): void {
    this.start(this.state.level, this.origin, this.heading, this.opts);
  }

  tick(dt: number): void {
    if (!this.state.active || this.finished || !this.def) return;

    if (this.waveI < this.waveDefs.length) {
      // Céu limpo: a próxima onda não espera o relógio inteiro.
      if (!this.state.drones.some((d) => d.alive)) this.waveT = Math.min(this.waveT, 2);
      this.waveT -= dt;
      if (this.waveT <= 0) this.spawnWave();
    }

    const base = this.state.base;
    const floor = this.opts.floor;
    let nearest: number | null = null;
    for (const d of this.state.drones) {
      if (!d.alive) continue;
      const dx = base.x - d.x;
      const dz = base.z - d.z;
      const hd = Math.hypot(dx, dz) || 1;
      const sp = d.speed;
      const diveStart = 350 + d.dive * 450;
      if (hd > diveStart) {
        // Cruzeiro: rumo à base, mantendo a altitude (e o relevo abaixo).
        let wantY = d.cruiseY;
        if (floor) {
          const ax = d.x + (dx / hd) * 200;
          const az = d.z + (dz / hd) * 200;
          wantY = Math.max(wantY, floor(d.x, d.z) + TERRAIN_CLEAR, floor(ax, az) + TERRAIN_CLEAR);
        }
        d.vx = (dx / hd) * sp;
        d.vz = (dz / hd) * sp;
        d.vy = Math.max(-sp * 0.5, Math.min(sp * 0.5, (wantY - d.y) * 0.8));
      } else {
        // Mergulho final direto na base.
        const dy = base.y - d.y;
        const dist = Math.hypot(dx, dy, dz) || 1;
        const dsp = sp * (1 + d.dive * 0.5);
        d.vx = (dx / dist) * dsp;
        d.vy = (dy / dist) * dsp;
        d.vz = (dz / dist) * dsp;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (Math.hypot(base.x - d.x, base.y - d.y, base.z - d.z) < AD_LEAK_RADIUS) {
        d.alive = false;
        this.state.leaks += 1;
        if (this.spent() >= this.state.maxLeaks) {
          this.fail("LEAK");
          return;
        }
        continue;
      }
      const left = Math.hypot(base.x - d.x, base.z - d.z);
      if (nearest === null || left < nearest) nearest = left;
    }
    this.state.threatDist = nearest;
    this.state.drones = this.state.drones.filter((d) => d.alive);
    this.state.alive = this.state.drones.length;
    this.checkWin();
  }

  tryHitSegment(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    radius = 12,
  ): boolean {
    if (!this.state.active || this.finished) return false;
    for (const d of this.state.drones) {
      if (!d.alive) continue;
      if (segmentDist(ax, ay, az, bx, by, bz, d.x, d.y, d.z) <= radius) {
        d.alive = false;
        this.state.kills += 1;
        this.checkWin();
        return true;
      }
    }
    return false;
  }

  /** Cannon kill: damage was accumulated by the caller (docs canhão §7 Fase 7). */
  killDrone(id: number): boolean {
    if (!this.state.active || this.finished) return false;
    const d = this.state.drones.find((x) => x.id === id && x.alive);
    if (!d) return false;
    d.alive = false;
    this.state.kills += 1;
    this.checkWin();
    return true;
  }

  tryBlast(x: number, y: number, z: number, radius = 16): number {
    if (!this.state.active || this.finished) return 0;
    let n = 0;
    for (const d of this.state.drones) {
      if (!d.alive) continue;
      if (Math.hypot(d.x - x, d.y - y, d.z - z) <= radius) {
        d.alive = false;
        this.state.kills += 1;
        n++;
      }
    }
    if (n) this.checkWin();
    return n;
  }

  /** Míssil de drone acertou o jogador: gasta o mesmo limite dos vazamentos. */
  registerPlayerHit(): void {
    if (!this.state.active || this.finished) return;
    this.state.hits += 1;
    if (this.spent() >= this.state.maxLeaks) {
      this.fail("HIT");
    }
  }

  private spent(): number {
    return this.state.leaks + this.state.hits;
  }

  private spawnWave(): void {
    if (!this.def || this.waveI >= this.waveDefs.length) return;
    const w = this.waveDefs[this.waveI]!;
    const k = this.waveI;
    this.waveI += 1;
    this.waveT = this.def.waveGap;
    this.state.wave = this.waveI;
    const sweep = (this.def.sweepDeg * Math.PI) / 180;
    const h = this.heading + (SWEEP_PATTERN[k % SWEEP_PATTERN.length] ?? 0) * sweep;
    // Saída da base para o ponto de nascimento da onda.
    const outX = -Math.sin(h);
    const outZ = -Math.cos(h);
    const rightX = Math.cos(h);
    const rightZ = -Math.sin(h);
    const base = this.state.base;
    for (let i = 0; i < w.count; i++) {
      const side = (i - (w.count - 1) * 0.5) * 70;
      const far = this.def.spawnDist + (i % 3) * 60;
      const x = base.x + outX * far + rightX * side;
      const z = base.z + outZ * far + rightZ * side;
      let cruiseY = base.y + this.def.cruiseAlt + (i % 4) * 25;
      if (this.opts.floor) cruiseY = Math.max(cruiseY, this.opts.floor(x, z) + TERRAIN_CLEAR);
      this.state.drones.push({
        id: this.nextId++,
        kind: w.kind,
        alive: true,
        x,
        y: cruiseY,
        z,
        vx: 0,
        vy: 0,
        vz: 0,
        speed: w.speed,
        dive: w.dive,
        cruiseY,
      });
    }
    this.state.alive = this.state.drones.filter((d) => d.alive).length;
  }

  private checkWin(): void {
    if (this.finished) return;
    const alive = this.state.drones.some((d) => d.alive);
    const moreWaves = this.waveI < this.waveDefs.length;
    if (alive || moreWaves) return;
    if (this.spent() >= this.state.maxLeaks) {
      this.fail(this.state.hits > 0 && this.state.leaks < this.state.maxLeaks ? "HIT" : "LEAK");
      return;
    }
    if (this.state.kills + this.state.leaks >= this.state.total) {
      this.win();
    }
  }

  private win(): void {
    this.finished = true;
    this.state.active = false;
    this.state.status = "WIN";
    this.state.threatDist = null;
  }

  private fail(reason: "LEAK" | "HIT"): void {
    this.finished = true;
    this.state.active = false;
    this.state.status = "FAIL";
    this.state.failReason = reason;
  }
}

function emptyState(): AntiDroneState {
  return {
    active: false,
    level: 1,
    status: "IDLE",
    kills: 0,
    total: 0,
    alive: 0,
    leaks: 0,
    hits: 0,
    maxLeaks: 3,
    failReason: null,
    wave: 0,
    waves: 0,
    base: { x: 0, y: 0, z: 0 },
    threatDist: null,
    drones: [],
  };
}

function segmentDist(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  px: number, py: number, pz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const abLen2 = abx * abx + aby * aby + abz * abz || 1;
  let t = (apx * abx + apy * aby + apz * abz) / abLen2;
  t = Math.min(1, Math.max(0, t));
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  return Math.hypot(px - cx, py - cy, pz - cz);
}
