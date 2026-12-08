import type { FlakBurst } from "@afd/game-core";
import {
  AdditiveBlending,
  Color,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
} from "three";

const MAX = 32;
/** Matches how long AttackCourse keeps a burst. */
const LIFE = 2.2;

interface Puff {
  smoke: Mesh<IcosahedronGeometry, MeshBasicMaterial>;
  flash: Mesh<IcosahedronGeometry, MeshBasicMaterial>;
}

/** Enemy flak: a short orange flash, then a black puff that swells and thins. */
export class FlakField {
  readonly group = new Group();
  private readonly geo = new IcosahedronGeometry(1, 1);
  private readonly puffs: Puff[] = [];

  constructor() {
    for (let i = 0; i < MAX; i++) {
      const smoke = new Mesh(
        this.geo,
        new MeshBasicMaterial({ color: new Color(0x22201e), transparent: true, depthWrite: false }),
      );
      const flash = new Mesh(
        this.geo,
        new MeshBasicMaterial({
          color: new Color(0xffa040),
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
        }),
      );
      smoke.visible = false;
      flash.visible = false;
      smoke.frustumCulled = false;
      this.group.add(smoke, flash);
      this.puffs.push({ smoke, flash });
    }
  }

  /** Draws the newest bursts; older ones beyond the pool are dropped. */
  sync(bursts: readonly FlakBurst[]): void {
    const start = Math.max(0, bursts.length - MAX);
    let i = 0;
    for (let k = start; k < bursts.length; k++, i++) {
      const b = bursts[k]!;
      const p = this.puffs[i]!;
      const t = Math.min(1, b.age / LIFE);
      const r = 4 + 13 * Math.sqrt(t);
      p.smoke.visible = true;
      p.smoke.position.set(b.x, b.y + t * 6, b.z);
      p.smoke.scale.setScalar(r);
      p.smoke.material.opacity = 0.82 * (1 - t) * (1 - t);
      const f = b.age < 0.14 ? 1 - b.age / 0.14 : 0;
      p.flash.visible = f > 0;
      p.flash.position.set(b.x, b.y, b.z);
      p.flash.scale.setScalar(3 + 7 * (1 - f));
      p.flash.material.opacity = f;
    }
    for (; i < MAX; i++) {
      this.puffs[i]!.smoke.visible = false;
      this.puffs[i]!.flash.visible = false;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.geo.dispose();
    for (const p of this.puffs) {
      p.smoke.material.dispose();
      p.flash.material.dispose();
    }
  }
}
