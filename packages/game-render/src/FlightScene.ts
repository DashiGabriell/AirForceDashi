import {
  Aircraft,
  AntiDroneCourse,
  droneFiresSeeker,
  AttackCourse,
  Cam,
  CheckpointCourse,
  JetSimulation,
  CountermeasureSystem,
  MissileSystem,
  PlayMode,
  TargetLockTracker,
  TargetPracticeCourse,
  CHECKPOINT_START,
  checkpointRoute,
  resolveCheckpointRoute,
  MapId,
  edgeWarningIntensity,
  mapRuntime,
  obstacleAhead,
  NO_OBSTACLE,
  resolveMap,
  RWR_LOCK_ACQUIRE,
  RWR_PAINT_MAX,
  RWR_PAINT_MIN,
  WATER_LEVEL,
  Vec3,
  buildingHitQuery,
  cycleCamera,
  DLZ_RAERO,
  DLZ_RMIN,
  FixedStepper,
  GUN_CONVERGENCE,
  GunSystem,
  gunById,
  gunAmmoName,
  gunCombatFor,
  gunLeadPoint,
  aimDirection,
  aimOffsetFromDir,
  gunTargetMult,
  normalizeGunAmmo,
  JetPredictor,
  emptyRwr,
  emptyInput,
  quatToBasis,
  evaluateRwr,
  internalHeightForQuality,
  resolveLoadoutPerformance,
  sampleAim,
  sampleHeight,
  sensorFor,
  viewCamera,
  weaponById,
  type AimSample,
  type BuildingAabb,
  type FlareMode,
  type GunImpact,
  type LockCandidate,
  type AntiDroneState,
  type AttackState,
  type CheckpointState,
  type DayPhase,
  type ObstacleAlert,
  type FlightInput,
  type GameSession,
  type JetTelemetry,
  type PlaceOfInterest,
  type RwrState,
  type TargetPracticeState,
  type RadarPoly,
  ARENA_HALF,
  ARENA_MARGIN,
  METRO_CIRCLE_R,
  PACIFIC_MAP,
  SP_HALF,
  type StrikeSurface,
} from "@afd/game-core";
import {
  METRO_CHECKPOINT_TIME_LIMIT,
  type QualityProfile,
  CHECKPOINT_ROUTES,
} from "@afd/shared-types";
import {
  Btn,
  JetFlag,
  SIM_DT,
  quantizeInput,
  type InputFrame,
  type JetPose as NetJetPose,
  type MissileSnapshot,
} from "@afd/net-protocol";
import {
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three";
import { AdaptiveScale } from "./AdaptiveScale";
import { FlightCamera } from "./cameras/FlightCamera";
import { createAimMarker } from "./combat/AimMarker";
import { GunFx } from "./combat/GunFx";
import { DebrisField } from "./combat/DebrisField";
import { FlakField } from "./combat/FlakField";
import { FlareField } from "./combat/FlareField";
import { MissileFx } from "./combat/MissileFx";
import { ExhaustFx } from "./jet/ExhaustFx";
import { setJetAfterburner, setJetExternalVisible } from "./jet/JetMesh";
import { GUN_MOUNTS, attachFlightJet, type GunMount } from "./jet/JetModel";
import { bakeJetPlanform, type JetPlanform } from "./jet/JetShadow";
import { DestructibleField } from "./missions/DestructibleField";
import { DroneField } from "./missions/DroneField";
import { DefenseZone } from "./missions/DefenseZone";
import { RingField } from "./missions/RingField";
import { TargetField } from "./missions/TargetField";
import { AbRibbonTrail } from "./trails/AbRibbonTrail";
import { TrailPool } from "./trails/TrailPool";
import { NavBeacon, type NavWaypoint } from "./world/NavBeacon";
import { ArenaWorld } from "./world/ArenaWorld";
import { SaoPauloWorld } from "./world/SaoPauloWorld";
import {
  MetropolitanWorld,
} from "./world/MetropolitanWorld";
import { WorldSystem } from "./world/WorldSystem";
import { RemoteJets, type FlightNetLink } from "./net/RemoteJets";
import { NetCombatTracker, type NetCombatHud, type NetWho } from "./net/NetCombat";
import { KillcamPlayer } from "./net/KillcamPlayer";
import { placeOnScreen, type TargetMarker } from "./net/targetMarkers";

/** Arena: só mar — o radar não desenha costa nem instalações. Ref estável. */
const NO_RADAR_COAST: RadarPoly[] = [];

/** Pose do jato para radar / cues em heading-up (eixos = Basis local). */
export interface JetPose {
  x: number;
  y: number;
  z: number;
  /** Basis.x (direita) */
  rx: number;
  ry: number;
  rz: number;
  /** Basis.y (cima) */
  ux: number;
  uy: number;
  uz: number;
  /** Basis.z (traseira; nariz = -Z) */
  bx: number;
  by: number;
  bz: number;
  vx: number;
  vy: number;
  vz: number;
}

export type FlightSfxEvent =
  | "missile"
  | "boom"
  | "boom_water"
  | "flare"
  | "roll"
  | "checkpoint_ok"
  | "level_clear"
  /** Weapon switched (missile ↔ gun). */
  | "weapon_switch"
  /** Gun rounds hit something that takes damage (hit tick). */
  | "gun_hit"
  | {
      id: "missile" | "boom" | "boom_water" | "flare";
      x: number;
      y: number;
      z: number;
      vx?: number;
      vy?: number;
      vz?: number;
    };

/** Screen-space CCIP / FPM / bore — CSS pixels relative to canvas. */
export interface AimHudState {
  valid: boolean;
  ready: boolean;
  inDlz: boolean;
  range: number;
  /** Hide ground CCIP + A/G pipper (CheckPoint race). */
  raceMode: boolean;
  aim: { x: number; y: number; on: boolean };
  fpm: { x: number; y: number; on: boolean };
  bore: { x: number; y: number; on: boolean };
  /** Where the weapons point (free aim / mira no mouse); = bore when off. */
  point: { x: number; y: number; on: boolean };
  /** Free aim on: the reticle follows the mouse. */
  mouseAim: boolean;
  /** Single-target lock (Attack / Anti-Drone). */
  lock: {
    phase: "none" | "acquiring" | "locked";
    progress: number;
    kind: "aa" | "ag" | null;
    range: number;
    screen: { x: number; y: number; on: boolean };
  };
}

/** Selected weapon + gun state for the HUD box above the radar and audio. */
export interface WeaponHudState {
  selected: "missile" | "gun";
  /** Airframe carries a gun (false on YF-23, B-2, U-2). */
  hasGun: boolean;
  /** Gun usable in this mode (off in CheckPoint). */
  gunEnabled: boolean;
  /** e.g. "M61A2 Vulcan". */
  gunName: string;
  /** e.g. "PGU-28/B SAPHEI". */
  ammoName: string;
  ammo: number;
  magazine: number;
  /** 0..1 progress toward the single player rearm (1 = rearming). */
  rearm: number;
  /** Rounds leaving the barrels this frame (audio loop, muzzle flash). */
  firing: boolean;
  /** Gun sound family (GunSoundId). */
  sound: string;
  /** 30 mm and up: heavier sound, flash and shake. */
  heavy: boolean;
  /** performance.now() of the last switch (HUD flash). */
  switchedAt: number;
  /** performance.now() of the last confirmed gun hit (hit marker). */
  hitAt: number;
  /** Gun reticle (lead pipper when a target is near the nose). */
  reticle: {
    x: number;
    y: number;
    on: boolean;
    /** Aiming at a lead point (target), not the fixed convergence point. */
    lead: boolean;
    inRange: boolean;
    range: number;
  } | null;
}

export interface RadarHudContact {
  x: number;
  y: number;
  z: number;
  primary?: boolean;
  /** Multiplayer jets: same team or not (radar colour). */
  side?: "ally" | "enemy";
}

export interface FlightFrameState {
  telemetry: JetTelemetry;
  session: GameSession;
  view: Cam;
  /** Segurando Q — órbita próxima do jato. */
  inspecting: boolean;
  place: PlaceOfInterest | null;
  dayFactor: number;
  /** Game clock hour 0..24 (1h = 1 real minute). */
  hour: number;
  phase: DayPhase;
  /** 0..1 proximity to the circular edge (Metropolitan). */
  edgeWarn: number;
  /** Tower ahead by time to impact (Metropolitan, Q2). Alert only, no auto pull. */
  obstacle: ObstacleAlert;
  missilesReady: number;
  /** Trilhos do míssil equipado (4 no padrão). */
  missilesMax: number;
  /** 0..1 do próximo míssil recarregando (1 = nada pendente / online). */
  missileRearm: number;
  flaresReady: number;
  flaresMax: number;
  /** Hostile paint / inbound seeker (RWR). */
  rwr: RwrState;
  aim: AimSample | null;
  aimHud: AimHudState | null;
  weapon: WeaponHudState;
  jet: JetPose;
  sfx: FlightSfxEvent[];
  /** Free-flight radar blips (POIs + traffic). */
  radarContacts: RadarHudContact[];
  /**
   * Contornos de costa do radar do mapa jogado. Null = contornos padrão do
   * Pacific; lista vazia = mapa sem terra (Arena).
   */
  radarCoast: RadarPoly[] | null;
  /** Mapa realmente carregado (após resolveMap): a UI segue este, não o pedido. */
  mapId: MapId;
  checkpoint: CheckpointState | null;
  antidrone: AntiDroneState | null;
  attack: AttackState | null;
  targetPractice: TargetPracticeState | null;
  /** Missiles launched and seconds actually flown (pause and the result screen excluded). */
  sortie: { missiles: number; flightSec: number };
  /** TvT match HUD (health, score, clock, kill feed). Null outside multiplayer. */
  net: NetCombatHud | null;
  /** TvT: box on each jet in view, edge arrow for enemies out of view. Null offline. */
  targets: TargetMarker[] | null;
}

export interface FlightSceneOptions {
  quality?: QualityProfile;
  mouseSens?: number;
  /** Livrea do material Paint. Default: factory. */
  skinId?: string;
  /** Decalques aplicados na aeronave do jogador. */
  decals?: readonly import("./jet/JetDecals").JetDecalLook[];
  /** ID do armamento AA equipado (visual do míssil em voo). */
  aaWeaponId?: string;
  /** ID do armamento AG equipado (reservado para modo A/G). */
  agWeaponId?: string;
  /** Gun ammo equipped (GunAmmoId). Empty = the gun's default. */
  gunAmmoId?: string;
  /** Flare dump mode (settings). */
  flareMode?: FlareMode;
  /** A/G impact-point aim (settings). Off = plain boresight reticle. Default on. */
  groundAim?: boolean;
  /** Weapons follow the mouse cursor (within a cone). Default off. */
  mouseAim?: boolean;
  /** 0..1 while the approach corridor is made resident. */
  onBootProgress?: (progress: number) => void;
  /** Multiplayer: server-assigned spawn, prediction and remote jets. */
  net?: FlightNetLink;
  /** Multiplayer: replay our death from the killer's view. Default on. */
  killcam?: boolean;
}

export interface FlightVfxStats {
  particles: number;
  booms: number;
  dropped: number;
}

export interface FlightSceneHandle {
  resize: (w: number, h: number) => void;
  tick: (dt: number, input: FlightInput) => FlightFrameState;
  setPaused: (paused: boolean) => void;
  /** Live mouse look sensitivity (pause Config). */
  setMouseSens: (sens: number) => void;
  /** Live flare mode from pause Config. */
  setFlareMode: (mode: FlareMode) => void;
  /** Live A/G impact-point aim toggle from Config. */
  setGroundAim: (on: boolean) => void;
  /** Live free-aim (mira no mouse) toggle from Config. */
  setMouseAim: (on: boolean) => void;
  /** Pause-map nav pin (ground beacon when near). */
  setNavWaypoint: (wp: NavWaypoint | null) => void;
  /** Live killcam toggle from Config. */
  setKillcam: (on: boolean) => void;
  /** End the killcam now (back to the respawn wait). */
  skipKillcam: () => void;
  dispose: () => void;
  renderer: WebGLRenderer;
  vfxStats: () => FlightVfxStats;
  /** Current adaptive internal-resolution scale (0.6–1). */
  adaptiveScale: () => number;
  /** Multiplayer prediction stats (zeros offline). */
  netStats: () => { corrections: number; lastError: number; pendingInputs: number };
}

export async function createFlightScene(
  canvas: HTMLCanvasElement,
  session: GameSession,
  options: FlightSceneOptions = {},
): Promise<FlightSceneHandle> {
  options.onBootProgress?.(0.02);
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

  const quality = options.quality ?? "medium";
  let mouseSens = options.mouseSens ?? 1;
  let flareMode: FlareMode = options.flareMode ?? "manual";
  let groundAim = options.groundAim ?? true;
  let mouseAim = options.mouseAim ?? false;
  canvas.style.cursor = mouseAim ? "crosshair" : "";
  /** Free-aim offset this frame, quantized like the wire (0 = nose). */
  let aimAx = 0;
  let aimAy = 0;
  const baseInternalH = internalHeightForQuality(quality);
  const adaptive = new AdaptiveScale();
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
    alpha: false,
  });
  renderer.setClearColor(new Color(0x1a222c), 1);
  renderer.autoClear = true;
  renderer.setPixelRatio(1);
  // As telas zeram `renderer.info` uma vez por quadro (FreeFlight, Gameplay). Com o
  // reset automático, cada render() zerava, e o PerfHud mostrava só o último passo
  // (o quad do pós-processamento: draw 1, tris 2).
  renderer.info.autoReset = false;

  const scene = new Scene();
  const mapId = resolveMap(session.mapId, session.playMode);
  /** Per-map rules (spawn, start, boundary, alerts): no map-id branches below (B8). */
  const runtime = mapRuntime(mapId);
  const fixedCheckpoint = runtime.fixedCheckpoint && session.playMode === PlayMode.CHECKPOINT;
  /** Air-start worlds (sea-level floor before load, fixed start altitude). */
  const flatWorld = runtime.airStart;
  const world =
    mapId === MapId.ARENA
      ? new ArenaWorld(scene)
      : mapId === MapId.METROPOLITAN
        ? new MetropolitanWorld(scene)
        : mapId === MapId.SAO_PAULO
          ? new SaoPauloWorld(scene, quality)
          : new WorldSystem(scene, runtime.terrain);
  const metroWorld = world instanceof MetropolitanWorld ? world : null;
  /** CheckPoint on an authored route, Pacific or São Paulo (own spawn, fixed gates, own board). */
  const cpRoute =
    session.playMode === PlayMode.CHECKPOINT
      ? (() => {
          const id = resolveCheckpointRoute(mapId, session.checkpointRoute);
          return id ? checkpointRoute(id) : null;
        })()
      : null;
  options.onBootProgress?.(0.1);
  const navBeacon = new NavBeacon();
  scene.add(navBeacon.group);

  let spawnX = runtime.spawn.x;
  let spawnZ = runtime.spawn.z;
  let heading = runtime.spawn.heading;
  if (!runtime.airStart && session.playMode === PlayMode.CHECKPOINT) {
    spawnX = CHECKPOINT_START.x;
    spawnZ = CHECKPOINT_START.z;
    heading = CHECKPOINT_START.heading;
  }
  let groundY = flatWorld ? WATER_LEVEL : sampleHeight(spawnX, spawnZ, runtime.terrain);
  let spawnY = flatWorld
    ? runtime.startAlt(session.playMode)
    : Math.max(groundY, WATER_LEVEL) + 280;

  if (!flatWorld) {
    if (session.playMode === PlayMode.CHECKPOINT) {
      spawnY = Math.max(groundY, WATER_LEVEL) + 320;
    } else if (session.playMode === PlayMode.ANTI_DRONE) {
      spawnY = groundY + 400;
    } else if (session.playMode === PlayMode.TARGET_PRACTICE) {
      spawnY = groundY + 420;
    } else if (session.playMode === PlayMode.ATTACK) {
      spawnY = groundY + 360;
    }
  }
  if (cpRoute) {
    spawnX = cpRoute.spawn.x;
    spawnZ = cpRoute.spawn.z;
    heading = cpRoute.spawn.heading;
    groundY = flatWorld ? WATER_LEVEL : sampleHeight(spawnX, spawnZ, runtime.terrain);
    spawnY = cpRoute.spawn.y;
  }

  const net = options.net ?? null;
  if (net) {
    spawnX = net.spawn.x;
    spawnY = net.spawn.y;
    spawnZ = net.spawn.z;
    heading = net.spawn.heading;
  }

  const aircraft = session.aircraft ?? Aircraft.F22_RAPTOR;

  const jetRoot = new Group();
  jetRoot.name = "JetRoot";
  const shadowMat = new MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  shadowMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        diffuseColor.a *= sampledDiffuseColor.r;
      #endif`,
    );
  };
  shadowMat.customProgramCacheKey = () => "jet-planform-shadow";
  const shadow = new Mesh(new PlaneGeometry(1, 1), shadowMat);
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.renderOrder = 2;
  const shadowRig = new Group();
  shadowRig.name = "JetShadow";
  shadowRig.add(shadow);
  scene.add(shadowRig);
  let planform: JetPlanform | null = null;

  const flightJet = attachFlightJet(
    jetRoot,
    aircraft,
    options.skinId ?? "factory",
    () => applyPlanform(),
    options.decals ?? [],
  );
  scene.add(jetRoot);

  const applyPlanform = () => {
    const next = bakeJetPlanform(renderer, jetRoot, [exhaust.group]);
    if (!next) return;
    planform?.dispose();
    planform = next;
    shadowMat.map = next.texture;
    shadowMat.needsUpdate = true;
    shadow.scale.set(next.spanX, next.spanZ, 1);
    shadow.position.set(next.cx, 0, next.cz);
  };

  const abTrails = new AbRibbonTrail(2, 56, 0xffb060, 0.55, 0.38);
  const contrails = new TrailPool(2, 64, 0xddeeff, 0.35);
  scene.add(abTrails.group);
  scene.add(contrails.group);
  const abL = abTrails.acquire();
  const abR = abTrails.acquire();
  const ctL = contrails.acquire();
  const ctR = contrails.acquire();
  const exhaust = new ExhaustFx(aircraft);
  jetRoot.add(exhaust.group);
  applyPlanform();

  const loadoutPerf = resolveLoadoutPerformance(aircraft, {
    aaWeaponId: options.aaWeaponId ?? "",
    agWeaponId: options.agWeaponId ?? "",
    gunAmmoId: normalizeGunAmmo(aircraft, options.gunAmmoId),
  });
  const combatProfile =
    session.playMode === PlayMode.ATTACK
      ? loadoutPerf.agCombat
      : loadoutPerf.aaCombat;
  const fxWeapon =
    session.playMode === PlayMode.ATTACK
      ? loadoutPerf.ag ?? loadoutPerf.aa
      : loadoutPerf.aa ?? weaponById(options.aaWeaponId ?? "aim-9-sidewinder");

  const missileFx = new MissileFx(12, quality);
  scene.add(missileFx.group);
  missileFx.setModelUrl(fxWeapon?.modelUrl ?? null);
  const debris = new DebrisField();
  scene.add(debris.group);
  const flareFx = new FlareField();
  scene.add(flareFx.group);
  const missiles = new MissileSystem();
  missiles.setProfile(combatProfile);
  /** Solo sortie totals for the profile. TvT counts missiles on the game server. */
  let missilesFired = 0;
  let flightSec = 0;
  let sortieDone = false;
  const flares = new CountermeasureSystem();
  const flaresEnabled =
    session.playMode !== PlayMode.CHECKPOINT &&
    session.playMode !== PlayMode.TARGET_PRACTICE;
  /** Drone ids that already launched a seeker this sortie. */
  const droneSeekersFired = new Set<number>();
  /** Paint acquire time (s) per drone id — LOCK warning before launch. */
  const dronePaintAcc = new Map<number, number>();
  let rwr: RwrState = emptyRwr();

  // --- Internal gun (docs/canhao-aeronaves-todo-v1.md) ---
  const gunProfile = loadoutPerf.gunCombat;
  /** CheckPoint is a race: the gun is carried but stays cold. */
  const gunEnabled = gunProfile !== null && session.playMode !== PlayMode.CHECKPOINT;
  const gun = new GunSystem(gunEnabled ? gunProfile : null);
  const gunDef = gunProfile ? gunById(gunProfile.gunId) : null;
  const gunMounts: readonly GunMount[] = GUN_MOUNTS[aircraft] ?? [];
  const gunHeavy = (gunDef?.caliberMm ?? 0) >= 30;
  /** Camera shake while firing: 20 mm light, 30 mm heavier, GAU-8 hardest. */
  const gunShake = !gunDef
    ? 0
    : gunDef.id === "gau8"
      ? 0.07
      : gunHeavy
        ? 0.045
        : 0.03;
  const gunFx = new GunFx(quality);
  scene.add(gunFx.group);
  let selectedWeapon: "missile" | "gun" = "missile";
  /** After a switch the trigger must be released before the new weapon fires. */
  let triggerLatch = false;
  let weaponSwitchedAt = 0;
  let gunHitAt = 0;
  let gunFiring = false;
  /** Accumulated gun damage per single player target (drones, practice). */
  const gunDamage = new Map<string, number>();
  const gunImpacts: GunImpact[] = [];
  const gunMuzzles: { x: number; y: number; z: number }[] = gunMounts.map(() => ({
    x: 0,
    y: 0,
    z: 0,
  }));
  const gunAim = { x: 0, y: 0, z: 0 };
  /** World muzzles + convergence point from the jet's current pose. */
  const placeGunMuzzles = () => {
    const b = jet.basis;
    const p = jet.position;
    for (let i = 0; i < gunMounts.length; i++) {
      const m = gunMounts[i]!;
      const o = gunMuzzles[i]!;
      o.x = p.x + b.x.x * m.x + b.y.x * m.y + b.z.x * m.z;
      o.y = p.y + b.x.y * m.x + b.y.y * m.y + b.z.y * m.z;
      o.z = p.z + b.x.z * m.x + b.y.z * m.y + b.z.z * m.z;
    }
    // Nose = -basis.z; rounds from each barrel meet on the boresight.
    gunAim.x = p.x - b.z.x * GUN_CONVERGENCE;
    gunAim.y = p.y - b.z.y * GUN_CONVERGENCE;
    gunAim.z = p.z - b.z.z * GUN_CONVERGENCE;
    if (aimAx !== 0 || aimAy !== 0) {
      // Free aim: same point the server takes (gunMuzzlesWorld with dir).
      const d = aimDirection(b, aimAx, aimAy);
      gunAim.x = p.x + d.x * GUN_CONVERGENCE;
      gunAim.y = p.y + d.y * GUN_CONVERGENCE;
      gunAim.z = p.z + d.z * GUN_CONVERGENCE;
    }
  };

  const rayTmp = new Vector3();
  const camPosTmp = new Vector3();
  /**
   * Mouse cursor → free-aim offset. The ray from the camera through the
   * cursor is followed to the gun convergence distance past the jet, and the
   * weapons point from the jet at that spot (so the chase camera's offset
   * does not skew the aim). Quantized like the wire, so prediction == server.
   */
  const updateMouseAim = (input: FlightInput, wantInspect: boolean) => {
    aimAx = 0;
    aimAy = 0;
    if (
      !mouseAim ||
      wantInspect ||
      session.paused ||
      session.lookBackHold ||
      viewCamera(session) === Cam.REAR ||
      !Number.isFinite(input.cursorX) ||
      !Number.isFinite(input.cursorY)
    ) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const nx = ((input.cursorX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((input.cursorY - rect.top) / rect.height) * 2 - 1);
    const cam = flightCam.camera;
    cam.updateMatrixWorld();
    cam.getWorldPosition(camPosTmp);
    rayTmp.set(nx, ny, 0.5).unproject(cam).sub(camPosTmp).normalize();
    const p = jet.position;
    const reach =
      Math.hypot(camPosTmp.x - p.x, camPosTmp.y - p.y, camPosTmp.z - p.z) + GUN_CONVERGENCE;
    const dx = camPosTmp.x + rayTmp.x * reach - p.x;
    const dy = camPosTmp.y + rayTmp.y * reach - p.y;
    const dz = camPosTmp.z + rayTmp.z * reach - p.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) return;
    const o = aimOffsetFromDir(jet.basis, { x: dx / len, y: dy / len, z: dz / len });
    const q = quantizeInput({ seq: 0, bank: 0, pitch: 0, buttons: 0, ax: o.ax, ay: o.ay });
    aimAx = q.ax ?? 0;
    aimAy = q.ay ?? 0;
  };

  const aimFx = createAimMarker();
  scene.add(aimFx.group);
  const projectTmp = new Vector3();
  let aimHud: AimHudState | null = null;

  const rings = new RingField();
  scene.add(rings.group);
  const drones = new DroneField();
  scene.add(drones.group);
  /** Anti-Drone: the defended point (built once the course starts). */
  let defenseZone: DefenseZone | null = null;
  const practiceField = new TargetField();
  scene.add(practiceField.group);
  const destructibles = new DestructibleField();
  scene.add(destructibles.group);
  /** Enemy flak of the Attack mode. */
  const flakFx = new FlakField();
  scene.add(flakFx.group);

  const checkpoint =
    session.playMode === PlayMode.CHECKPOINT ? new CheckpointCourse() : null;
  const antidrone =
    session.playMode === PlayMode.ANTI_DRONE ? new AntiDroneCourse() : null;
  const attack =
    session.playMode === PlayMode.ATTACK ? new AttackCourse() : null;
  const practice =
    session.playMode === PlayMode.TARGET_PRACTICE
      ? new TargetPracticeCourse()
      : null;

  const jet = new JetSimulation();
  jet.setHandling(loadoutPerf.handling);
  jet.setGroundSampler(world.sampleFloor);
  jet.resetPose(
    new Vec3(spawnX, spawnY, spawnZ),
    heading,
    jet.getHandling().baseSpeed,
  );
  /**
   * Flight sim runs at a fixed SIM_HZ (same step as the match server). Between
   * steps the jet is shown at a pose blended from the last two sim states; the
   * blended "view pose" is written into `jet` for the rest of the frame (camera,
   * aim, missile bay all agree with what is drawn) and the exact sim state is put
   * back before the next step. Missiles / FX still use the frame dt (Fase 3).
   */
  // Online the client must not drop time (the server does not): catch up to 1 s
  // of steps after a hitch. Offline keep the small cap that avoids a spiral.
  const stepper = new FixedStepper(SIM_DT, options.net ? Math.round(1 / SIM_DT) : 5);
  const simPos = jet.position.clone();
  const simVel = jet.velocity.clone();
  const simBasis = jet.basis.clone();
  const prevPos = jet.position.clone();
  const prevVel = jet.velocity.clone();
  const prevQ = new Quaternion();
  const curQ = new Quaternion();
  const poseM = new Matrix4();
  const ax = new Vector3();
  const ay = new Vector3();
  const az = new Vector3();
  let viewPoseActive = false;
  let pendingRoll = false;
  const basisToQuat = (b: typeof jet.basis, out: Quaternion) => {
    poseM.makeBasis(
      ax.set(b.x.x, b.x.y, b.x.z),
      ay.set(b.y.x, b.y.y, b.y.z),
      az.set(b.z.x, b.z.y, b.z.z),
    );
    return out.setFromRotationMatrix(poseM);
  };
  /** Put the exact sim state back into `jet` (undo last frame's view pose). */
  const restoreSimPose = () => {
    if (!viewPoseActive) return;
    jet.position.copy(simPos);
    jet.velocity.copy(simVel);
    jet.basis.copy(simBasis);
    viewPoseActive = false;
  };
  const capturePrevPose = () => {
    prevPos.copy(jet.position);
    prevVel.copy(jet.velocity);
    basisToQuat(jet.basis, prevQ);
  };
  /** Save sim state, then show `jet` at prev→sim blended by `alpha`. */
  const applyViewPose = (alpha: number) => {
    simPos.copy(jet.position);
    simVel.copy(jet.velocity);
    simBasis.copy(jet.basis);
    basisToQuat(jet.basis, curQ).slerp(prevQ, 1 - alpha);
    poseM.makeRotationFromQuaternion(curQ).extractBasis(ax, ay, az);
    jet.basis.x.set(ax.x, ax.y, ax.z);
    jet.basis.y.set(ay.x, ay.y, ay.z);
    jet.basis.z.set(az.x, az.y, az.z);
    jet.position.copy(prevPos).lerp(simPos, alpha).add(netSmooth);
    jet.velocity.copy(prevVel).lerp(simVel, alpha);
    viewPoseActive = true;
  };
  capturePrevPose();

  /** One fixed flight step: the exact sequence the match server runs (room.ts). */
  const stepJet = (f: InputFrame, live: boolean) => {
    jet.updateInput(
      SIM_DT,
      f.bank,
      f.pitch,
      (f.buttons & Btn.AFTERBURNER) !== 0,
      (f.buttons & Btn.AIRBRAKE) !== 0,
    );
    if (f.buttons & Btn.BARREL_ROLL) {
      jet.triggerBarrelRoll();
      if (live) frameSfx.push("roll");
    }
    const prevX = jet.position.x;
    const prevY = jet.position.y;
    const prevZ = jet.position.z;
    jet.integrate(SIM_DT);
    const noseReach = 11;
    const noseNow = jet.basis.nose();
    const hull = world.constructions.segment(
      prevX,
      prevY,
      prevZ,
      jet.position.x + noseNow.x * noseReach,
      jet.position.y + noseNow.y * noseReach,
      jet.position.z + noseNow.z * noseReach,
    );
    if (hull) jet.resolveSurface(hull, noseReach);
    else {
      const deck = world.constructions.segment(
        jet.position.x,
        jet.position.y,
        jet.position.z,
        jet.position.x,
        jet.position.y - 10,
        jet.position.z,
      );
      if (deck && deck.ny > 0.5) jet.resolveSurface(deck, noseReach);
    }
    const bound = runtime.boundary;
    if (bound.kind === "box") jet.containBox(bound.half, bound.margin, SIM_DT);
    else if (bound.kind === "circle") jet.containCircle(bound.radius, bound.margin, SIM_DT);
    telemetry = jet.tickTelemetry(SIM_DT);
  };

  // --- Multiplayer: local prediction + remote jets ---
  /** Drawn-only offset that hides prediction corrections (decays to zero). */
  const netSmooth = new Vec3();
  /** Corrections bigger than this snap instead of gliding (respawn, long stall). */
  const NET_SNAP_M = 50;
  const NET_SMOOTH_TAU = 0.12;
  const predictor = net ? new JetPredictor<InputFrame>() : null;
  const remotes = net ? new RemoteJets(net) : null;
  remotes?.addTo(scene);
  // Server combat (Fase 3): missiles, hits and deaths are decided by the match
  // server; the client only sends FIRE / FLARE pulses and draws the result.
  const netWho: NetWho = (id) => {
    const p = net?.playerInfo(id);
    return { callsign: p?.callsign ?? id, team: p?.team ?? null };
  };
  const netCombat = net ? new NetCombatTracker(12, net.selfId, netWho) : null;
  /** Replay of our last death, while it plays. */
  let killcam: KillcamPlayer | null = null;
  /** Killcam ends this long before the respawn; below KILLCAM_MIN_SEC left, none. */
  const KILLCAM_MARGIN_SEC = 0.3;
  const KILLCAM_MIN_SEC = 1.5;
  let killcamOn = options.killcam ?? true;
  let killcamSkip = false;
  let pendingFire = false;
  let pendingFlare = false;
  let netHud: NetCombatHud | null = null;
  let netWasDead = false;
  /** Latest drawn remote poses (lock box follows the drawn jet, not the raw snapshot). */
  let remotePoses: NetJetPose[] = [];
  let targetMarkers: TargetMarker[] | null = net ? [] : null;
  /** Visual-only flare dumps of other players, one magazine each. */
  const remoteFlares = new Map<string, CountermeasureSystem>();
  const remoteFlareFx = net ? new FlareField() : null;
  if (remoteFlareFx) scene.add(remoteFlareFx.group);
  /** Nearest server missile homing on us (for auto flares). */
  const netSeekerThreat = (
    ms: readonly MissileSnapshot[],
  ): { dist: number; closingDot: number } | null => {
    let best: { dist: number; closingDot: number } | null = null;
    for (const m of ms) {
      if (!net || m.target !== net.selfId) continue;
      const dx = jet.position.x - m.px;
      const dy = jet.position.y - m.py;
      const dz = jet.position.z - m.pz;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const speed = Math.hypot(m.vx, m.vy, m.vz) || 1;
      const closingDot = (m.vx * dx + m.vy * dy + m.vz * dz) / (speed * dist);
      if (!best || dist < best.dist) best = { dist, closingDot };
    }
    return best;
  };
  let inputSeq = 0;
  const outbox: InputFrame[] = [];
  const authPos = new Vec3();
  const authVel = new Vec3();
  const authBasis = jet.basis.clone();
  const reconcileNet = () => {
    if (!net || !predictor) return;
    const st = net.takeSelfState();
    if (!st) return;
    const beforeX = jet.position.x;
    const beforeY = jet.position.y;
    const beforeZ = jet.position.z;
    const j = st.jet;
    authPos.set(j.px, j.py, j.pz);
    authVel.set(j.vx, j.vy, j.vz);
    quatToBasis({ x: j.qx, y: j.qy, z: j.qz, w: j.qw }, authBasis);
    const r = predictor.reconcile(
      jet,
      st.ack,
      {
        position: authPos,
        basis: authBasis,
        velocity: authVel,
        kinematics: { speed: j.speed, steerX: j.sx, steerY: j.sy, rollAnim: j.roll },
      },
      (f) => stepJet(f, false),
    );
    if (r.corrected) {
      netStats.corrections++;
      // Shift the render blend into the corrected timeline and keep the drawn
      // jet where it was; netSmooth then bleeds the gap away over ~120 ms.
      const dx = jet.position.x - beforeX;
      const dy = jet.position.y - beforeY;
      const dz = jet.position.z - beforeZ;
      if (Math.hypot(dx, dy, dz) > NET_SNAP_M) {
        netSmooth.set(0, 0, 0);
      } else {
        netSmooth.x -= dx;
        netSmooth.y -= dy;
        netSmooth.z -= dz;
      }
      prevPos.x += dx;
      prevPos.y += dy;
      prevPos.z += dz;
    }
    netStats.lastError = r.error;
  };
  const netStats = { corrections: 0, lastError: 0 };

  const targetLock = new TargetLockTracker();
  targetLock.setProfile(sensorFor(aircraft));
  await world.warm(
    spawnX,
    spawnZ,
    {
      vx: jet.velocity.x,
      vz: jet.velocity.z,
      altitude: spawnY - groundY,
    },
    (t) => options.onBootProgress?.(0.12 + t * 0.88),
  );

  if (checkpoint) {
    if (fixedCheckpoint && metroWorld) {
      metroWorld.setCheckpointActive(true);
      checkpoint.startFixed(metroWorld.checkpointGates(), METRO_CHECKPOINT_TIME_LIMIT);
    } else if (cpRoute) {
      checkpoint.startFixed(cpRoute.gates, CHECKPOINT_ROUTES[cpRoute.id].timeLimit);
    } else {
      checkpoint.start(
        session.missionLevel,
        { x: spawnX, y: spawnY, z: spawnZ },
        heading,
        world.sampleFloor,
      );
    }
    rings.setGates(checkpoint.state.gates);
  }
  if (antidrone) {
    antidrone.start(
      session.missionLevel,
      { x: spawnX, y: spawnY, z: spawnZ },
      heading,
      { groundY: Math.max(groundY, WATER_LEVEL), floor: world.sampleFloor },
    );
    defenseZone = new DefenseZone(antidrone.state.base);
    scene.add(defenseZone.group);
  }
  if (attack) {
    // Pacific: alvos desenhados. Outros mapas: gerados no chão do mundo.
    const attackSurface: StrikeSurface = {
      floor: (x, z) => Math.max(world.sampleFloor(x, z), WATER_LEVEL),
      water: world.waterAt,
      blocked: (x, z, r) =>
        world.buildings
          .getCollisionAabbs({ x, z }, r + 120)
          .some((b) => Math.abs(b.cx - x) <= b.hx + r && Math.abs(b.cz - z) <= b.hz + r),
      inBounds: (x, z) => attackInBounds(mapId, x, z),
    };
    attack.start(
      session.missionLevel,
      { x: spawnX, y: spawnY, z: spawnZ },
      heading,
      mapId === MapId.PACIFIC
        ? { map: runtime.terrain ?? PACIFIC_MAP }
        : { surface: attackSurface },
    );
    for (const t of attack.state.targets) {
      world.buildings.hideBuilding(t.buildingId);
    }
    destructibles.sync(attack.state.targets);
  }
  if (practice) {
    practice.start(
      session.missionLevel,
      { x: spawnX, y: spawnY, z: spawnZ },
      heading,
      world.sampleFloor,
    );
    practiceField.sync(practice.state.targets);
  }

  const flightCam = new FlightCamera();
  flightCam.setMode(session.cameraMode);
  const fwdX = -Math.sin(heading);
  const fwdZ = -Math.cos(heading);
  flightCam.chasePivot.set(spawnX - fwdX * 18, spawnY + 5, spawnZ - fwdZ * 18);
  flightCam.lookAhead.set(spawnX + fwdX * 24, spawnY, spawnZ + fwdZ * 24);

  let cssW = 1;
  let cssH = 1;
  let rt: WebGLRenderTarget | null = null;
  const quadScene = new Scene();
  const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadMat = new MeshBasicMaterial({ depthTest: false, depthWrite: false });
  const quad = new Mesh(new PlaneGeometry(2, 2), quadMat);
  quadScene.add(quad);

  const worldNozzle = new Vector3();
  let place: PlaceOfInterest | null = null;
  let dayFactor = 1;
  let hour = world.clock.hour;
  let phase: DayPhase = world.clock.phase;
  let aim: AimSample | null = null;
  let radarContacts: RadarHudContact[] = [];

  const projectWorld = (
    wx: number,
    wy: number,
    wz: number,
  ): { x: number; y: number; on: boolean } => {
    projectTmp.set(wx, wy, wz).project(flightCam.camera);
    const on =
      projectTmp.z > -1 &&
      projectTmp.z < 1 &&
      Math.abs(projectTmp.x) <= 1.15 &&
      Math.abs(projectTmp.y) <= 1.15;
    return {
      x: (projectTmp.x * 0.5 + 0.5) * cssW,
      y: (-projectTmp.y * 0.5 + 0.5) * cssH,
      on: on && projectTmp.x >= -1 && projectTmp.x <= 1 && projectTmp.y >= -1 && projectTmp.y <= 1,
    };
  };

  /** Edge arrows stay this far (CSS px) inside the screen border. */
  const MARKER_MARGIN = 56;
  const buildTargetMarkers = (flying: NetJetPose[]): TargetMarker[] => {
    if (!net) return [];
    const cam = flightCam.camera;
    cam.updateMatrixWorld();
    const pe = cam.projectionMatrix.elements;
    const myTeam = net.playerInfo(net.selfId)?.team;
    const lockId = net.combat()?.self?.lockId ?? "";
    const out: TargetMarker[] = [];
    let nearest: TargetMarker | null = null;
    for (const o of flying) {
      const info = net.playerInfo(o.id);
      const side = info?.team === myTeam ? "ally" : "enemy";
      projectTmp.set(o.px, o.py, o.pz).applyMatrix4(cam.matrixWorldInverse);
      const sp = placeOnScreen(
        projectTmp.x,
        projectTmp.y,
        projectTmp.z,
        pe[0]!,
        pe[5]!,
        cssW,
        cssH,
        MARKER_MARGIN,
      );
      const m: TargetMarker = {
        id: o.id,
        callsign: info?.callsign ?? "",
        side,
        x: sp.x,
        y: sp.y,
        on: sp.on,
        angle: sp.angle,
        dist: Math.hypot(o.px - jet.position.x, o.py - jet.position.y, o.pz - jet.position.z),
        dAlt: o.py - jet.position.y,
        locked: lockId !== "" && o.id === lockId,
        primary: false,
      };
      if (side === "enemy" && (!nearest || m.dist < nearest.dist)) nearest = m;
      out.push(m);
    }
    const primary = out.find((m) => m.locked && m.side === "enemy") ?? nearest;
    if (primary) primary.primary = true;
    return out;
  };

  const rebuildRt = (w: number, h: number) => {
    const aspect = w / Math.max(1, h);
    const ih = Math.max(180, Math.round(baseInternalH * adaptive.scale));
    const iw = Math.max(2, Math.round(ih * aspect));
    if (rt) rt.dispose();
    rt = new WebGLRenderTarget(iw, ih, {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: true,
    });
    quadMat.map = rt.texture;
    quadMat.needsUpdate = true;
    flightCam.camera.aspect = aspect;
    flightCam.camera.updateProjectionMatrix();
  };

  const resize = (w: number, h: number) => {
    cssW = Math.max(1, w);
    cssH = Math.max(1, h);
    renderer.setSize(cssW, cssH, false);
    rebuildRt(cssW, cssH);
  };

  let telemetry: JetTelemetry = jet.tickTelemetry(1 / 60);
  let trailAcc = 0;
  let frameSfx: FlightSfxEvent[] = [];
  let prevCpRing = checkpoint?.state.ringIndex ?? 0;
  let prevCpStatus = checkpoint?.state.status ?? "IDLE";
  let prevAdKills = antidrone?.state.kills ?? 0;
  let prevAdStatus = antidrone?.state.status ?? "IDLE";
  let prevAtDestroyed = attack?.state.destroyed ?? 0;
  let prevAtStatus = attack?.state.status ?? "IDLE";
  /** Last flak burst already sounded. */
  let lastFlakId = 0;
  let shotDown = false;
  let prevTpStatus = practice?.state.status ?? "IDLE";

  const nozzleWorld = (localX: number, localY: number, localZ: number) => {
    const b = jet.basis;
    const p = jet.position;
    worldNozzle.set(
      p.x + b.x.x * localX + b.y.x * localY + b.z.x * localZ,
      p.y + b.x.y * localX + b.y.y * localY + b.z.y * localZ,
      p.z + b.x.z * localX + b.y.z * localY + b.z.z * localZ,
    );
    return worldNozzle;
  };

  const pushBoom = (x: number, y: number, z: number) => {
    frameSfx.push({
      id: y <= WATER_LEVEL + 4 ? "boom_water" : "boom",
      x,
      y,
      z,
    });
  };

  /** Classifica impacto: água / solo / ar (para VFX distinto). */
  const resolveBoomSurface = (
    x: number,
    y: number,
    z: number,
  ): "air" | "ground" | "water" => {
    const floor = world.sampleFloor(x, z);
    if (y <= WATER_LEVEL + 3.5 && floor <= WATER_LEVEL + 1.5) return "water";
    if (y <= floor + 3.5) return "ground";
    return "air";
  };

  const detonate = (x: number, y: number, z: number) => {
    let sx = x;
    let sy = y;
    let sz = z;
    const surface = resolveBoomSurface(sx, sy, sz);
    if (surface === "ground") sy = world.sampleFloor(sx, sz) + 0.55;
    else if (surface === "water") sy = WATER_LEVEL + 0.45;
    missileFx.boom(sx, sy, sz, surface);
    pushBoom(sx, sy, sz);
  };

  /** Body radius for gun hits (sphere around the target centre). */
  const GUN_R_DRONE = 4;
  const GUN_R_JET = 8; // = JET_RADIUS on the match server
  let gunHitPushed = false;
  let gunReticle: WeaponHudState["reticle"] = null;
  /** Other players' guns: visual only (tracers + flash), endless magazine. */
  const remoteGuns = new Map<string, GunSystem>();
  const remoteMuzzles: { x: number; y: number; z: number }[] = [];
  const remoteAim = { x: 0, y: 0, z: 0 };
  const rq = new Quaternion();
  const rv = new Vector3();
  const COS_GUN_CONE = Math.cos((20 * Math.PI) / 180);
  const gunHit = () => {
    gunHitAt = performance.now();
    if (!gunHitPushed) {
      gunHitPushed = true;
      frameSfx.push("gun_hit");
    }
  };
  const gunSpark = (k: { x: number; y: number; z: number; rounds: number }) => {
    gunImpacts.push({ x: k.x, y: k.y, z: k.z, rounds: k.rounds, surface: "target" });
  };
  const addGunDamage = (key: string, dmg: number): boolean => {
    const total = (gunDamage.get(key) ?? 0) + dmg;
    gunDamage.set(key, total);
    return total >= 1;
  };
  /** City boxes + live Attack targets near the jet, built once per frame. */
  let gunBoxes: BuildingAabb[] | null = null;
  const gunBoxesNow = (): BuildingAabb[] => {
    if (gunBoxes) return gunBoxes;
    // Copy: the world may hand back a cached array.
    const list = [
      ...world.buildings.getCollisionAabbs({ x: jet.position.x, z: jet.position.z }, 1800),
    ];
    if (attack) {
      for (const t of attack.state.targets) {
        if (t.promoted && !t.destroyed) list.push(t.aabb);
      }
    }
    gunBoxes = list;
    return list;
  };
  /** Shells hitting a building: only Attack targets take damage (ground ×). */
  const onGunImpact = (imp: GunImpact) => {
    gunImpacts.push(imp);
    const prof = gun.profile;
    if (!attack || !prof || imp.surface !== "building" || net) return;
    const dmg = imp.rounds * prof.damagePerRound * gunTargetMult(prof, "ground");
    const r = attack.damageAt(imp.x, imp.y, imp.z, dmg);
    if (!r) return;
    gunHit();
    if (r.destroyed) {
      const a = r.target.aabb;
      debris.burst(a.cx, a.cy, a.cz, 16);
      detonate(a.cx, a.cy + a.hy * 0.4, a.cz);
    }
    destructibles.sync(attack.state.targets);
  };
  /** One sim step of shells: move, collide, hit targets (single player). */
  const stepGun = () => {
    if (!gun.hasGun) return;
    if (!net) gun.rearm(SIM_DT);
    if (gun.activeCount() === 0) return;
    for (const imp of gun.tick(SIM_DT, world.sampleFloor, WATER_LEVEL, gunBoxesNow())) {
      onGunImpact(imp);
    }
    for (const k of gun.packets) {
      if (!k.active) continue;
      const c = world.constructions.segment(k.px, k.py, k.pz, k.x, k.y, k.z);
      if (!c) continue;
      k.active = false;
      gunImpacts.push({ x: c.x, y: c.y, z: c.z, rounds: k.rounds, surface: "building" });
    }
    if (net) {
      // Damage is the server's; locally the shells only spark on enemy jets.
      const myTeam = net.playerInfo(net.selfId)?.team;
      for (const o of remotePoses) {
        if (net.playerInfo(o.id)?.team === myTeam) continue;
        gun.hitSphere(o.px, o.py, o.pz, GUN_R_JET, "air", gunSpark);
      }
      return;
    }
    if (antidrone?.state.status === "RUN") {
      for (const d of antidrone.state.drones) {
        if (!d.alive) continue;
        const r = gun.hitSphere(d.x, d.y, d.z, GUN_R_DRONE, "drone", gunSpark);
        if (r.rounds <= 0) continue;
        gunHit();
        if (addGunDamage(`d${d.id}`, r.damage) && antidrone.killDrone(d.id)) {
          detonate(d.x, d.y, d.z);
          debris.burst(d.x, d.y, d.z, 10);
        }
      }
    }
    if (practice?.state.status === "RUN") {
      const counts = practice.acceptsGun();
      for (const t of practice.state.targets) {
        if (!t.alive) continue;
        const r = gun.hitSphere(t.x, t.y, t.z, t.radius, "practice", gunSpark);
        if (r.rounds <= 0 || !counts) continue;
        gunHit();
        if (!addGunDamage(`t${t.id}`, r.damage)) continue;
        const h = practice.killTarget(t.id);
        if (h) {
          practiceField.explode(h.x, h.y, h.z, h.radius);
          debris.burst(h.x, h.y, h.z, 18);
          practiceField.sync(practice.state.targets);
        }
      }
    }
  };

  const tick = (dt: number, input: FlightInput): FlightFrameState => {
    frameSfx = [];
    gunHitPushed = false;
    gunBoxes = null;
    if (input.pause) session.paused = !session.paused;
    if (net && session.paused) {
      // Multiplayer never freezes: the server keeps flying, so neither do we.
      input = { ...emptyInput(), pause: false };
    }

    if (session.paused && !net) {
      flightCam.setInspect(false);
      renderFrame();
      return frameState();
    }
    if (!sortieDone) flightSec += Math.max(0, dt);

    const camTarget = {
      position: jet.position,
      basis: jet.basis,
      telemetry,
    };
    const wantInspect = input.inspectHold && !session.paused;

    // Space skips the killcam (MatchHud): it must not also cycle the camera.
    if (input.cycleCamera && !wantInspect && !killcam) {
      cycleCamera(session);
      flightCam.setMode(session.cameraMode);
    }
    session.lookBackHold = input.lookBack && !wantInspect;

    const missionOver =
      (checkpoint && checkpoint.state.status !== "RUN" && checkpoint.state.status !== "IDLE") ||
      (antidrone && antidrone.state.status !== "RUN" && antidrone.state.status !== "IDLE") ||
      (attack && attack.state.status !== "RUN" && attack.state.status !== "IDLE") ||
      (practice && practice.state.status !== "RUN" && practice.state.status !== "IDLE");

    const netView = net?.combat() ?? null;
    const netDead = !!netView?.self && (netView.self.flags & JetFlag.DEAD) !== 0;
    if (net && netCombat) {
      const nowMs = performance.now();
      for (const k of net.takeKills()) netCombat.onKill(k, nowMs);
    }
    // Killcam: starts once the clip of our death is complete, while still down.
    const clip = net?.takeKillcam?.() ?? null;
    // The replay must end before the respawn: it gets the time left, minus a margin.
    const killcamBudget = (netView?.self?.respawn ?? 0) - KILLCAM_MARGIN_SEC;
    if (clip && killcamOn && netDead && net?.live() && killcamBudget >= KILLCAM_MIN_SEC) {
      const info = clip.kill.killerId ? net.playerInfo(clip.kill.killerId) : undefined;
      killcam = new KillcamPlayer(
        clip,
        netWho,
        {
          aircraft: info?.aircraft ?? null,
          avatarId: info?.avatarId ?? 0,
          frameId: info?.frameId ?? "",
          level: info?.level ?? 0,
          bot: info?.bot ?? null,
        },
        killcamBudget,
      );
    }
    if (killcam && (killcamSkip || !killcamOn || !netDead || !net?.live() || killcam.done)) {
      killcam = null;
    }
    killcamSkip = false;
    if (netDead !== netWasDead) {
      // Shot down: blow up where we are and hide the jet until the respawn snap.
      if (netDead) detonate(jet.position.x, jet.position.y, jet.position.z);
      jetRoot.visible = !netDead;
      netWasDead = netDead;
      pendingFire = false;
      pendingFlare = false;
    }
    const netHold = net !== null && (!net.live() || netDead);

    // --- Weapon select (wheel / R / ARMA) and trigger ---
    if (input.weaponCycle % 2 !== 0 && !session.paused) {
      weaponSwitchedAt = performance.now();
      if (gun.hasGun) {
        selectedWeapon = selectedWeapon === "missile" ? "gun" : "missile";
        // Holding the trigger through a switch does not fire the new weapon.
        triggerLatch = true;
        frameSfx.push("weapon_switch");
      }
    }
    if (!input.fireHeld) triggerLatch = false;
    updateMouseAim(input, wantInspect);
    const gunCold = !!missionOver || netHold || session.paused;
    const gunTrigger =
      gun.hasGun && selectedWeapon === "gun" && input.fireHeld && !triggerLatch && !gunCold;
    const missileTrigger = input.fire && selectedWeapon === "missile" && !triggerLatch;
    if (gunCold) gun.clear();
    // Online the server owns the magazine; between bursts take its count.
    if (net && netView?.self && !gunTrigger) {
      gun.ammo = Math.min(gun.magazine, netView.self.gunAmmo);
    }
    if (net) for (const h of net.takeHits?.() ?? []) if (h.dmg > 0) gunHit();
    if (
      !netHold &&
      (!missionOver ||
      checkpoint?.state.status === "RUN" ||
      antidrone?.state.status === "RUN" ||
      attack?.state.status === "RUN" ||
      practice?.state.status === "RUN")
    ) {
      // Pulse inputs survive frames that run no sim step.
      if (input.barrelRoll && !wantInspect) pendingRoll = true;
      restoreSimPose();
      reconcileNet();
      if (net) netSmooth.scale(Math.exp(-dt / NET_SMOOTH_TAU));
      const steps = stepper.advance(dt);
      for (let i = 0; i < steps; i++) {
        capturePrevPose();
        let buttons = 0;
        if (input.afterburner) buttons |= Btn.AFTERBURNER;
        if (input.airbrake) buttons |= Btn.AIRBRAKE;
        if (pendingRoll) {
          pendingRoll = false;
          buttons |= Btn.BARREL_ROLL;
        }
        if (pendingFire) {
          pendingFire = false;
          buttons |= Btn.FIRE;
        }
        if (pendingFlare) {
          pendingFlare = false;
          buttons |= Btn.FLARE;
        }
        if (gunTrigger) buttons |= Btn.GUN;
        // Quantized like the wire format, so prediction == server.
        const frame = quantizeInput({
          seq: ++inputSeq,
          bank: input.bank,
          pitch: input.pitch,
          buttons,
          ax: aimAx,
          ay: aimAy,
        });
        // Shells leave from the pose of this step's start, like the server.
        if (gun.hasGun) {
          placeGunMuzzles();
          gun.fire(SIM_DT, gunTrigger, gunMuzzles, gunAim, jet.velocity);
        }
        stepJet(frame, true);
        stepGun();
        if (predictor) {
          predictor.record(jet, frame);
          outbox.push(frame);
        }
      }
      if (net && outbox.length) {
        net.sendInputs(outbox.splice(0));
      }
      gunFiring = gunTrigger && (gun.ammo > 0 || gun.lastRounds > 0);
      flightCam.setGunShake(gunFiring ? gunShake : 0);
      applyViewPose(stepper.alpha);
      const liveTarget = {
        position: jet.position,
        basis: jet.basis,
        telemetry,
      };
      flightCam.setInspect(wantInspect, liveTarget);
      flightCam.update(
        dt,
        viewCamera(session),
        liveTarget,
        wantInspect
          ? {
              dx: input.mouseDx * mouseSens,
              dy: input.mouseDy * mouseSens,
              wheel: input.wheel,
            }
          : undefined,
      );
    } else {
      // Sortie over: jet frozen at its exact sim pose.
      gunFiring = false;
      restoreSimPose();
      stepper.reset();
      capturePrevPose();
      flightCam.setInspect(wantInspect, camTarget);
      flightCam.update(
        dt,
        viewCamera(session),
        { position: jet.position, basis: jet.basis, telemetry },
        wantInspect
          ? {
              dx: input.mouseDx * mouseSens,
              dy: input.mouseDy * mouseSens,
              wheel: input.wheel,
            }
          : undefined,
      );
    }

    if (killcam) {
      const kcNow = performance.now();
      for (const j of killcam.advance(kcNow)) detonate(j.px, j.py, j.pz);
      killcam.aim(flightCam.camera, kcNow);
    }
    /** Effect time: slows down with the killcam's slow motion (1:1 otherwise). */
    const fxDt = killcam ? dt * killcam.timeScale : dt;

    const nose = jet.basis.nose();
    const aimOrigin = {
      x: jet.position.x + nose.x * 4,
      y: jet.position.y + nose.y * 4,
      z: jet.position.z + nose.z * 4,
    };
    const cityBoxesEarly = world.buildings.getCollisionAabbs(
      { x: jet.position.x, z: jet.position.z },
      1100,
    );
    const raceMode = session.playMode === PlayMode.CHECKPOINT;
    /** Where the weapons point: the nose, or off it with free aim. */
    const aimDir = aimDirection(jet.basis, aimAx, aimAy);
    aim = sampleAim(aimOrigin, aimDir, world.sampleFloor, {
      velocity: jet.velocity,
      missilesReady: netView?.self ? netView.self.missiles : missiles.ready,
      buildings: cityBoxesEarly,
      waterLevel: WATER_LEVEL,
    });
    // sampleAim's "bore" is along aimDir: keep it as the free-aim point and put
    // the bore cross back on the real nose.
    const freeX = aim.boreX;
    const freeY = aim.boreY;
    const freeZ = aim.boreZ;
    if (aimAx !== 0 || aimAy !== 0) {
      aim = {
        ...aim,
        boreX: aimOrigin.x + nose.x * 600,
        boreY: aimOrigin.y + nose.y * 600,
        boreZ: aimOrigin.z + nose.z * 600,
      };
    }
    const aimReach = aim.range > 1 ? aim.range : DLZ_RAERO + 400;
    const meshAim = world.constructions.segment(
      aimOrigin.x,
      aimOrigin.y,
      aimOrigin.z,
      aimOrigin.x + aimDir.x * aimReach,
      aimOrigin.y + aimDir.y * aimReach,
      aimOrigin.z + aimDir.z * aimReach,
    );
    if (meshAim && meshAim.dist < aim.range) {
      aim = {
        ...aim,
        x: meshAim.x,
        y: meshAim.y,
        z: meshAim.z,
        range: meshAim.dist,
        valid: true,
        inDlz: aim.ready && meshAim.dist >= DLZ_RMIN && meshAim.dist <= DLZ_RAERO,
      };
    }
    if (!groundAim) {
      // AR-SOLO off: plain reticle, missiles fly where the weapons point.
      aim = {
        ...aim,
        x: freeX,
        y: freeY,
        z: freeZ,
        range: 0,
        valid: false,
        inDlz: false,
      };
    }

    const lockCandidates: LockCandidate[] = [];
    if (
      attack?.state.active &&
      (attack.state.status === "RUN" || attack.state.status === "IDLE")
    ) {
      for (const t of attack.state.targets) {
        if (!t.promoted || t.destroyed) continue;
        lockCandidates.push({
          id: t.id,
          kind: "ag",
          x: t.aabb.cx,
          y: t.aabb.cy + t.aabb.hy * 0.35,
          z: t.aabb.cz,
        });
      }
    }
    if (
      antidrone?.state.active &&
      (antidrone.state.status === "RUN" || antidrone.state.status === "IDLE")
    ) {
      for (const d of antidrone.state.drones) {
        if (!d.alive) continue;
        lockCandidates.push({
          id: `drone_${d.id}`,
          kind: "aa",
          x: d.x,
          y: d.y,
          z: d.z,
        });
      }
    }
    const practiceAllowsLock =
      practice != null && practice.state.lockPolicy !== "lock_forbidden";
    if (
      practiceAllowsLock &&
      practice.state.active &&
      (practice.state.status === "RUN" || practice.state.status === "IDLE")
    ) {
      for (const t of practice.state.targets) {
        if (!t.alive) continue;
        lockCandidates.push({
          id: `tp_${t.id}`,
          kind: "aa",
          x: t.x,
          y: t.y,
          z: t.z,
        });
      }
    }

    const lockMission =
      session.playMode === PlayMode.ATTACK ||
      session.playMode === PlayMode.ANTI_DRONE ||
      session.playMode === PlayMode.TARGET_PRACTICE;
    let lockState = targetLock.state;
    if (net) {
      // The server runs the lock; draw it on the target as we see it.
      const me = netView?.self;
      const tgt = me?.lockId ? remotePoses.find((p) => p.id === me.lockId) : undefined;
      if (me && tgt && !netDead) {
        lockState = {
          phase: me.flags & JetFlag.LOCKED ? "locked" : "acquiring",
          progress: me.lockProgress,
          targetId: me.lockId,
          kind: "aa",
          range: Math.hypot(tgt.px - jet.position.x, tgt.py - jet.position.y, tgt.pz - jet.position.z),
          x: tgt.px,
          y: tgt.py,
          z: tgt.pz,
        };
      } else {
        lockState = { phase: "none", progress: 0, targetId: null, kind: null, range: 0, x: 0, y: 0, z: 0 };
      }
    } else if (lockMission) {
      lockState = targetLock.tick(dt, aimOrigin, aimDir, lockCandidates);
    } else if (lockState.phase !== "none") {
      targetLock.clear();
      lockState = targetLock.state;
    }

    const showGroundMark = aim.valid && !raceMode && !session.paused;
    aimFx.group.visible = showGroundMark;
    if (showGroundMark) {
      if (lockState.phase === "locked") {
        aimFx.group.position.set(lockState.x, lockState.y, lockState.z);
        aimFx.setColor(0x59ff73, 0.85);
      } else {
        aimFx.group.position.set(aim.x, aim.y, aim.z);
        if (aim.inDlz) aimFx.setColor(0x59ff73, 0.7);
        else if (aim.ready) aimFx.setColor(0xffd93d, 0.55);
        else aimFx.setColor(0xff4d40, 0.45);
      }
    }

    const lockScreen =
      lockState.phase !== "none"
        ? projectWorld(lockState.x, lockState.y, lockState.z)
        : { x: 0, y: 0, on: false };

    aimHud = {
      valid: aim.valid,
      ready: aim.ready,
      inDlz: aim.inDlz || lockState.phase === "locked",
      range: lockState.phase !== "none" ? lockState.range : aim.range,
      raceMode,
      aim: projectWorld(aim.x, aim.y, aim.z),
      fpm: projectWorld(aim.fpmX, aim.fpmY, aim.fpmZ),
      bore: projectWorld(aim.boreX, aim.boreY, aim.boreZ),
      point: projectWorld(freeX, freeY, freeZ),
      mouseAim,
      lock: {
        phase: lockState.phase,
        progress: lockState.progress,
        kind: lockState.kind,
        range: lockState.range,
        screen: lockScreen,
      },
    };

    // Gun reticle: lead pipper on the target nearest the aim line (≤ 20°, ≤ 1.5 km),
    // else the convergence point on the boresight.
    gunReticle = null;
    const gp = gun.profile;
    if (gp && selectedWeapon === "gun" && !session.paused) {
      const maxRange = gp.muzzleVelocity * gp.life * 0.75;
      let best: { x: number; y: number; z: number; vx: number; vy: number; vz: number; d: number; cos: number } | null = null;
      const consider = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
        const dx = x - jet.position.x;
        const dy = y - jet.position.y;
        const dz = z - jet.position.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 30 || d > 1500) return;
        const cos = (dx * aimDir.x + dy * aimDir.y + dz * aimDir.z) / d;
        if (cos < COS_GUN_CONE || (best && cos <= best.cos)) return;
        best = { x, y, z, vx, vy, vz, d, cos };
      };
      if (net) {
        const myTeam = net.playerInfo(net.selfId)?.team;
        for (const o of remotePoses) {
          if ((o.flags & JetFlag.DEAD) !== 0 || net.playerInfo(o.id)?.team === myTeam) continue;
          consider(o.px, o.py, o.pz, o.vx, o.vy, o.vz);
        }
      } else {
        for (const d of antidrone?.state.drones ?? []) {
          if (d.alive) consider(d.x, d.y, d.z, d.vx, d.vy, d.vz);
        }
        for (const t of practice?.state.targets ?? []) {
          if (t.alive) consider(t.x, t.y, t.z, t.vx, t.vy, t.vz);
        }
        for (const t of attack?.state.targets ?? []) {
          if (t.promoted && !t.destroyed) consider(t.aabb.cx, t.aabb.cy, t.aabb.cz, 0, 0, 0);
        }
      }
      const tgt = best as { x: number; y: number; z: number; vx: number; vy: number; vz: number; d: number } | null;
      if (tgt) {
        const lead = gunLeadPoint(
          jet.position,
          jet.velocity,
          { x: tgt.x, y: tgt.y, z: tgt.z },
          { x: tgt.vx, y: tgt.vy, z: tgt.vz },
          gp.muzzleVelocity,
        );
        gunReticle = {
          ...projectWorld(lead.x, lead.y, lead.z),
          lead: true,
          inRange: tgt.d <= maxRange,
          range: tgt.d,
        };
      } else {
        gunReticle = {
          ...projectWorld(
            jet.position.x + aimDir.x * GUN_CONVERGENCE,
            jet.position.y + aimDir.y * GUN_CONVERGENCE,
            jet.position.z + aimDir.z * GUN_CONVERGENCE,
          ),
          lead: false,
          inRange: true,
          range: GUN_CONVERGENCE,
        };
      }
    }

    if (net) {
      // Shots are the server's: send the pulse; the launch shows up in snapshots.
      if (missileTrigger && !netDead && !netHold) pendingFire = true;
    } else if (missileTrigger && !missionOver) {
      const policy = practice?.state.lockPolicy ?? null;
      const locked = lockState.phase === "locked";
      const allowFire =
        policy !== "lock_required" || locked;
      const useLock =
        locked && policy !== "lock_forbidden";
      if (allowFire) {
        const dir = useLock
          ? {
              x: lockState.x - aimOrigin.x,
              y: lockState.y - aimOrigin.y,
              z: lockState.z - aimOrigin.z,
            }
          : aim.valid
            ? {
                x: aim.x - aimOrigin.x,
                y: aim.y - aimOrigin.y,
                z: aim.z - aimOrigin.z,
              }
            : aimDir;
        const bay = nozzleWorld(0, -0.2, 2.5);
        const fired = missiles.tryFire(
          { x: bay.x, y: bay.y, z: bay.z },
          dir,
          useLock
            ? { x: lockState.x, y: lockState.y, z: lockState.z }
            : null,
        );
        if (fired) {
          missilesFired += 1;
          frameSfx.push({
            id: "missile",
            x: bay.x,
            y: bay.y,
            z: bay.z,
            vx: jet.velocity.x,
            vy: jet.velocity.y,
            vz: jet.velocity.z,
          });
        }
      }
    }

    // --- Flares (off in Checkpoint / Tiro ao alvo) ---
    if (flaresEnabled && !missionOver && !session.paused) {
      const wantManual =
        input.flare && (flareMode === "manual" || flareMode === "both");
      let wantAuto = false;
      if (flareMode === "auto" || flareMode === "both") {
        const threat = netView
          ? netSeekerThreat(netView.missiles)
          : missiles.nearestSeekerThreat({
              x: jet.position.x,
              y: jet.position.y,
              z: jet.position.z,
            });
        if (threat) {
          wantAuto = flares.shouldAutoDeploy(threat.dist, threat.closingDot);
        }
      }
      if ((wantManual || wantAuto) && !netDead && !netHold) {
        const dumped = flares.tryDeploy({
          x: jet.position.x,
          y: jet.position.y,
          z: jet.position.z,
          vx: jet.velocity.x,
          vy: jet.velocity.y,
          vz: jet.velocity.z,
        });
        // Multiplayer: the local magazine only draws the dump; the server's counts.
        if (dumped && net) pendingFlare = true;
        if (dumped) {
          frameSfx.push({
            id: "flare",
            x: jet.position.x,
            y: jet.position.y,
            z: jet.position.z,
            vx: jet.velocity.x,
            vy: jet.velocity.y,
            vz: jet.velocity.z,
          });
        }
      }
    }
    if (flaresEnabled) {
      flares.tick(dt);
    }

    // Anti-Drone: paint (LOCK) then one slow seeker (MISSILE).
    let painted = false;
    if (
      antidrone?.state.active &&
      antidrone.state.status === "RUN" &&
      !missionOver
    ) {
      for (const d of antidrone.state.drones) {
        if (!d.alive || !droneFiresSeeker(d.kind) || droneSeekersFired.has(d.id)) {
          dronePaintAcc.delete(d.id);
          continue;
        }
        const dist = Math.hypot(
          d.x - jet.position.x,
          d.y - jet.position.y,
          d.z - jet.position.z,
        );
        if (dist > RWR_PAINT_MAX || dist < RWR_PAINT_MIN) {
          dronePaintAcc.delete(d.id);
          continue;
        }
        painted = true;
        const acc = (dronePaintAcc.get(d.id) ?? 0) + dt;
        dronePaintAcc.set(d.id, acc);
        if (acc < RWR_LOCK_ACQUIRE) continue;
        const shot = missiles.tryFireHostile(
          { x: d.x, y: d.y, z: d.z },
          {
            x: jet.position.x,
            y: jet.position.y,
            z: jet.position.z,
          },
        );
        if (shot) {
          droneSeekersFired.add(d.id);
          dronePaintAcc.delete(d.id);
          frameSfx.push({
            id: "missile",
            x: d.x,
            y: d.y,
            z: d.z,
          });
        }
      }
    } else {
      dronePaintAcc.clear();
    }

    const seekerThreat = missiles.nearestSeekerThreat({
      x: jet.position.x,
      y: jet.position.y,
      z: jet.position.z,
    });
    const netThreat = netView && netCombat ? netCombat.threats(netView) : null;
    rwr = {
      level: evaluateRwr({
        missileThreat: netThreat ? netThreat.missileThreat : !!seekerThreat,
        painted: netThreat ? netThreat.painted : painted,
      }),
    };

    const cam = flightCam.camera.position;
    missileFx.setViewOrigin(cam.x, cam.y, cam.z);
    if (flaresEnabled) {
      flareFx.setViewOrigin(cam.x, cam.y, cam.z);
      flareFx.sync(flares.state.pellets);
      flareFx.tick(dt);
    }

    const guideCtx =
      flaresEnabled && flares.windowOpen
        ? {
            player: {
              x: jet.position.x,
              y: jet.position.y,
              z: jet.position.z,
            },
            flareDecoy: flares.decoyPoint(),
            flareWindowOpen: true,
          }
        : {
            player: {
              x: jet.position.x,
              y: jet.position.y,
              z: jet.position.z,
            },
            flareDecoy: null,
            flareWindowOpen: false,
          };
    const impacts = missiles.tick(dt, world.sampleFloor, guideCtx);
    for (const m of impacts) {
      detonate(m.x, m.y, m.z);
      // Drone seekers never hurt drones (the launcher sits on the spawn point).
      if (!m.hostile) antidrone?.tryBlast(m.x, m.y, m.z, m.blastRadius);
      if (practice) {
        const hits = practice.tryBlast(
          m.x,
          m.y,
          m.z,
          m.blastRadius,
          m.guided,
        );
        for (const h of hits) {
          practiceField.explode(h.x, h.y, h.z, h.radius);
          debris.burst(h.x, h.y, h.z, 18);
        }
        if (hits.length) practiceField.sync(practice.state.targets);
      }
      if (attack) {
        const n = attack.tryBlast(m.x, m.y, m.z, m.blastRadius, m.damage);
        if (n) {
          debris.burst(m.x, m.y, m.z, 10);
          destructibles.sync(attack.state.targets);
        }
      }
    }
    const cityBoxes = cityBoxesEarly;
    for (const m of missiles.missiles) {
      if (!m.active) continue;

      // Hostile seeker proximity → player hit (counts as Anti-Drone leak).
      if (m.hostile) {
        const hitR = m.hitRadius + 10;
        const dJet = Math.hypot(
          m.x - jet.position.x,
          m.y - jet.position.y,
          m.z - jet.position.z,
        );
        if (dJet <= hitR) {
          m.active = false;
          detonate(m.x, m.y, m.z);
          antidrone?.registerPlayerHit();
          continue;
        }
      }

      // Drone seekers never hit drones: they launch from inside the drone.
      if (
        !m.hostile &&
        antidrone?.tryHitSegment(m.px, m.py, m.pz, m.x, m.y, m.z, m.hitRadius)
      ) {
        m.active = false;
        detonate(m.x, m.y, m.z);
        debris.burst(m.x, m.y, m.z, 12);
        continue;
      }

      if (practice) {
        const hit = practice.tryHitSegment(
          m.px,
          m.py,
          m.pz,
          m.x,
          m.y,
          m.z,
          m.hitRadius,
          m.guided,
        );
        if (hit) {
          m.active = false;
          detonate(hit.x, hit.y, hit.z);
          practiceField.explode(hit.x, hit.y, hit.z, hit.radius);
          debris.burst(hit.x, hit.y, hit.z, 22);
          practiceField.sync(practice.state.targets);
          continue;
        }
      }

      if (attack) {
        const r = attack.tryHitSegment(
          m.px,
          m.py,
          m.pz,
          m.x,
          m.y,
          m.z,
          m.damage,
        );
        if (r.hit) {
          m.active = false;
          detonate(m.x, m.y, m.z);
          if (r.destroyed && r.target) {
            debris.burst(r.target.aabb.cx, r.target.aabb.cy, r.target.aabb.cz, 16);
          } else {
            debris.burst(m.x, m.y, m.z, 6);
          }
          destructibles.sync(attack.state.targets);
          continue;
        }
      }

      const built = world.constructions.segment(m.px, m.py, m.pz, m.x, m.y, m.z);
      if (built) {
        m.active = false;
        m.x = built.x;
        m.y = built.y;
        m.z = built.z;
        detonate(m.x, m.y, m.z);
        continue;
      }

      const cityHit = buildingHitQuery(
        { x: m.px, y: m.py, z: m.pz },
        { x: m.x, y: m.y, z: m.z },
        cityBoxes,
      );
      if (cityHit) {
        m.active = false;
        m.x = cityHit.x;
        m.y = cityHit.y;
        m.z = cityHit.z;
        detonate(m.x, m.y, m.z);
      }
    }
    if (netCombat && netView) {
      const launchSfx = (m: { px: number; py: number; pz: number; vx: number; vy: number; vz: number }) =>
        frameSfx.push({ id: "missile", x: m.px, y: m.py, z: m.pz, vx: m.vx, vy: m.vy, vz: m.vz });
      const boomAt = (x: number, y: number, z: number) => detonate(x, y, z);
      const quiet = () => {};
      // Live missiles keep their slots during the killcam, silently; the replay's are drawn.
      netCombat.syncMissiles(netView, performance.now(), killcam ? quiet : launchSfx, killcam ? quiet : boomAt);
      const replayView = killcam?.view(performance.now()) ?? null;
      if (killcam && replayView) {
        killcam.missiles.syncMissiles(replayView, performance.now(), launchSfx, boomAt);
        missileFx.sync(killcam.missiles.slots);
      } else {
        missileFx.sync(netCombat.slots);
      }
      const dumps =
        killcam && replayView
          ? killcam.missiles.flareDumps(replayView)
          : netCombat.flareDumps(netView);
      for (const j of dumps) {
        let cm = remoteFlares.get(j.id);
        if (!cm) {
          cm = new CountermeasureSystem();
          remoteFlares.set(j.id, cm);
        }
        cm.ready = Math.max(cm.ready, 1);
        if (cm.tryDeploy({ x: j.px, y: j.py, z: j.pz, vx: j.vx, vy: j.vy, vz: j.vz })) {
          frameSfx.push({ id: "flare", x: j.px, y: j.py, z: j.pz, vx: j.vx, vy: j.vy, vz: j.vz });
        }
      }
      const pellets = [];
      for (const cm of remoteFlares.values()) {
        cm.tick(fxDt);
        pellets.push(...cm.pellets);
      }
      if (remoteFlareFx) {
        remoteFlareFx.setViewOrigin(cam.x, cam.y, cam.z);
        remoteFlareFx.sync(pellets);
        remoteFlareFx.tick(fxDt);
      }
      const myTeam = net?.playerInfo(net.selfId)?.team ?? 0;
      netHud = { ...netCombat.hud(netView, myTeam, performance.now()), killcam: killcam?.hud() ?? null };
    } else {
      missileFx.sync(missiles.missiles);
    }
    missileFx.tick(fxDt);
    debris.tick(fxDt);

    if (checkpoint?.state.active) {
      checkpoint.tick(dt, jet.position);
      rings.update(checkpoint.state.ringIndex, dt);
      if (checkpoint.state.ringIndex > prevCpRing) {
        frameSfx.push("checkpoint_ok");
      }
      prevCpRing = checkpoint.state.ringIndex;
    }
    if (checkpoint && checkpoint.state.status === "WIN" && prevCpStatus !== "WIN") {
      frameSfx.push("level_clear");
    }
    if (checkpoint) prevCpStatus = checkpoint.state.status;

    if (antidrone?.state.active) {
      antidrone.tick(dt);
      drones.sync(antidrone.state.drones);
      defenseZone?.update(dt, antidrone.state.threatDist);
      if (antidrone.state.kills > prevAdKills) {
        frameSfx.push("checkpoint_ok");
      }
      prevAdKills = antidrone.state.kills;
    }
    if (antidrone && antidrone.state.status === "WIN" && prevAdStatus !== "WIN") {
      frameSfx.push("level_clear");
    }
    if (antidrone) prevAdStatus = antidrone.state.status;

    if (attack) {
      // Single player only: the match server has no Attack mode.
      attack.tick(dt, {
        x: jet.position.x,
        y: jet.position.y,
        z: jet.position.z,
        vx: jet.velocity.x,
        vy: jet.velocity.y,
        vz: jet.velocity.z,
      });
      destructibles.sync(attack.state.targets);
      if (attack.state.destroyed > prevAtDestroyed) {
        frameSfx.push("boom");
      }
      prevAtDestroyed = attack.state.destroyed;
      for (const b of attack.state.flak) {
        if (b.id <= lastFlakId) continue;
        frameSfx.push({ id: "boom", x: b.x, y: b.y, z: b.z });
      }
      const newest = attack.state.flak[attack.state.flak.length - 1];
      if (newest) lastFlakId = Math.max(lastFlakId, newest.id);
      flakFx.sync(attack.state.flak);
      if (attack.state.failReason === "SHOT_DOWN" && !shotDown) {
        shotDown = true;
        debris.burst(jet.position.x, jet.position.y, jet.position.z, 24);
        detonate(jet.position.x, jet.position.y, jet.position.z);
      }
    }
    if (attack && attack.state.status === "WIN" && prevAtStatus !== "WIN") {
      frameSfx.push("level_clear");
    }
    if (attack) prevAtStatus = attack.state.status;

    if (practice?.state.active) {
      practice.tick(dt);
      practiceField.sync(practice.state.targets);
    }
    practiceField.tick(dt);
    if (practice && practice.state.status === "WIN" && prevTpStatus !== "WIN") {
      frameSfx.push("level_clear");
    }
    if (practice) prevTpStatus = practice.state.status;

    const worldInfo = world.update(
      dt,
      jet.position.x,
      jet.position.z,
      jet.position.y,
      {
        vx: jet.velocity.x,
        vz: jet.velocity.z,
        altitude: telemetry.radarHeight,
      },
    );
    place = worldInfo.place;
    dayFactor = worldInfo.dayFactor;
    hour = worldInfo.hour;
    phase = worldInfo.phase;
    radarContacts = worldInfo.radarContacts;
    if (remotes) {
      const others = remotes.update(fxDt, performance.now(), killcam?.jets);
      remotePoses = others;
      const flying = others.filter((o) => (o.flags & JetFlag.DEAD) === 0);
      if (flying.length && !killcam) {
        const myTeam = net?.playerInfo(net.selfId)?.team;
        radarContacts = [
          ...radarContacts,
          ...flying.map((o): RadarHudContact => ({
            x: o.px,
            y: o.py,
            z: o.pz,
            side: net?.playerInfo(o.id)?.team === myTeam ? "ally" : "enemy",
          })),
        ];
      }
      targetMarkers = killcam ? [] : buildTargetMarkers(flying);
    }

    // --- Gun visuals (per render frame, never in 30 Hz steps) ---
    gunFx.setViewOrigin(cam.x, cam.y, cam.z);
    gunFx.beginFrame();
    if (gun.profile && gunDef) {
      gunFx.addTracers({
        packets: gun.packets,
        simDt: SIM_DT,
        alpha: stepper.alpha,
        roundsPerSecond: gun.profile.roundsPerSecond,
        tracerEvery: gun.profile.tracerEvery,
        color: gunDef.tracerColor,
      });
      if (gunFiring && viewCamera(session) !== Cam.COCKPIT) {
        placeGunMuzzles(); // jet holds the drawn (view) pose here
        gunFx.addMuzzleFlash(gunMuzzles, gunHeavy);
      }
    }
    if (net) {
      const seen = new Set<string>();
      for (const o of remotePoses) {
        const firing = (o.flags & JetFlag.GUN) !== 0 && (o.flags & JetFlag.DEAD) === 0;
        let rg = remoteGuns.get(o.id);
        if (!rg && firing) {
          const ac = (net.playerInfo(o.id)?.aircraft ?? 0) as Aircraft;
          rg = new GunSystem(gunCombatFor(ac));
          remoteGuns.set(o.id, rg);
        }
        if (!rg || !rg.profile) continue;
        seen.add(o.id);
        const mounts = GUN_MOUNTS[(net.playerInfo(o.id)?.aircraft ?? 0) as Aircraft] ?? [];
        rq.set(o.qx, o.qy, o.qz, o.qw);
        remoteMuzzles.length = 0;
        for (const m of mounts) {
          rv.set(m.x, m.y, m.z).applyQuaternion(rq);
          remoteMuzzles.push({ x: o.px + rv.x, y: o.py + rv.y, z: o.pz + rv.z });
        }
        rv.set(0, 0, -GUN_CONVERGENCE).applyQuaternion(rq);
        remoteAim.x = o.px + rv.x;
        remoteAim.y = o.py + rv.y;
        remoteAim.z = o.pz + rv.z;
        rg.ammo = rg.magazine;
        rg.fire(fxDt, firing, remoteMuzzles, remoteAim, { x: o.vx, y: o.vy, z: o.vz });
        for (const imp of rg.tick(fxDt, world.sampleFloor, WATER_LEVEL, null)) gunImpacts.push(imp);
        const def = gunById(rg.profile.gunId);
        gunFx.addTracers({
          packets: rg.packets,
          simDt: fxDt,
          alpha: 1,
          roundsPerSecond: rg.profile.roundsPerSecond,
          tracerEvery: rg.profile.tracerEvery,
          color: def?.tracerColor ?? 0xffb347,
        });
        if (firing && remoteMuzzles.length) {
          gunFx.addMuzzleFlash(remoteMuzzles, (def?.caliberMm ?? 0) >= 30);
        }
      }
      for (const id of remoteGuns.keys()) if (!seen.has(id)) remoteGuns.delete(id);
    }
    for (const imp of gunImpacts) gunFx.impact(imp);
    gunImpacts.length = 0;
    gunFx.endFrame(fxDt);

    navBeacon.update(dt, jet.position.x, jet.position.z, world.sampleFloor);

    if (adaptive.tick(dt, dt * 1000)) {
      rebuildRt(cssW, cssH);
    }

    const b = jet.basis;
    jetRoot.matrixAutoUpdate = false;
    jetRoot.matrix.set(
      b.x.x, b.y.x, b.z.x, jet.position.x,
      b.x.y, b.y.y, b.z.y, jet.position.y,
      b.x.z, b.y.z, b.z.z, jet.position.z,
      0, 0, 0, 1,
    );
    jetRoot.matrixWorldNeedsUpdate = true;

    exhaust.setDrive(telemetry.afterburner, telemetry.speedNorm);
    exhaust.update(dt);
    setJetAfterburner(jetRoot, exhaust.intensity);
    const view = viewCamera(session);
    setJetExternalVisible(jetRoot, view !== Cam.COCKPIT);
    exhaust.group.visible = exhaust.group.visible && view !== Cam.COCKPIT;

    const floorY = world.sampleFloor(jet.position.x, jet.position.z);
    const agl = Math.max(0, telemetry.radarHeight);
    const lift = Math.min(1, agl / 380);
    shadowRig.position.set(
      jet.position.x + lift * 6,
      floorY + 0.35,
      jet.position.z + lift * 4,
    );
    shadowRig.rotation.y = Math.atan2(b.z.x, b.z.z);
    const fit = 1 - lift * 0.4;
    shadowRig.scale.set(fit, fit, fit);
    shadowMat.opacity = planform ? 0.5 * (1 - lift * 0.82) : 0;
    shadowRig.visible = shadowMat.opacity > 0.05 && view !== Cam.COCKPIT && !netWasDead;

    trailAcc += dt;
    if (trailAcc >= 1 / 45) {
      trailAcc = 0;
      const nozzles = exhaust.nozzleLocals();
      if (telemetry.afterburner && nozzles.length > 0) {
        // Soft ribbon wake rooted at the real nozzle exits (not 1px lines).
        const a = nozzles[0]!;
        const la = nozzleWorld(a.x, a.y, a.z + 1.4);
        abTrails.push(abL, la.x, la.y, la.z);
        if (nozzles.length > 1 && abR >= 0) {
          const b = nozzles[1]!;
          const lb = nozzleWorld(b.x, b.y, b.z + 1.4);
          abTrails.push(abR, lb.x, lb.y, lb.z);
        }
      }
      if (jet.position.y > 900 && nozzles.length > 0) {
        const a = nozzles[0]!;
        const la = nozzleWorld(a.x, a.y, a.z);
        contrails.push(ctL, la.x, la.y, la.z);
        if (nozzles.length > 1) {
          const b = nozzles[1]!;
          const lb = nozzleWorld(b.x, b.y, b.z);
          contrails.push(ctR, lb.x, lb.y, lb.z);
        }
      }
    }

    renderFrame();
    if (
      checkpoint?.state.status === "WIN" ||
      checkpoint?.state.status === "FAIL" ||
      antidrone?.state.status === "WIN" ||
      antidrone?.state.status === "FAIL" ||
      attack?.state.status === "WIN" ||
      attack?.state.status === "FAIL" ||
      practice?.state.status === "WIN" ||
      practice?.state.status === "FAIL"
    ) {
      sortieDone = true;
    }
    return frameState();
  };

  const frameState = (): FlightFrameState => {
    const b = jet.basis;
    const sfx = frameSfx;
    frameSfx = [];
    return {
      telemetry,
      session,
      view: viewCamera(session),
      inspecting: flightCam.isInspecting,
      place,
      dayFactor,
      hour,
      phase,
      obstacle: runtime.obstacleAlert
        ? obstacleAhead(
            jet.position,
            jet.velocity,
            world.buildings.getCollisionAabbs(
              jet.position,
              Math.hypot(jet.velocity.x, jet.velocity.z) * 4.2 + 80,
            ),
          )
        : NO_OBSTACLE,
      edgeWarn:
        runtime.boundary.kind === "circle"
          ? edgeWarningIntensity(
              jet.position.x,
              jet.position.z,
              runtime.boundary.radius,
              runtime.boundary.band,
            )
          : 0,
      missilesReady: net ? (net.combat()?.self?.missiles ?? 0) : missiles.ready,
      missilesMax: missiles.maxReady,
      missileRearm: net ? 1 : missiles.rearmProgress(),
      flaresReady: net ? (net.combat()?.self?.flares ?? 0) : flaresEnabled ? flares.ready : 0,
      flaresMax: flaresEnabled ? flares.state.maxReady : 0,
      net: netHud,
      targets: targetMarkers,
      rwr,
      aim,
      aimHud,
      weapon: {
        selected: selectedWeapon,
        hasGun: gunProfile !== null,
        gunEnabled,
        gunName: gunDef?.label ?? "",
        ammoName: gunDef && gunProfile ? gunAmmoName(gunDef, gunProfile.ammoId) : "",
        ammo: gun.ammo,
        magazine: gun.magazine,
        rearm: net ? 0 : gun.rearmReadiness(),
        firing: gunFiring,
        sound: gunDef?.soundId ?? "",
        heavy: gunHeavy,
        switchedAt: weaponSwitchedAt,
        hitAt: gunHitAt,
        reticle: gunReticle,
      },
      radarContacts,
      radarCoast: "radarCoast" in world ? world.radarCoast : mapId === MapId.ARENA ? NO_RADAR_COAST : null,
      mapId,
      jet: {
        x: jet.position.x,
        y: jet.position.y,
        z: jet.position.z,
        rx: b.x.x,
        ry: b.x.y,
        rz: b.x.z,
        ux: b.y.x,
        uy: b.y.y,
        uz: b.y.z,
        bx: b.z.x,
        by: b.z.y,
        bz: b.z.z,
        vx: jet.velocity.x,
        vy: jet.velocity.y,
        vz: jet.velocity.z,
      },
      sfx,
      checkpoint: checkpoint?.state ?? null,
      antidrone: antidrone?.state ?? null,
      attack: attack?.state ?? null,
      targetPractice: practice?.state ?? null,
      sortie: { missiles: missilesFired, flightSec: Math.round(flightSec) },
    };
  };

  const renderFrame = () => {
    if (!rt) return;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, flightCam.camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(quadScene, quadCam);
  };

  const setPaused = (paused: boolean) => {
    session.paused = paused;
  };

  const setMouseSens = (sens: number) => {
    mouseSens = Math.min(2, Math.max(0.35, sens));
  };

  const setFlareMode = (mode: FlareMode) => {
    flareMode = mode;
  };

  const setGroundAim = (on: boolean) => {
    groundAim = on;
  };

  const setMouseAim = (on: boolean) => {
    mouseAim = on;
    canvas.style.cursor = on ? "crosshair" : "";
    if (!on) {
      aimAx = 0;
      aimAy = 0;
    }
  };

  const setNavWaypoint = (wp: NavWaypoint | null) => {
    navBeacon.setTarget(wp);
  };

  const dispose = () => {
    remotes?.dispose();
    remoteFlareFx?.dispose();
    flightJet.dispose();
    rt?.dispose();
    exhaust.dispose();
    abTrails.dispose();
    contrails.dispose();
    missileFx.dispose();
    gunFx.dispose();
    debris.dispose();
    flareFx.dispose();
    rings.dispose();
    drones.dispose();
    defenseZone?.dispose();
    practiceField.dispose();
    destructibles.dispose();
    flakFx.dispose();
    navBeacon.dispose();
    world.dispose();
    shadow.geometry.dispose();
    shadowMat.dispose();
    planform?.dispose();
    aimFx.dispose();
    quad.geometry.dispose();
    quadMat.dispose();
    renderer.dispose();
  };

  const vfxStats = (): FlightVfxStats => {
    const s = missileFx.stats();
    return {
      particles: s.particles,
      booms: s.booms,
      dropped: s.dropped,
    };
  };

  return {
    resize,
    tick,
    setPaused,
    setMouseSens,
    setFlareMode,
    setGroundAim,
    setMouseAim,
    setNavWaypoint,
    setKillcam: (on: boolean) => {
      killcamOn = on;
    },
    skipKillcam: () => {
      killcamSkip = true;
    },
    dispose,
    renderer,
    vfxStats,
    adaptiveScale: () => adaptive.scale,
    netStats: () => ({ ...netStats, pendingInputs: predictor?.pending ?? 0 }),
  };
}

/** Área onde o Ataque pode pôr alvos: longe da borda de cada mapa. */
function attackInBounds(mapId: MapId, x: number, z: number): boolean {
  if (mapId === MapId.ARENA) {
    const lim = ARENA_HALF - ARENA_MARGIN - 800;
    return Math.abs(x) <= lim && Math.abs(z) <= lim;
  }
  if (mapId === MapId.METROPOLITAN) return Math.hypot(x, z) <= METRO_CIRCLE_R - 3000;
  if (mapId === MapId.SAO_PAULO) return Math.abs(x) <= SP_HALF - 2000 && Math.abs(z) <= SP_HALF - 2000;
  return true;
}
