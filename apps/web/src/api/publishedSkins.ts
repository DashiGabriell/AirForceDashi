/**
 * Skins de textura publicadas no painel (GET /skins). Carregadas ao abrir o
 * jogo e registradas em JET_SKINS (game-core); quem desenha o avião reaplica
 * sozinho quando a lista muda. Guardadas no localStorage para aparecerem já
 * na próxima abertura, mesmo antes da resposta (ou sem rede).
 */
import { JET_SKINS, removeJetSkins, skinFinishPbr, upsertJetSkins, type JetSkin } from "@afd/game-core";
import type { Aircraft } from "@afd/shared-types";

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");
const CACHE_KEY = "afd_published_skins_v1";

interface PublishedSkin {
  id: string;
  aircraft: number;
  name: string;
  rarity: string;
  costDashiCoins: number;
  texture: string;
  thumb: string;
  /** Acabamento: matte | satin | gloss | metallic (ausente = o do modelo). */
  finish?: string;
}

/** URL da API relativa (/skin-files/… em dev) → absoluta para o loader. */
export const skinAssetUrl = (url: string) => (/^https?:\/\//.test(url) ? url : `${API_BASE}${url}`);

function toJetSkin(s: PublishedSkin): JetSkin {
  return {
    id: s.id,
    label: s.name,
    tint: 0xffffff,
    aircraft: s.aircraft as Aircraft,
    texture: skinAssetUrl(s.texture),
    thumb: skinAssetUrl(s.thumb),
    ...skinFinishPbr(s.finish),
  };
}

function apply(list: PublishedSkin[]): void {
  const valid = list.filter(
    (s) => typeof s?.id === "string" && typeof s.texture === "string" && typeof s.thumb === "string" && Number.isInteger(s.aircraft),
  );
  const ids = new Set(valid.map((s) => s.id));
  // Despublicada sai; prévias do painel (skin_pv_) não são desta lista.
  const gone = JET_SKINS.filter((s) => s.texture && !ids.has(s.id) && !s.id.startsWith("skin_pv_"));
  if (gone.length) removeJetSkins((s) => gone.includes(s));
  if (valid.length) upsertJetSkins(valid.map(toJetSkin));
}

let started = false;

export function loadPublishedSkins(): void {
  if (started) return;
  started = true;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "[]") as PublishedSkin[];
    if (Array.isArray(cached)) apply(cached);
  } catch {
    /* cache inválido: ignora */
  }
  fetch(`${API_BASE}/skins`)
    .then((r) => (r.ok ? (r.json() as Promise<{ skins: PublishedSkin[] }>) : null))
    .then((data) => {
      if (!data || !Array.isArray(data.skins)) return;
      apply(data.skins);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(data.skins));
      } catch {
        /* sem espaço: segue sem cache */
      }
    })
    .catch(() => {
      /* offline: fica o cache */
    });
}
