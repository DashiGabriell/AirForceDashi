import {
  METRO_CIRCLE_R,
  METRO_H_MAX,
  METRO_STEP,
  METRO_GROUND_RGB,
  type MetroRoadMask,
  type MetroTerrainData,
} from "@afd/game-core";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshLambertMaterial,
  RedFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from "three";

/** Every 4th grid node: 513² vertices, about 113 m apart. */
export const METRO_MESH_STRIDE = 4;

/** Street and avenue asphalt (sRGB). */
const STREET_RGB = "#56595d";
/** Highway asphalt, a shade darker so the routes read from altitude (sRGB). */
const HIGHWAY_RGB = "#3b3e42";

/** The road mask as a single-channel texture, mipmapped so streets fade cleanly with distance. */
function roadTexture(mask: MetroRoadMask): DataTexture {
  const tex = new DataTexture(mask.data, mask.w, mask.h, RedFormat, UnsignedByteType);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Roads (B16) are painted in the terrain's own fragment shader from a world-space
 * mask: no extra geometry, no extra draw call. Mask value ~0.78 is a street,
 * 1.0 a highway; the linear filter gives soft kerbs.
 */
function paintRoads(material: MeshLambertMaterial, mask: MetroRoadMask): DataTexture {
  const tex = roadTexture(mask);
  const rect = [mask.x0, mask.z0, mask.w * mask.cell, mask.h * mask.cell] as const;
  const street = new Color(STREET_RGB);
  const highway = new Color(HIGHWAY_RGB);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.roadMask = { value: tex };
    shader.uniforms.roadStreet = { value: street };
    shader.uniforms.roadHighway = { value: highway };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vRoadUv;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vRoadUv = vec2(
  (position.x - (${rect[0].toFixed(1)})) / ${rect[2].toFixed(1)},
  (position.z - (${rect[1].toFixed(1)})) / ${rect[3].toFixed(1)}
);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vRoadUv;
uniform sampler2D roadMask;
uniform vec3 roadStreet;
uniform vec3 roadHighway;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
{
  vec2 inMask = step(vec2(0.0), vRoadUv) * step(vRoadUv, vec2(1.0));
  float road = texture2D(roadMask, vRoadUv).r * inMask.x * inMask.y;
  diffuseColor.rgb = mix(diffuseColor.rgb, roadStreet, smoothstep(0.06, 0.55, road));
  diffuseColor.rgb = mix(diffuseColor.rgb, roadHighway, smoothstep(0.84, 0.97, road));
}`,
      );
  };
  material.customProgramCacheKey = () => "afd-metro-terrain-roads-v1";
  return tex;
}

/**
 * Builds the whole 58 km terrain as one lit mesh. Vertex colors come from the
 * zoning mask, so each area reads as natural ground (grass, concrete, sand).
 * With `roads`, streets and highways are painted into the same draw (B16);
 * the mask texture is kept in `mesh.userData.roadTexture` for disposal.
 */
export function buildMetroTerrainMesh(
  t: MetroTerrainData,
  stride = METRO_MESH_STRIDE,
  roads?: MetroRoadMask,
): Mesh {
  const cells = Math.floor((t.n - 1) / stride);
  const m = cells + 1;
  const positions = new Float32Array(m * m * 3);
  const colors = new Float32Array(m * m * 3);
  const tint = new Color();

  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      const gi = i * stride;
      const gj = j * stride;
      const k = gj * t.n + gi;
      const v = (j * m + i) * 3;
      positions[v] = -METRO_CIRCLE_R + gi * METRO_STEP;
      positions[v + 1] = (t.heights[k]! * METRO_H_MAX) / 65535;
      positions[v + 2] = -METRO_CIRCLE_R + gj * METRO_STEP;

      const rgb = METRO_GROUND_RGB[t.zones[k]!] ?? METRO_GROUND_RGB[0]!;
      tint.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace);
      colors[v] = tint.r;
      colors[v + 1] = tint.g;
      colors[v + 2] = tint.b;
    }
  }

  // Two counter-clockwise triangles per cell, facing up.
  const indices = new Uint32Array(cells * cells * 6);
  let p = 0;
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * m + i;
      const b = a + 1;
      const c = a + m;
      const d = c + 1;
      indices[p++] = a;
      indices[p++] = c;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = c;
      indices[p++] = d;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const material = new MeshLambertMaterial({ vertexColors: true });
  const mesh = new Mesh(geometry, material);
  mesh.name = "MetropolitanTerrain";
  if (roads) mesh.userData.roadTexture = paintRoads(material, roads);
  return mesh;
}
