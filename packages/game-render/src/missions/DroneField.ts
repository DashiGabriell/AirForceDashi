import type { DroneState } from "@afd/game-core";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Color,
  Sprite,
  SpriteMaterial,
} from "three";

/** Tamanho do marcador na tela (fração da altura, sem perspectiva). */
const BLIP_SCALE = 0.009;

export class DroneField {
  readonly group = new Group();
  private nodes = new Map<number, Group>();
  private mat = new MeshBasicMaterial({ color: new Color(0x1a1c20) });
  /** Ponto vermelho de tamanho fixo: drone de 3–5 m some a 1 km sem ele. */
  private blipMat = new SpriteMaterial({
    color: new Color(0xff3b30),
    sizeAttenuation: false,
    depthWrite: false,
    // Névoa apagaria o marcador justo onde ele serve: longe.
    fog: false,
  });

  sync(drones: DroneState[]): void {
    const live = new Set<number>();
    for (const d of drones) {
      if (!d.alive) continue;
      live.add(d.id);
      let root = this.nodes.get(d.id);
      if (!root) {
        root = this.build(d.kind);
        this.nodes.set(d.id, root);
        this.group.add(root);
      }
      root.position.set(d.x, d.y, d.z);
      root.lookAt(d.x + d.vx, d.y + d.vy, d.z + d.vz);
    }
    for (const [id, root] of this.nodes) {
      if (!live.has(id)) {
        this.group.remove(root);
        root.traverse((o) => {
          if (o instanceof Mesh) o.geometry.dispose();
        });
        this.nodes.delete(id);
      }
    }
  }

  private build(kind: number): Group {
    const g = new Group();
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new Mesh(new BoxGeometry(w, h, d), this.mat);
      m.position.set(x, y, z);
      g.add(m);
    };
    if (kind === 0) {
      // Geran
      box(1.2, 0.4, 4.5, 0, 0, 0);
      box(6, 0.08, 1.2, 0, 0, 0.2);
    } else if (kind === 1) {
      box(0.9, 0.35, 3.2, 0, 0, 0);
      box(4.5, 0.08, 1, 0, 0.05, 0);
    } else {
      box(0.6, 0.25, 2.2, 0, 0, 0);
      box(2.8, 0.06, 0.8, 0, 0, 0);
      box(0.06, 0.8, 0.8, 0, 0.3, 0.5);
    }
    const blip = new Sprite(this.blipMat);
    blip.scale.set(BLIP_SCALE, BLIP_SCALE, 1);
    g.add(blip);
    return g;
  }

  dispose(): void {
    for (const root of this.nodes.values()) {
      root.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
    }
    this.nodes.clear();
    this.mat.dispose();
    this.blipMat.dispose();
  }
}
