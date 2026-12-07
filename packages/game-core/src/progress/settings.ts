import type { QualityProfile } from "@afd/shared-types";
import { INTERNAL_BASE_H } from "../constants";
import { normalizeFlareMode, type FlareMode } from "../combat/countermeasures";

export interface PlayerSettings {
  quality: QualityProfile;
  masterVolume: number;
  sfxVolume: number;
  /** Volume do theme de menu (0–1). */
  musicVolume: number;
  /** Música de combate durante a play. */
  fightMusicEnabled: boolean;
  /** Volume da música de combate (0–1). */
  fightMusicVolume: number;
  mouseSens: number;
  /** Flare dump: X manual / auto inbound / both. */
  flareMode: FlareMode;
  /** Mira AR-SOLO (ponto de impacto no terreno). Desligada = mira normal no nariz. */
  groundAim: boolean;
  /** Mira no mouse: armas apontam para o cursor (dentro de um cone à frente). */
  mouseAim: boolean;
  /** TvT: ao ser abatido, mostra o replay da baixa pela visão de quem atirou. */
  killcam: boolean;
  /** Inverte o eixo Y do mouse look. */
  invertY: boolean;
  shadows: ShadowQuality;
  antiAliasing: AntiAliasing;
  vsync: boolean;
  motionBlur: boolean;
  /** Opacidade do HUD em % (40–100). */
  hudOpacity: number;
  damageNumbers: boolean;
  /** Glitch na transição de telas. */
  screenGlitch: boolean;
  language: GameLanguage;
}

export type ShadowQuality = "off" | "medium" | "high";
export type AntiAliasing = "off" | "fxaa" | "taa";
export type GameLanguage = "pt-BR" | "en";

const SHADOWS: readonly ShadowQuality[] = ["off", "medium", "high"];
const AA_MODES: readonly AntiAliasing[] = ["off", "fxaa", "taa"];
const LANGUAGES: readonly GameLanguage[] = ["pt-BR", "en"];

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export const DEFAULT_SETTINGS: PlayerSettings = {
  quality: "medium",
  masterVolume: 0.8,
  sfxVolume: 0.85,
  musicVolume: 0.28,
  fightMusicEnabled: true,
  fightMusicVolume: 0.55,
  mouseSens: 1,
  flareMode: "manual",
  groundAim: true,
  mouseAim: false,
  killcam: true,
  invertY: false,
  shadows: "medium",
  antiAliasing: "fxaa",
  vsync: true,
  motionBlur: false,
  hudOpacity: 90,
  damageNumbers: true,
  screenGlitch: true,
  language: "pt-BR",
};

export function internalHeightForQuality(q: QualityProfile): number {
  switch (q) {
    case "low":
      return 260;
    case "high":
      return 480;
    case "ultra":
      return 720;
    default:
      return INTERNAL_BASE_H;
  }
}

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/**
 * Aceita qualquer coisa (localStorage antigo, resposta da API) e devolve
 * configurações completas e dentro dos limites.
 */
export function normalizeSettings(partial?: Partial<PlayerSettings> | null): PlayerSettings {
  const p = (partial ?? {}) as Partial<Record<keyof PlayerSettings, unknown>>;
  const d = DEFAULT_SETTINGS;
  return {
    quality: pick(p.quality, ["low", "medium", "high", "ultra"] as const, d.quality),
    masterVolume: clamp01(num(p.masterVolume, d.masterVolume)),
    sfxVolume: clamp01(num(p.sfxVolume, d.sfxVolume)),
    musicVolume: clamp01(num(p.musicVolume, d.musicVolume)),
    fightMusicEnabled: bool(p.fightMusicEnabled, d.fightMusicEnabled),
    fightMusicVolume: clamp01(num(p.fightMusicVolume, d.fightMusicVolume)),
    mouseSens: Math.min(2, Math.max(0.35, num(p.mouseSens, d.mouseSens))),
    flareMode: normalizeFlareMode((p.flareMode as FlareMode | undefined) ?? d.flareMode),
    groundAim: bool(p.groundAim, d.groundAim),
    mouseAim: bool(p.mouseAim, d.mouseAim),
    killcam: bool(p.killcam, d.killcam),
    invertY: bool(p.invertY, d.invertY),
    shadows: pick(p.shadows, SHADOWS, d.shadows),
    antiAliasing: pick(p.antiAliasing, AA_MODES, d.antiAliasing),
    vsync: bool(p.vsync, d.vsync),
    motionBlur: bool(p.motionBlur, d.motionBlur),
    hudOpacity: Math.round(Math.min(100, Math.max(40, num(p.hudOpacity, d.hudOpacity)))),
    damageNumbers: bool(p.damageNumbers, d.damageNumbers),
    screenGlitch: bool(p.screenGlitch, d.screenGlitch),
    language: pick(p.language, LANGUAGES, d.language),
  };
}

/** Comparação estável (para saber se há algo novo a enviar). */
export function settingsKey(s: PlayerSettings): string {
  return JSON.stringify(normalizeSettings(s));
}
