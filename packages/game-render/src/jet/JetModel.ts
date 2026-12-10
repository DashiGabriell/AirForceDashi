import { jetSkinById, jetSkinFor, onJetSkinsChanged } from "@afd/game-core";
import { Aircraft } from "@afd/shared-types";
import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
} from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { applyJetDecals, JET_DECAL_FLAG, type JetDecalLook } from "./JetDecals";
import { createJetMesh } from "./JetMesh";

/** Served from `apps/web/public/models`. */
export const F22_MODEL_URL = "/models/f22_game.glb";
export const F15_MODEL_URL = "/models/f15_game.glb";
export const F16_MODEL_URL = "/models/f16_game.glb";
export const FA18_MODEL_URL = "/models/fa18_game.glb";
export const TYPHOON_MODEL_URL = "/models/typhoon_game.glb";
export const RAFALE_MODEL_URL = "/models/rafale_game.glb";
export const SU35_MODEL_URL = "/models/su35_game.glb";
export const F35_MODEL_URL = "/models/f35_game.glb";
export const F14_MODEL_URL = "/models/f14_game.glb";
export const GRIPEN_MODEL_URL = "/models/gripen_game.glb";
export const MIRAGE2000_MODEL_URL = "/models/mirage2000_game.glb";
export const F2_MODEL_URL = "/models/f2_game.glb";
export const MIG29_MODEL_URL = "/models/mig29_game.glb";
export const MIG35_MODEL_URL = "/models/mig35_game.glb";
export const SU57_MODEL_URL = "/models/su57_game.glb";
export const YF23_MODEL_URL = "/models/yf23_game.glb";
export const F4_MODEL_URL = "/models/f4_game.glb";
export const SU34_MODEL_URL = "/models/su34_game.glb";
export const A10_MODEL_URL = "/models/a10_game.glb";
export const B2_MODEL_URL = "/models/b2_game.glb";
export const U2_MODEL_URL = "/models/u2_game.glb";

const MODEL_URL: Record<Aircraft, string> = {
  [Aircraft.F22_RAPTOR]: F22_MODEL_URL,
  [Aircraft.F15_EAGLE]: F15_MODEL_URL,
  [Aircraft.F16_FALCON]: F16_MODEL_URL,
  [Aircraft.FA18_SUPER_HORNET]: FA18_MODEL_URL,
  [Aircraft.TYPHOON]: TYPHOON_MODEL_URL,
  [Aircraft.RAFALE]: RAFALE_MODEL_URL,
  [Aircraft.SU35]: SU35_MODEL_URL,
  [Aircraft.F35_LIGHTNING]: F35_MODEL_URL,
  [Aircraft.F14_TOMCAT]: F14_MODEL_URL,
  [Aircraft.GRIPEN]: GRIPEN_MODEL_URL,
  [Aircraft.MIRAGE_2000]: MIRAGE2000_MODEL_URL,
  [Aircraft.F2]: F2_MODEL_URL,
  [Aircraft.MIG29]: MIG29_MODEL_URL,
  [Aircraft.MIG35]: MIG35_MODEL_URL,
  [Aircraft.SU57]: SU57_MODEL_URL,
  [Aircraft.YF23]: YF23_MODEL_URL,
  [Aircraft.F4_PHANTOM]: F4_MODEL_URL,
  [Aircraft.SU34]: SU34_MODEL_URL,
  [Aircraft.A10]: A10_MODEL_URL,
  [Aircraft.B2]: B2_MODEL_URL,
  [Aircraft.U2]: U2_MODEL_URL,
};

/**
 * Exhaust centre in the GLB frame; `y` defaults to the bbox centre line.
 * `builtIn`: the model already has its own nozzles, so no ring is added on top.
 */
type NozzleLayout = { twin: boolean; x: number; z: number; y?: number; builtIn?: boolean };

const NOZZLES: Record<Aircraft, NozzleLayout> = {
  [Aircraft.F22_RAPTOR]: { twin: true, x: 0.3, y: -0.48, z: 3.45, builtIn: true },
  [Aircraft.F15_EAGLE]: { twin: true, x: 0.38, y: -0.6, z: 3.93, builtIn: true },
  [Aircraft.F16_FALCON]: { twin: false, x: 0, z: 4.05 },
  [Aircraft.FA18_SUPER_HORNET]: { twin: true, x: 0.55, z: 4.15 },
  [Aircraft.TYPHOON]: { twin: true, x: 0.5, z: 4.1 },
  [Aircraft.RAFALE]: { twin: true, x: 0.5, z: 4.1 },
  [Aircraft.SU35]: { twin: true, x: 0.65, z: 4.2 },
  [Aircraft.F35_LIGHTNING]: { twin: false, x: 0, z: 4.1 },
  // Under the fins, between the tail booms.
  [Aircraft.F14_TOMCAT]: { twin: true, x: 0.6, y: -0.4, z: 4.2 },
  [Aircraft.GRIPEN]: { twin: false, x: 0, z: 4.05 },
  [Aircraft.MIRAGE_2000]: { twin: false, x: 0, z: 4.05 },
  [Aircraft.F2]: { twin: false, x: 0, z: 4.05 },
  [Aircraft.MIG29]: { twin: true, x: 0.55, z: 4.15 },
  [Aircraft.MIG35]: { twin: true, x: 0.55, z: 4.15 },
  [Aircraft.SU57]: { twin: true, x: 0.55, z: 4.2 },
  [Aircraft.YF23]: { twin: true, x: 0.83, y: -0.49, z: 3.91, builtIn: true },
  [Aircraft.F4_PHANTOM]: { twin: true, x: 0.5, z: 4.15 },
  [Aircraft.SU34]: { twin: true, x: 0.6, z: 4.2 },
  // Podded engines end ahead of the twin tail.
  [Aircraft.A10]: { twin: true, x: 0.8, y: 0.05, z: 2.9 },
  // On the trailing edge, beside the beaver tail.
  [Aircraft.B2]: { twin: true, x: 0.9, y: -0.1, z: 3.0 },
  [Aircraft.U2]: { twin: false, x: 0, y: -0.5, z: 4.2 },
};

// Gun muzzles live in game-core (the match server needs them too).
export { GUN_MOUNTS, type GunMount } from "@afd/game-core";

const PAINT_LENGTH = 9;
const _box = new Box3();
const _size = new Vector3();
const _center = new Vector3();
const _v = new Vector3();
const _tint = new Color();

const loadCache = new Map<Aircraft, Promise<GLTF>>();

function loadAircraftGlb(aircraft: Aircraft): Promise<GLTF> {
  const cached = loadCache.get(aircraft);
  if (cached) return cached;
  const url = MODEL_URL[aircraft];
  const promise = new Promise<GLTF>((resolve, reject) => {
    new GLTFLoader().load(url, resolve, undefined, (err) => {
      loadCache.delete(aircraft);
      reject(err);
    });
  });
  loadCache.set(aircraft, promise);
  return promise;
}

/** Meshes of a loaded glb airframe (one Meshy mesh = the whole paint). */
const JET_PAINT = "jetPaint";

export function isPaintMaterial(mesh: Mesh, mat: Material): boolean {
  if (mesh.userData[JET_DECAL_FLAG]) return false;
  if (mesh.userData[JET_PAINT]) return true;
  if (mat.name.toLowerCase().startsWith("paint")) return true;
  return mesh.name.toLowerCase().includes("airframe");
}

const skinTextures = new Map<string, Texture>();

/** Full-albedo skin, cached by url. glTF UVs: no flipY, sRGB color. */
function skinTexture(url: string, like: Texture | null): Texture {
  let tex = skinTextures.get(url);
  if (!tex) {
    tex = new TextureLoader().load(url);
    tex.flipY = false;
    tex.colorSpace = SRGBColorSpace;
    if (like) {
      tex.wrapS = like.wrapS;
      tex.wrapT = like.wrapT;
      tex.anisotropy = like.anisotropy;
    }
    skinTextures.set(url, tex);
  }
  return tex;
}

/**
 * Paint slot. Tint skins multiply the baked albedo (factory `#ffffff` keeps it);
 * texture skins swap the whole albedo, only on their own aircraft.
 */
export function applyJetSkin(root: Object3D, skinId: string, aircraft?: Aircraft): void {
  const skin = aircraft === undefined ? jetSkinById(skinId) : jetSkinFor(skinId, aircraft);
  _tint.setHex(skin.tint);
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof MeshStandardMaterial)) continue;
      if (!isPaintMaterial(obj, mat)) continue;
      const data = mat.userData as {
        skinBase?: Color;
        skinBaseMap?: Texture | null;
        skinBasePbr?: [number, number];
      };
      if (!data.skinBase) data.skinBase = mat.color.clone();
      if (data.skinBaseMap === undefined) data.skinBaseMap = mat.map;
      if (!data.skinBasePbr) data.skinBasePbr = [mat.metalness, mat.roughness];
      if (skin.texture && data.skinBaseMap) {
        mat.map = skinTexture(skin.texture, data.skinBaseMap);
        mat.color.set(0xffffff);
      } else {
        mat.map = data.skinBaseMap;
        mat.color.copy(data.skinBase).multiply(_tint);
      }
      // A glb keeps its own metal/roughness on factory and on texture skins without values.
      const keepPbr =
        skin.metalness === undefined || (obj.userData[JET_PAINT] && skin.id === "factory");
      mat.metalness = keepPbr ? data.skinBasePbr[0] : (skin.metalness ?? mat.metalness);
      mat.roughness = keepPbr ? data.skinBasePbr[1] : (skin.roughness ?? mat.roughness);
      mat.needsUpdate = true;
    }
  });
}

function clonePainted(src: Object3D): Object3D {
  const clone = src.clone(true);
  clone.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    obj.geometry = obj.geometry.clone();
    if (Array.isArray(obj.material)) obj.material = obj.material.map((mat) => mat.clone());
    else obj.material = obj.material.clone();
  });
  return clone;
}

/** Nose on local −Z, length ~9, centered. Safe if the glTF axis drifts. */
function alignAirframe(model: Object3D): void {
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  _box.getSize(_size);
  // The bake puts the fuselage on Z. X may still be the widest axis: span beats
  // length on the A-10, F-14, B-2 and U-2, so never swap X and Z here.
  if (_size.y >= _size.x && _size.y >= _size.z) model.rotateX(-Math.PI / 2);
  model.updateMatrixWorld(true);

  let z = 0;
  let n = 0;
  model.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    const pos = obj.geometry.getAttribute("position");
    if (!pos) return;
    for (let i = 0; i < pos.count; i += 12) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      z += _v.z;
      n += 1;
    }
  });
  if (n > 0 && z / n < 0) model.rotateY(Math.PI);
  model.updateMatrixWorld(true);

  _box.setFromObject(model);
  _box.getSize(_size);
  model.scale.multiplyScalar(PAINT_LENGTH / Math.max(_size.z, 0.001));
  model.updateMatrixWorld(true);
  _box.setFromObject(model);
  _box.getCenter(_center);
  model.position.sub(_center);
  model.updateMatrixWorld(true);
}

function addNozzles(root: Group, aircraft: Aircraft): void {
  const layout = NOZZLES[aircraft] ?? NOZZLES[Aircraft.F22_RAPTOR]!;
  if (layout.builtIn) return;
  const make = (name: string, x: number) => {
    // Dark metal throat ring — never a bright orange card behind the jet.
    const geo = new CylinderGeometry(0.2, 0.24, 0.32, 12, 1, true);
    geo.rotateX(Math.PI * 0.5);
    const mesh = new Mesh(
      geo,
      new MeshStandardMaterial({
        name: "Nozzle",
        color: 0x1c2026,
        emissive: 0x000000,
        emissiveIntensity: 0,
        metalness: 0.88,
        roughness: 0.32,
        side: DoubleSide,
      }),
    );
    mesh.name = name;
    mesh.position.set(x, layout.y ?? 0, layout.z);
    return mesh;
  };
  if (layout.twin) {
    addAirframePart(root, make("nozzleL", -layout.x));
    addAirframePart(root, make("nozzleR", layout.x));
  } else {
    addAirframePart(root, make("nozzleC", 0));
  }
}

/** Marks what this module puts under `root`, so swaps never drop the caller's children. */
const AIRFRAME_PART = "jetAirframePart";

function addAirframePart(root: Group, child: Object3D): void {
  child.userData[AIRFRAME_PART] = true;
  root.add(child);
}

/**
 * Removes only the airframe parts. The flight scene hangs its own children on
 * the same root (exhaust plume): they must survive the procedural → glb swap.
 */
function disposeContents(root: Group): void {
  for (const child of [...root.children]) {
    if (!child.userData[AIRFRAME_PART]) continue;
    root.remove(child);
    child.traverse((obj) => {
      if (!(obj instanceof Mesh)) return;
      if (!obj.userData[JET_DECAL_FLAG]) obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) mat.dispose();
    });
  }
}

function fillProcedural(root: Group, aircraft: Aircraft): void {
  disposeContents(root);
  const built = createJetMesh(aircraft);
  for (const child of [...built.children]) addAirframePart(root, child);
}

export interface FlightJetHandle {
  setSkin: (skinId: string) => void;
  setDecals: (decals: readonly JetDecalLook[]) => void;
  dispose: () => void;
}

/**
 * Puts a jet under `root` (procedural immediately, glb when it loads).
 * `setSkin` updates the Paint slot, including a model that finishes loading later.
 * `setDecals` projects decals onto the loaded glb airframe.
 */
export function attachFlightJet(
  root: Group,
  aircraft: Aircraft,
  skinId: string,
  onAirframe?: () => void,
  initialDecals: readonly JetDecalLook[] = [],
): FlightJetHandle {
  let cancelled = false;
  let skin = skinId;
  let decals: readonly JetDecalLook[] = initialDecals;
  let airframeReady = false;
  let disposeDecals: (() => void) | null = null;

  const syncDecals = () => {
    disposeDecals?.();
    disposeDecals = null;
    if (!cancelled && airframeReady && decals.length) {
      disposeDecals = applyJetDecals(root, aircraft, decals);
    }
  };

  fillProcedural(root, aircraft);
  applyJetSkin(root, skin, aircraft);
  // Skins publicadas chegam do servidor depois: reaplica quando o registro muda.
  const offSkins = onJetSkinsChanged(() => {
    if (!cancelled) {
      applyJetSkin(root, skin, aircraft);
      syncDecals();
    }
  });

  loadAircraftGlb(aircraft)
    .then((gltf) => {
      if (cancelled) return;
      const model = clonePainted(gltf.scene);
      model.name = "Airframe";
      model.traverse((obj) => {
        if (obj instanceof Mesh) obj.userData[JET_PAINT] = true;
      });
      alignAirframe(model);
      disposeDecals?.();
      disposeDecals = null;
      disposeContents(root);
      addAirframePart(root, model);
      addNozzles(root, aircraft);
      applyJetSkin(root, skin, aircraft);
      airframeReady = true;
      syncDecals();
      onAirframe?.();
    })
    .catch(() => {
      /* procedural Paint mesh stays flyable */
    });

  return {
    setSkin(next) {
      skin = next;
      applyJetSkin(root, skin, aircraft);
      syncDecals();
    },
    setDecals(next) {
      decals = next;
      syncDecals();
    },
    dispose() {
      cancelled = true;
      offSkins();
      disposeDecals?.();
      disposeDecals = null;
      disposeContents(root);
    },
  };
}
