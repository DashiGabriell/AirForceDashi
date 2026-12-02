import { STADIUM_CENTER } from "./metroCoastal";
import type { MetroBuilding } from "./metroDowntown";

/**
 * Advertising slots of the Metropolitan (B10, Q4, §4.6). Technical
 * groundwork only: no sales. Brands are fictional. Every panel is one
 * instance of a single mesh whose texture is an atlas, picked per instance by
 * UV offset, so adding brands never adds draw calls.
 */

export type AdSlotType = "facade" | "naming-rights";

export interface AdSlot {
  id: string;
  type: AdSlotType;
  /** Volume the panel is fixed to. */
  buildingId: string;
  /** Panel centre, metres. */
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Outward unit normal of the face, on the ground plane. */
  nx: number;
  nz: number;
  /** Icons and stadium naming rights sell at a premium. */
  premium: boolean;
  /** Tile of the atlas shown today (placeholder brand). */
  brand: number;
}

/** Fictional placeholder brands (§4.6: never real marks). */
export const AD_BRANDS: readonly { name: string; bg: string; fg: string }[] = [
  { name: "AURORA CAFÉ", bg: "#5a2d1a", fg: "#ffd9a0" },
  { name: "VORTEX ENERGIA", bg: "#0d3b66", fg: "#f4d35e" },
  { name: "LUMEN BANK", bg: "#14213d", fg: "#fca311" },
  { name: "ORBE SEGUROS", bg: "#2a9d8f", fg: "#ffffff" },
  { name: "BRISA MOTORS", bg: "#c1121f", fg: "#fdf0d5" },
  { name: "COBALTO TECH", bg: "#1b263b", fg: "#7fdbff" },
  { name: "SOLAR AIRWAYS", bg: "#f77f00", fg: "#1d1d1d" },
  { name: "MARÉ TELECOM", bg: "#3a0ca3", fg: "#f1f1f1" },
];
/** Atlas grid: AD_ATLAS_COLS × AD_ATLAS_ROWS tiles, one per brand. */
export const AD_ATLAS_COLS = 4;
export const AD_ATLAS_ROWS = 2;
/** Gap kept between a panel and the edges of its face, metres. */
export const AD_FACE_MARGIN = 4;
/** Panel stands this far off the face, so it never z-fights. */
export const AD_OFFSET = 0.8;
const AD_ASPECT = 2;
const AD_MAX_W = 48;
/** Panels on this many of the tallest Downtown towers, besides the icons. */
const TOWER_PANELS = 20;

function brandOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) | 0;
  return Math.abs(h) % AD_BRANDS.length;
}

/** A panel near the top of one axis-aligned face of a volume. */
function facadePanel(b: MetroBuilding, face: "n" | "s" | "e" | "w", premium: boolean): AdSlot {
  const alongX = face === "n" || face === "s";
  const faceW = alongX ? b.w : b.d;
  const w = Math.min(AD_MAX_W, faceW - 2 * AD_FACE_MARGIN);
  const h = w / AD_ASPECT;
  const nx = face === "e" ? 1 : face === "w" ? -1 : 0;
  const nz = face === "s" ? 1 : face === "n" ? -1 : 0;
  const half = alongX ? b.d / 2 : b.w / 2;
  return {
    id: `ad-${b.id}-${face}`,
    type: "facade",
    buildingId: b.id,
    x: b.x + nx * (half + AD_OFFSET),
    y: b.base + b.h - AD_FACE_MARGIN - h / 2,
    z: b.z + nz * (half + AD_OFFSET),
    w,
    h,
    nx,
    nz,
    premium,
    brand: brandOf(`${b.id}-${face}`),
  };
}

/**
 * Slot table: each Downtown icon carries premium panels on its four faces,
 * the 20 tallest towers one panel on the face toward the main crossing, and
 * the stadium four naming-rights panels on the outer stands at the ends of
 * its two axes.
 */
export function buildMetroAdSlots(buildings: readonly MetroBuilding[]): AdSlot[] {
  const out: AdSlot[] = [];
  for (const b of buildings) {
    if (b.kind !== "icon") continue;
    for (const f of ["n", "s", "e", "w"] as const) out.push(facadePanel(b, f, true));
  }
  const towers = buildings
    .filter((b) => b.kind === "tower" && b.id.startsWith("dt-"))
    .sort((a, b) => b.h - a.h || (a.id < b.id ? -1 : 1))
    .slice(0, TOWER_PANELS);
  for (const b of towers) {
    // Face toward the Downtown centre crossing, so the panels read from the avenues.
    const dx = -400 - b.x;
    const dz = -5000 - b.z;
    const face = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? "e" : "w") : dz > 0 ? "s" : "n";
    out.push(facadePanel(b, face, false));
  }
  const stands = buildings.filter((b) => b.kind === "stadium");
  const n = stands.length;
  for (const k of [0, n / 4, n / 2, (3 * n) / 4].map(Math.round)) {
    const b = stands[k % n];
    if (!b) continue;
    const yaw = b.yaw ?? 0;
    // Local +z of the segment, flipped to point away from the stadium centre.
    let nx = Math.sin(yaw);
    let nz = Math.cos(yaw);
    if (nx * (b.x - STADIUM_CENTER.x) + nz * (b.z - STADIUM_CENTER.z) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const w = Math.min(AD_MAX_W, b.w - 2 * AD_FACE_MARGIN);
    const h = Math.min(w / AD_ASPECT, b.h - 2 * AD_FACE_MARGIN);
    out.push({
      id: `ad-${b.id}-naming`,
      type: "naming-rights",
      buildingId: b.id,
      x: b.x + nx * (b.d / 2 + AD_OFFSET),
      y: b.base + b.h - AD_FACE_MARGIN - h / 2,
      z: b.z + nz * (b.d / 2 + AD_OFFSET),
      w,
      h,
      nx,
      nz,
      premium: true,
      brand: 6,
    });
  }
  return out;
}

/** UV offset of a brand's tile in the atlas (bottom-left origin). */
export function adTileOffset(brand: number): { u: number; v: number } {
  const col = brand % AD_ATLAS_COLS;
  const row = Math.floor(brand / AD_ATLAS_COLS) % AD_ATLAS_ROWS;
  return { u: col / AD_ATLAS_COLS, v: 1 - (row + 1) / AD_ATLAS_ROWS };
}
