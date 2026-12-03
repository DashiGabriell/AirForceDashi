/**
 * Target markers for TvT: a box on each jet in view, and an arrow on the
 * screen edge pointing at enemies out of view (up and down included).
 * Pure screen math: FlightScene feeds it camera-space positions.
 */

export interface TargetMarker {
  id: string;
  callsign: string;
  side: "ally" | "enemy";
  /** Screen position in CSS px: the jet itself when `on`, else the edge arrow. */
  x: number;
  y: number;
  /** In front of the camera and inside the screen. */
  on: boolean;
  /** Edge arrow direction in screen radians (0 = right, π/2 = down). */
  angle: number;
  /** Distance to the local jet, m. */
  dist: number;
  /** Target altitude minus own altitude, m (positive = above). */
  dAlt: number;
  /** The server lock is on this jet (acquiring or locked). */
  locked: boolean;
  /** Locked target, else the nearest enemy: bigger arrow, full readout. */
  primary: boolean;
}

export interface ScreenPlacement {
  x: number;
  y: number;
  on: boolean;
  angle: number;
}

/**
 * Places a camera-space point (camera looks down −Z) on a `w`×`h` screen.
 * `p0`/`p5` are the projection matrix's x/y scale (elements[0] and [5]).
 * Off screen (or behind) the point is pushed to a rectangle inset by `margin`,
 * along the direction from the screen centre.
 */
export function placeOnScreen(
  vx: number,
  vy: number,
  vz: number,
  p0: number,
  p5: number,
  w: number,
  h: number,
  margin: number,
): ScreenPlacement {
  const cx = w / 2;
  const cy = h / 2;
  if (vz < -1e-3) {
    const nx = (p0 * vx) / -vz;
    const ny = (p5 * vy) / -vz;
    if (Math.abs(nx) <= 1 && Math.abs(ny) <= 1) {
      return { x: cx + nx * cx, y: cy - ny * cy, on: true, angle: 0 };
    }
  }
  // Direction on screen: x right, y down. Behind the camera the projected point
  // flips, so use the raw view-space direction (still right/up correct).
  let dx: number;
  let dy: number;
  if (vz < -1e-3) {
    dx = ((p0 * vx) / -vz) * cx;
    dy = (-(p5 * vy) / -vz) * cy;
  } else {
    dx = vx;
    dy = -vy;
  }
  if (Math.hypot(dx, dy) < 1e-6) {
    // Dead behind: point down (turn around).
    dx = 0;
    dy = 1;
  }
  const hx = Math.max(1, cx - margin);
  const hy = Math.max(1, cy - margin);
  const s = Math.min(hx / Math.max(Math.abs(dx), 1e-9), hy / Math.max(Math.abs(dy), 1e-9));
  return { x: cx + dx * s, y: cy + dy * s, on: false, angle: Math.atan2(dy, dx) };
}
