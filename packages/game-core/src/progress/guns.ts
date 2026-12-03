import { Aircraft } from "@afd/shared-types";
import { aircraftIdOf, type FleetAircraftId } from "./fleet";

/**
 * Internal cannons — one per airframe, as the real jet carries it.
 * Rounds and rate of fire are the real ones (docs/canhao-aeronaves-todo-v1.md §3);
 * damage is derived from the real throw weight (§4.2), never typed by hand.
 */

export type GunId =
  | "m61a1"
  | "m61a2"
  | "gau22"
  | "bk27"
  | "30m791"
  | "defa554"
  | "gsh301"
  | "gau8";

export type GunSoundId = "gun_m61" | "gun_gau22" | "gun_bk27" | "gun_30mm_slow" | "gun_gau8";

export interface GunDef {
  id: GunId;
  label: string;
  shortLabel: string;
  caliberMm: number;
  /** 2 on the Mirage (two DEFA 554), 1 elsewhere. */
  barrels: 1 | 2;
  /** Rate of fire per barrel, rounds/min. */
  roundsPerMin: number;
  /** m/s */
  muzzleVelocity: number;
  /** Real projectile mass, kg (reference, drives the damage formula). */
  projectileMassKg: number;
  /** Cone growth, milliradians: hit radius grows by range × this. */
  dispersionMrad: number;
  /** Damage multiplier against ground targets / destructibles. */
  groundMult: number;
  /** Packet life, seconds (useful range ≈ life × relative speed). */
  life: number;
  blurb: string;
  soundId: GunSoundId;
  /** Tracer tint, 0xRRGGBB. */
  tracerColor: number;
}

const WEST_TRACER = 0xffb347;
const EAST_TRACER = 0x9dff8a;

export const GUNS: readonly GunDef[] = [
  {
    id: "m61a1",
    label: "M61A1 Vulcan",
    shortLabel: "M61A1",
    caliberMm: 20,
    barrels: 1,
    roundsPerMin: 6000,
    muzzleVelocity: 1050,
    projectileMassKg: 0.1,
    dispersionMrad: 8,
    groundMult: 0.25,
    life: 1.5,
    blurb: "Rotativo de 6 canos: rajada contínua que perdoa erro de mira.",
    soundId: "gun_m61",
    tracerColor: WEST_TRACER,
  },
  {
    id: "m61a2",
    label: "M61A2 Vulcan",
    shortLabel: "M61A2",
    caliberMm: 20,
    barrels: 1,
    roundsPerMin: 6000,
    muzzleVelocity: 1050,
    projectileMassKg: 0.1,
    dispersionMrad: 8,
    groundMult: 0.25,
    life: 1.5,
    blurb: "Versão leve do Vulcan: mesma rajada contínua.",
    soundId: "gun_m61",
    tracerColor: WEST_TRACER,
  },
  {
    id: "gau22",
    label: "GAU-22/A Equalizer",
    shortLabel: "GAU-22",
    caliberMm: 25,
    barrels: 1,
    roundsPerMin: 3300,
    muzzleVelocity: 1040,
    projectileMassKg: 0.185,
    dispersionMrad: 6,
    groundMult: 0.25,
    life: 1.5,
    blurb: "Pouca munição: rajadas curtas e precisas.",
    soundId: "gun_gau22",
    tracerColor: WEST_TRACER,
  },
  {
    id: "bk27",
    label: "Mauser BK-27",
    shortLabel: "BK-27",
    caliberMm: 27,
    barrels: 1,
    roundsPerMin: 1700,
    muzzleVelocity: 1025,
    projectileMassKg: 0.26,
    dispersionMrad: 6,
    groundMult: 0.25,
    life: 1.5,
    blurb: "Revólver de cadência média e tiro pesado.",
    soundId: "gun_bk27",
    tracerColor: WEST_TRACER,
  },
  {
    id: "30m791",
    label: "GIAT 30M791",
    shortLabel: "30M791",
    caliberMm: 30,
    barrels: 1,
    roundsPerMin: 2500,
    muzzleVelocity: 1025,
    projectileMassKg: 0.265,
    dispersionMrad: 6,
    groundMult: 0.25,
    life: 1.5,
    blurb: "Pente mais curto da frota: cada tiro dói.",
    soundId: "gun_30mm_slow",
    tracerColor: WEST_TRACER,
  },
  {
    id: "defa554",
    label: "2× DEFA 554",
    shortLabel: "DEFA 554",
    caliberMm: 30,
    barrels: 2,
    roundsPerMin: 1500,
    muzzleVelocity: 815,
    projectileMassKg: 0.25,
    dispersionMrad: 7,
    groundMult: 0.25,
    life: 1.6,
    blurb: "Dois canhões de projétil lento: pede mais antecipação.",
    soundId: "gun_30mm_slow",
    tracerColor: WEST_TRACER,
  },
  {
    id: "gsh301",
    label: "GSh-30-1",
    shortLabel: "GSh-30-1",
    caliberMm: 30,
    barrels: 1,
    roundsPerMin: 1500,
    muzzleVelocity: 860,
    projectileMassKg: 0.39,
    dispersionMrad: 6,
    groundMult: 0.25,
    life: 1.6,
    blurb: "Cadência baixa e projétil lento, mas cada golpe é pesado.",
    soundId: "gun_30mm_slow",
    tracerColor: EAST_TRACER,
  },
  {
    id: "gau8",
    label: "GAU-8/A Avenger",
    shortLabel: "GAU-8",
    caliberMm: 30,
    barrels: 1,
    roundsPerMin: 3900,
    muzzleVelocity: 1010,
    projectileMassKg: 0.4,
    dispersionMrad: 5,
    groundMult: 1,
    life: 1.5,
    blurb: "O canhão da frota: 18 s de fogo que destroem alvos em solo.",
    soundId: "gun_gau8",
    tracerColor: WEST_TRACER,
  },
] as const;

export interface AircraftGun {
  gunId: GunId;
  /** Real magazine, rounds (total across barrels). */
  rounds: number;
  note?: string;
}

/** Every fleet jet: its real cannon, or null when the real jet has none (D5/D6). */
export const AIRCRAFT_GUN: Record<FleetAircraftId, AircraftGun | null> = {
  f22: { gunId: "m61a2", rounds: 480 },
  // The game mesh is an F-15E Strike Eagle (assets/3d/F-15E Strike Eagle.glb).
  f15: { gunId: "m61a1", rounds: 512, note: "F-15E: 512 tiros" },
  f16: { gunId: "m61a1", rounds: 511 },
  fa18: { gunId: "m61a2", rounds: 412 },
  typhoon: { gunId: "bk27", rounds: 150 },
  rafale: { gunId: "30m791", rounds: 125 },
  su35: { gunId: "gsh301", rounds: 150 },
  f35: { gunId: "gau22", rounds: 181, note: "F-35A: canhão interno" },
  f14: { gunId: "m61a1", rounds: 675 },
  gripen: { gunId: "bk27", rounds: 120 },
  mirage2000: { gunId: "defa554", rounds: 250, note: "2 × 125 tiros" },
  f2: { gunId: "m61a1", rounds: 512 },
  mig29: { gunId: "gsh301", rounds: 150 },
  mig35: { gunId: "gsh301", rounds: 150 },
  su57: { gunId: "gsh301", rounds: 150, note: "9A1-4071K (GSh-30-1 modernizado)" },
  yf23: null,
  f4: { gunId: "m61a1", rounds: 640, note: "F-4E: M61A1 sob o nariz" },
  su34: { gunId: "gsh301", rounds: 180 },
  a10: { gunId: "gau8", rounds: 1174 },
  b2: null,
  u2: null,
};

/** Damage band (PvP health = 1 per jet): see docs §4.2. */
export const GUN_DPS_K = 0.379;
export const GUN_DPS_MIN = 1.1;
export const GUN_DPS_MAX = 1.4;
export const GUN_DPS_A10_CAP = 1.75;
/** Below this muzzle velocity the hit radius gets +15% (aim help). */
export const GUN_SLOW_SHELL_MPS = 900;
export const GUN_SLOW_SHELL_RADIUS_MULT = 1.15;
/** Base hit radius of a packet before dispersion growth, metres. */
export const GUN_BASE_HIT_RADIUS = 1.5;

export function gunById(id: string | null | undefined): GunDef | null {
  if (!id) return null;
  return GUNS.find((g) => g.id === id) ?? null;
}

export function aircraftGun(aircraft: Aircraft): AircraftGun | null {
  return AIRCRAFT_GUN[aircraftIdOf(aircraft)] ?? null;
}

export function gunForAircraft(aircraft: Aircraft): GunDef | null {
  return gunById(aircraftGun(aircraft)?.gunId);
}

/** Rounds per second across every barrel. */
export function gunRoundsPerSecond(gun: GunDef): number {
  return (gun.roundsPerMin / 60) * gun.barrels;
}

/** Seconds of continuous fire from a full magazine. */
export function gunMagazineSeconds(aircraft: Aircraft): number {
  const mount = aircraftGun(aircraft);
  const gun = gunById(mount?.gunId);
  if (!mount || !gun) return 0;
  return mount.rounds / gunRoundsPerSecond(gun);
}

/** Real throw weight, kg/s. */
export function gunThrowWeight(gun: GunDef): number {
  return gun.projectileMassKg * gunRoundsPerSecond(gun);
}

/** Health per second on target with every round hitting (PvP scale, §4.2). */
export function gunDps(gun: GunDef): number {
  const raw = GUN_DPS_K * Math.sqrt(gunThrowWeight(gun));
  if (gun.id === "gau8") return Math.min(raw, GUN_DPS_A10_CAP);
  return Math.min(GUN_DPS_MAX, Math.max(GUN_DPS_MIN, raw));
}

export function gunDamagePerRound(gun: GunDef): number {
  return gunDps(gun) / gunRoundsPerSecond(gun);
}

/** Aim help for slow shells (GSh-30-1, DEFA 554). */
export function gunHitRadiusMult(gun: GunDef): number {
  return gun.muzzleVelocity < GUN_SLOW_SHELL_MPS ? GUN_SLOW_SHELL_RADIUS_MULT : 1;
}
