import {
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshLambertMaterial,
  RedFormat,
  UnsignedByteType,
} from "three";
import { SP_HALF, SP_STREET_PER_M, SP_STREET_TEX, SP_STREET_ZERO } from "@afd/game-core";

/**
 * Chão de São Paulo: Lambert com a cor por zona nos vértices e, quando há o
 * campo das ruas, as ruas pintadas por cima. O campo é uma distância com
 * sinal: a borda sai nítida de perto (limiar no zero) e suavizada pelo
 * `fwidth` de longe. Fora do quadrado (avental) não há rua.
 */
export const SP_TERRAIN_CACHE_KEY = "afd-sp-terrain-streets-v1";
/** Asfalto das ruas (sRGB), um pouco mais claro que o das avenidas. */
export const SP_STREET_RGB = "#4a4c50";
/** Quanto a rua cobre o chão no miolo. */
export const SP_STREET_OPACITY = 0.85;

export const TERRAIN_VERTEX_HEAD = /* glsl */ `
varying vec2 vSpXZ;
`;
export const TERRAIN_VERTEX_BODY = /* glsl */ `
vSpXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
`;
export const TERRAIN_FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uStreets;
uniform vec3 uStreetColor;
varying vec2 vSpXZ;
`;
export const TERRAIN_FRAGMENT_BODY = /* glsl */ `
{
  vec2 spUv = (vSpXZ + ${SP_HALF.toFixed(1)}) / ${(2 * SP_HALF).toFixed(1)};
  float spIn = step(0.0, spUv.x) * step(spUv.x, 1.0) * step(0.0, spUv.y) * step(spUv.y, 1.0);
  float spD = (texture2D(uStreets, spUv).r * 255.0 - ${SP_STREET_ZERO.toFixed(1)}) / ${SP_STREET_PER_M.toFixed(1)};
  float spW = max(fwidth(spD), 0.35);
  float spA = clamp(0.5 - spD / spW, 0.0, 1.0) * spIn;
  diffuseColor.rgb = mix(diffuseColor.rgb, uStreetColor, spA * ${SP_STREET_OPACITY.toFixed(2)});
}
`;

export function patchTerrainVertex(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${TERRAIN_VERTEX_HEAD}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${TERRAIN_VERTEX_BODY}`);
}

export function patchTerrainFragment(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${TERRAIN_FRAGMENT_HEAD}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n${TERRAIN_FRAGMENT_BODY}`);
}

/** Textura R8 do campo das ruas (4096², mipmaps). */
export function createStreetTexture(field: Uint8Array): DataTexture {
  if (field.length !== SP_STREET_TEX * SP_STREET_TEX) {
    throw new Error(`São Paulo: ruas com ${field.length} bytes, esperado ${SP_STREET_TEX * SP_STREET_TEX}`);
  }
  const tex = new DataTexture(field, SP_STREET_TEX, SP_STREET_TEX, RedFormat, UnsignedByteType);
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

/** Material do chão. Sem `streets` é o Lambert de sempre; com ele, a textura é descartada junto. */
export function createSaoPauloTerrainMaterial(streets: Uint8Array | null): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ vertexColors: true });
  if (!streets) return mat;
  const tex = createStreetTexture(streets);
  const uniforms = { uStreets: { value: tex }, uStreetColor: { value: new Color(SP_STREET_RGB) } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchTerrainVertex(shader.vertexShader);
    shader.fragmentShader = patchTerrainFragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => SP_TERRAIN_CACHE_KEY;
  mat.addEventListener("dispose", () => tex.dispose());
  return mat;
}
