import type {
  MetroBuilding,
  MetroBuildingKind,
  MetroSlab,
  MetroSlabKind,
} from "@afd/game-core";
import type { MetroCable, MetroTree } from "@afd/game-core";
import {
  BufferAttribute,
  BufferGeometry,
  LineBasicMaterial,
  LineSegments,
  BoxGeometry,
  ConeGeometry,
  DynamicDrawUsage,
  Color,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";

/** Blockout colors per kind, so the categories read apart in the test. */
const KIND_COLOR: Record<MetroBuildingKind, number> = {
  icon: 0xe4e8ee,
  tower: 0x8fa9c4,
  mid: 0x8c9096,
  low: 0xb8aa92,
  terminal: 0xc6d4e2,
  control: 0xf2f2f2,
  hangar: 0x9a9184,
  warehouse: 0xa39a8c,
  container: 0xc0392b,
  crane: 0xd9541e,
  ship: 0x3d4a5c,
  superstructure: 0xeeeeea,
  stadium: 0xd8d4cc,
  canopy: 0xf6f6f2,
  mast: 0x6d7178,
  resort: 0xf0e6d2,
  deck: 0x5e6168,
  column: 0x8a8d92,
  pylon: 0xc4472f,
  cable: 0xc4472f,
  arch: 0xeceae4,
  office: 0xd59a5a,
  apartment: 0xe2cf86,
  house: 0xd9b98f,
  school: 0xc97b5c,
  factory: 0x8a7766,
  silo: 0xcfc8b8,
  chimney: 0x9b5a48,
  tank: 0xdedad2,
};

/** Container stacks pick one of these by id, so the yard reads as mixed boxes. */
const CONTAINER_COLORS = [0xc0392b, 0x2e6fb5, 0xe67e22, 0x27ae60, 0x7f8c8d, 0xd4ac0d];

/** Ship-to-shore cranes alternate red and blue, as in the Harbor reference photo. */
const CRANE_COLORS = [0xc4352b, 0x2f64b0];

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function buildingColor(b: MetroBuilding): number {
  if (b.kind === "container") return CONTAINER_COLORS[hashId(b.id) % CONTAINER_COLORS.length]!;
  if (b.kind === "crane") {
    // Legs and boom of one crane share its color.
    return CRANE_COLORS[hashId(b.id.replace(/-(leg-\d|boom)$/, "")) % CRANE_COLORS.length]!;
  }
  return KIND_COLOR[b.kind];
}

/** Bridge stays as thin lines: one draw, no collision. */
export function buildCableLines(cables: readonly MetroCable[]): LineSegments {
  const pos = new Float32Array(cables.length * 6);
  cables.forEach((c, i) => {
    pos.set([c.ax, c.ay, c.az, c.bx, c.by, c.bz], i * 6);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  const lines = new LineSegments(g, new LineBasicMaterial({ color: 0xe8e8e4 }));
  lines.name = "MetropolitanStays";
  return lines;
}

const SLAB_COLOR: Record<MetroSlabKind, number> = {
  runway: 0x3a3d42,
  taxiway: 0x55585e,
  apron: 0x8d9096,
  marking: 0xf4f4f0,
  pier: 0x7d7f84,
  pitch: 0x3f8f3a,
  sand: 0xe8d8a8,
  road: 0x4a4d52,
  rail: 0x5b4a3e,
  plaza: 0xb9b3a6,
  lake: 0x3f7fa8,
  trail: 0xb89d72,
  breakwater: 0x8e9196,
};

/** Default slab thickness above the ground. Markings stand proud of the runway. */
const SLAB_THICKNESS: Record<MetroSlabKind, number> = {
  runway: 1,
  taxiway: 0.8,
  apron: 0.6,
  marking: 1.3,
  pier: 4,
  pitch: 0.3,
  sand: 0.4,
  road: 0.5,
  rail: 0.7,
  plaza: 0.4,
  lake: 1,
  trail: 0.35,
  breakwater: 6,
};

interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  base: number;
  yaw?: number;
}

const UP = new Vector3(0, 1, 0);

function instancedBoxes<T extends Box>(
  name: string,
  items: readonly T[],
  material: MeshLambertMaterial,
  height: (item: T) => number,
  color: (item: T) => number,
): InstancedMesh {
  const geometry = new BoxGeometry(1, 1, 1);
  geometry.translate(0, 0.5, 0);
  const mesh = new InstancedMesh(geometry, material, Math.max(items.length, 1));
  mesh.name = name;
  fillInstances(mesh, items, height, color);
  return mesh;
}

/** Rewrites the instances of a mesh. Items past its capacity are dropped. */
export function fillInstances<T extends Box>(
  mesh: InstancedMesh,
  all: readonly T[],
  height: (item: T) => number,
  color: (item: T) => number,
  footprint?: (item: T) => readonly [number, number],
): void {
  const items = all.length > mesh.instanceMatrix.count ? all.slice(0, mesh.instanceMatrix.count) : all;
  mesh.count = items.length;
  const matrix = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();
  const rotation = new Quaternion();
  const tint = new Color();
  items.forEach((item, i) => {
    position.set(item.x, item.base, item.z);
    const [w, d] = footprint ? footprint(item) : [item.w, item.d];
    scale.set(w, height(item), d);
    rotation.setFromAxisAngle(UP, item.yaw ?? 0);
    mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
    mesh.setColorAt(i, tint.set(color(item)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/** All blockout volumes in one instanced draw. Unit box with its base at y = 0. */
export function buildBlockoutMesh(buildings: readonly MetroBuilding[]): InstancedMesh {
  return instancedBoxes(
    "MetropolitanBlockout",
    buildings,
    new MeshLambertMaterial(),
    (b) => b.h,
    buildingColor,
  );
}

/** Empty instanced box mesh that streaming refills; colors per kind. */
export function buildStreamedBlockoutMesh(name: string, capacity: number): InstancedMesh {
  const geometry = new BoxGeometry(1, 1, 1);
  geometry.translate(0, 0.5, 0);
  const mesh = new InstancedMesh(geometry, new MeshLambertMaterial(), Math.max(capacity, 1));
  mesh.name = name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  // Instances spread across the map; the bounding sphere would cull them wrongly.
  mesh.frustumCulled = false;
  return mesh;
}

export function fillBlockout(mesh: InstancedMesh, buildings: readonly MetroBuilding[]): void {
  fillInstances(mesh, buildings, (b) => b.h, buildingColor);
}

const TREE_COLORS = [0x2f6b34, 0x3b7a3a, 0x285c2e, 0x4a843f];

/** Empty instanced tree-crown mesh (a low cone per clump), refilled by streaming. */
export function buildTreeMesh(name: string, capacity: number): InstancedMesh {
  const geometry = new ConeGeometry(0.5, 1, 7);
  geometry.translate(0, 0.5, 0);
  const mesh = new InstancedMesh(geometry, new MeshLambertMaterial(), Math.max(capacity, 1));
  mesh.name = name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

export function fillTrees(mesh: InstancedMesh, trees: readonly MetroTree[]): void {
  fillInstances(
    mesh,
    trees.map((t) => ({ x: t.x, z: t.z, w: t.r * 2, d: t.r * 2, base: t.base, h: t.h, id: t.id })),
    (t) => t.h,
    (t) => {
      let h = 0;
      for (let i = 0; i < t.id.length; i++) h = (Math.imul(h, 31) + t.id.charCodeAt(i)) | 0;
      return TREE_COLORS[Math.abs(h) % TREE_COLORS.length]!;
    },
  );
}

/**
 * Paved surfaces in one instanced draw. Polygon offset keeps them from
 * flickering against the terrain and against each other from far away.
 */
export function buildSlabMesh(
  name: string,
  slabs: readonly MetroSlab[],
  offset: number,
): InstancedMesh {
  return instancedBoxes(
    name,
    slabs,
    new MeshLambertMaterial({
      polygonOffset: true,
      polygonOffsetFactor: -offset,
      polygonOffsetUnits: -offset,
    }),
    (s) => s.h ?? SLAB_THICKNESS[s.kind],
    (s) => SLAB_COLOR[s.kind],
  );
}
