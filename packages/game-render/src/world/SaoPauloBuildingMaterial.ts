import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshLambertMaterial,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from "three";

/**
 * Fachada de janelas dos prédios de São Paulo (B1): uma textura de 256² com
 * 8 × 16 janelas, repetida por instância em metros (uma janela a cada 3,2 m
 * de altura e 3,5 m de largura). Gerada em memória (sem canvas), com mipmaps.
 */
export const SP_BUILDING_CACHE_KEY = "afd-sp-building-v1";
export const SP_WINDOW_TEX = 256;
export const SP_WINDOW_COLS = 8;
export const SP_WINDOW_ROWS = 16;
/** Largura e altura de uma célula de janela (m). */
export const SP_WINDOW_CELL = { w: 3.5, h: 3.2 } as const;
/** Térreo sem janela (m). */
const GROUND_FLOOR = 4;

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** RGBA 256² da fachada: parede = 1 (multiplica a cor do prédio), vidro escuro e azulado. */
export function buildWindowPixels(): Uint8Array {
  const N = SP_WINDOW_TEX;
  const cw = N / SP_WINDOW_COLS; // 32 px
  const ch = N / SP_WINDOW_ROWS; // 16 px
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const cx = Math.floor(x / cw);
      const cy = Math.floor(y / ch);
      const lx = x - cx * cw;
      const ly = y - cy * ch;
      // Vidro ocupa o miolo da célula; a laje (embaixo) é mais grossa que o montante.
      const glass = lx >= 4 && lx < cw - 4 && ly >= 4 && ly < ch - 2;
      let r = 255;
      let g = 255;
      let b = 255;
      if (glass) {
        const v = hash(cx * 17 + cy * 131);
        // Reflexo do céu mais claro no alto do vidro.
        const sky = 0.08 * (ly - 4) / (ch - 6);
        const base = 0.5 + 0.2 * v + sky;
        r = Math.round(255 * base * 0.85);
        g = Math.round(255 * base * 0.95);
        b = Math.round(255 * Math.min(1, base * 1.15));
      } else if (lx === 3 || lx === cw - 4) {
        // Montante levemente sombreado: lê o relevo da janela de perto.
        r = g = b = 222;
      }
      const o = (y * N + x) * 4;
      px[o] = r;
      px[o + 1] = g;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
  return px;
}

export function createWindowTexture(): DataTexture {
  const tex = new DataTexture(buildWindowPixels(), SP_WINDOW_TEX, SP_WINDOW_TEX, RGBAFormat, UnsignedByteType);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export const BUILDING_VERTEX_HEAD = /* glsl */ `
varying vec3 vFacade;
`;

/** Coordenada da fachada em metros: (horizontal na face, altura, 1 no telhado). */
export const BUILDING_VERTEX_BODY = /* glsl */ `
#ifdef USE_INSTANCING
vec3 spSc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
vec3 spSc = vec3(1.0);
#endif
float spAcross = abs(normal.x) > 0.5 ? (position.z + 0.5) * spSc.z : (position.x + 0.5) * spSc.x;
vFacade = vec3(spAcross, position.y * spSc.y, step(0.5, abs(normal.y)));
`;

export const BUILDING_FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uWindows;
varying vec3 vFacade;
`;

export const BUILDING_FRAGMENT_BODY = /* glsl */ `
if (vFacade.z < 0.5) {
  vec2 spUv = vec2(vFacade.x / ${(SP_WINDOW_COLS * SP_WINDOW_CELL.w).toFixed(1)}, vFacade.y / ${(SP_WINDOW_ROWS * SP_WINDOW_CELL.h).toFixed(1)});
  vec3 spWin = texture2D(uWindows, spUv).rgb;
  float spUp = smoothstep(${(GROUND_FLOOR - 0.5).toFixed(1)}, ${(GROUND_FLOOR + 0.5).toFixed(1)}, vFacade.y);
  diffuseColor.rgb *= mix(vec3(0.8), spWin, spUp);
}
`;

export function patchBuildingVertex(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${BUILDING_VERTEX_HEAD}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>\n${BUILDING_VERTEX_BODY}`);
}

/**
 * Luz de preenchimento nas fachadas: com o sol a pino, a parede vertical do
 * Lambert fica quase preta e a cidade vira um bloco escuro.
 */
export const BUILDING_FACADE_FILL = 0.28;

export function patchBuildingFragment(src: string): string {
  return src
    .replace("#include <common>", `#include <common>\n${BUILDING_FRAGMENT_HEAD}`)
    .replace("#include <color_fragment>", `#include <color_fragment>\n${BUILDING_FRAGMENT_BODY}`)
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * ${BUILDING_FACADE_FILL.toFixed(2)} * (1.0 - vFacade.z);`,
    );
}

/** Material dos prédios: Lambert + cor por instância + janelas. A textura é descartada junto. */
export function createSaoPauloBuildingMaterial(): MeshLambertMaterial {
  const tex = createWindowTexture();
  const mat = new MeshLambertMaterial({ color: 0xffffff });
  const uniforms = { uWindows: { value: tex } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchBuildingVertex(shader.vertexShader);
    shader.fragmentShader = patchBuildingFragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => SP_BUILDING_CACHE_KEY;
  mat.addEventListener("dispose", () => tex.dispose());
  return mat;
}
