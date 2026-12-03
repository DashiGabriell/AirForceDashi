import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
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

const CAPS: Record<QualityProfile, { tracers: number; sparks: number; puffs: number }> = {
  low: { tracers: 64, sparks: 48, puffs: 48 },
  medium: { tracers: 120, sparks: 96, puffs: 96 },
  high: { tracers: 200, sparks: 160, puffs: 160 },
  ultra: { tracers: 256, sparks: 200, puffs: 200 },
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
/** Kinds drawn as soft camera-facing puffs instead of hard chips. */
const isPuff = (k: SparkKind): boolean => k !== "spark";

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
  /** Spin of the puff sprite (rad) and its turn rate, so puffs never look stamped. */
  rot: number;
  spin: number;
}

const SPARK_COLOR: Record<SparkKind, number> = {
  spark: 0xffc070,
  water: 0xdfefff,
  dust: 0x9a8466,
  smoke: 0xe6e4df,
};

/** Peak opacity of a puff, at birth (smoke) or just after (dust/water). */
const PUFF_ALPHA: Record<SparkKind, number> = {
  spark: 1,
  water: 0.55,
  dust: 0.5,
  smoke: 0.42,
};

const PUFF_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aRot;
attribute vec3 aColor;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vColor = aColor;
  // Billboard: centre and size from the instance, quad laid out in view space.
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float size = length(instanceMatrix[0].xyz);
  float c = cos(aRot);
  float s = sin(aRot);
  vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
  mv.xy += q * size;
  gl_Position = projectionMatrix * mv;
}
`;

const PUFF_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D map;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * t.rgb, a);
}
`;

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

/**
 * Soft cloudy puff: a few overlapping blobs with a faint shaded core, fully
 * transparent at the rim, so a camera-facing quad reads as smoke, not a card.
 */
function puffTexture(): CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  // Billowy lumps: lit tops, slightly shaded undersides.
  const blobs: [number, number, number, number][] = [
    [0.5, 0.52, 0.3, 0.7],
    [0.36, 0.46, 0.2, 0.75],
    [0.63, 0.43, 0.19, 0.7],
    [0.43, 0.66, 0.18, 0.65],
    [0.64, 0.63, 0.17, 0.6],
    [0.5, 0.32, 0.16, 0.65],
    [0.3, 0.6, 0.13, 0.5],
    [0.72, 0.52, 0.12, 0.5],
  ];
  for (const [bx, by, br, ba] of blobs) {
    const x = bx * size;
    const y = by * size;
    const r = br * size;
    const grd = g.createRadialGradient(x, y - r * 0.25, 0, x, y, r);
    grd.addColorStop(0, `rgba(255,255,255,${ba})`);
    grd.addColorStop(0.5, `rgba(240,240,238,${ba * 0.7})`);
    grd.addColorStop(0.8, `rgba(205,205,200,${ba * 0.25})`);
    grd.addColorStop(1, "rgba(200,200,195,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, size, size);
  }
  // Fade the whole thing to zero before the edge of the quad.
  g.globalCompositeOperation = "destination-in";
  const edge = g.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size / 2);
  edge.addColorStop(0, "rgba(0,0,0,1)");
  edge.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = edge;
  g.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export class GunFx {
  readonly group = new Group();
  private readonly tracers: InstancedMesh;
  private readonly tracerMat: MeshBasicMaterial;
  private readonly sparksMesh: InstancedMesh;
  private readonly sparkMat: MeshBasicMaterial;
  private readonly sparks: Spark[] = [];
  private readonly puffs: Spark[] = [];
  private readonly puffMesh: InstancedMesh;
  private readonly puffMat: ShaderMaterial;
  private readonly puffTex: CanvasTexture | null;
  private readonly puffAlpha: InstancedBufferAttribute;
  private readonly puffRot: InstancedBufferAttribute;
  private readonly puffColor: InstancedBufferAttribute;
  private seed = 1;
  private readonly flashes: Sprite[] = [];
  private readonly flashMat: SpriteMaterial;
  private readonly flashTex: CanvasTexture | null;
  private tracerCount = 0;
  private flashCount = 0;
  private frame = 0;
  private readonly cap: { tracers: number; sparks: number; puffs: number };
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
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparksMesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.sparkMat, this.cap.sparks);
    this.sparksMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.sparksMesh.frustumCulled = false;
    this.sparksMesh.count = 0;
    const blank = (): Spark => ({
      active: false,
      kind: "spark",
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0,
      max: 1,
      size: 1,
      rot: 0,
      spin: 0,
    });
    for (let i = 0; i < this.cap.sparks; i++) {
      this.sparks.push(blank());
      this.sparksMesh.setColorAt(i, _color.set(0xffffff));
    }
    this.group.add(this.sparksMesh);

    // Smoke, dust and spray: soft billboards with their own fade.
    const puffGeo = new PlaneGeometry(1, 1);
    const n = this.cap.puffs;
    this.puffAlpha = new InstancedBufferAttribute(new Float32Array(n), 1);
    this.puffRot = new InstancedBufferAttribute(new Float32Array(n), 1);
    this.puffColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
    for (const a of [this.puffAlpha, this.puffRot, this.puffColor]) a.setUsage(DynamicDrawUsage);
    puffGeo.setAttribute("aAlpha", this.puffAlpha);
    puffGeo.setAttribute("aRot", this.puffRot);
    puffGeo.setAttribute("aColor", this.puffColor);
    this.puffTex = typeof document !== "undefined" ? puffTexture() : null;
    this.puffMat = new ShaderMaterial({
      uniforms: { map: { value: this.puffTex } },
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    this.puffMesh = new InstancedMesh(puffGeo, this.puffMat, n);
    this.puffMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.puffMesh.frustumCulled = false;
    this.puffMesh.count = 0;
    for (let i = 0; i < n; i++) this.puffs.push(blank());
    this.group.add(this.puffMesh);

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
      if (heavy || (this.frame + this.flashCount) % 2 === 0) {
        const a = this.rand() * 6.28;
        const drift = 0.6 + this.rand() * 0.8;
        this.spawn(
          "smoke",
          p.x, p.y, p.z,
          Math.cos(a) * drift, 0.5 + this.rand() * 0.6, Math.sin(a) * drift,
          heavy ? 1.6 : 1.1,
          (heavy ? 1.4 : 0.8) * (0.8 + this.rand() * 0.4),
        );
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
    const pool = isPuff(kind) ? this.puffs : this.sparks;
    const s = pool.find((k) => !k.active);
    if (!s) return;
    s.rot = this.rand() * 6.28;
    s.spin = (this.rand() - 0.5) * 1.2;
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

  /** Deterministic-enough jitter for looks only (no sim state depends on it). */
  private rand(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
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
      s.vy -= 14 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      // Sparks are thin glowing streaks along their flight, shrinking as they cool.
      const t = s.life / s.max;
      const v = Math.hypot(s.vx, s.vy, s.vz) || 1;
      _dir.set(s.vx / v, s.vy / v, s.vz / v);
      _dummy.position.set(s.x, s.y, s.z);
      _dummy.quaternion.setFromUnitVectors(_up, _dir);
      _dummy.scale.set(0.09 * s.size, 0.09 * s.size, Math.min(2.2, 0.35 + v * 0.06) * s.size * t);
      _dummy.updateMatrix();
      this.sparksMesh.setMatrixAt(n, _dummy.matrix);
      this.sparksMesh.setColorAt(n, _color.set(SPARK_COLOR[s.kind]));
      n++;
    }
    this.sparksMesh.count = n;
    this.sparksMesh.instanceMatrix.needsUpdate = true;
    if (this.sparksMesh.instanceColor) this.sparksMesh.instanceColor.needsUpdate = true;

    let m = 0;
    for (const s of this.puffs) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      // Smoke rises and slows in the air; dust and spray fall back.
      const smoke = s.kind === "smoke";
      const drag = Math.exp(-(smoke ? 1.8 : 0.9) * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.vy = smoke ? s.vy * drag + 0.4 * dt : s.vy - 6 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rot += s.spin * dt;
      const u = 1 - s.life / s.max; // 0 at birth → 1 at death
      // Expands fast then lingers; fades in over the first 10 %, out smoothly.
      const grow = 1 + (smoke ? 3.2 : 2.2) * (1 - (1 - u) * (1 - u));
      const fadeIn = Math.min(1, u / 0.1);
      const fadeOut = (1 - u) * (1 - u);
      _dummy.position.set(s.x, s.y, s.z);
      _dummy.quaternion.identity();
      _dummy.scale.setScalar(s.size * grow);
      _dummy.updateMatrix();
      this.puffMesh.setMatrixAt(m, _dummy.matrix);
      this.puffAlpha.setX(m, PUFF_ALPHA[s.kind] * fadeIn * fadeOut);
      this.puffRot.setX(m, s.rot);
      // Smoke greys and darkens slightly as it thins.
      _color.set(SPARK_COLOR[s.kind]).multiplyScalar(smoke ? 1 - 0.12 * u : 1);
      this.puffColor.setXYZ(m, _color.r, _color.g, _color.b);
      m++;
    }
    this.puffMesh.count = m;
    this.puffMesh.instanceMatrix.needsUpdate = true;
    this.puffAlpha.needsUpdate = true;
    this.puffRot.needsUpdate = true;
    this.puffColor.needsUpdate = true;
  }

  stats(): { tracers: number; sparks: number } {
    return { tracers: this.tracerCount, sparks: this.sparksMesh.count + this.puffMesh.count };
  }

  dispose(): void {
    this.tracers.geometry.dispose();
    this.tracerMat.dispose();
    this.sparksMesh.geometry.dispose();
    this.sparkMat.dispose();
    this.puffMesh.geometry.dispose();
    this.puffMat.dispose();
    this.puffTex?.dispose();
    this.flashMat.dispose();
    this.flashTex?.dispose();
    for (const s of this.flashes) this.group.remove(s);
  }
}
