import { Aircraft } from "@afd/shared-types";
import {
  ACESFilmicToneMapping,
  AmbientLight,
  DirectionalLight,
  Group,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import { attachFlightJet } from "./JetModel";

export interface JetPreviewHandle {
  setAircraft: (aircraft: Aircraft) => void;
  setSkin: (skinId: string) => void;
  /** Zoom absoluto: 1 = enquadramento padrão; maior = mais perto. */
  setZoom: (zoom: number) => void;
  getZoom: () => number;
  dispose: () => void;
}

export interface JetPreviewOptions {
  /**
   * Inspeção (loja): roda do mouse / pinça dão zoom, arrastar na vertical inclina
   * a câmera e o giro automático para depois que o jogador mexe.
   */
  inspect?: boolean;
  /** Avisado quando o zoom muda (roda, pinça ou setZoom). */
  onZoom?: (zoom: number) => void;
}

export const PREVIEW_ZOOM_MIN = 0.8;
export const PREVIEW_ZOOM_MAX = 3.2;

export function createJetPreview(
  canvas: HTMLCanvasElement,
  aircraft: Aircraft,
  skinId: string,
  options: JetPreviewOptions = {},
): JetPreviewHandle {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new Scene();
  scene.add(new AmbientLight(0xb7c4d2, 0.55));
  const key = new DirectionalLight(0xfff4e8, 2.4);
  key.position.set(4, 8, 6);
  scene.add(key);
  const rim = new DirectionalLight(0x9eb4c8, 1.1);
  rim.position.set(-6, 2, -4);
  scene.add(rim);

  const camera = new PerspectiveCamera(28, 1, 0.1, 80);
  // Órbita: mesma direção de sempre (11, 3.2, 12); zoom aproxima, inclinação sobe/desce.
  const BASE_DIST = Math.hypot(11, 3.2, 12);
  const HX = 11 / Math.hypot(11, 12);
  const HZ = 12 / Math.hypot(11, 12);
  let elevation = Math.atan2(3.2, Math.hypot(11, 12));
  let zoom = 1;
  const placeCamera = () => {
    const d = BASE_DIST / zoom;
    camera.position.set(Math.cos(elevation) * HX * d, 0.2 + Math.sin(elevation) * d, Math.cos(elevation) * HZ * d);
    camera.lookAt(0, 0.2, 0);
  };
  placeCamera();

  const pivot = new Group();
  scene.add(pivot);
  const jet = new Group();
  pivot.add(jet);

  let currentAircraft = aircraft;
  let currentSkin = skinId;
  let jetHandle = attachFlightJet(jet, currentAircraft, currentSkin);

  let yaw = 0.6;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let alive = true;
  /** Na inspeção, o giro automático para quando o jogador mexe. */
  let touched = false;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;

  const applyZoom = (z: number) => {
    const next = Math.min(PREVIEW_ZOOM_MAX, Math.max(PREVIEW_ZOOM_MIN, z));
    if (next === zoom) return;
    zoom = next;
    placeCamera();
    options.onZoom?.(zoom);
  };

  const resize = () => {
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 240;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  const onDown = (e: PointerEvent) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = true;
    touched = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    if (options.inspect && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (options.inspect && pointers.size >= 2) {
      // Pinça: zoom pela distância entre os dedos.
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinchDist > 0) applyZoom(zoom * (d / pinchDist));
      pinchDist = d;
      return;
    }
    yaw += (e.clientX - lastX) * 0.01;
    if (options.inspect) {
      elevation = Math.min(1.25, Math.max(-0.9, elevation + (e.clientY - lastY) * 0.006));
      placeCamera();
    }
    lastX = e.clientX;
    lastY = e.clientY;
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinchDist = 0;
    if (pointers.size === 0) dragging = false;
    else {
      const rest = [...pointers.values()][0]!;
      lastX = rest.x;
      lastY = rest.y;
    }
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    touched = true;
    applyZoom(zoom * Math.exp(-e.deltaY * 0.0015));
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onUp);
  if (options.inspect) canvas.addEventListener("wheel", onWheel, { passive: false });

  const frame = () => {
    if (!alive) return;
    if (!dragging && !(options.inspect && touched)) yaw += 0.004;
    pivot.rotation.y = yaw;
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  return {
    setAircraft(next) {
      if (next === currentAircraft) return;
      currentAircraft = next;
      jetHandle.dispose();
      jetHandle = attachFlightJet(jet, currentAircraft, currentSkin);
    },
    setSkin(next) {
      currentSkin = next;
      jetHandle.setSkin(currentSkin);
    },
    setZoom(z) {
      touched = true;
      applyZoom(z);
    },
    getZoom: () => zoom,
    dispose() {
      alive = false;
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onUp);
      canvas.removeEventListener("wheel", onWheel);
      jetHandle.dispose();
      renderer.dispose();
    },
  };
}
