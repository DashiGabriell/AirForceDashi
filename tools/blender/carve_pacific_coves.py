"""Carve beach coves into the Pacific heightmap.

Most of the Pacific shore is cliff (0 to ~40 m within 200 m), so sand never
gets room. Each cove pushes the shoreline inland into a bay and lays a wide,
gently rising beach behind it, blending back into the original relief.

    heightmap_refined.npy  ->  heightmap_game.npy

Then pack it for the game:

    python tools/blender/carve_pacific_coves.py
    python tools/blender/export_pacific_heights.py
    python tools/bake_pause_map.py

Coves stay clear of the Dashi AFB pad and the NE Village; the script checks it.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets" / "maps" / "pacific_islands" / "heightmap_refined.npy"
OUT = ROOT / "assets" / "maps" / "pacific_islands" / "heightmap_game.npy"

WORLD = 16000.0
HALF = WORLD * 0.5
LAND = 1.2  # same threshold as sampleRegion

# Keep-out zones (world x, z): the airbase pad box and the village disc.
AIRBASE = (-2200.0, -1800.0, 2100.0, 950.0)  # x, z, halfX, halfZ
VILLAGE = (3800.0, 3600.0, 420.0)
KEEP_OUT_MARGIN = 250.0

# (name, x, z, radius m, bay depth m). Centres snap to the nearest shore cell.
COVES = [
    ("main-south", -1400.0, 2700.0, 650.0, 80.0),
    ("ne-island-south", 4000.0, -2650.0, 600.0, 70.0),
    ("south-island-north", 800.0, 4320.0, 560.0, 70.0),
    ("village-island-west", 2650.0, 3050.0, 480.0, 60.0),
    ("east-island-west", 4650.0, -150.0, 500.0, 60.0),
    ("nw-islet-south", -5900.0, -4250.0, 420.0, 50.0),
]

# Beach profile, metres above sea by metres inland from the new shoreline:
# dry sand from the waterline (just above LAND), up ~5 m over 220 m, then a
# 10% slope back into the hills.
BEACH_BASE = 1.6
BEACH_RISE = 5.0
BEACH_WIDTH = 220.0
BACK_SLOPE = 0.10
# Carving fades out between these distances inland of the new shoreline.
INLAND_KEEP = 260.0
INLAND_BLEND = 380.0


def smooth(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def beach_profile(d: np.ndarray) -> np.ndarray:
    return BEACH_BASE + BEACH_RISE * smooth(d / BEACH_WIDTH) + np.maximum(0.0, d - BEACH_WIDTH) * BACK_SLOPE


def main() -> None:
    h = np.load(SRC).astype(np.float64)
    res = h.shape[0]
    cell = WORLD / (res - 1)  # grid vertices span the map edge to edge
    coords = np.arange(res) * cell - HALF
    wx, wz = np.meshgrid(coords, coords)  # row = z, col = x

    land = h > LAND
    shore = land & ~(
        np.roll(land, 1, 0) & np.roll(land, -1, 0) & np.roll(land, 1, 1) & np.roll(land, -1, 1)
    )
    sz, sx = np.nonzero(shore)
    shore_x = coords[sx]
    shore_z = coords[sz]

    out = h.copy()
    for name, cx, cz, radius, bay in COVES:
        # Snap the centre onto the shoreline.
        k = int(np.argmin((shore_x - cx) ** 2 + (shore_z - cz) ** 2))
        cx, cz = float(shore_x[k]), float(shore_z[k])
        ax, az, hx, hz = AIRBASE
        if abs(cx - ax) < hx + radius + KEEP_OUT_MARGIN and abs(cz - az) < hz + radius + KEEP_OUT_MARGIN:
            raise SystemExit(f"cove {name} at ({cx:.0f},{cz:.0f}) reaches the airbase pad")
        vx, vz, vr = VILLAGE
        if np.hypot(cx - vx, cz - vz) < vr + radius + KEEP_OUT_MARGIN:
            raise SystemExit(f"cove {name} at ({cx:.0f},{cz:.0f}) reaches the village")

        reach = radius + 400.0
        box = (np.abs(wx - cx) < reach) & (np.abs(wz - cz) < reach)
        bz, bx = np.nonzero(box)
        px = wx[bz, bx]
        pz = wz[bz, bx]
        near = (np.abs(shore_x - cx) < reach + 500.0) & (np.abs(shore_z - cz) < reach + 500.0)
        nsx = shore_x[near]
        nsz = shore_z[near]
        dist = np.sqrt(
            np.min((px[:, None] - nsx[None, :]) ** 2 + (pz[:, None] - nsz[None, :]) ** 2, axis=1)
        )
        inland = np.where(land[bz, bx], dist, -dist)

        r = np.hypot(px - cx, pz - cz)
        w = 1.0 - smooth((r - radius * 0.45) / (radius * 0.55))
        d_new = inland - bay * w
        target = np.where(d_new <= 0.0, 0.0, beach_profile(d_new))
        # Only the strand and its first rise: past ~450 m inland the hills stay.
        w_inland = 1.0 - smooth((d_new - INLAND_KEEP) / INLAND_BLEND)
        cur = out[bz, bx]
        carved = np.minimum(cur, target)
        out[bz, bx] = cur + (carved - cur) * w * w_inland
        lowered = float(np.max(cur - out[bz, bx]))
        print(f"{name:22s} centre ({cx:7.0f},{cz:7.0f})  cut up to {lowered:6.1f} m")

    out = np.clip(out, 0.0, None)
    # Keep the same span as the source so PACIFIC_HMAX stays put.
    assert abs(out.max() - h.max()) < 1e-3, "carving touched the peak"
    np.save(OUT, out.astype(np.float32))
    print(f"wrote {OUT}  land {np.mean(out > LAND):.3f} (was {np.mean(land):.3f})")


if __name__ == "__main__":
    main()
