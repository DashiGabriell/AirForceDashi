/**
 * Radial proximity to a circular world edge.
 *
 * Returns 0 up to `radius - band`, then a smoothstep to 1 at `radius` and
 * beyond. Used by the HUD warning and by the edge cloud band.
 */
export function edgeWarningIntensity(
  x: number,
  z: number,
  radius: number,
  band = 2000,
): number {
  const r = Math.max(0, radius);
  const b = Math.min(Math.max(1, band), Math.max(1, r));
  const start = r - b;
  const d = Math.hypot(x, z);
  if (d <= start) return 0;
  const t = Math.min(1, (d - start) / b);
  return t * t * (3 - 2 * t);
}
