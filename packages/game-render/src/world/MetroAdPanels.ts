import {
  AD_ATLAS_COLS,
  AD_ATLAS_ROWS,
  AD_BRANDS,
  adTileOffset,
  type AdSlot,
} from "@afd/game-core";
import {
  CanvasTexture,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";

const TILE_W = 512;
const TILE_H = 256;

/** One atlas for every placeholder brand: a tile each, colors and name only. */
function buildAtlas(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TILE_W * AD_ATLAS_COLS;
  canvas.height = TILE_H * AD_ATLAS_ROWS;
  const ctx = canvas.getContext("2d")!;
  AD_BRANDS.forEach((b, i) => {
    const x = (i % AD_ATLAS_COLS) * TILE_W;
    const y = Math.floor(i / AD_ATLAS_COLS) * TILE_H;
    ctx.fillStyle = b.bg;
    ctx.fillRect(x, y, TILE_W, TILE_H);
    ctx.strokeStyle = b.fg;
    ctx.lineWidth = 10;
    ctx.strokeRect(x + 14, y + 14, TILE_W - 28, TILE_H - 28);
    ctx.fillStyle = b.fg;
    ctx.font = "bold 64px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.name, x + TILE_W / 2, y + TILE_H / 2, TILE_W - 60);
  });
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Ad panels (B10): every slot is one instance of a single plane mesh; the
 * brand is a per-instance UV offset into the atlas, so the draw-call count
 * does not grow with the number of brands.
 */
export function buildAdPanels(slots: readonly AdSlot[]): InstancedMesh {
  const geometry = new PlaneGeometry(1, 1);
  const tiles = new Float32Array(slots.length * 2);
  slots.forEach((s, i) => {
    const o = adTileOffset(s.brand);
    tiles[i * 2] = o.u;
    tiles[i * 2 + 1] = o.v;
  });
  geometry.setAttribute("adTile", new InstancedBufferAttribute(tiles, 2));
  const material = new MeshBasicMaterial({ map: buildAtlas() });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 adTile;")
      .replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>\nvMapUv = uv * vec2(${(1 / AD_ATLAS_COLS).toFixed(6)}, ${(1 / AD_ATLAS_ROWS).toFixed(6)}) + adTile;`,
      );
  };
  material.customProgramCacheKey = () => "afd-metro-ads-v1";
  const mesh = new InstancedMesh(geometry, material, Math.max(slots.length, 1));
  mesh.name = "MetropolitanAds";
  mesh.count = slots.length;
  const m = new Matrix4();
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const p = new Vector3();
  const sc = new Vector3();
  slots.forEach((s, i) => {
    q.setFromAxisAngle(up, Math.atan2(s.nx, s.nz));
    p.set(s.x, s.y, s.z);
    sc.set(s.w, s.h, 1);
    mesh.setMatrixAt(i, m.compose(p, q, sc));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}
