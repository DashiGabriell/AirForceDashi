export {
  Cam,
  PlayMode,
  Aircraft,
  type QualityProfile,
  type PerfSnapshot,
} from "@afd/shared-types";

export {
  WORLD_SIZE,
  MAP_SPAWN,
  CRUISE_ALT,
  WATER_LEVEL,
  MAX_ALT,
  SAFE_AGL,
  CRITICAL_AGL,
  CAUTION_AGL,
  BASE_SPEED,
  AB_MULT,
  INTERNAL_BASE_H,
} from "./constants";

export { Vec3, clamp, lerp, wrap, radToDeg } from "./math/vec3";
export { Basis } from "./math/basis";
export { Rng, timeSeed } from "./math/rng";
export * from "./ai/BotBrain";
export { FixedStepper } from "./sim/fixedStep";
export { basisToQuat, quatToBasis, type Quat } from "./math/quat";
export {
  JetSimulation,
  evaluateAltWarn,
  type JetTelemetry,
  type JetSimState,
  type JetKinematics,
  type AltWarnLevel,
} from "./jet/JetSimulation";
export {
  JetPredictor,
  RECONCILE_POS_EPS,
  type AuthoritativeJet,
  type ReconcileResult,
} from "./net/prediction";
export {
  DEFAULT_HANDLING,
  handlingFor,
  maxSpeedOf,
  type FlightHandling,
} from "./jet/flightHandling";
export {
  emptyInput,
  KeyboardFlightInput,
  TOUCH_FIRE_CODE,
  WEAPON_WHEEL_NOTCH,
  WEAPON_WHEEL_GAP_MS,
  type FlightInput,
} from "./input";
export {
  createSession,
  createFreeFlightSession,
  viewCamera,
  cycleCamera,
  type GameSession,
} from "./session";

export {
  CP_LEVEL_COUNT,
  CHECKPOINT_START,
  CHECKPOINT_FIRST_LEAD,
  checkpointDef,
  buildCheckpointPoints,
  gateIsFlat,
  type CheckpointDef,
  type GatePoint,
} from "./missions/checkpointLevels";
export { CheckpointCourse, isThroughGate, type CheckpointState } from "./missions/CheckpointCourse";
export {
  AD_LEVEL_COUNT,
  DroneKind,
  antidroneDef,
  type AntiDroneDef,
} from "./missions/antidroneLevels";
export {
  AD_LEAK_RADIUS,
  AntiDroneCourse,
  droneFiresSeeker,
  type AntiDroneStartOpts,
  type AntiDroneState,
  type DroneState,
} from "./missions/AntiDroneCourse";
export {
  AT_LEVEL_COUNT,
  attackDef,
  type AttackDef,
} from "./missions/attackLevels";
export {
  AttackCourse,
  FLAK_KILL_RADIUS,
  FLAK_RANGE,
  heightfieldSurface,
  type AttackJet,
  type AttackWorld,
  type AttackState,
  type FlakBurst,
} from "./missions/AttackCourse";
export {
  STRIKE_FIRES,
  STRIKE_SIZE,
  allStrikeSpecs,
  routeAt,
  strikePlan,
  type StrikeKind,
  type StrikeSpec,
} from "./missions/strikePlan";
export {
  proceduralStrikePlan,
  strikeGroups,
  type StrikeOrigin,
  type StrikeSurface,
} from "./missions/strikeField";
export {
  TP_LEVEL_COUNT,
  TP_AUTHORED_COUNT,
  targetPracticeDef,
  type LockPolicy,
  type PracticeTargetSpawn,
  type TargetPracticeDef,
} from "./missions/targetPracticeLevels";
export {
  TargetPracticeCourse,
  type TargetPracticeState,
  type PracticeTargetState,
  type PracticeHit,
} from "./missions/TargetPracticeCourse";
export {
  createDestructibleFromBuilding,
  damageDestructible,
  promoteToDestructible,
  type DestructibleTarget,
  type DestructibleDamage,
} from "./missions/DestructibleTarget";
export {
  MissileSystem,
  sampleAim,
  MISSILE_MAX,
  MISSILE_REARM,
  MISSILE_SPEED,
  MISSILE_LIFE,
  DEFAULT_MISSILE_PROFILE,
  DLZ_RMIN,
  DLZ_ROPT,
  DLZ_RPI,
  DLZ_RAERO,
  type Missile,
  type MissileFireProfile,
  type MissileGuideContext,
  type AimSample,
  type AimSampleOpts,
} from "./combat/MissilePool";
export {
  GunSystem,
  gunCombatFor,
  gunTargetMult,
  gunLeadPoint,
  segmentPointDist,
  GUN_DROP,
  GUN_CONVERGENCE,
  GUN_REARM_DELAY,
  GUN_REARM_RATE,
  GUN_TARGET_MULT,
  type GunCombatProfile,
  type GunPacket,
  type GunImpact,
  type GunBox,
  type GunTargetKind,
} from "./combat/GunSystem";
export * from "./combat/gunMounts";
export * from "./combat/aimOffset";
export {
  GUNS,
  AIRCRAFT_GUN,
  GUN_DPS_K,
  GUN_DPS_MIN,
  GUN_DPS_MAX,
  GUN_DPS_A10_CAP,
  aircraftGun,
  gunById,
  gunForAircraft,
  gunRoundsPerSecond,
  gunMagazineSeconds,
  gunThrowWeight,
  gunDps,
  gunDamagePerRound,
  gunHitRadiusMult,
  type GunId,
  type GunDef,
  type GunSoundId,
  type AircraftGun,
} from "./progress/guns";
export {
  GUN_AMMO,
  GUN_AMMO_NAMES,
  DEFAULT_GUN_AMMO,
  gunAmmoById,
  ammoForGun,
  gunAmmoName,
  isGunAmmoCompatible,
  type GunAmmoId,
  type GunAmmoDef,
} from "./progress/gunAmmo";
export {
  CountermeasureSystem,
  FLARE_MAX,
  FLARE_MODE_LABEL,
  normalizeFlareMode,
  type FlareMode,
  type FlarePellet,
  type CountermeasureState,
} from "./combat/countermeasures";
export {
  evaluateRwr,
  emptyRwr,
  RWR_LOCK_ACQUIRE,
  RWR_PAINT_MIN,
  RWR_PAINT_MAX,
  type RwrLevel,
  type RwrState,
} from "./combat/rwr";
export {
  TargetLockTracker,
  sensorFor,
  type SensorProfile,
  type LockCandidate,
  type LockKind,
  type LockPhase,
  type TargetLockState,
} from "./combat/targetLock";
export {
  AIRCRAFT_PROFILES,
  AIRCRAFT_ROLE_LABEL,
  aircraftProfile,
  type AircraftRole,
  type AircraftAttrs,
  type AircraftOrigin,
  type AircraftProfile,
} from "./balance/aircraftProfiles";
export {
  resolveLoadoutPerformance,
  type DisplayStat,
  type LoadoutPerformance,
} from "./balance/performance";
export {
  loadProgress,
  saveProgress,
  unlockCheckpoint,
  unlockAntidrone,
  unlockAttack,
  unlockTargetPractice,
  applyMissionReward,
  normalizeLocalChallenges,
  updateSettings,
  setAvatar,
  setSkin,
  setEmblem,
  setEffect,
  currentLoadout,
  setAaWeapon,
  setAgWeapon,
  setGunAmmo,
  DEFAULT_PROGRESS,
  F15_UNLOCK_COST,
  FLEET,
  fleetEntry,
  type LocalChallenges,
  type LocalProgress,
} from "./progress/localProgress";
export {
  aircraftIdOf,
  aircraftFromId,
  aircraftLabel,
  fleetById,
  fleetByGeneration,
  FLEET_GENERATION_LABEL,
  FLEET_GENERATION_ORDER,
  isKnownAircraft,
  normalizeOwnedAircraft,
  normalizeSelectedAircraft,
  type FleetAircraftId,
  type FleetEntry,
  type FleetGenerationId,
} from "./progress/fleet";
export {
  WEAPONS,
  WEAPON_CATEGORY_LABEL,
  DEFAULT_F22_LOADOUT,
  DEFAULT_F15_LOADOUT,
  DEFAULT_EMPTY_LOADOUT,
  DEFAULT_LOADOUTS,
  aircraftLoadoutKey,
  weaponById,
  weaponsForAircraft,
  isWeaponCompatible,
  defaultLoadoutFor,
  normalizeAircraftLoadout,
  normalizeLoadoutMap,
  loadoutForAircraft,
  normalizeGunAmmo,
  type WeaponRole,
  type WeaponCategory,
  type WeaponDef,
  type WeaponId,
  type WeaponHandlingBias,
  type AircraftLoadout,
  type AircraftLoadoutKey,
  type LoadoutMap,
} from "./progress/weapons";
export {
  AVATAR_COUNT,
  avatarIds,
  avatarLabel,
  avatarPublicPath,
  clampAvatarId,
} from "./progress/avatars";
export { medalPublicPath } from "./progress/medals";
export {
  JET_SKINS,
  jetSkinById,
  jetSkinFor,
  isSkinFinish,
  jetSkinSwatch,
  normalizeSkinId,
  onJetSkinsChanged,
  PUBLISHED_SKIN_RE,
  removeJetSkins,
  SKIN_FINISH_LABEL,
  SKIN_FINISH_PBR,
  SKIN_FINISHES,
  skinFinishPbr,
  textureSkinsFor,
  upsertJetSkins,
  type JetSkin,
  type JetSkinId,
  type SkinFinish,
} from "./progress/skins";
export {
  JET_EMBLEMS,
  JET_EFFECTS,
  jetEmblemById,
  jetEffectById,
  normalizeEmblemId,
  PUBLISHED_EMBLEM_RE,
  type JetEmblemId,
  type JetEffectId,
} from "./progress/cosmetics";
export {
  DEFAULT_SETTINGS,
  internalHeightForQuality,
  normalizeSettings,
  settingsKey,
  type AntiAliasing,
  type GameLanguage,
  type PlayerSettings,
  type ShadowQuality,
} from "./progress/settings";
export {
  previewReward,
  type MissionRewardDto,
} from "@afd/shared-types";

export {
  HEIGHT_SCALE,
  Region,
  regionLabel,
  isInsideMap,
  isInsideMapAirbase,
  sampleHeight,
  sampleHeight01,
  sampleRegion,
  solidFloor,
  biomeColor,
} from "./world/heightfield";
export {
  CONTROL_TOWER,
  controlTowerAabb,
  controlTowerCeiling,
  controlTowerContains,
} from "./world/controlTower";
export {
  AIRBASE,
  AIRBASE_MARKERS,
  airbaseBuildingInstances,
  airbaseCeiling,
  airbaseCollisionAabbs,
  airbaseWorld,
  isInsideAirbase,
  type AirbaseMarker,
} from "./world/airbaseLayout";
export {
  CHUNK_SIZE,
  CHUNK_RES,
  CHUNK_RES_MID,
  CHUNK_RES_FAR,
  STREAM_RADIUS,
  chunkKey,
  chunkInMap,
  chunkOrigin,
  worldToChunk,
  chunkResForDistance,
  chunkCenterDistance,
  neededChunks,
  neededChunksLookahead,
  approachCorridorChunks,
  sortChunksByPriority,
  generateChunkMesh,
  gatherBuildings,
  BUILDING_CELL,
  BUILDING_RADIUS,
  type ChunkMeshData,
  type BuildingInstance,
  type StreamMotion,
} from "./world/chunk";
export {
  buildingHitQuery,
  buildingToAabb,
  BUILDING_COLLISION_XZ,
  type BuildingAabb,
  type BuildingHit,
} from "./world/buildingHit";
export { ChunkCache, syncChunkKeys } from "./world/streaming";
export {
  buildPlaces,
  nearestPlace,
  nearbyPlaces,
  type PlaceOfInterest,
} from "./world/places";
export { PACIFIC_MAP } from "./world/pacificMap";
export {
  buildCoastField,
  decodeCoast,
  encodeCoast,
  COAST_PER_M,
  COAST_RES,
  COAST_ZERO,
  type CoastField,
} from "./world/coastField";
export { terrainMapById } from "./world/terrainMaps";
export { CARRIER, LIGHTHOUSE, NORTH_RADAR, carrierWorld } from "./world/pacificLandmarks";
export {
  PACIFIC_ROUTE_GATE_RADIUS,
  pacificRoute,
  routeRun,
  type PacificRoute,
} from "./missions/pacificRoutes";
export {
  SP_ROUTE_CLEARANCE,
  SP_ROUTE_CORRIDOR,
  SP_ROUTE_GATE_RADIUS,
  checkpointRoute,
  checkpointRoutesOnly,
  resolveCheckpointRoute,
  saoPauloRoute,
} from "./missions/saoPauloRoutes";
export { villageHouses } from "./world/village";
export type {
  MapAirbase,
  MapFlatDisc,
  MapRelief,
  MapDefinition,
  MapHeightfield,
  MapSpawn,
  MapVillage,
} from "./world/mapDefinition";
export {
  radarCoastPolys,
  metroRadarCoastPolys,
  spRadarWaterPolys,
  radarInstallPolys,
  type RadarPoly,
} from "./world/radarTerrain";
export {
  DayClock,
  DAY_CYCLE_SECONDS,
  GAME_HOUR_SECONDS,
  type DayPhase,
} from "./world/dayClock";
export {
  ARENA_HALF,
  ARENA_MARGIN,
  ARENA_SPAWN,
  MAPS,
  MapId,
  mapAllows,
  mapById,
  resolveMap,
  type MapInfo,
} from "./world/maps";
export { fbm2, noise2, hash2 } from "./world/noise";
export { edgeWarningIntensity } from "./world/boundary";
export {
  METRO_CIRCLE_R,
  METRO_EDGE_BAND,
  METRO_EDGE_MARGIN,
  METRO_GRID_N,
  METRO_H_MAX,
  METRO_STEP,
  METRO_GROUND_RGB,
  METRO_ZONE_RGB,
  decodeMetroHeights,
  metroRawToMetres,
  metroZoneAt,
  sampleMetroHeight,
  type MetroTerrainData,
} from "./world/metroGrid";
export {
  DOWNTOWN_CENTER,
  DOWNTOWN_TOWERS,
  buildDowntownBlockout,
  type MetroBuilding,
  type MetroBuildingKind,
} from "./world/metroDowntown";
export {
  AIRPORT_CENTER,
  METRO_AIRPORT_SPAWN,
  RUNWAY_LENGTH,
  buildAirportBlockout,
  type MetroAirportLayout,
  type MetroSlab,
  type MetroSlabKind,
} from "./world/metroAirport";
export {
  HARBOR_QUAY_X,
  buildHarborBlockout,
  type MetroHarborLayout,
} from "./world/metroHarbor";
export {
  STADIUM_CENTER,
  buildCoastalBlockout,
  type MetroCoastalLayout,
} from "./world/metroCoastal";
export {
  METRO_GATE_RADIUS,
  buildBridgesBlockout,
  buildBridgeStays,
  STAYS_PER_FAN,
  type MetroCable,
  buildMetroCheckpoint,
  footprintHalfExtents,
  type MetroBridge,
  type MetroBridgeStyle,
  type MetroBridgesLayout,
} from "./world/metroBridges";
export * from "./world/metroSectors";
export * from "./world/metroRegionKit";
export * from "./world/metroFinancial";
export * from "./world/metroResidential";
export * from "./world/metroIndustrial";
export * from "./world/metroGreen";
export * from "./world/metroCity";
export * from "./world/metroRoads";
export * from "./world/proximity";
export * from "./world/metroTraffic";
export * from "./world/metroAds";
export * from "./world/mapRuntime";
export * from "./world/saoPaulo";
export * from "./world/saoPauloRoads";
export * from "./world/saoPauloWater";
export * from "./world/saoPauloGeometry";
export * from "./world/saoPauloEstaiada";
export * from "./world/saoPauloRunways";
export * from "./world/saoPauloStreets";
