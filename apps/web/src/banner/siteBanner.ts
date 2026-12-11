/**
 * Faixa publicada no painel (GET /banner). Guardada no localStorage para já
 * aparecer na próxima abertura, e relida a cada minuto enquanto há um menu na
 * tela, para ligar/desligar no painel valer sem recarregar a página.
 */
import { useEffect, useSyncExternalStore } from "react";
import { validateSiteBanner, type SiteBanner } from "@afd/economy";

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");
const CACHE_KEY = "afd_site_banner_v1";
export const BANNER_REFRESH_MS = 60_000;

/** Resposta ou cache fora do formato = sem faixa. */
function parse(raw: unknown): SiteBanner | null {
  try {
    return validateSiteBanner(raw);
  } catch {
    return null;
  }
}

function readCache(): SiteBanner | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

let current: SiteBanner | null = readCache();
/** Telas que pedem a faixa escondida (partida em andamento dentro de um menu). */
let hidden = 0;
let loadedAt = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

async function refresh(): Promise<void> {
  if (Date.now() - loadedAt < BANNER_REFRESH_MS - 1000) return;
  loadedAt = Date.now();
  try {
    const res = await fetch(`${API_BASE}/banner`);
    if (!res.ok) return;
    const next = parse(((await res.json()) as { banner?: unknown }).banner);
    if (!next || JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    emit();
  } catch {
    // Sem servidor: fica o que já tinha.
  }
}

/** A faixa a mostrar agora, ou null (desligada ou escondida). */
export function useSiteBanner(): SiteBanner | null {
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), BANNER_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  return useSyncExternalStore(subscribe, () => (hidden === 0 && current?.enabled ? current : null));
}

/** Esconde a faixa enquanto `hide` for verdadeiro. */
export function useHideSiteBanner(hide: boolean): void {
  useEffect(() => {
    if (!hide) return;
    hidden++;
    emit();
    return () => {
      hidden--;
      emit();
    };
  }, [hide]);
}
