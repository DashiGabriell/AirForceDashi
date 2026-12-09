import {
  metroRadarCoastPolys,
  type RadarPoly,
  BUILDING_COLLISION_XZ,
  CRUISE_ALT,
  DayClock,
  METRO_CIRCLE_R,
  METRO_EDGE_BAND,
  WATER_LEVEL,
  buildBridgeStays,
  buildMetroAdSlots,
  buildMetroCity,
  rasterizeMetroRoads,
  footprintHalfExtents,
  isThroughGate,
  sampleMetroHeight,
  type BuildingAabb,
  type DayPhase,
  type GatePoint,
  type MetroBuilding,
  type MetroTerrainData,
  type MetroTree,
  type PlaceOfInterest,
  type StreamMotion,
} from "@afd/game-core";
import {
  DataTexture,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Scene,
} from "three";
import { RingField } from "../missions/RingField";
import { CloudField } from "./CloudField";
import type { SurfaceHit } from "./ConstructionHit";
import { buildCableLines, buildSlabMesh } from "./MetropolitanBlockoutMesh";
import { MetropolitanCityStream } from "./MetropolitanCityStream";
import { MetroAirTraffic } from "./MetroAirTraffic";
import { buildAdPanels } from "./MetroAdPanels";
import { loadMetroTerrain } from "./MetropolitanTerrainLoader";
import { buildMetroTerrainMesh } from "./MetropolitanTerrainMesh";
import { SkySystem } from "./SkySystem";
import type { WorldFrameInfo } from "./WorldSystem";

/** Side of the collision lookup cells, metres. */
const COLLISION_CELL = 1000;
/** Tree crowns collide as a box this share of their radius. */
const TREE_COLLISION = 0.6;

/**
 * Blockout volumes and tree clumps as collision boxes, bucketed in 1 km cells
 * so a query near the jet only scans the cells it touches. Bases follow the ground.
 */
class BlockoutBuildings {
  private aabbs: BuildingAabb[] = [];
  private readonly cells = new Map<string, BuildingAabb[]>();

  replace(buildings: readonly MetroBuilding[], trees: readonly MetroTree[] = []): void {
    this.aabbs = buildings.map((b) => {
      const { hx, hz } = footprintHalfExtents(b);
      return {
        id: b.id,
        cx: b.x,
        cy: b.base + b.h * 0.5,
        cz: b.z,
        hx: hx * BUILDING_COLLISION_XZ,
        hy: b.h * 0.5,
        hz: hz * BUILDING_COLLISION_XZ,
      };
    });
    for (const t of trees) {
      this.aabbs.push({
        id: t.id,
        cx: t.x,
        cy: t.base + t.h * 0.5,
        cz: t.z,
        hx: t.r * TREE_COLLISION,
        hy: t.h * 0.5,
        hz: t.r * TREE_COLLISION,
      });
    }
    this.cells.clear();
    for (const a of this.aabbs) {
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

  getCollisionAabbs(
    origin?: { x: number; z: number },
    radius?: number,
  ): BuildingAabb[] {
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
          if (
            Math.abs(a.cx - origin.x) <= radius + a.hx &&
            Math.abs(a.cz - origin.z) <= radius + a.hz
          ) {
            out.push(a);
          }
        }
      }
    }
    return out;
  }

  hideBuilding(_id: string): void {}
}

/** No authored constructions beyond the blockout volumes. */
class EmptyConstructions {
  segment(
    _ax: number,
    _ay: number,
    _az: number,
    _bx: number,
    _by: number,
    _bz: number,
  ): SurfaceHit | null {
    return null;
  }
}

/**
 * Metropolitan world: the real 58 km terrain painted by area, the
 * blockouts of all eight regions standing on it (streamed by 4 × 4 km sector,
 * with HLOD far away), the three bridges over the canals, the 12-gate
 * CheckPoint course, and a clear midday sky.
 * Terrain and buildings load in warm().
 */
export class MetropolitanWorld {
  readonly buildings = new BlockoutBuildings();
  readonly constructions = new EmptyConstructions();
  readonly clouds: CloudField;
  /** Fixed band over the circular edge; fades in as the jet approaches. */
  private readonly edgeClouds: CloudField;
  readonly sky: SkySystem;
  /** Locked at midday (clear blue sky). The clock does not advance. */
  readonly clock = new DayClock(12);
  private readonly scene: Scene;
  private terrain: MetroTerrainData | null = null;
  /** Coast and canal outlines for the free-flight radar; null until the terrain loads. */
  radarCoast: RadarPoly[] | null = null;
  private terrainMesh: Mesh | null = null;
  private readonly blockoutMeshes: InstancedMesh[] = [];
  /** Sector streaming of volumes and trees; null until the terrain loads. */
  private city: MetropolitanCityStream | null = null;
  private stays: LineSegments | null = null;
  private ads: InstancedMesh | null = null;
  /** Airliners landing and taking off in the background (B11). No collision, no radar. */
  private readonly traffic = new MetroAirTraffic();
  /** CheckPoint course shown in free flight. Gates light up in order as the jet passes. */
  private readonly rings = new RingField();
  private gates: GatePoint[] = [];
  private gateIndex = 0;
  private courseDoneFor = 0;
  /** True while the real CheckPoint mode drives the same gates. */
  private checkpointActive = false;

  constructor(scene: Scene) {
    this.scene = scene;
    scene.add(this.rings.group);
    scene.add(this.traffic.group);
    this.sky = new SkySystem(scene, { dayHaze: 0x86bdf2, vivid: 0.9 });
    this.clouds = new CloudField({
      clusters: 24,
      deck: { min: 5500, max: 7000 },
      fixedDensity: 0.55,
      windAngle: 0.55,
    });
    scene.add(this.clouds.group);
    this.edgeClouds = new CloudField({
      clusters: 48,
      maxMasses: 48,
      ring: { radius: METRO_CIRCLE_R, band: METRO_EDGE_BAND },
      deck: { min: 5200, max: 6800 },
      fixedDensity: 0.7,
      windAngle: 0.55,
    });
    scene.add(this.edgeClouds.group);
  }

  /** Ground height under the jet. Sea level until the terrain has loaded. */
  sampleFloor = (x: number, z: number): number =>
    this.terrain ? sampleMetroHeight(this.terrain, x, z) : WATER_LEVEL;

  /** Mar e baía: terreno abaixo do nível da água. */
  waterAt = (x: number, z: number): boolean =>
    !this.terrain || sampleMetroHeight(this.terrain, x, z) < WATER_LEVEL - 0.5;

  /** The authored 12-gate course, shared with the CheckPoint mode. */
  checkpointGates(): readonly GatePoint[] {
    return this.gates;
  }

  /**
   * CheckPoint mode uses the same gates with its own HUD and timing, so the
   * decorative free-flight course hides and stops advancing.
   */
  setCheckpointActive(active: boolean): void {
    this.checkpointActive = active;
    this.rings.group.visible = !active;
  }

  async warm(
    wx: number,
    wz: number,
    _motion?: StreamMotion,
    onProgress?: (t: number) => void,
  ): Promise<void> {
    if (!this.terrain) {
      onProgress?.(0.05);
      const terrain = await loadMetroTerrain();
      this.terrain = terrain;
      this.radarCoast = metroRadarCoastPolys(terrain);
      onProgress?.(0.6);
      const city = buildMetroCity(terrain);
      this.terrainMesh = buildMetroTerrainMesh(terrain, undefined, rasterizeMetroRoads(city.roads));
      this.scene.add(this.terrainMesh);

      this.gates = city.gates;
      this.rings.setGates(this.gates);
      this.gateIndex = 0;
      this.city = new MetropolitanCityStream(this.scene, city.buildings, city.trees);
      this.city.update(wx, wz);
      this.blockoutMeshes.push(
        buildSlabMesh(
          "MetropolitanPavement",
          city.slabs.filter((s) => s.kind !== "marking"),
          1,
        ),
        buildSlabMesh(
          "MetropolitanMarkings",
          city.slabs.filter((s) => s.kind === "marking"),
          2,
        ),
      );
      for (const mesh of this.blockoutMeshes) this.scene.add(mesh);
      // Ad panels sit on landmarks, which are always loaded, so they never stream.
      this.ads = buildAdPanels(buildMetroAdSlots(city.buildings));
      this.scene.add(this.ads);
      this.stays = buildCableLines(buildBridgeStays(city.bridges));
      this.scene.add(this.stays);
      this.buildings.replace(city.buildings, city.trees);
      onProgress?.(0.9);
    }
    this.sky.update(this.clock, wx, wz, CRUISE_ALT);
    this.clouds.seed(wx, wz);
    this.edgeClouds.seed(wx, wz);
    onProgress?.(1);
  }

  update(
    dt: number,
    wx: number,
    wz: number,
    wy = CRUISE_ALT,
    _motion?: StreamMotion,
  ): WorldFrameInfo {
    this.sky.update(this.clock, wx, wz, wy);
    this.city?.update(wx, wz);
    this.traffic.update(dt);
    this.updateCourse(dt, wx, wy, wz);
    this.clouds.update(
      dt,
      wx,
      wz,
      this.clock.dayFactor,
      this.clock.sunDir,
      {
        color: this.sky.fogTint,
        near: 5200,
        far: 12000,
      },
      {
        phase: this.clock.phase,
        duskFactor: this.clock.duskFactor,
        dawnFactor: this.clock.dawnFactor,
        altitude: wy,
      },
    );
    this.edgeClouds.update(
      dt,
      wx,
      wz,
      this.clock.dayFactor,
      this.clock.sunDir,
      {
        color: this.sky.fogTint,
        near: 5200,
        far: 12000,
      },
      {
        phase: this.clock.phase,
        duskFactor: this.clock.duskFactor,
        dawnFactor: this.clock.dawnFactor,
        altitude: wy,
      },
    );
    const place: PlaceOfInterest | null = null;
    const phase: DayPhase = this.clock.phase;
    return {
      place,
      dayFactor: this.clock.dayFactor,
      hour: this.clock.hour,
      phase,
      radarContacts: [],
    };
  }

  /** After the last gate the course stays lit for a few seconds, then resets. */
  private updateCourse(dt: number, x: number, y: number, z: number): void {
    if (this.checkpointActive || this.gates.length === 0) return;
    if (this.gateIndex >= this.gates.length) {
      this.courseDoneFor += dt;
      if (this.courseDoneFor > 6) {
        this.gateIndex = 0;
        this.courseDoneFor = 0;
      }
    } else if (isThroughGate(this.gates[this.gateIndex]!, { x, y, z })) {
      this.gateIndex++;
    }
    this.rings.update(this.gateIndex, dt);
  }

  dispose(): void {
    this.scene.remove(this.rings.group);
    this.rings.dispose();
    this.clouds.dispose();
    this.edgeClouds.dispose();
    this.sky.dispose();
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      (this.terrainMesh.material as MeshLambertMaterial).dispose();
      (this.terrainMesh.userData.roadTexture as DataTexture | undefined)?.dispose();
    }
    this.city?.dispose();
    if (this.ads) {
      this.scene.remove(this.ads);
      this.ads.geometry.dispose();
      const mat = this.ads.material as MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.ads.dispose();
    }
    this.scene.remove(this.traffic.group);
    this.traffic.dispose();
    if (this.stays) {
      this.scene.remove(this.stays);
      this.stays.geometry.dispose();
      (this.stays.material as LineBasicMaterial).dispose();
    }
    for (const mesh of this.blockoutMeshes) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      (mesh.material as MeshLambertMaterial).dispose();
      mesh.dispose();
    }
  }
}
