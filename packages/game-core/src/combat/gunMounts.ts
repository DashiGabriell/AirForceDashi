import { Aircraft } from "@afd/shared-types";

export interface GunMount {
  x: number;
  y: number;
  z: number;
}

/**
 * Cannon muzzles in the jet's local frame (nose −Z, length 9, centred), one per
 * barrel. Measured on each game GLB at the real gun station: fraction of the
 * length from the nose, side and height (docs/canhao-aeronaves-todo-v1.md §Fase 4).
 * Empty on jets without a gun.
 */
export const GUN_MOUNTS: Record<Aircraft, readonly GunMount[]> = {
  // Right wing root, upper fuselage side (door).
  [Aircraft.F22_RAPTOR]: [{ x: 0.5, y: -0.35, z: -0.9 }],
  // Right wing root.
  [Aircraft.F15_EAGLE]: [{ x: 0.56, y: -0.45, z: -0.54 }],
  // Left strake, behind the canopy.
  [Aircraft.F16_FALCON]: [{ x: -0.42, y: -0.5, z: -1.17 }],
  // Nose, top, centre line.
  [Aircraft.FA18_SUPER_HORNET]: [{ x: 0, y: -0.44, z: -3.87 }],
  // Right wing root, lower fuselage.
  [Aircraft.TYPHOON]: [{ x: 0.52, y: -0.85, z: -0.27 }],
  // Right side by the intake.
  [Aircraft.RAFALE]: [{ x: 0.55, y: -0.75, z: -1.26 }],
  // Right LERX.
  [Aircraft.SU35]: [{ x: 0.4, y: -0.16, z: -1.62 }],
  // Left, above the intake (door).
  [Aircraft.F35_LIGHTNING]: [{ x: -0.48, y: 0.1, z: -1.08 }],
  // Left lower forward fuselage.
  [Aircraft.F14_TOMCAT]: [{ x: -0.35, y: -0.25, z: -2.88 }],
  // Left lower fuselage.
  [Aircraft.GRIPEN]: [{ x: -0.41, y: -0.79, z: -0.36 }],
  // Two DEFA 554, one under each intake.
  [Aircraft.MIRAGE_2000]: [
    { x: -0.23, y: -1.0, z: -0.72 },
    { x: 0.23, y: -1.0, z: -0.72 },
  ],
  // Left wing root (like the F-16).
  [Aircraft.F2]: [{ x: -0.42, y: -0.58, z: -1.17 }],
  // Left LERX.
  [Aircraft.MIG29]: [{ x: -0.29, y: -0.29, z: -1.62 }],
  [Aircraft.MIG35]: [{ x: -0.25, y: -0.25, z: -1.62 }],
  // Right LERX.
  [Aircraft.SU57]: [{ x: 0.35, y: -0.15, z: -1.62 }],
  [Aircraft.YF23]: [],
  // Under the nose, centre line (F-4E).
  [Aircraft.F4_PHANTOM]: [{ x: 0, y: -0.72, z: -4.05 }],
  // Right LERX.
  [Aircraft.SU34]: [{ x: 0.39, y: -0.16, z: -1.26 }],
  // GAU-8 barrel cluster at the nose tip, under the centre line, a hair left.
  [Aircraft.A10]: [{ x: -0.03, y: -0.63, z: -4.5 }],
  [Aircraft.B2]: [],
  [Aircraft.U2]: [],
};

interface BasisLike {
  x: { x: number; y: number; z: number };
  y: { x: number; y: number; z: number };
  z: { x: number; y: number; z: number };
}

/**
 * World muzzles of `aircraft` for a jet at `pos` with `basis`, plus the
 * convergence point `range` metres down the boresight (nose = −basis.z).
 * Client and match server both use this, so shots leave from the same place.
 * `dir` (unit, free aim) moves the convergence point off the boresight.
 */
export function gunMuzzlesWorld(
  aircraft: Aircraft,
  pos: { x: number; y: number; z: number },
  basis: BasisLike,
  range: number,
  dir?: { x: number; y: number; z: number },
): { muzzles: { x: number; y: number; z: number }[]; aim: { x: number; y: number; z: number } } {
  const mounts = GUN_MOUNTS[aircraft] ?? [];
  const b = basis;
  const muzzles = mounts.map((m) => ({
    x: pos.x + b.x.x * m.x + b.y.x * m.y + b.z.x * m.z,
    y: pos.y + b.x.y * m.x + b.y.y * m.y + b.z.y * m.z,
    z: pos.z + b.x.z * m.x + b.y.z * m.y + b.z.z * m.z,
  }));
  return {
    muzzles,
    aim: dir
      ? { x: pos.x + dir.x * range, y: pos.y + dir.y * range, z: pos.z + dir.z * range }
      : { x: pos.x - b.z.x * range, y: pos.y - b.z.y * range, z: pos.z - b.z.z * range },
  };
}
