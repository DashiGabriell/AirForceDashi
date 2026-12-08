import { COAST_PER_M, COAST_ZERO, WATER_LEVEL, type CoastField } from "@afd/game-core";
import {
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  SRGBColorSpace,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
} from "three";
/**
 * Ocean — bright cyan ripples, fully opaque near the jet.
 * The disk follows the aircraft past the island so open water reads as endless.
 * Fade sits inside the square so the corners never show.
 */

/** Mesh half-extent; visible disk is always smaller than this via shader fade. */
const PLANE_HALF = 28000;
const TEX_METRES = 160;

function makeOceanTexture(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const hash = (x: number, y: number): number => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const smoothNoise = (x: number, y: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash(x0, y0);
    const b = hash(x0 + 1, y0);
    const c = hash(x0, y0 + 1);
    const d = hash(x0 + 1, y0 + 1);
    return a + (b - a) * u + (c - a) * v * (1 - u) + (d - b) * u * v;
  };
  const fbm = (x: number, y: number): number => {
    let v = 0;
    let a = 0.5;
    let px = x;
    let py = y;
    for (let i = 0; i < 5; i++) {
      v += a * smoothNoise(px, py);
      px = px * 2.05 + 19.1;
      py = py * 2.05 + 7.3;
      a *= 0.5;
    }
    return v;
  };

  // Bright cyan / turquoise (photo tone) — teal troughs, light crests.
  const deepR = 8,
    deepG = 72,
    deepB = 110;
  const midR = 30,
    midG = 150,
    midB = 190;
  const hiR = 110,
    hiG = 210,
    hiB = 235;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm(x * 0.06, y * 0.06);
      const chop = fbm(x * 0.28, y * 0.28);
      const fine = fbm(x * 0.55, y * 0.55);
      const swell = Math.sin(x * 0.04 + y * 0.025 + n * 2.0) * 0.5 + 0.5;
      const t = Math.min(
        1,
        Math.max(0, n * 0.4 + chop * 0.35 + fine * 0.15 + swell * 0.1),
      );
      const t2 = t * t * (3 - 2 * t);

      let r: number;
      let g: number;
      let b: number;
      if (t2 < 0.45) {
        const k = t2 / 0.45;
        r = deepR + (midR - deepR) * k;
        g = deepG + (midG - deepG) * k;
        b = deepB + (midB - deepB) * k;
      } else {
        const k = (t2 - 0.45) / 0.55;
        r = midR + (hiR - midR) * k;
        g = midG + (hiG - midG) * k;
        b = midB + (hiB - midB) * k;
      }

      const i = (y * size + x) * 4;
      data[i] = Math.round(Math.min(255, r));
      data[i + 1] = Math.round(Math.min(255, g));
      data[i + 2] = Math.round(Math.min(255, b));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Distance is taken per pixel: the plane has four corners ~40 km out, so a
// per-vertex length() interpolated to ~40 km everywhere and the disk faded away.
const VERT = /* glsl */ `
varying vec2 vWorldXZ;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldXZ = worldPos.xz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uTexScale;
uniform float uFadeNear;
uniform float uFadeFar;
uniform vec2 uCamXZ;

varying vec2 vWorldXZ;

void main() {
  float vDist = length(vWorldXZ - uCamXZ);
  // World-space UVs — locked to the map, no time animation.
  vec3 col = texture2D(uMap, vWorldXZ * uTexScale).rgb;

  // Circular dissolve: alpha only. Color stays cyan (never grey wash).
  // Fade band sits inside the square mesh so corners are fully discarded.
  float fog = smoothstep(uFadeNear, uFadeFar, vDist);
  float alpha = 1.0 - fog;
  if (alpha < 0.02) discard;

  gl_FragColor = vec4(col, alpha);
}
`;

/** Swell + chop normal and the scrolling ripple colour. Shared by the animated shaders. */
const WAVES = /* glsl */ `
  vec2 p = vWorldXZ;
  float vDist = length(p - uCamXZ);

  // Swell 40–80 m, slow. Chop 8–16 m, quicker. Derivatives build the normal.
  vec2 kS1 = vec2(0.90, 0.44);
  vec2 kS2 = vec2(-0.38, 0.92);
  vec2 kC1 = vec2(0.97, 0.24);
  vec2 kC2 = vec2(-0.28, 0.96);
  float fS1 = 0.105;
  float fS2 = 0.078;
  float fC1 = 0.52;
  float fC2 = 0.40;

  float s1 = sin(dot(p, kS1) * fS1 + uTime * 0.45);
  float s2 = sin(dot(p, kS2) * fS2 + uTime * 0.32);
  float c1 = sin(dot(p, kC1) * fC1 + uTime * 1.15);
  float dS1 = cos(dot(p, kS1) * fS1 + uTime * 0.45);
  float dS2 = cos(dot(p, kS2) * fS2 + uTime * 0.32);
  float dC1 = cos(dot(p, kC1) * fC1 + uTime * 1.15);
  float dC2 = cos(dot(p, kC2) * fC2 + uTime * 0.95);

  vec2 slope = kS1 * (fS1 * dS1 * 0.85);
  slope += kS2 * (fS2 * dS2 * 0.65);
  slope += kC1 * (fC1 * dC1 * 0.12);
  slope += kC2 * (fC2 * dC2 * 0.09);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

  vec2 uvA = p * uTexScale + vec2(uTime * 0.012, uTime * 0.005);
  vec2 uvB = p * uTexScale * 1.65 + vec2(-uTime * 0.018, uTime * 0.008);
  vec3 texA = texture2D(uMap, uvA).rgb;
  vec3 texB = texture2D(uMap, uvB).rgb;
  vec3 col = mix(texA, texB, 0.38);

  float crest = clamp(s1 * 0.55 + s2 * 0.35 + c1 * 0.1, -1.0, 1.0) * 0.5 + 0.5;
  col = mix(col * vec3(0.82, 0.92, 0.98), col * vec3(1.18, 1.28, 1.32), crest);

  vec3 world = vec3(p.x, 0.0, p.y);
  vec3 viewDir = normalize(cameraPosition - world);
  vec3 L = normalize(uSun);
  vec3 H = normalize(L + viewDir);
  float spec = pow(max(dot(n, H), 0.0), 36.0);
  float fres = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
`;

const ANIM_HEAD = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uTexScale;
uniform float uFadeNear;
uniform float uFadeFar;
uniform float uTime;
uniform vec3 uSun;
uniform vec2 uCamXZ;

varying vec2 vWorldXZ;
`;

const DISK_ALPHA = /* glsl */ `
  float fog = smoothstep(uFadeNear, uFadeFar, vDist);
  float alpha = 1.0 - fog;
  if (alpha < 0.02) discard;
`;

/**
 * Animated ocean: swell, chop, patchy sun glint, haze and the day clock.
 * With USE_COAST (Pacific) the coast field adds turquoise shallows, surf and a
 * flat stand-in for the islands past the terrain ring. Without it (Arena) the
 * whole disk is open sea.
 */
const FRAG_SEA = /* glsl */ `
${ANIM_HEAD}
uniform sampler2D uCoast;
uniform float uCoastSize;
uniform float uDay;
uniform vec3 uHaze;
uniform vec4 uPad;
uniform vec2 uRunway;

void main() {
${WAVES}
  // Metres to the shoreline (negative under the beach). Open ocean past the chart.
#ifdef USE_COAST
  vec2 cUv = vWorldXZ / uCoastSize + 0.5;
  float inChart = step(0.0, cUv.x) * step(cUv.x, 1.0) * step(0.0, cUv.y) * step(cUv.y, 1.0);
  float coastD = (texture2D(uCoast, clamp(cUv, 0.0, 1.0)).r * 255.0 - ${COAST_ZERO.toFixed(1)}) / ${COAST_PER_M.toFixed(2)};
  coastD = mix(2000.0, coastD, inChart);
#else
  float coastD = 2000.0;
#endif
  // Noise from the ripple texture breaks the bands up.
  float nz = dot(texture2D(uMap, p * uTexScale * 0.23).rgb, vec3(0.33));
  // Over land: past the terrain ring nothing else draws the islands' floor, so
  // the plane paints a flat stand-in (sand, then jungle; the field stops 128 m inland). Inside the ring
  // the real terrain sits above it; the horizon silhouette adds relief on top.
  if (coastD < -3.0) {
    float inland = -coastD + (nz - 0.5) * 60.0;
    vec3 land = mix(vec3(0.62, 0.57, 0.42), vec3(0.30, 0.42, 0.22), smoothstep(10.0, 45.0, inland));
    land = mix(land, vec3(0.18, 0.31, 0.17), smoothstep(60.0, 220.0, inland));
    // Airbase: mown grass and concrete on the pad, the runway as a dark strip.
    vec2 padRel = abs(vWorldXZ - uPad.xy);
    float onPad = step(padRel.x, uPad.z) * step(padRel.y, uPad.w);
    land = mix(land, vec3(0.38, 0.45, 0.32), onPad * 0.45);
    float onRunway = step(padRel.x, uRunway.x * 0.5) * step(padRel.y, uRunway.y * 0.5);
    land = mix(land, vec3(0.17, 0.17, 0.18), onRunway);
    land *= mix(0.88, 1.08, nz) * mix(0.14, 1.0, clamp(uDay, 0.0, 1.0));
    land = mix(land, uHaze, smoothstep(1500.0, 7000.0, vDist) * 0.75);
    float landFog = smoothstep(uFadeNear, uFadeFar, vDist);
    if (landFog > 0.98) discard;
    gl_FragColor = vec4(land, 1.0 - landFog);
    return;
  }
  float dJit = coastD + (nz - 0.5) * 40.0;

  // Colour ramp by distance offshore; the ripple texture only modulates brightness
  // (its own hue bands read as stripes on a flat sea).
  float lum = dot(col, vec3(0.33)) / 0.55;
  vec3 shallow = vec3(0.24, 0.70, 0.66);
  vec3 lagoon = vec3(0.09, 0.47, 0.58);
  vec3 openSea = vec3(0.05, 0.30, 0.46);
  vec3 deep = vec3(0.03, 0.18, 0.33);
  vec3 depthCol = mix(shallow, lagoon, smoothstep(8.0, 120.0, dJit));
  depthCol = mix(depthCol, openSea, smoothstep(100.0, 380.0, dJit));
  depthCol = mix(depthCol, deep, smoothstep(350.0, 850.0, dJit));
  col = depthCol * mix(0.85, 1.12, clamp(lum, 0.0, 1.4)) * mix(0.97, 1.03, crest);
  // Patchy glint: the four sines alone tile into a plaid.
  float glintMask = smoothstep(0.25, 0.75, dot(texB, vec3(0.33)) / 0.55 * 0.6 + nz * 0.6);
  spec *= glintMask;

  // Surf: lines rolling toward the beach, broken up by noise, fading offshore
  // and with distance from the camera (they would shimmer from altitude).
  float far = 1.0 - smoothstep(2500.0, 6500.0, vDist);
  // ~45 m between breakers; each line thins and frays as it rolls in.
  float roll = sin(coastD * 0.14 + uTime * 1.3 + nz * 3.0);
  float reach = 1.0 - smoothstep(30.0, 150.0, dJit);
  float lines = smoothstep(mix(0.9, 0.55, reach), 0.98, roll) * reach;
  lines *= smoothstep(0.3, 0.6, nz + crest * 0.25) * far;
  float wash = 1.0 - smoothstep(4.0, 30.0, coastD + (nz - 0.5) * 22.0 - sin(uTime * 0.7 + nz * 6.0) * 6.0);
  float foam = clamp(max(lines, wash * mix(0.55, 1.0, far)), 0.0, 1.0);
  col = mix(col, vec3(0.95, 0.98, 1.0), foam * 0.9);

  float day = clamp(uDay, 0.0, 1.0);
  float lit = mix(0.14, 1.0, day);
  col *= lit;
  col += vec3(0.82, 0.93, 1.0) * spec * (0.35 + fres * 0.85) * (1.0 - foam) * mix(0.15, 1.0, day);
  col = mix(col, col * vec3(1.2, 1.28, 1.32), fres * 0.22);
  // Same air as the land: the haze the terrain fades into, a little later.
  col = mix(col, uHaze, smoothstep(1500.0, 7000.0, vDist) * 0.75);
${DISK_ALPHA}
  gl_FragColor = vec4(col, alpha);
}
`;

export interface WaterSurfaceOptions {
  /** Arena: open sea with swell, sun glint and haze. */
  animate?: boolean;
  /** Pacific: shoreline distance for shallows and surf. Implies `animate`. */
  coast?: CoastField;
  /**
   * Airbase pad and runway (runway centred on the pad, along +X). Painted on the
   * stand-in land so the base still reads from beyond the terrain ring.
   */
  airbase?: {
    x: number;
    z: number;
    halfX: number;
    halfZ: number;
    runwayLength: number;
    runwayWidth: number;
  };
}

function makeCoastTexture(field: CoastField): DataTexture {
  const tex = new DataTexture(field.data, field.res, field.res, RedFormat, UnsignedByteType);
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export class WaterSurface {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly tex: CanvasTexture;
  private readonly camXZ = new Vector2(0, 0);
  private readonly sun = new Vector3(0.2, 0.9, 0.3);
  private readonly animated: boolean;
  private readonly coastTex: DataTexture | null;
  private time = 0;

  constructor(haze: Color, options?: WaterSurfaceOptions) {
    const coast = options?.coast;
    this.animated = options?.animate === true || !!coast;
    this.tex = makeOceanTexture();
    this.coastTex = coast ? makeCoastTexture(coast) : null;
    const name = coast
      ? "AFD_Ocean_coast_v1"
      : this.animated
        ? "AFD_Ocean_arena_v2"
        : "AFD_Ocean_cyan_disk_v6";
    this.mat = new ShaderMaterial({
      name,
      transparent: true,
      depthWrite: true,
      depthTest: true,
      toneMapped: false,
      uniforms: {
        uMap: { value: this.tex },
        uTexScale: { value: 1 / TEX_METRES },
        uCamXZ: { value: this.camXZ },
        uFadeNear: { value: 11000 },
        uFadeFar: { value: 14000 },
        uTime: { value: 0 },
        uSun: { value: this.sun },
        uCoast: { value: this.coastTex },
        uCoastSize: { value: coast?.size ?? 1 },
        uDay: { value: 1 },
        uHaze: { value: haze },
        uPad: {
          value: options?.airbase
            ? new Vector4(
                options.airbase.x,
                options.airbase.z,
                options.airbase.halfX,
                options.airbase.halfZ,
              )
            : new Vector4(0, 0, -1, -1),
        },
        uRunway: {
          value: options?.airbase
            ? new Vector2(options.airbase.runwayLength, options.airbase.runwayWidth)
            : new Vector2(0, 0),
        },
      },
      vertexShader: VERT,
      defines: coast ? { USE_COAST: "" } : {},
      fragmentShader: this.animated ? FRAG_SEA : FRAG,
    });

    this.mesh = new Mesh(new PlaneGeometry(PLANE_HALF * 2, PLANE_HALF * 2, 1, 1), this.mat);
    this.mesh.rotation.x = -Math.PI * 0.5;
    this.mesh.position.y = WATER_LEVEL + 0.6;
    this.mesh.frustumCulled = false;
    // Coast mode draws first among the transparents so the horizon silhouette
    // (-0.5) lays its relief over the flat stand-in land.
    this.mesh.renderOrder = coast ? -1 : 1;
    this.mesh.name = "Ocean";
  }

  update(
    _dt: number,
    wx: number,
    wz: number,
    _sun: { x: number; y: number; z: number },
    _dayFactor: number,
    wy = 400,
  ): void {
    this.mesh.position.x = wx;
    this.mesh.position.z = wz;
    this.camXZ.set(wx, wz);
    if (this.animated) {
      this.time += _dt;
      this.mat.uniforms.uTime!.value = this.time;
      this.sun.set(_sun.x, _sun.y, _sun.z);
      this.mat.uniforms.uDay!.value = _dayFactor;
    }

    // Grow the visible disk with altitude so high flight never reveals square corners.
    const alt = Math.max(0, wy - WATER_LEVEL);
    const far = Math.min(PLANE_HALF * 0.9, Math.max(14000, alt * 2.4 + 9000));
    const near = far * 0.78;
    this.mat.uniforms.uFadeFar!.value = far;
    this.mat.uniforms.uFadeNear!.value = near;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.tex.dispose();
    this.coastTex?.dispose();
  }
}
