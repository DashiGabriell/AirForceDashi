import { loadFont } from "@remotion/fonts";
import { Easing, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

/** Mesmos tokens de apps/web/src/reestilo-ds.css. */
export const COR = {
  preto: "#0e0e10",
  painel: "#1a1a1e",
  linha: "#3a3a3e",
  cinza: "#8c8c93",
  branco: "#f5f5f7",
  vermelho: "#d11e24",
  quente: "#f22e29",
  ok: "#7dffa0",
};

export const DISPLAY = "AFD Bebas";
export const UI = "AFD Barlow";
export const FPS = 30;

loadFont({ family: DISPLAY, url: staticFile("fonts/BebasNeue-Regular.ttf") });
for (const [peso, nome] of [["500", "Medium"], ["600", "SemiBold"], ["700", "Bold"]] as const) {
  loadFont({ family: UI, url: staticFile(`fonts/Barlow-${nome}.ttf`), weight: peso });
}

/** Canto cortado dos painéis do jogo. */
export const corte = (c: number) =>
  `polygon(0 0, calc(100% - ${c}px) 0, 100% ${c}px, 100% 100%, ${c}px 100%, 0 calc(100% - ${c}px))`;

/** `u` é 1px num quadro de 1080 de lado menor; as margens fogem da interface das redes. */
export function useQuadro() {
  const { width, height } = useVideoConfig();
  const u = Math.min(width, height) / 1080;
  const em_pe = height > width * 1.5;
  const deitado = width > height;
  return {
    width,
    height,
    u,
    deitado,
    topo: (em_pe ? 230 : 70) * u,
    base: (em_pe ? 430 : 80) * u,
    lado: (deitado ? 120 : 80) * u,
  };
}

/** 0→1 a partir de `inicio`, com a curva de entrada do jogo. */
export function useEntrada(inicio = 0, dur = 14) {
  const frame = useCurrentFrame();
  return interpolate(frame, [inicio, inicio + dur], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.bezier(0.22, 1, 0.36, 1),
  });
}
