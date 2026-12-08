import { SP_ASPHALT_RGB, SP_CONCRETE_RGB, SP_MARK_WHITE, SP_MARK_YELLOW, SP_SHOULDER } from "@afd/game-core";
import { Color, MeshLambertMaterial } from "three";

export const SP_ROAD_CACHE_KEY = "afd-sp-road-v1";

/** Declarações do vertex shader (depois de `#include <common>`). */
export const ROAD_VERTEX_HEAD = /* glsl */ `
attribute vec2 aRoad;
attribute vec4 aLane;
attribute float aMark;
varying vec2 vRoad;
varying vec4 vLane;
varying float vMark;
`;

/** Atribuição das varyings (depois de `#include <begin_vertex>`). */
export const ROAD_VERTEX_BODY = /* glsl */ `
vRoad = aRoad;
vLane = aLane;
vMark = aMark;
`;

export const ROAD_FRAGMENT_HEAD = /* glsl */ `
uniform vec3 uAsphaltHw;
uniform vec3 uAsphaltPr;
uniform vec3 uConcrete;
uniform vec3 uWhite;
uniform vec3 uYellow;
varying vec2 vRoad;
varying vec4 vLane;
varying float vMark;
float spHash(float n) { return fract(sin(n) * 43758.5453); }
float spNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  return mix(spHash(i), spHash(i + 1.0), f * f * (3.0 - 2.0 * f));
}
// Cobertura de uma linha de meia largura hw a distância d (m), com
// antisserrilhado; some suave quando fica mais fina que meio pixel.
float spLine(float d, float hw) {
  float w = max(fwidth(d), 1e-4);
  float a = 1.0 - smoothstep(hw - w * 0.5, hw + w * 0.5, abs(d));
  return a * clamp(2.0 * hw / w, 0.0, 1.0);
}
`;

export const ROAD_FRAGMENT_BODY = /* glsl */ `
{
  float tone = vLane.z;
  if (tone > 1.5) {
    diffuseColor.rgb = uConcrete;
  } else {
    float u = vRoad.x;
    float v = vRoad.y;
    float hw = vLane.w;
    float lanes = max(vLane.x, 1.0);
    bool two = vLane.y > 0.5;
    vec3 base = tone < 0.5 ? uAsphaltHw : uAsphaltPr;
    base *= 1.0 + 0.04 * (spNoise(v * 0.05 + u * 0.03) * 2.0 - 1.0);
    // Borda branca contínua, 0,15 m de largura, a 0,3 m da borda.
    float white = spLine(abs(u) - (hw - 0.375), 0.075);
    // Divisórias tracejadas (4 m pintados, 12 m vazios).
    float carriage = max(2.0 * (hw - ${SP_SHOULDER.toFixed(2)}), 1.0);
    float lw = carriage / lanes;
    float q = (u + hw - ${SP_SHOULDER.toFixed(2)}) / lw;
    float k = floor(q + 0.5);
    float yellow = 0.0;
    float centerK = lanes * 0.5;
    bool isCenter = two && abs(k - centerK) < 0.01;
    if (k >= 1.0 && k <= lanes - 1.0 && !isCenter) {
      float dash = fract(v / 16.0);
      float fv = fwidth(v) / 16.0;
      float sharp = smoothstep(0.0, max(fv, 1e-4), dash) * (1.0 - smoothstep(0.25 - fv, 0.25, dash));
      float dashCov = mix(sharp, 0.25, clamp(fwidth(v) / 8.0, 0.0, 1.0));
      white = max(white, spLine((q - k) * lw, 0.075) * dashCov);
    }
    // Eixo amarelo duplo nas vias de mão dupla.
    if (two) {
      float cu = u - (centerK * lw - (carriage * 0.5));
      yellow = max(spLine(cu - 0.135, 0.06), spLine(cu + 0.135, 0.06));
    }
    float m = clamp(vMark, 0.0, 1.0);
    vec3 col = mix(base, uWhite, white * m);
    col = mix(col, uYellow, yellow * m);
    diffuseColor.rgb = col;
  }
}
`;

/** Material das vias, pontes e muros: Lambert com faixas desenhadas no shader. */
export function createSaoPauloRoadMaterial(): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: 0xffffff });
  const uniforms = {
    uAsphaltHw: { value: new Color(SP_ASPHALT_RGB.highway) },
    uAsphaltPr: { value: new Color(SP_ASPHALT_RGB.primary) },
    uConcrete: { value: new Color(SP_CONCRETE_RGB) },
    uWhite: { value: new Color(SP_MARK_WHITE) },
    uYellow: { value: new Color(SP_MARK_YELLOW) },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchRoadVertex(shader.vertexShader);
    shader.fragmentShader = patchRoadFragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => SP_ROAD_CACHE_KEY;
  return mat;
}

export function patchRoadVertex(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${ROAD_VERTEX_HEAD}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${ROAD_VERTEX_BODY}`);
}

export function patchRoadFragment(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${ROAD_FRAGMENT_HEAD}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n${ROAD_FRAGMENT_BODY}`);
}
