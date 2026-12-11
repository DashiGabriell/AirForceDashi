/**
 * Faixa de aviso no topo dos menus ("estamos em BETA"). Ligada e editada no
 * painel Ops (aba Faixa de aviso), guardada em afd_site_banner (linha 1) e
 * servida pelo GET /banner. Nunca aparece durante o voo (isso é do cliente).
 */
import { EconomyError } from "./service";

export const BANNER_EFFECTS = ["shine", "stripes", "pulse", "none"] as const;
export type BannerEffect = (typeof BANNER_EFFECTS)[number];

export interface SiteBanner {
  enabled: boolean;
  /** Selo em destaque antes do texto ("BETA"); vazio = sem selo. */
  tag: string;
  text: string;
  /** Cores #rrggbb. */
  bgColor: string;
  textColor: string;
  /** Tamanho do texto, px. */
  fontSize: number;
  effect: BannerEffect;
  buttonEnabled: boolean;
  /** "link": abre buttonUrl; "feedback": abre o formulário dentro do jogo. */
  buttonAction: "link" | "feedback";
  buttonLabel: string;
  buttonUrl: string;
  buttonColor: string;
}

export const BANNER_LIMITS = {
  tag: 12,
  text: 160,
  buttonLabel: 24,
  buttonUrl: 300,
  fontMin: 10,
  fontMax: 28,
} as const;

export const DEFAULT_SITE_BANNER: SiteBanner = {
  enabled: false,
  tag: "BETA",
  text: "Estamos em fase de testes — sua opinião ajuda a ajustar o jogo.",
  bgColor: "#c8161d",
  textColor: "#ffffff",
  fontSize: 14,
  effect: "shine",
  buttonEnabled: false,
  buttonAction: "link",
  buttonLabel: "Enviar feedback",
  buttonUrl: "",
  buttonColor: "#ffffff",
};

const HEX_RE = /^#[0-9a-f]{6}$/i;

const bad = (field: string): never => {
  throw new EconomyError(`invalid:${field}`, 400);
};

/** Link do botão: só http(s) ou mailto (nunca javascript:, data: etc.). */
export function isBannerUrl(url: string): boolean {
  if (url.length > BANNER_LIMITS.buttonUrl || /\s/.test(url)) return false;
  if (/^mailto:[^@]+@[^@]+$/i.test(url)) return true;
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    return !!new URL(url).hostname;
  } catch {
    return false;
  }
}

/** Confere o que o painel (ou o banco) mandou; campo ausente = padrão. */
export function validateSiteBanner(input: unknown): SiteBanner {
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("row");
  const raw = { ...DEFAULT_SITE_BANNER, ...(input as Record<string, unknown>) } as Record<string, unknown>;

  const text = (field: string, max: number): string => {
    const v = raw[field];
    if (typeof v !== "string") return bad(field);
    const s = v.trim();
    return s.length > max ? bad(field) : s;
  };
  const color = (field: string): string => {
    const v = raw[field];
    return typeof v === "string" && HEX_RE.test(v) ? v.toLowerCase() : bad(field);
  };
  const flag = (field: string): boolean => {
    const v = raw[field];
    return typeof v === "boolean" ? v : bad(field);
  };

  const fontSize = raw.fontSize;
  if (
    typeof fontSize !== "number" ||
    !Number.isInteger(fontSize) ||
    fontSize < BANNER_LIMITS.fontMin ||
    fontSize > BANNER_LIMITS.fontMax
  ) {
    bad("fontSize");
  }
  if (!(BANNER_EFFECTS as readonly unknown[]).includes(raw.effect)) bad("effect");
  if (raw.buttonAction !== "link" && raw.buttonAction !== "feedback") bad("buttonAction");

  const out: SiteBanner = {
    enabled: flag("enabled"),
    tag: text("tag", BANNER_LIMITS.tag),
    text: text("text", BANNER_LIMITS.text),
    bgColor: color("bgColor"),
    textColor: color("textColor"),
    fontSize: fontSize as number,
    effect: raw.effect as BannerEffect,
    buttonEnabled: flag("buttonEnabled"),
    buttonAction: raw.buttonAction as SiteBanner["buttonAction"],
    buttonLabel: text("buttonLabel", BANNER_LIMITS.buttonLabel),
    buttonUrl: text("buttonUrl", BANNER_LIMITS.buttonUrl),
    buttonColor: color("buttonColor"),
  };
  if (!out.text) bad("text");
  // Link errado nunca é gravado, nem com o botão desligado.
  if (out.buttonUrl && !isBannerUrl(out.buttonUrl)) bad("buttonUrl");
  if (out.buttonEnabled) {
    if (!out.buttonLabel) bad("buttonLabel");
    if (out.buttonAction === "link" && !out.buttonUrl) bad("buttonUrl");
  }
  return out;
}

/** Linhas de afd_site_banner → faixa (null = sem linha ou inválida). */
export function bannerFromRows(rows: Record<string, unknown>[]): { banner: SiteBanner | null; rejected: string[] } {
  const row = rows.find((r) => Number(r.id) === 1);
  if (!row) return { banner: null, rejected: [] };
  try {
    return { banner: validateSiteBanner(row.config), rejected: [] };
  } catch {
    return { banner: null, rejected: ["site_banner:1"] };
  }
}
