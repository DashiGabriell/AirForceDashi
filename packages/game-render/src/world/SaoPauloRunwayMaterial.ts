import { SP_CONCRETE_RGB, SP_MARK_WHITE } from "@afd/game-core";
import { Color, MeshLambertMaterial } from "three";

/**
 * Pistas de São Paulo (B4): asfalto com borda branca, eixo tracejado (30 m
 * pintados, 20 m de vão), faixas de cabeceira e o número da pista em sete
 * segmentos, lido por quem pousa. Só visual.
 */
export const SP_RUNWAY_CACHE_KEY = "afd-sp-runway-v1";
export const SP_RUNWAY_ASPHALT = "#2e3135";

export const RUNWAY_VERTEX_HEAD = /* glsl */ `
attribute vec3 aRw;
attribute vec4 aRwInfo;
varying vec3 vRw;
varying vec4 vRwInfo;
`;

export const RUNWAY_VERTEX_BODY = /* glsl */ `
vRw = aRw;
vRwInfo = aRwInfo;
`;

export const RUNWAY_FRAGMENT_HEAD = /* glsl */ `
uniform vec3 uRwAsphalt;
uniform vec3 uRwWhite;
uniform vec3 uRwSkirt;
varying vec3 vRw;
varying vec4 vRwInfo;
float rwBox(vec2 p, vec2 lo, vec2 hi) {
  return step(lo.x, p.x) * step(p.x, hi.x) * step(lo.y, p.y) * step(p.y, hi.y);
}
float rwBit(float m, float i) { return mod(floor(m / exp2(i)), 2.0); }
// Sete segmentos (bits a..g = 0..6) numa caixa w × h, traço t.
float rwSeven(vec2 p, float m, float w, float h, float t) {
  float c = 0.0;
  c += rwBit(m, 0.0) * rwBox(p, vec2(0.0, h - t), vec2(w, h));
  c += rwBit(m, 1.0) * rwBox(p, vec2(w - t, h * 0.5), vec2(w, h));
  c += rwBit(m, 2.0) * rwBox(p, vec2(w - t, 0.0), vec2(w, h * 0.5));
  c += rwBit(m, 3.0) * rwBox(p, vec2(0.0, 0.0), vec2(w, t));
  c += rwBit(m, 4.0) * rwBox(p, vec2(0.0, 0.0), vec2(t, h * 0.5));
  c += rwBit(m, 5.0) * rwBox(p, vec2(0.0, h * 0.5), vec2(t, h));
  c += rwBit(m, 6.0) * rwBox(p, vec2(0.0, h * 0.5 - t * 0.5), vec2(w, h * 0.5 + t * 0.5));
  return min(c, 1.0);
}
float rwDigitMask(float d) {
  if (d < 0.5) return 63.0;
  if (d < 1.5) return 6.0;
  if (d < 2.5) return 91.0;
  if (d < 3.5) return 79.0;
  if (d < 4.5) return 102.0;
  if (d < 5.5) return 109.0;
  if (d < 6.5) return 125.0;
  if (d < 7.5) return 7.0;
  if (d < 8.5) return 127.0;
  return 111.0;
}
// L, C e R (R desenhado como P: o mais próximo em sete segmentos).
float rwLetterMask(float l) {
  if (l < 1.5) return 56.0;
  if (l < 2.5) return 57.0;
  return 115.0;
}
// Designador na cabeceira: g.x à direita de quem pousa, g.y para a frente a partir da base.
float rwDesignator(vec2 g, float code) {
  if (code < 4.0) return 0.0;
  float num = floor(code / 4.0);
  float letter = code - num * 4.0;
  float w = 4.5;
  float h = 9.0;
  float t = 1.0;
  float c = 0.0;
  float base = 0.0;
  if (letter > 0.5) {
    c = max(c, rwSeven(g - vec2(-w * 0.5, 0.0), rwLetterMask(letter), w, h, t));
    base = h + 3.0;
  }
  float tens = floor(num / 10.0);
  float ones = num - tens * 10.0;
  c = max(c, rwSeven(g - vec2(-w - 0.75, base), rwDigitMask(tens), w, h, t));
  c = max(c, rwSeven(g - vec2(0.75, base), rwDigitMask(ones), w, h, t));
  return c;
}
`;

export const RUNWAY_FRAGMENT_BODY = /* glsl */ `
{
  if (vRw.z > 0.5) {
    diffuseColor.rgb = uRwSkirt;
  } else {
    float u = vRw.x;
    float v = vRw.y;
    float L = vRwInfo.x;
    float hw = vRwInfo.y;
    float e = min(v, L - v);
    float m = 0.0;
    // Borda: 0,9 m a 1 m da beira.
    m = max(m, rwBox(vec2(abs(u), 0.0), vec2(hw - 1.9, -1.0), vec2(hw - 1.0, 1.0)));
    // Eixo tracejado, fora das zonas de cabeceira.
    if (e > 80.0) m = max(m, step(abs(u), 0.45) * step(mod(v - 80.0, 50.0), 30.0));
    // Faixas de cabeceira: 1,8 m pintado, 1,8 m vazio, de 6 a 36 m da ponta.
    if (e > 6.0 && e < 36.0 && abs(u) > 3.0 && abs(u) < hw - 3.0) m = max(m, step(mod(abs(u) - 3.0, 3.6), 1.8));
    // Número da pista, lido por quem pousa em cada cabeceira.
    bool atA = v < L * 0.5;
    vec2 g = atA ? vec2(u, v - 48.0) : vec2(-u, (L - v) - 48.0);
    m = max(m, rwDesignator(g, atA ? vRwInfo.z : vRwInfo.w));
    // Faixas somem de longe em vez de cintilar.
    float far = clamp(fwidth(v) / 6.0, 0.0, 1.0);
    m *= 1.0 - far * 0.7;
    diffuseColor.rgb = mix(uRwAsphalt, uRwWhite, m);
  }
}
`;

export function patchRunwayVertex(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${RUNWAY_VERTEX_HEAD}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${RUNWAY_VERTEX_BODY}`);
}

export function patchRunwayFragment(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${RUNWAY_FRAGMENT_HEAD}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n${RUNWAY_FRAGMENT_BODY}`);
}

export function createSaoPauloRunwayMaterial(): MeshLambertMaterial {
  const mat = new MeshLambertMaterial({ color: 0xffffff });
  const uniforms = {
    uRwAsphalt: { value: new Color(SP_RUNWAY_ASPHALT) },
    uRwWhite: { value: new Color(SP_MARK_WHITE) },
    uRwSkirt: { value: new Color(SP_CONCRETE_RGB) },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchRunwayVertex(shader.vertexShader);
    shader.fragmentShader = patchRunwayFragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => SP_RUNWAY_CACHE_KEY;
  return mat;
}
