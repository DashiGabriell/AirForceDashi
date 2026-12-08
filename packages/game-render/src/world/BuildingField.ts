import {
  PACIFIC_MAP,
  buildingToAabb,
  gatherBuildings,
  type MapDefinition,
  type BuildingAabb,
  type BuildingInstance,
} from "@afd/game-core";
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { createHouseGeometry } from "./houseGeometry";
import { applyBuildingFacade, applyRadialHorizon } from "./radialHorizon";

const MAX = 430;
const MAX_HOUSES = 260;

/** Pastel walls for the village; roofs stay terracotta under the tint. */
const HOUSE_TINTS = [0xffffff, 0xfff3d6, 0xffe2c8, 0xdcebff, 0xffdfe4, 0xdff5e2, 0xfff9c4].map(
  (c) => new Color(c),
);

const KIND_COLOR: Record<BuildingInstance["kind"], Color> = {
  city: new Color(0x7a828c),
  suburb: new Color(0x8a9080),
  farm: new Color(0x8a7a68),
  house: new Color(0xffffff),
};

function houseTint(id: string): Color {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return HOUSE_TINTS[(h >>> 0) % HOUSE_TINTS.length]!;
}

export class BuildingField {
  readonly mesh: InstancedMesh;
  /** Village houses: gabled roofs instead of boxes. */
  readonly houseMesh: InstancedMesh;
  private readonly houseMat = new MeshLambertMaterial({ vertexColors: true });
  private lastSnap = { x: Infinity, y: Infinity };
  private readonly dummy = new Object3D();
  private readonly mat = new MeshLambertMaterial({
    color: new Color(0x8a9098),
    vertexColors: false,
  });
  private readonly dayFactor = { value: 1 };
  private hazeBound = false;
  /** Last applied instances (for hit query + promote hide). */
  private instances: BuildingInstance[] = [];
  private aabbs: BuildingAabb[] = [];
  private readonly hidden = new Set<string>();
  private readonly indexById = new Map<string, { mesh: InstancedMesh; i: number }>();

  bindSky(haze: Color): void {
    if (this.hazeBound) return;
    this.hazeBound = true;
    applyBuildingFacade(this.mat, haze, this.dayFactor);
    applyRadialHorizon(this.houseMat, haze, undefined, undefined, "afd-radial-horizon-houses-v1");
  }

  constructor(private readonly map: MapDefinition = PACIFIC_MAP) {
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.mat, MAX);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.houseMesh = new InstancedMesh(createHouseGeometry(), this.houseMat, MAX_HOUSES);
    this.houseMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.houseMesh.count = 0;
    this.houseMesh.frustumCulled = false;
  }

  setDayFactor(day: number): void {
    this.dayFactor.value = day;
  }

  update(wx: number, wz: number, force = false): void {
    const sx = Math.round(wx / 140) * 140;
    const sz = Math.round(wz / 140) * 140;
    if (
      !force &&
      Math.hypot(sx - this.lastSnap.x, sz - this.lastSnap.y) < 140 * 0.55
    ) {
      return;
    }
    this.lastSnap = { x: sx, y: sz };
    const list = gatherBuildings(wx, wz, this.map);
    this.apply(list);
  }

  /**
   * Background city AABBs excluding hidden (promoted) buildings.
   * When origin is given, only near boxes are returned (visual ≠ physics far away).
   */
  getCollisionAabbs(
    origin?: { x: number; z: number },
    radius = 1100,
  ): BuildingAabb[] {
    const live = this.aabbs.filter((a) => !this.hidden.has(a.id));
    if (!origin) return live;
    const r2 = radius * radius;
    return live.filter((a) => {
      const dx = a.cx - origin.x;
      const dz = a.cz - origin.z;
      return dx * dx + dz * dz <= r2;
    });
  }

  hideBuilding(id: string): void {
    this.hidden.add(id);
    const at = this.indexById.get(id);
    if (!at) return;
    this.writeMatrix(at.mesh, at.i, 0, -9999, 0, 0.001, 0.001, 0.001, 0);
    at.mesh.instanceMatrix.needsUpdate = true;
  }

  getInstance(id: string): BuildingInstance | null {
    return this.instances.find((b) => b.id === id) ?? null;
  }

  private apply(list: BuildingInstance[]): void {
    const boxes: BuildingInstance[] = [];
    const houses: BuildingInstance[] = [];
    for (const b of list) {
      if (b.kind === "house") {
        if (houses.length < MAX_HOUSES) houses.push(b);
      } else if (boxes.length < MAX) {
        boxes.push(b);
      }
    }
    this.instances = [...boxes, ...houses];
    this.aabbs = this.instances.map(buildingToAabb);
    this.indexById.clear();
    this.fill(this.mesh, boxes, 0.5);
    this.fill(this.houseMesh, houses, 0);
  }

  /** `lift`: where the geometry's origin sits in its unit height (box 0.5, house 0). */
  private fill(mesh: InstancedMesh, list: BuildingInstance[], lift: number): void {
    const q = new Quaternion();
    const s = new Vector3();
    const p = new Vector3();
    const m = new Matrix4();
    const up = new Vector3(0, 1, 0);
    for (let i = 0; i < list.length; i++) {
      const b = list[i]!;
      this.indexById.set(b.id, { mesh, i });
      const color = b.kind === "house" ? houseTint(b.id) : KIND_COLOR[b.kind];
      mesh.setColorAt(i, color);
      if (this.hidden.has(b.id)) {
        this.writeMatrix(mesh, i, 0, -9999, 0, 0.001, 0.001, 0.001, 0);
        continue;
      }
      p.set(b.x, b.y + b.h * lift, b.z);
      q.setFromAxisAngle(up, b.yaw);
      s.set(b.w, b.h, b.d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  private writeMatrix(
    mesh: InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    yaw: number,
  ): void {
    this.dummy.position.set(x, y, z);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.houseMesh.geometry.dispose();
    this.houseMat.dispose();
  }
}
