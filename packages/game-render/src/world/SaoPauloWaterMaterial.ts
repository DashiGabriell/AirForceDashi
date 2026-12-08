import { Color, ShaderMaterial, Vector3 } from "three";

export const SP_WATER_CACHE_KEY = "afd-sp-water-v1";

const VERT = /* glsl */ `
attribute vec2 aFlow;
varying vec3 vWorld;
varying vec2 vFlow;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vFlow = aFlow;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uHaze;
uniform float uDay;
uniform vec3 uDeep;
uniform vec3 uShallow;
varying vec3 vWorld;
varying vec2 vFlow;

float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), u.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Altura das ondas: duas camadas (18 m e 55 m). No rio, deslizam com a correnteza.
float waves(vec2 p) {
  float flowing = step(0.01, dot(vFlow, vFlow));
  vec2 drift = vFlow * uTime * 0.6;
  vec2 wob = vec2(sin(uTime * 0.31), cos(uTime * 0.27)) * 3.0 * (1.0 - flowing);
  float a = vn((p - drift + wob) / 18.0);
  float b = vn((p - drift * 0.7 - wob.yx) / 55.0 + 17.3);
  return a * 0.6 + b * 0.4;
}

void main() {
  vec2 p = vWorld.xz;
  float e = 1.5;
  float hc = waves(p);
  float hx = waves(p + vec2(e, 0.0));
  float hz = waves(p + vec2(0.0, e));
  // Amplitude cai com a distância para não cintilar.
  float dist = length(cameraPosition - vWorld);
  float amp = 0.9 / (1.0 + dist / 2500.0);
  vec3 n = normalize(vec3(-(hx - hc) * amp * 4.0, 1.0, -(hz - hc) * amp * 4.0));
  vec3 view = normalize(cameraPosition - vWorld);
  float cosT = clamp(dot(n, view), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
  vec3 body = mix(uDeep, uShallow, 0.35) * (0.55 + 0.45 * uDay);
  vec3 col = mix(body, uHaze, fres);
  vec3 sun = normalize(uSunDir);
  vec3 hv = normalize(sun + view);
  float spec = pow(max(dot(n, hv), 0.0), 120.0) * uDay;
  col += vec3(1.0, 0.96, 0.88) * spec * 1.4;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export type SaoPauloWaterUniforms = {
  uTime: { value: number };
  uSunDir: { value: Vector3 };
  uHaze: { value: Color };
  uDay: { value: number };
  uDeep: { value: Color };
  uShallow: { value: Color };
};

export type SaoPauloWaterMaterial = ShaderMaterial & { uniforms: SaoPauloWaterUniforms };

/** Água de rio ou lago: opaca, ondulação animada, Fresnel com o céu e brilho do sol. */
export function createSaoPauloWaterMaterial(colors: { deep: string; shallow: string }): SaoPauloWaterMaterial {
  const uniforms: SaoPauloWaterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new Vector3(0, 1, 0) },
    uHaze: { value: new Color(0x9fb9d6) },
    uDay: { value: 1 },
    uDeep: { value: new Color(colors.deep) },
    uShallow: { value: new Color(colors.shallow) },
  };
  // Empurrada um pouco para trás no depth: na margem, a poucos metros do chão,
  // o chão e as vias ganham o empate em vez de a água piscar por cima deles.
  const mat = new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
  });
  mat.customProgramCacheKey = () => SP_WATER_CACHE_KEY;
  return mat as SaoPauloWaterMaterial;
}

/** Avança a animação e copia o céu/sol do quadro. */
export function updateSaoPauloWater(
  mat: SaoPauloWaterMaterial,
  dt: number,
  sunDir: { x: number; y: number; z: number },
  haze: Color,
  day: number,
): void {
  const u = mat.uniforms;
  u.uTime.value = (u.uTime.value + dt) % 100_000;
  u.uSunDir.value.set(sunDir.x, sunDir.y, sunDir.z);
  u.uHaze.value.copy(haze);
  u.uDay.value = day;
}
