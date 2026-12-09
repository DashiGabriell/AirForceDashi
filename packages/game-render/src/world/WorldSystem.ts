import {
  AIRBASE,
  CHUNK_RES,
  CONTROL_TOWER,
  DayClock,
  PACIFIC_MAP,
  approachCorridorChunks,
  buildCoastField,
  buildPlaces,
  nearestPlace,
  sampleHeight,
  solidFloor,
  WATER_LEVEL,
  type DayPhase,
  type MapDefinition,
  type PlaceOfInterest,
  type StreamMotion,
  type CoastField,
} from "@afd/game-core";
import { Color, Material, Mesh, Object3D, Scene } from "three";
import { applyRadialHorizon, HORIZON_FAR, HORIZON_NEAR } from "./radialHorizon";
import { AirbaseComplex } from "./AirbaseComplex";
import { AirTraffic } from "./AirTraffic";
import { BuildingField } from "./BuildingField";
import { CityHlod } from "./CityHlod";
import { CloudField } from "./CloudField";
import { ConstructionHit } from "./ConstructionHit";
import { ControlTower } from "./ControlTower";
import { HorizonSilhouette } from "./HorizonSilhouette";
import { PacificLandmarks } from "./PacificLandmarks";
import { SkySystem } from "./SkySystem";
import { TerrainStreamer } from "./TerrainStreamer";
import { VegetationField } from "./VegetationField";
import { WaterSurface } from "./WaterSurface";

export interface RadarContact {
  x: number;
  y: number;
  z: number;
  /** Nearest ground POI / primary cue. */
  primary?: boolean;
}

export interface WorldFrameInfo {
  place: PlaceOfInterest | null;
  dayFactor: number;
  /** Game hour 0..24 (1h = 1 real minute). */
  hour: number;
  phase: DayPhase;
  /** Free-flight / tourism radar contacts (POIs + traffic). */
  radarContacts: RadarContact[];
}

function fadeWithHorizon(root: Object3D, haze: Color): void {
  const seen = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      applyRadialHorizon(m, haze, HORIZON_NEAR, HORIZON_FAR, "afd-radial-horizon-v5-airbase");
    }
  });
}

/** Shoreline field per map, baked once per page (the heightfield never changes). */
const coastCache = new Map<string, CoastField>();
function coastFor(map: MapDefinition): CoastField {
  let field = coastCache.get(map.id);
  if (!field) {
    field = buildCoastField(map);
    coastCache.set(map.id, field);
  }
  return field;
}

/** A world on a baked heightfield map (Pacific today). Terrain queries go to `map`. */
export class WorldSystem {
  readonly map: MapDefinition;
  readonly terrain: TerrainStreamer;
  readonly buildings: BuildingField;
  readonly cityHlod: CityHlod;
  readonly vegetation: VegetationField;
  readonly clouds = new CloudField();
  readonly traffic = new AirTraffic();
  readonly sky: SkySystem;
  readonly clock = new DayClock();
  readonly places: ReturnType<typeof buildPlaces>;
  readonly tower = new ControlTower();
  readonly airbase = new AirbaseComplex();
  readonly constructions: ConstructionHit;
  /** Carrier, radar station and lighthouse (Pacific only). */
  readonly landmarks: PacificLandmarks | null;
  private readonly water: WaterSurface;
  private readonly horizon: HorizonSilhouette;
  private refreshAcc = 0;

  constructor(scene: Scene, map: MapDefinition = PACIFIC_MAP) {
    this.map = map;
    this.terrain = new TerrainStreamer(map);
    this.buildings = new BuildingField(map);
    this.cityHlod = new CityHlod(map);
    this.vegetation = new VegetationField(map);
    this.places = buildPlaces(map);
    this.sky = new SkySystem(scene);
    this.terrain.bindSky(this.sky.haze);
    this.buildings.bindSky(this.sky.haze);
    this.cityHlod.bindSky(this.sky.haze);
    this.vegetation.bindSky(this.sky.haze);
    this.water = new WaterSurface(this.sky.haze, {
      coast: coastFor(map),
      ...(map.airbase
        ? {
            airbase: {
              ...map.airbase,
              runwayLength: AIRBASE.runwayLength,
              runwayWidth: AIRBASE.runwayWidth,
            },
          }
        : {}),
    });
    this.horizon = new HorizonSilhouette(this.sky.haze, map);

    this.tower.group.position.set(
      CONTROL_TOWER.x,
      sampleHeight(CONTROL_TOWER.x, CONTROL_TOWER.z, map),
      CONTROL_TOWER.z,
    );
    this.airbase.group.position.set(
      AIRBASE.x,
      sampleHeight(AIRBASE.x, AIRBASE.z, map),
      AIRBASE.z,
    );
    // Base and tower dissolve with the terrain ring instead of hanging in the
    // air over the far ground; past it the ocean's stand-in land paints the pad.
    fadeWithHorizon(this.airbase.group, this.sky.haze);
    fadeWithHorizon(this.tower.group, this.sky.haze);
    scene.add(this.horizon.mesh);
    scene.add(this.terrain.group);
    scene.add(this.tower.group);
    scene.add(this.airbase.group);
    scene.add(this.cityHlod.mesh);
    scene.add(this.buildings.mesh);
    scene.add(this.buildings.houseMesh);
    scene.add(this.vegetation.group);
    scene.add(this.clouds.group);
    scene.add(this.traffic.group);
    scene.add(this.water.mesh);
    const roots: Object3D[] = [this.airbase.group, this.tower.group];
    this.landmarks = map.id === PACIFIC_MAP.id ? new PacificLandmarks(map) : null;
    if (this.landmarks) {
      const lm = this.landmarks;
      // Land pieces dissolve with the terrain ring; the carrier rides the
      // ocean, which draws to the horizon, so it stays.
      fadeWithHorizon(lm.radar, this.sky.haze);
      fadeWithHorizon(lm.lighthouse, this.sky.haze);
      scene.add(lm.carrier, lm.radar, lm.lighthouse);
      roots.push(lm.carrier, lm.radar, lm.lighthouse);
    }
    this.constructions = new ConstructionHit(roots);
  }

  /** Terrain and open water. Buildings are hit as meshes, not as columns. */
  sampleFloor = (x: number, z: number): number => solidFloor(x, z, this.map);

  /** Mar: terreno abaixo do nível da água. */
  waterAt = (x: number, z: number): boolean => sampleHeight(x, z, this.map) < WATER_LEVEL - 0.5;

  async warm(
    wx: number,
    wz: number,
    motion?: StreamMotion,
    onProgress?: (t: number) => void,
  ): Promise<void> {
    const report = (t: number) => onProgress?.(Math.min(1, Math.max(0, t)));
    // Horizon first so the skyline covers any remaining stream holes.
    this.horizon.warm(wx, wz);
    this.sky.update(this.clock, wx, wz, 400);
    report(0.08);
    // Second visit: pull ring from IndexedDB, then bake only the gaps.
    await this.terrain.hydrate(wx, wz, motion);
    report(0.22);
    await this.terrain.warmYielding(wx, wz, motion, (t) => report(0.22 + t * 0.48));
    const corridor = approachCorridorChunks(wx, wz, motion?.vx ?? 0, motion?.vz ?? 0, this.map);
    await this.terrain.ensureResolution(corridor, CHUNK_RES, (t) =>
      report(0.7 + t * 0.22),
    );
    this.buildings.update(wx, wz, true);
    this.cityHlod.update(wx, wz, true);
    this.vegetation.update(wx, wz, true);
    this.clouds.seed(wx, wz);
    report(1);
  }

  update(
    dt: number,
    wx: number,
    wz: number,
    wy = 400,
    motion?: StreamMotion,
  ): WorldFrameInfo {
    this.clock.tick(dt);
    this.sky.update(this.clock, wx, wz, wy);
    this.terrain.update(wx, wz, motion);
    this.horizon.update(dt, wx, wz, this.clock.dayFactor);
    this.buildings.setDayFactor(this.clock.dayFactor);
    this.refreshAcc += dt;
    if (this.refreshAcc > 0.2) {
      this.refreshAcc = 0;
      this.buildings.update(wx, wz);
      this.cityHlod.update(wx, wz);
      this.vegetation.update(wx, wz);
    }
    this.clouds.update(
      dt,
      wx,
      wz,
      this.clock.dayFactor,
      this.clock.sunDir,
      {
        color: this.sky.fogTint,
        near: this.sky.fogNear,
        far: this.sky.fogFar,
      },
      {
        phase: this.clock.phase,
        duskFactor: this.clock.duskFactor,
        dawnFactor: this.clock.dawnFactor,
        altitude: wy,
      },
    );
    this.traffic.update(dt, wx, wz);
    this.landmarks?.update(dt, this.clock.dayFactor);
    this.water.update(dt, wx, wz, this.clock.sunDir, this.clock.dayFactor, wy);

    // Installations are drawn as terrain linework on the HUD radar — only
    // airborne traffic remains as blips.
    const radarContacts: RadarContact[] = [];
    for (const t of this.traffic.contacts()) {
      radarContacts.push({ x: t.x, y: t.y, z: t.z });
    }

    return {
      place: nearestPlace(wx, wz, this.places),
      dayFactor: this.clock.dayFactor,
      hour: this.clock.hour,
      phase: this.clock.phase,
      radarContacts,
    };
  }

  dispose(): void {
    this.terrain.dispose();
    this.buildings.dispose();
    this.cityHlod.dispose();
    this.vegetation.dispose();
    this.clouds.dispose();
    this.traffic.dispose();
    this.sky.dispose();
    this.water.dispose();
    this.horizon.dispose();
    this.tower.dispose();
    this.airbase.dispose();
    this.landmarks?.dispose();
  }
}
