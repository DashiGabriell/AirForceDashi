import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import type { GunImpact, GunPacket } from "@afd/game-core";
import type { QualityProfile } from "@afd/shared-types";

/**
 * Cannon VFX (docs/canhao-aeronaves-todo-v1.md Fase 5 / §4.4): tracers, muzzle
 * flash, barrel smoke and impact sparks. One InstancedMesh per kind, rebuilt
 * each frame from the live packets, so the cost is flat whatever the rate.
 *
 * Packets move at the 30 Hz sim step; tracers are drawn at the same render
 * blend as the jet (prev → current by `alpha`) and the rounds of a packet are
 * spread along its last step, so the stream reads continuous at 60/144 fps.
 */

const CAPS: Record<QualityProfile, { tracers: number; sparks: number }> = {
  low: { tracers: 64, sparks: 48 },
  medium: { tracers: 120, sparks: 96 },
  high: { tracers: 200, sparks: 160 },
  ultra: { tracers: 256, sparks: 200 },
};

const TRACER_LEN = 14;
const TRACER_THICK = 0.22;
/** Visible tracers per second per gun, before the ammo's own cadence. */
const TRACERS_PER_SEC = 20;
const TRACERS_PER_SEC_TRACER_AMMO = 40;

export interface GunTracerSource {
  packets: readonly GunPacket[];
  /** Sim step (s) the packets advance per tick. */
  simDt: number;
  /** Render blend 0..1 between the previous and the current sim step. */
  alpha: number;
  roundsPerSecond: number;
  tracerEvery: number;
  color: number;
}

type SparkKind = "spark" | "water" | "dust" | "smoke";

interface Spark {
  active: boolean;
  kind: SparkKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
}

const SPARK_COLOR: Record<SparkKind, number> = {
  spark: 0xffc070,
  water: 0xdfefff,
  dust: 0x9a8466,
  smoke: 0x8a8a8a,
};

const _dummy = new Object3D();
const _dir = new Vector3();
const _color = new Color();
const _up = new Vector3(0, 0, 1);

function flashTexture(): CanvasTexture {
  const size = 64;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, "rgba(255,250,220,1)");
  grd.addColorStop(0.25, "rgba(255,200,90,0.95)");
  grd.addColorStop(0.6, "rgba(255,120,30,0.35)");
  grd.addColorStop(1, "rgba(255,90,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new CanvasTexture(c);
}

export class GunFx {
  readonly group = new Group();
  private readonly tracers: InstancedMesh;
  private readonly tracerMat: MeshBasicMaterial;
  private readonly sparksMesh: InstancedMesh;
  private readonly sparkMat: MeshBasicMaterial;
  private readonly sparks: Spark[] = [];
  private readonly flashes: Sprite[] = [];
  private readonly flashMat: SpriteMaterial;
  private readonly flashTex: CanvasTexture | null;
  private tracerCount = 0;
  private flashCount = 0;
  private frame = 0;
  private readonly cap: { tracers: number; sparks: number };
  private viewX = 0;
  private viewY = 0;
  private viewZ = 0;

  constructor(quality: QualityProfile = "medium") {
    this.cap = CAPS[quality] ?? CAPS.medium;
    const geo = new BoxGeometry(TRACER_THICK, TRACER_THICK, TRACER_LEN);
    this.tracerMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.tracers = new InstancedMesh(geo, this.tracerMat, this.cap.tracers);
    this.tracers.instanceMatrix.setUsage(DynamicDrawUsage);
    this.tracers.frustumCulled = false;
    this.tracers.count = 0;
    for (let i = 0; i < this.cap.tracers; i++) this.tracers.setColorAt(i, _color.set(0xffb347));
    this.group.add(this.tracers);

    this.sparkMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparksMesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.sparkMat, this.cap.sparks);
    this.sparksMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.sparksMesh.frustumCulled = false;
    this.sparksMesh.count = 0;
    for (let i = 0; i < this.cap.sparks; i++) {
      this.sparks.push({
        active: false,
        kind: "spark",
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0,
        max: 1,
        size: 1,
      });
      this.sparksMesh.setColorAt(i, _color.set(0xffffff));
    }
    this.group.add(this.sparksMesh);

    this.flashTex = typeof document !== "undefined" ? flashTexture() : null;
    this.flashMat = new SpriteMaterial({
      map: this.flashTex,
      color: 0xffffff,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < 12; i++) {
      const s = new Sprite(this.flashMat);
      s.visible = false;
      this.flashes.push(s);
      this.group.add(s);
    }
  }

  setViewOrigin(x: number, y: number, z: number): void {
    this.viewX = x;
    this.viewY = y;
    this.viewZ = z;
  }

  /** Call once per frame before adding tracers / flashes. */
  beginFrame(): void {
    this.tracerCount = 0;
    this.flashCount = 0;
    this.frame++;
  }

  addTracers(src: GunTracerSource): void {
    const target = src.tracerEvery <= 2 ? TRACERS_PER_SEC_TRACER_AMMO : TRACERS_PER_SEC;
    const step = Math.max(1, Math.round(src.roundsPerSecond / target));
    const blend = Math.min(1, Math.max(0, src.alpha));
    for (const k of src.packets) {
      if (!k.active || this.tracerCount >= this.cap.tracers) continue;
      const bx = k.px + (k.x - k.px) * blend;
      const by = k.py + (k.y - k.py) * blend;
      const bz = k.pz + (k.z - k.pz) * blend;
      const speed = Math.hypot(k.vx, k.vy, k.vz) || 1;
      _dir.set(k.vx / speed, k.vy / speed, k.vz / speed);
      // Rounds of this packet spread over one step of travel (earliest ahead).
      const spacing = (speed * src.simDt) / Math.max(1, k.rounds);
      for (let r = 0; r < k.rounds; r++) {
        if ((k.firstRound + r) % step !== 0) continue;
        if (this.tracerCount >= this.cap.tracers) break;
        const ahead = (k.rounds - 1 - r) * spacing;
        // Distance from the muzzle as drawn: the tracer never pokes back out
        // of the barrel, it grows to full length over its first metres.
        const drawnTravel = Math.max(0, k.travel - (1 - blend) * speed * src.simDt) + ahead;
        const len = Math.max(0.15, Math.min(1, drawnTravel / TRACER_LEN));
        const half = TRACER_LEN * len * 0.5;
        _dummy.position.set(
          bx + _dir.x * (ahead - half),
          by + _dir.y * (ahead - half),
          bz + _dir.z * (ahead - half),
        );
        _dummy.quaternion.setFromUnitVectors(_up, _dir);
        _dummy.scale.set(1, 1, len);
        _dummy.updateMatrix();
        this.tracers.setMatrixAt(this.tracerCount, _dummy.matrix);
        this.tracers.setColorAt(this.tracerCount, _color.set(src.color));
        this.tracerCount++;
      }
    }
  }

  /**
   * Muzzle flash at each barrel while firing. `heavy` = 30 mm / GAU-8 (bigger,
   * smokier). Flicker is per render frame, not per sim step.
   */
  addMuzzleFlash(points: readonly { x: number; y: number; z: number }[], heavy: boolean): void {
    for (const p of points) {
      if (this.flashCount >= this.flashes.length) return;
      const s = this.flashes[this.flashCount++]!;
      const flick = [1, 0.72, 0.9, 0.62][(this.frame + this.flashCount) % 4]!;
      const base = heavy ? 2.4 : 1.6;
      s.position.set(p.x, p.y, p.z);
      s.scale.setScalar(base * flick);
      s.material.rotation = ((this.frame * 1.7) % 6.28);
      s.visible = true;
      // Barrel smoke: a puff every few frames.
      if ((this.frame + this.flashCount) % (heavy ? 2 : 4) === 0) {
        this.spawn("smoke", p.x, p.y, p.z, 0, 0.6, 0, heavy ? 1.4 : 0.8, heavy ? 1.1 : 0.7);
      }
    }
  }

  /** Surface impact of a packet (ground / water / building / jet). */
  impact(i: GunImpact): void {
    const n = Math.min(4, 1 + Math.floor(i.rounds / 2));
    // Far impacts cost particles nobody sees.
    const d = Math.hypot(i.x - this.viewX, i.y - this.viewY, i.z - this.viewZ);
    if (d > 2600) return;
    for (let j = 0; j < n; j++) {
      const a = (this.frame * 2.3 + j * 2.1) % 6.28;
      const r = 4 + j * 2;
      if (i.surface === "water") {
        this.spawn("water", i.x, i.y, i.z, Math.cos(a) * 1.5, 9 + j * 2, Math.sin(a) * 1.5, 0.7, 1.4);
      } else if (i.surface === "ground") {
        this.spawn("dust", i.x, i.y, i.z, Math.cos(a) * 2, 5 + j, Math.sin(a) * 2, 0.9, 1.6);
      } else {
        this.spawn("spark", i.x, i.y, i.z, Math.cos(a) * r, 3 + j * 3, Math.sin(a) * r, 0.35, 0.5);
      }
    }
  }

  private spawn(
    kind: SparkKind,
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number,
    size: number,
  ): void {
    const s = this.sparks.find((k) => !k.active);
    if (!s) return;
    s.active = true;
    s.kind = kind;
    s.x = x;
    s.y = y;
    s.z = z;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.life = life;
    s.max = life;
    s.size = size;
  }

  /** Call once per frame after tracers / flashes / impacts. */
  endFrame(dt: number): void {
    this.tracers.count = this.tracerCount;
    this.tracers.instanceMatrix.needsUpdate = true;
    if (this.tracers.instanceColor) this.tracers.instanceColor.needsUpdate = true;
    for (let i = this.flashCount; i < this.flashes.length; i++) this.flashes[i]!.visible = false;

    let n = 0;
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      const g = s.kind === "smoke" ? -0.5 : s.kind === "spark" ? 14 : 9;
      s.vy -= g * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      const t = s.life / s.max;
      const grow = s.kind === "smoke" ? 1 + (1 - t) * 2.5 : s.kind === "spark" ? t : 0.6 + t * 0.6;
      _dummy.position.set(s.x, s.y, s.z);
      _dummy.quaternion.identity();
      _dummy.scale.setScalar(s.size * grow);
      _dummy.updateMatrix();
      this.sparksMesh.setMatrixAt(n, _dummy.matrix);
      _color.set(SPARK_COLOR[s.kind]).multiplyScalar(s.kind === "spark" ? 1 : 0.5 + t * 0.5);
      this.sparksMesh.setColorAt(n, _color);
      n++;
    }
    this.sparksMesh.count = n;
    this.sparksMesh.instanceMatrix.needsUpdate = true;
    if (this.sparksMesh.instanceColor) this.sparksMesh.instanceColor.needsUpdate = true;
  }

  stats(): { tracers: number; sparks: number } {
    return { tracers: this.tracerCount, sparks: this.sparksMesh.count };
  }

  dispose(): void {
    this.tracers.geometry.dispose();
    this.tracerMat.dispose();
    this.sparksMesh.geometry.dispose();
    this.sparkMat.dispose();
    this.flashMat.dispose();
    this.flashTex?.dispose();
    for (const s of this.flashes) this.group.remove(s);
  }
}
