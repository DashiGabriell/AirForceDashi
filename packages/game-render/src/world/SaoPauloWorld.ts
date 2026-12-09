import {
  SP_BUILDING_PALETTE,
  SP_CLOUD_DECK,
  SP_CONCRETE_RGB,
  SP_ESTAIADA_LEG,
  SP_POLE,
  SP_MESH_STRIDE,
  SP_PLACES,
  SP_START_ALT,
  SP_WATER_RGB,
  DayClock,
  buildSpAabbs,
  buildSpApron,
  buildSpBoxMatrices,
  buildSpBuildingMatrices,
  buildSpEstaiada,
  buildSpPoleMatrices,
  buildSpRunwayArrays,
  spBeamMatrix,
  buildSpRoadGeometry,
  buildSpTerrainArrays,
  buildSpWaterArrays,
  nearestPlace,
  sampleSpSurface,
  sampleSpWater,
  spBoxAabbs,
  spFloor,
  spRadarWaterPolys,
  spRoadProfile,
  type BuildingAabb,
  type DayPhase,
  type RadarPoly,
  type SpTerrainData,
  type SpWaterMesh,
  type StreamMotion,
} from "@afd/game-core";
import type { QualityProfile } from "@afd/shared-types";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedMesh,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  type Material,
  type Object3D,
  Scene,
} from "three";
import { CloudField } from "./CloudField";
import type { SurfaceHit } from "./ConstructionHit";
import { createSaoPauloBuildingMaterial } from "./SaoPauloBuildingMaterial";
import { buildCableLines } from "./MetropolitanBlockoutMesh";
import { createSaoPauloRoadMaterial } from "./SaoPauloRoadMaterial";
import { createSaoPauloRunwayMaterial } from "./SaoPauloRunwayMaterial";
import { loadSaoPaulo } from "./SaoPauloTerrainLoader";
import { createSaoPauloTerrainMaterial } from "./SaoPauloTerrainMaterial";
import { createSaoPauloWaterMaterial, updateSaoPauloWater, type SaoPauloWaterMaterial } from "./SaoPauloWaterMaterial";
import { SkySystem } from "./SkySystem";
import type { WorldFrameInfo } from "./WorldSystem";

/** Lado das células de busca de colisão (m). */
const COLLISION_CELL = 1000;

/** Prédios, tabuleiros e pilares como AABB numa grade de 1 km (padrão do BlockoutBuildings). */
export class SaoPauloBuildings {
  private aabbs: BuildingAabb[] = [];
  private readonly cells = new Map<string, BuildingAabb[]>();

  replace(aabbs: BuildingAabb[]): void {
    this.aabbs = aabbs;
    this.cells.clear();
    for (const a of aabbs) {
      const i0 = Math.floor((a.cx - a.hx) / COLLISION_CELL);
      const i1 = Math.floor((a.cx + a.hx) / COLLISION_CELL);
      const j0 = Math.floor((a.cz - a.hz) / COLLISION_CELL);
      const j1 = Math.floor((a.cz + a.hz) / COLLISION_CELL);
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = `${i},${j}`;
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push(a);
        }
      }
    }
  }

  getCollisionAabbs(origin?: { x: number; z: number }, radius?: number): BuildingAabb[] {
    if (!origin || radius === undefined) return this.aabbs;
    const i0 = Math.floor((origin.x - radius) / COLLISION_CELL);
    const i1 = Math.floor((origin.x + radius) / COLLISION_CELL);
    const j0 = Math.floor((origin.z - radius) / COLLISION_CELL);
    const j1 = Math.floor((origin.z + radius) / COLLISION_CELL);
    const seen = new Set<BuildingAabb>();
    const out: BuildingAabb[] = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        for (const a of this.cells.get(`${i},${j}`) ?? []) {
          if (seen.has(a)) continue;
          seen.add(a);
          if (Math.abs(a.cx - origin.x) <= radius + a.hx && Math.abs(a.cz - origin.z) <= radius + a.hz) out.push(a);
        }
      }
    }
    return out;
  }

  /** Prédios de São Paulo não são destruídos. */
  hideBuilding(_id: string): void {}
}

/** Sem construções com acerto por segmento: pontes colidem pelos AABBs. */
class EmptyConstructions {
  segment(_ax: number, _ay: number, _az: number, _bx: number, _by: number, _bz: number): SurfaceHit | null {
    return null;
  }
}

function meshFromArrays(
  name: string,
  a: { positions: Float32Array; colors?: Float32Array; normals?: Float32Array; indices: Uint32Array },
  material: Material,
): Mesh {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(a.positions, 3));
  if (a.colors) g.setAttribute("color", new BufferAttribute(a.colors, 3));
  g.setIndex(new BufferAttribute(a.indices, 1));
  if (a.normals) g.setAttribute("normal", new BufferAttribute(a.normals, 3));
  else g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new Mesh(g, material);
  m.name = name;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  return m;
}

/** Poste: mastro, braço e luminária num BufferGeometry só (braço para local +x). */
function buildPoleGeometry(): BufferGeometry {
  const H = SP_POLE.height;
  const A = SP_POLE.arm;
  const parts = [
    new BoxGeometry(0.3, H, 0.3).translate(0, H / 2, 0),
    new BoxGeometry(A, 0.2, 0.2).translate(A / 2, H - 0.3, 0),
    new BoxGeometry(0.9, 0.18, 0.45).translate(A - 0.3, H - 0.48, 0),
  ];
  let count = 0;
  for (const p of parts) count += p.getAttribute("position").count;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const idx: number[] = [];
  let off = 0;
  for (const p of parts) {
    pos.set(p.getAttribute("position").array as Float32Array, off * 3);
    nrm.set(p.getAttribute("normal").array as Float32Array, off * 3);
    const ia = p.getIndex()!.array;
    for (let i = 0; i < ia.length; i++) idx.push(ia[i]! + off);
    off += p.getAttribute("position").count;
    p.dispose();
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("normal", new BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

function waterMesh(name: string, w: SpWaterMesh, mat: SaoPauloWaterMaterial): Mesh | null {
  if (w.indices.length === 0) return null;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(w.positions, 3));
  g.setAttribute("aFlow", new BufferAttribute(w.flow, 2));
  g.setIndex(new BufferAttribute(w.indices, 1));
  g.computeBoundingSphere();
  const m = new Mesh(g, mat);
  m.name = name;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  return m;
}

/**
 * São Paulo real, 40 × 40 km (docs/SaoPaulo/todo-sao-paulo.md): relevo do
 * Copernicus, rios e lagos com água animada, avenidas com faixas, pontes e
 * viadutos com pilares, e os prédios altos do OSM. Céu de meio-dia fixo.
 */
export class SaoPauloWorld {
  readonly buildings = new SaoPauloBuildings();
  readonly constructions = new EmptyConstructions();
  readonly clouds: CloudField;
  readonly sky: SkySystem;
  /** Meio-dia fixo: o relógio não avança. */
  readonly clock = new DayClock(12);
  /** Contorno dos rios e lagos para o radar; null até o terreno carregar. */
  radarCoast: RadarPoly[] | null = null;
  private readonly scene: Scene;
  private readonly stride: number;
  private readonly quality: QualityProfile;
  private terrain: SpTerrainData | null = null;
  private readonly objects: Object3D[] = [];
  private readonly materials: Material[] = [];
  private readonly waterMats: SaoPauloWaterMaterial[] = [];
  private loading: Promise<void> | null = null;
  private disposed = false;

  constructor(scene: Scene, quality: QualityProfile = "medium") {
    this.scene = scene;
    this.quality = quality;
    this.stride = SP_MESH_STRIDE[quality];
    this.sky = new SkySystem(scene, { dayHaze: 0x9fb9d6, vivid: 0.75 });
    this.clouds = new CloudField({ clusters: 24, deck: SP_CLOUD_DECK, fixedDensity: 0.45, windAngle: 0.55 });
    scene.add(this.clouds.group);
  }

  /** Chão sob o jato: superfície desenhada ou água. Antes de carregar, bem abaixo da partida. */
  sampleFloor = (x: number, z: number): number =>
    this.terrain ? spFloor(this.terrain, x, z, this.stride) : SP_START_ALT - 600;

  /** Rios e represas: a lâmina d'água fica acima do terreno. */
  waterAt = (x: number, z: number): boolean =>
    !!this.terrain &&
    sampleSpWater(this.terrain, x, z) > sampleSpSurface(this.terrain, x, z, this.stride);

  async warm(wx: number, wz: number, _motion?: StreamMotion, onProgress?: (t: number) => void): Promise<void> {
    if (!this.terrain) {
      this.loading ??= this.build(onProgress);
      await this.loading;
    }
    this.sky.update(this.clock, wx, wz, SP_START_ALT);
    this.clouds.seed(wx, wz);
    onProgress?.(1);
  }

  private add(o: Object3D): void {
    this.scene.add(o);
    this.objects.push(o);
  }

  private async build(onProgress?: (t: number) => void): Promise<void> {
    const times: Record<string, number> = {};
    let t0 = performance.now();
    const mark = (k: string) => {
      const now = performance.now();
      times[k] = Math.round(now - t0);
      t0 = now;
    };
    onProgress?.(0.05);
    // Ruas no chão: fora da qualidade low (16 MB de textura).
    const data = await loadSaoPaulo({ streets: this.quality !== "low" });
    // O mundo pode ter sido descartado durante o download (StrictMode, troca de mapa):
    // daqui em diante tudo é síncrono, então basta conferir uma vez.
    if (this.disposed) return;
    mark("download");
    onProgress?.(0.5);
    const t = data.terrain;
    const stride = this.stride;
    const surface = (x: number, z: number) => sampleSpSurface(t, x, z, stride);

    // Terreno e avental.
    const groundMat = createSaoPauloTerrainMaterial(data.streets);
    this.materials.push(groundMat);
    this.add(meshFromArrays("SaoPauloTerrain", buildSpTerrainArrays(t, stride), groundMat));
    this.add(meshFromArrays("SaoPauloApron", buildSpApron(t, stride), groundMat));
    this.radarCoast = spRadarWaterPolys(t);
    mark("terreno");
    onProgress?.(0.6);

    // Água.
    const water = buildSpWaterArrays(t);
    const riverMat = createSaoPauloWaterMaterial(SP_WATER_RGB.river);
    const lakeMat = createSaoPauloWaterMaterial(SP_WATER_RGB.lake);
    this.waterMats.push(riverMat, lakeMat);
    this.materials.push(riverMat, lakeMat);
    const rivers = waterMesh("SaoPauloRivers", water.river, riverMat);
    const lakes = waterMesh("SaoPauloLakes", water.lake, lakeMat);
    if (rivers) this.add(rivers);
    if (lakes) this.add(lakes);
    mark("água");
    onProgress?.(0.75);

    // Vias, pontes, muros e pilares.
    const roadGeo = buildSpRoadGeometry(
      data.roads,
      { surface, profile: (x, z) => spRoadProfile(t, x, z, stride) },
      data.water.walls,
    );
    const roadMat = createSaoPauloRoadMaterial();
    this.materials.push(roadMat);
    for (const s of roadGeo.sectors) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(s.positions, 3));
      g.setAttribute("normal", new BufferAttribute(s.normals, 3));
      g.setAttribute("aRoad", new BufferAttribute(s.road, 2));
      g.setAttribute("aLane", new BufferAttribute(s.lane, 4));
      g.setAttribute("aMark", new BufferAttribute(s.mark, 1));
      g.setIndex(new BufferAttribute(s.indices, 1));
      g.computeBoundingSphere();
      const m = new Mesh(g, roadMat);
      m.name = `SaoPauloRoads-${s.sector}`;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.add(m);
    }
    const unitBox = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    if (roadGeo.piers.length) {
      const pierMat = new MeshLambertMaterial({ color: new Color(SP_CONCRETE_RGB) });
      this.materials.push(pierMat);
      const piers = new InstancedMesh(unitBox.clone(), pierMat, roadGeo.piers.length);
      piers.name = "SaoPauloPiers";
      piers.instanceMatrix.array.set(buildSpBoxMatrices(roadGeo.piers));
      piers.instanceMatrix.needsUpdate = true;
      piers.computeBoundingSphere();
      piers.frustumCulled = false;
      this.add(piers);
    }
    // Postes das vias expressas (B5): um InstancedMesh só (orçamento de chamadas).
    // Fora da qualidade `low`.
    if (roadGeo.poles.length && this.quality !== "low") {
      const poleGeo = buildPoleGeometry();
      const poleMat = new MeshLambertMaterial({ color: 0x8b8e92 });
      this.materials.push(poleMat);
      const poles = new InstancedMesh(poleGeo, poleMat, roadGeo.poles.length);
      poles.name = "SaoPauloPoles";
      poles.instanceMatrix.array.set(buildSpPoleMatrices(roadGeo.poles));
      poles.instanceMatrix.needsUpdate = true;
      poles.computeBoundingSphere();
      poles.frustumCulled = false;
      this.add(poles);
    }

    // Pistas dos aeroportos (B4).
    if (data.runways.length) {
      const rw = buildSpRunwayArrays(data.runways);
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(rw.positions, 3));
      g.setAttribute("normal", new BufferAttribute(rw.normals, 3));
      g.setAttribute("aRw", new BufferAttribute(rw.rw, 3));
      g.setAttribute("aRwInfo", new BufferAttribute(rw.info, 4));
      g.setIndex(new BufferAttribute(rw.indices, 1));
      g.computeBoundingSphere();
      const rwMat = createSaoPauloRunwayMaterial();
      this.materials.push(rwMat);
      const m = new Mesh(g, rwMat);
      m.name = "SaoPauloRunways";
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.add(m);
    }

    // Ponte Estaiada (B2): mastro em X e estais.
    const estaiada = buildSpEstaiada(data.roads, roadGeo.decks, surface);
    if (estaiada) {
      const mastMat = new MeshLambertMaterial({ color: 0xeeeeea });
      this.materials.push(mastMat);
      const mast = new InstancedMesh(unitBox.clone(), mastMat, estaiada.legs.length);
      mast.name = "SaoPauloEstaiadaMast";
      estaiada.legs.forEach((l, i) => mast.instanceMatrix.array.set(spBeamMatrix(l.a, l.b, SP_ESTAIADA_LEG), i * 16));
      mast.instanceMatrix.needsUpdate = true;
      mast.computeBoundingSphere();
      mast.frustumCulled = false;
      this.add(mast);
      const stays: LineSegments = buildCableLines(estaiada.cables);
      stays.name = "SaoPauloEstaiadaStays";
      this.materials.push(stays.material as Material);
      this.add(stays);
    }
    mark("vias");
    onProgress?.(0.85);

    // Prédios.
    if (data.buildings.length) {
      const bMat = createSaoPauloBuildingMaterial();
      this.materials.push(bMat);
      const inst = new InstancedMesh(unitBox.clone(), bMat, data.buildings.length);
      inst.name = "SaoPauloBuildings";
      inst.instanceMatrix.array.set(buildSpBuildingMatrices(data.buildings, surface));
      inst.instanceMatrix.needsUpdate = true;
      const c = new Color();
      for (let i = 0; i < data.buildings.length; i++) inst.setColorAt(i, c.setHex(SP_BUILDING_PALETTE[i % SP_BUILDING_PALETTE.length]!));
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.frustumCulled = false;
      this.add(inst);
    }
    unitBox.dispose();

    // Colisão: prédios, peças de tabuleiro e pilares.
    this.buildings.replace([
      ...buildSpAabbs(data.buildings, surface),
      ...spBoxAabbs(roadGeo.decks, "sp-d"),
      ...spBoxAabbs(roadGeo.piers, "sp-p"),
      ...(estaiada?.aabbs ?? []),
    ]);
    mark("prédios");
    this.terrain = t;
    console.info(
      `[São Paulo] warm (ms) ${JSON.stringify(times)} · vias ${roadGeo.vertexCount} vértices, ` +
        `água ${(water.river.positions.length + water.lake.positions.length) / 3} vértices, ` +
        `${roadGeo.piers.length} pilares, ${roadGeo.poles.length} postes, ${data.runways.length} pistas, ` +
        `${data.buildings.length} prédios, Estaiada ${estaiada ? "sim" : "não"}, ruas no chão ${data.streets ? "sim" : "não"}`,
    );
  }

  update(dt: number, wx: number, wz: number, wy = SP_START_ALT, _motion?: StreamMotion): WorldFrameInfo {
    this.sky.update(this.clock, wx, wz, wy);
    this.clouds.update(
      dt,
      wx,
      wz,
      this.clock.dayFactor,
      this.clock.sunDir,
      { color: this.sky.fogTint, near: 6000, far: 14000 },
      { phase: this.clock.phase, duskFactor: this.clock.duskFactor, dawnFactor: this.clock.dawnFactor, altitude: wy },
    );
    for (const m of this.waterMats) updateSaoPauloWater(m, dt, this.clock.sunDir, this.sky.fogTint, this.clock.dayFactor);
    const phase: DayPhase = this.clock.phase;
    return {
      place: nearestPlace(wx, wz, SP_PLACES),
      dayFactor: this.clock.dayFactor,
      hour: this.clock.hour,
      phase,
      radarContacts: [],
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const o of this.objects) {
      this.scene.remove(o);
      if (o instanceof Mesh) o.geometry.dispose();
      if (o instanceof InstancedMesh) o.dispose();
      if (o instanceof LineSegments) o.geometry.dispose();
    }
    this.objects.length = 0;
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
    this.waterMats.length = 0;
    this.scene.remove(this.clouds.group);
    this.clouds.dispose();
    this.sky.dispose();
  }
}
