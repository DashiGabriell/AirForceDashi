import type { DestructibleTarget, StrikeKind } from "@afd/game-core";
import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
} from "three";

interface Visual {
  id: string;
  root: Group;
  stacks: Mesh[];
  /** Enemy vehicle / emplacement: own materials, tinted toward char by damage. */
  parts?: { mat: MeshLambertMaterial; base: Color }[];
}

const CHAR = new Color(0x1c1a18);

const MAX_ACTIVE = 3;

/**
 * Local voxel-ish stacks for promoted targets only (K ≤ 3).
 * Background city stays on InstancedMesh.
 */
export class DestructibleField {
  readonly group = new Group();
  private visuals = new Map<string, Visual>();
  private readonly geo = new BoxGeometry(1, 1, 1);
  private readonly cyl = new CylinderGeometry(1, 1, 1, 12);
  /** Square pyramid, half-width 1: the ship's bow. */
  private readonly cone = new ConeGeometry(Math.SQRT2, 1, 4, 1, false, Math.PI / 4);
  private readonly mats = [
    new MeshLambertMaterial({ color: new Color(0xb0b6be) }),
    new MeshLambertMaterial({ color: new Color(0x9a7a4a) }),
    new MeshLambertMaterial({ color: new Color(0x6a4030) }),
    new MeshLambertMaterial({ color: new Color(0x3a2a22) }),
  ];

  sync(targets: DestructibleTarget[]): void {
    const live = new Set<string>();
    let active = 0;
    for (const t of targets) {
      if (!t.promoted) continue;
      if (active >= MAX_ACTIVE && !this.visuals.has(t.id)) continue;
      live.add(t.id);
      active += 1;
      let v = this.visuals.get(t.id);
      if (!v) {
        v = this.spawn(t);
        this.visuals.set(t.id, v);
        this.group.add(v.root);
      }
      this.updateVisual(v, t);
    }
    for (const [id, v] of this.visuals) {
      if (live.has(id)) continue;
      this.group.remove(v.root);
      for (const p of v.parts ?? []) p.mat.dispose();
      this.visuals.delete(id);
    }
  }

  private spawn(t: DestructibleTarget): Visual {
    if (t.kind) return this.spawnModel(t, t.kind);
    const root = new Group();
    const stacks: Mesh[] = [];
    const layers = 4;
    for (let i = 0; i < layers; i++) {
      const mesh = new Mesh(this.geo, this.mats[0]!);
      stacks.push(mesh);
      root.add(mesh);
    }
    root.position.set(t.aabb.cx, t.baseY, t.aabb.cz);
    root.rotation.y = t.yaw;
    return { id: t.id, root, stacks };
  }

  /** Low-poly enemy model, front toward local -Z, origin on the ground/waterline. */
  private spawnModel(t: DestructibleTarget, kind: StrikeKind): Visual {
    const root = new Group();
    const parts: { mat: MeshLambertMaterial; base: Color }[] = [];
    const mat = (hex: number) => {
      const m = new MeshLambertMaterial({ color: new Color(hex) });
      parts.push({ mat: m, base: new Color(hex) });
      return m;
    };
    const put = (
      geo: BoxGeometry | CylinderGeometry | ConeGeometry,
      m: MeshLambertMaterial,
      sx: number,
      sy: number,
      sz: number,
      x: number,
      y: number,
      z: number,
    ): Mesh => {
      const mesh = new Mesh(geo, m);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };
    if (kind === "aa") {
      const sand = mat(0x8a7d5a);
      const olive = mat(0x4c5638);
      const steel = mat(0x3a3f44);
      put(this.cyl, sand, 8, 1.6, 8, 0, 0.8, 0); // sandbag ring
      put(this.cyl, olive, 2.8, 1.8, 2.8, 0, 2.2, 0); // turret base
      put(this.geo, olive, 3.6, 1.8, 3.2, 0, 3.9, 0); // mount
      for (const side of [-0.7, 0.7]) {
        const barrel = put(this.cyl, steel, 0.22, 6.5, 0.22, side, 5.6, -2.2);
        barrel.rotation.x = -0.85; // ~50° up, toward the front
      }
      const dish = put(this.cyl, steel, 1.4, 0.25, 1.4, -3.2, 5.6, 2.4);
      dish.rotation.x = 1.1;
      put(this.cyl, steel, 0.15, 3.2, 0.15, -3.2, 3.8, 2.4);
    } else if (kind === "ship") {
      const hull = mat(0x5a626c);
      const deck = mat(0x3e4248);
      const light = mat(0x8c949c);
      const steel = mat(0x2e3236);
      put(this.geo, hull, 8.6, 4.2, 28, 0, 2.1, 3); // hull
      const bow = put(this.cone, hull, 4.3, 10, 2.1, 0, 2.1, -16); // bow wedge
      bow.rotation.x = -Math.PI / 2;
      put(this.geo, deck, 8.2, 0.2, 27.6, 0, 4.25, 3);
      put(this.geo, light, 6, 3.6, 9, 0, 6.1, 4); // superstructure
      put(this.geo, light, 4.4, 2, 4.6, 0, 8.8, 3); // bridge
      put(this.cyl, steel, 0.25, 7, 0.25, 0, 12, 4.5); // mast
      put(this.geo, steel, 2.6, 0.3, 0.4, 0, 14.6, 4.5);
      put(this.cyl, steel, 1.3, 1.1, 1.3, 0, 4.9, -7.5); // bow gun
      const gun = put(this.cyl, steel, 0.18, 4, 0.18, 0, 5.4, -9.4);
      gun.rotation.x = -1.35;
    } else {
      const olive = mat(0x50583c);
      const canvas = mat(0x6a6a4a);
      const dark = mat(0x1e2022);
      const glass = mat(0x2a3640);
      put(this.geo, dark, 2.8, 0.9, 9.6, 0, 0.75, 0); // chassis + wheels
      put(this.geo, olive, 3.1, 2.4, 2.6, 0, 2.3, -3.4); // cab
      put(this.geo, glass, 2.7, 0.9, 0.1, 0, 2.9, -4.72);
      put(this.geo, canvas, 3.3, 2.9, 6.4, 0, 2.65, 1.4); // cargo
    }
    root.position.set(t.aabb.cx, t.baseY, t.aabb.cz);
    root.rotation.y = t.yaw;
    return { id: t.id, root, stacks: [], parts };
  }

  private updateVisual(v: Visual, t: DestructibleTarget): void {
    if (t.destroyed) {
      v.root.visible = false;
      return;
    }
    v.root.visible = true;
    if (v.parts) {
      // Moving targets: follow the course every sync.
      v.root.position.set(t.aabb.cx, t.baseY, t.aabb.cz);
      v.root.rotation.y = t.yaw;
      const burn = Math.min(3, t.damageState) / 3.6;
      for (const p of v.parts) p.mat.color.copy(p.base).lerp(CHAR, burn);
      return;
    }
    const hScale = Math.max(0.2, t.hp / t.maxHp);
    const mat = this.mats[Math.min(3, t.damageState)]!;
    const layers = v.stacks.length;
    const layerH = (t.h * hScale) / layers;
    for (let i = 0; i < layers; i++) {
      const m = v.stacks[i]!;
      m.material = mat;
      m.position.set(0, layerH * (i + 0.5), 0);
      m.scale.set(t.w * 0.92, layerH * 0.92, t.d * 0.92);
      m.visible = i * (1 / layers) < hScale + 0.01;
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.cyl.dispose();
    this.cone.dispose();
    for (const v of this.visuals.values()) for (const p of v.parts ?? []) p.mat.dispose();
    for (const m of this.mats) m.dispose();
    this.visuals.clear();
  }
}
