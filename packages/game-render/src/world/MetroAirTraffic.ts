import { TRAFFIC_PER_PATH, airlinerPose, type TrafficPath } from "@afd/game-core";
import { BoxGeometry, Color, Group, Mesh, MeshLambertMaterial } from "three";

/**
 * Airliner silhouettes over the Metropolitan airport (B11). Scenery only:
 * they are not in the collision boxes nor in the radar contacts.
 */
export class MetroAirTraffic {
  readonly group = new Group();
  private readonly mat = new MeshLambertMaterial({ color: new Color(0xe9ecef) });
  private readonly crafts: { path: TrafficPath; k: number; root: Group }[] = [];
  private t = 0;

  constructor() {
    this.group.name = "MetropolitanAirTraffic";
    for (const path of ["arrival", "departure"] as const) {
      for (let k = 0; k < TRAFFIC_PER_PATH; k++) {
        const root = this.airliner();
        this.group.add(root);
        this.crafts.push({ path, k, root });
      }
    }
    this.update(0);
  }

  /** About a 45 m airliner: fuselage, wings, tailplane and fin. Nose toward +z. */
  private airliner(): Group {
    const g = new Group();
    const part = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const m = new Mesh(new BoxGeometry(w, h, d), this.mat);
      m.position.set(x, y, z);
      g.add(m);
    };
    part(4.2, 4.2, 44, 0, 0, 0);
    part(40, 0.7, 7, 0, -0.6, 1.5);
    part(14, 0.5, 3.5, 0, 0.8, -19);
    part(0.6, 7.5, 5, 0, 4.4, -18.5);
    g.rotation.order = "YXZ";
    return g;
  }

  update(dt: number): void {
    this.t += dt;
    for (const c of this.crafts) {
      const p = airlinerPose(c.path, c.k, this.t);
      c.root.visible = p.visible;
      c.root.position.set(p.x, p.y + 2.5, p.z);
      c.root.rotation.y = p.heading;
      c.root.rotation.x = -p.pitch;
    }
  }

  dispose(): void {
    this.mat.dispose();
    this.group.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose();
    });
  }
}
