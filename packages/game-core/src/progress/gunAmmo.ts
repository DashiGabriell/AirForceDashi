import type { GunDef, GunId } from "./guns";

/**
 * Cannon ammunition — a loadout item (docs/canhao-aeronaves-todo-v1.md §5).
 * Four generic kinds, same rules for every gun; each gun shows them under the
 * real round's name, and never offers a kind it has no real round for.
 */
export type GunAmmoId = "mixed" | "hei" | "ap" | "tracer";

export const DEFAULT_GUN_AMMO: GunAmmoId = "mixed";

export interface GunAmmoDef {
  id: GunAmmoId;
  label: string;
  shortLabel: string;
  /** Against jets and drones. */
  airMult: number;
  /** Against ground targets (stacks with the gun's groundMult). */
  groundMult: number;
  velocityMult: number;
  hitRadiusMult: number;
  /** One tracer every N rounds. */
  tracerEvery: number;
  upside: string;
  downside: string;
}

export const GUN_AMMO: readonly GunAmmoDef[] = [
  {
    id: "mixed",
    label: "Mista",
    shortLabel: "MIX",
    airMult: 1,
    groundMult: 1,
    velocityMult: 1,
    hitRadiusMult: 1,
    tracerEvery: 5,
    upside: "Equilibrada contra jatos e solo",
    downside: "Sem especialidade",
  },
  {
    id: "hei",
    label: "Explosiva-incendiária",
    shortLabel: "HEI",
    airMult: 1.15,
    groundMult: 0.6,
    velocityMult: 0.97,
    hitRadiusMult: 1,
    tracerEvery: 5,
    upside: "+15% contra jatos e drones",
    downside: "−40% contra solo",
  },
  {
    id: "ap",
    label: "Perfurante",
    shortLabel: "AP",
    airMult: 0.9,
    groundMult: 2,
    velocityMult: 1.04,
    hitRadiusMult: 0.95,
    tracerEvery: 5,
    upside: "2× contra solo, projétil mais rápido",
    downside: "−10% contra jatos",
  },
  {
    id: "tracer",
    label: "Traçante / fragmentação",
    shortLabel: "TRC",
    airMult: 0.85,
    groundMult: 0.85,
    velocityMult: 1,
    hitRadiusMult: 1.15,
    tracerEvery: 2,
    upside: "+15% de raio de acerto, mais traçantes",
    downside: "−15% de dano",
  },
] as const;

/** Real round name per gun and kind. Missing kind = not offered. */
export const GUN_AMMO_NAMES: Record<GunId, Partial<Record<GunAmmoId, string>>> = {
  m61a1: {
    mixed: "Cinto de combate (PGU-28/B + M56)",
    hei: "M56A3 HEI",
    ap: "M53 API",
    tracer: "M940 MPTS",
  },
  m61a2: {
    mixed: "Cinto de combate (PGU-28/B + M56)",
    hei: "M56A3 HEI",
    ap: "M53 API",
    tracer: "M940 MPTS",
  },
  gau22: {
    mixed: "Cinto de combate",
    hei: "PGU-32/U SAPHEI-T",
    ap: "PGU-47/U APEX",
    tracer: "PGU-48/B FAP",
  },
  bk27: {
    mixed: "Cinto de combate",
    hei: "HEI-T",
    ap: "FAPDS",
    tracer: "Traçante",
  },
  "30m791": {
    mixed: "Cinto de combate",
    hei: "HEI",
    ap: "SAPHEI",
    tracer: "Traçante",
  },
  defa554: {
    mixed: "Cinto de combate",
    hei: "HEI",
    ap: "AP",
    tracer: "Traçante",
  },
  gsh301: {
    mixed: "Cinto de combate",
    hei: "OFZ",
    ap: "BR",
    tracer: "OR-T",
  },
  gau8: {
    mixed: "Cinto de combate (PGU-14 + PGU-13)",
    hei: "PGU-13/B HEI",
    ap: "PGU-14/B API",
  },
};

export function gunAmmoById(id: string | null | undefined): GunAmmoDef | null {
  if (!id) return null;
  return GUN_AMMO.find((a) => a.id === id) ?? null;
}

/** Kinds this gun offers, in catalog order. */
export function ammoForGun(gun: GunDef | null): GunAmmoDef[] {
  if (!gun) return [];
  const names = GUN_AMMO_NAMES[gun.id];
  return GUN_AMMO.filter((a) => names[a.id] !== undefined);
}

export function gunAmmoName(gun: GunDef, ammo: GunAmmoId): string {
  return GUN_AMMO_NAMES[gun.id][ammo] ?? gunAmmoById(ammo)?.label ?? ammo;
}

export function isGunAmmoCompatible(gun: GunDef | null, ammoId: string): boolean {
  if (!gun) return false;
  return ammoForGun(gun).some((a) => a.id === ammoId);
}
