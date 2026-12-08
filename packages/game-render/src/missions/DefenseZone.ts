import { AD_LEAK_RADIUS } from "@afd/game-core";
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three";

const RED = new Color(0xff3b30);
const AMBER = new Color(0xffb020);
const SEG = 72;
/** Altura do feixe que marca a base de longe. */
const BEAM_H = 1400;
/** Abaixo disso (m até a base) o marcador entra em alerta. */
const DANGER_M = 900;

function ring(radius: number, opacity: number): LineLoop {
  const pts: Vector3[] = [];
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2;
    pts.push(new Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const loop = new LineLoop(
    new BufferGeometry().setFromPoints(pts),
    new LineBasicMaterial({ color: RED, transparent: true, opacity, depthWrite: false }),
  );
  loop.frustumCulled = false;
  return loop;
}

/**
 * Anti-Drone: o ponto defendido. Anéis no chão e um feixe vertical que se vê
 * de quilômetros; pisca em âmbar quando um drone está perto.
 */
export class DefenseZone {
  readonly group = new Group();
  private readonly inner = ring(AD_LEAK_RADIUS, 0.95);
  private readonly outer = ring(AD_LEAK_RADIUS * 3, 0.6);
  private readonly beamMat = new MeshBasicMaterial({
    color: RED,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  private readonly beam = new Mesh(new CylinderGeometry(6, 10, BEAM_H, 12, 1, true), this.beamMat);
  private t = 0;

  constructor(base: { x: number; y: number; z: number }) {
    this.group.position.set(base.x, base.y + 1.5, base.z);
    this.beam.position.y = BEAM_H * 0.5;
    this.beam.frustumCulled = false;
    this.group.add(this.inner, this.outer, this.beam);
  }

  update(dt: number, threatDist: number | null): void {
    this.t += dt;
    const danger = threatDist !== null && threatDist < DANGER_M;
    const rate = danger ? 9 : 2;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * rate);
    const color = danger ? AMBER : RED;
    this.beamMat.color.copy(color);
    this.beamMat.opacity = (danger ? 0.3 : 0.16) + pulse * 0.14;
    for (const r of [this.inner, this.outer]) {
      (r.material as LineBasicMaterial).color.copy(color);
    }
    this.outer.rotation.y = this.t * 0.4;
    const s = 1 + pulse * 0.08;
    this.outer.scale.set(s, 1, s);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const r of [this.inner, this.outer]) {
      r.geometry.dispose();
      (r.material as LineBasicMaterial).dispose();
    }
    this.beam.geometry.dispose();
    this.beamMat.dispose();
  }
}
