import { Basis } from "./basis";

/** Unit quaternion (x, y, z, w). Pure math, no Three — runs on the match server. */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Rotation whose matrix columns are the basis axes (x = right, y = up, z = tail). */
export function basisToQuat(b: Basis): Quat {
  const m00 = b.x.x, m01 = b.y.x, m02 = b.z.x;
  const m10 = b.x.y, m11 = b.y.y, m12 = b.z.y;
  const m20 = b.x.z, m21 = b.y.z, m22 = b.z.z;
  const tr = m00 + m11 + m22;
  let x: number, y: number, z: number, w: number;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    w = 0.25 / s;
    x = (m21 - m12) * s;
    y = (m02 - m20) * s;
    z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  const n = Math.hypot(x, y, z, w) || 1;
  return { x: x / n, y: y / n, z: z / n, w: w / n };
}

/** Writes the quaternion's rotation into `out` (axes as columns). */
export function quatToBasis(q: Quat, out: Basis = new Basis()): Basis {
  // Wire quaternions are rounded, so not quite unit: normalise first.
  const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  const x = q.x / n, y = q.y / n, z = q.z / n, w = q.w / n;
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  out.x.set(1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy));
  out.y.set(2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx));
  out.z.set(2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy));
  return out;
}
