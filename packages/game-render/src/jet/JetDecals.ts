import {
  Aircraft,
  aircraftDecalAnchors,
  type DecalAnchor,
  type DecalSlotId,
} from "@afd/shared-types";
import {
  BufferGeometry,
  Color,
  Euler,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { isPaintMaterial } from "./JetModel";

export const JET_DECAL_FLAG = "jetDecal";

export interface JetDecalLook {
  slot: DecalSlotId;
  image: string;
  /** Cor opcional em hex (ex.: "#ff3b30") para decalques tingíveis. */
  tint?: string | null;
}

const geoCache = new Map<string, BufferGeometry>();
const texCache = new Map<string, Texture>();
const loader = new TextureLoader();
loader.setCrossOrigin("anonymous");

const _pos = new Vector3();
const _norm = new Vector3();
const _up = new Vector3();
const _xAxis = new Vector3();
const _yAxis = new Vector3();
const _zAxis = new Vector3();
const _basis = new Matrix4();
const _invPaint = new Matrix4();
const _qLocal = new Quaternion();
const _qRoll = new Quaternion();
const _rootPos = new Vector3();
const _rootQuat = new Quaternion();
const _rootScale = new Vector3();
const _qWorld = new Quaternion();
const _eulerWorld = new Euler();
const _sizeWorld = new Vector3();

/** Textura do decalque (PNG RGBA sRGB, flipY padrão), com cache por URL. */
function decalTexture(url: string, anisotropy: number): Texture {
  let tex = texCache.get(url);
  if (!tex) {
    tex = loader.load(url);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = Math.max(4, anisotropy);
    texCache.set(url, tex);
  }
  return tex;
}

/**
 * Orientação da caixa projetora no espaço local do avião:
 * +Z aponta para fora (normal), +Y aponta para cima (ou -Z no topo da asa),
 * +X = +Y × +Z (direita de quem olha de fora → texto nunca fica espelhado).
 */
export function anchorQuaternion(
  normal: readonly [number, number, number],
  rollDeg: number,
  out = new Quaternion(),
): Quaternion {
  _zAxis.set(normal[0], normal[1], normal[2]);
  if (_zAxis.lengthSq() < 1e-6) _zAxis.set(0, 1, 0);
  else _zAxis.normalize();

  // Superfícies quase horizontais (asa/nariz topo): "topo" do decalque aponta para o nariz (-Z).
  if (Math.abs(_zAxis.y) > 0.85) _up.set(0, 0, -1);
  else _up.set(0, 1, 0);

  _xAxis.crossVectors(_up, _zAxis).normalize();
  _yAxis.crossVectors(_zAxis, _xAxis).normalize();
  _basis.makeBasis(_xAxis, _yAxis, _zAxis);
  out.setFromRotationMatrix(_basis);

  if (rollDeg !== 0) {
    _qRoll.setFromAxisAngle(_zAxis, (rollDeg * Math.PI) / 180);
    out.premultiply(_qRoll);
  }
  return out;
}

/**
 * Gera a DecalGeometry no espaço local de `paintMesh` a partir de uma âncora
 * definida no espaço local de `root`.
 */
export function buildDecalGeometry(
  paintMesh: Mesh,
  root: Object3D,
  anchor: DecalAnchor,
): BufferGeometry {
  root.updateMatrixWorld(true);
  paintMesh.updateMatrixWorld(true);

  root.matrixWorld.decompose(_rootPos, _rootQuat, _rootScale);

  _pos
    .set(anchor.position[0], anchor.position[1], anchor.position[2])
    .applyMatrix4(root.matrixWorld);

  anchorQuaternion(anchor.normal, anchor.roll, _qLocal);
  _qWorld.copy(_rootQuat).multiply(_qLocal);
  _eulerWorld.setFromQuaternion(_qWorld, "XYZ");

  const avgScale =
    (Math.abs(_rootScale.x) + Math.abs(_rootScale.y) + Math.abs(_rootScale.z)) / 3 || 1;
  _sizeWorld.set(
    anchor.size[0] * avgScale,
    anchor.size[1] * avgScale,
    anchor.depth * avgScale,
  );

  const geo = new DecalGeometry(paintMesh, _pos, _eulerWorld, _sizeWorld);
  // DecalGeometry devolve vértices em world space; trazemos para o espaço local
  // de `paintMesh` para que `paintMesh.add(decalMesh)` acompanhe o avião.
  geo.applyMatrix4(_invPaint.copy(paintMesh.matrixWorld).invert());
  return geo;
}

/** Localiza o mesh principal de pintura do GLB (ignora procedural e decalques). */
function findGlbPaintMesh(root: Object3D): { mesh: Mesh; mat: MeshStandardMaterial } | null {
  let found: { mesh: Mesh; mat: MeshStandardMaterial } | null = null;
  root.traverse((obj) => {
    if (found || !(obj instanceof Mesh)) return;
    if (obj.userData[JET_DECAL_FLAG]) return;
    if (!obj.userData.jetPaint) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof MeshStandardMaterial && isPaintMaterial(obj, mat)) {
        found = { mesh: obj, mat };
        return;
      }
    }
  });
  return found;
}

/**
 * Aplica os decalques escolhidos no mesh de pintura GLB da aeronave.
 * Devolve `dispose()` que remove os meshes e libera os materiais (geometrias
 * cacheadas permanecem prontas para reutilização).
 */
export function applyJetDecals(
  root: Object3D,
  aircraft: Aircraft,
  decals: readonly JetDecalLook[],
  customAnchors?: Partial<Record<DecalSlotId, readonly DecalAnchor[]>>,
): () => void {
  if (!decals.length) return () => {};
  const target = findGlbPaintMesh(root);
  if (!target) return () => {};

  const { mesh: paintMesh, mat: paintMat } = target;
  const anisotropy = paintMat.map?.anisotropy ?? 4;
  const created: { mesh: Mesh; ownedGeo: boolean }[] = [];

  for (const look of decals) {
    if (!look.image) continue;
    const anchors = customAnchors
      ? (customAnchors[look.slot] ?? [])
      : aircraftDecalAnchors(aircraft, look.slot);
    if (!anchors.length) continue;

    const map = decalTexture(look.image, anisotropy);
    const color = look.tint ? new Color(look.tint) : new Color(0xffffff);

    for (let side = 0; side < anchors.length; side++) {
      const anchor = anchors[side]!;
      let geo: BufferGeometry;
      let ownedGeo = false;

      if (customAnchors) {
        geo = buildDecalGeometry(paintMesh, root, anchor);
        ownedGeo = true;
      } else {
        const key = `${aircraft}:${look.slot}:${side}`;
        const cached = geoCache.get(key);
        if (cached) {
          geo = cached;
        } else {
          geo = buildDecalGeometry(paintMesh, root, anchor);
          geoCache.set(key, geo);
        }
      }

      if (!geo.getAttribute("position") || geo.getAttribute("position").count === 0) {
        if (ownedGeo) geo.dispose();
        continue;
      }

      const mat = new MeshStandardMaterial({
        name: `Decal:${look.slot}:${side}`,
        map,
        color,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        metalness: paintMat.metalness,
        roughness: paintMat.roughness,
      });

      const decalMesh = new Mesh(geo, mat);
      decalMesh.name = `Decal_${look.slot}_${side}`;
      decalMesh.userData[JET_DECAL_FLAG] = true;
      decalMesh.renderOrder = 1;
      paintMesh.add(decalMesh);
      created.push({ mesh: decalMesh, ownedGeo });
    }
  }

  return () => {
    for (const item of created) {
      item.mesh.removeFromParent();
      if (item.ownedGeo) item.mesh.geometry.dispose();
      const mats = Array.isArray(item.mesh.material)
        ? item.mesh.material
        : [item.mesh.material];
      for (const m of mats) m.dispose();
    }
  };
}

/** Limpa o cache de geometrias (útil em testes). */
export function clearDecalGeometryCache(): void {
  for (const geo of geoCache.values()) geo.dispose();
  geoCache.clear();
}
