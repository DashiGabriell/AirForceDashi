/**
 * Free aim ("mira no mouse"): the weapons point off the nose by an offset
 * the client sends every sim tick. The offset is two normalized angles in
 * the jet's own frame — `ax` to the right, `ay` up — each -1..1 of
 * {@link AIM_CONE_RAD}, and never outside the circle of radius 1. The server
 * runs the same {@link aimDirection}, so a tampered client cannot aim
 * further than the cone.
 */

/** Half-angle of the free-aim cone around the nose. */
export const AIM_CONE_DEG = 15;
export const AIM_CONE_RAD = (AIM_CONE_DEG * Math.PI) / 180;

interface V3 {
  x: number;
  y: number;
  z: number;
}
interface BasisLike {
  /** Right. */
  x: V3;
  /** Up. */
  y: V3;
  /** Tail (the nose is -z). */
  z: V3;
}

/** Clamps an offset into the unit circle (and NaN to 0). */
export function clampAimOffset(ax: number, ay: number): { ax: number; ay: number } {
  const x = Number.isFinite(ax) ? ax : 0;
  const y = Number.isFinite(ay) ? ay : 0;
  const len = Math.hypot(x, y);
  return len > 1 ? { ax: x / len, ay: y / len } : { ax: x, ay: y };
}

/** World unit direction the weapons point at. Offset 0 → exactly the nose. */
export function aimDirection(basis: BasisLike, ax = 0, ay = 0): V3 {
  const b = basis;
  if (ax === 0 && ay === 0) return { x: -b.z.x, y: -b.z.y, z: -b.z.z };
  const c = clampAimOffset(ax, ay);
  const yaw = c.ax * AIM_CONE_RAD;
  const pitch = c.ay * AIM_CONE_RAD;
  const lx = Math.sin(yaw) * Math.cos(pitch);
  const ly = Math.sin(pitch);
  const lz = -Math.cos(yaw) * Math.cos(pitch);
  return {
    x: b.x.x * lx + b.y.x * ly + b.z.x * lz,
    y: b.x.y * lx + b.y.y * ly + b.z.y * lz,
    z: b.x.z * lx + b.y.z * ly + b.z.z * lz,
  };
}

/** Offset (clamped to the cone) that points the weapons along world `dir`. */
export function aimOffsetFromDir(basis: BasisLike, dir: V3): { ax: number; ay: number } {
  const b = basis;
  const lx = dir.x * b.x.x + dir.y * b.x.y + dir.z * b.x.z;
  const ly = dir.x * b.y.x + dir.y * b.y.y + dir.z * b.y.z;
  const lf = -(dir.x * b.z.x + dir.y * b.z.y + dir.z * b.z.z);
  if (!(lf > 1e-6) && Math.abs(lx) < 1e-9 && Math.abs(ly) < 1e-9) return { ax: 0, ay: 0 };
  const yaw = Math.atan2(lx, lf);
  const pitch = Math.atan2(ly, Math.hypot(lx, lf));
  return clampAimOffset(yaw / AIM_CONE_RAD, pitch / AIM_CONE_RAD);
}
