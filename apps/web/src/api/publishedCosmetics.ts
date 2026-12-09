/**
 * Molduras e emblemas publicados no painel (GET /cosmetics) e a moldura
 * equipada pelo piloto. Carregadas ao abrir o jogo e guardadas no localStorage para
 * aparecerem já na próxima abertura (ou sem rede).
 *
 * A moldura equipada vem do inventário do servidor (/me) e muda quando o
 * piloto escolhe outra no Perfil.
 */
import { useSyncExternalStore } from "react";
import { skinAssetUrl } from "./publishedSkins";

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");
const CACHE_KEY = "afd_published_cosmetics_v1";
const MY_FRAME_KEY = "afd_my_frame_v1";

export interface PublishedFrame {
  id: string;
  kind: "frame";
  name: string;
  rarity: string;
  /** URL absoluta, pronta para <img>. */
  image: string;
  thumb: string;
  version: number;
  /** Abertura do retrato (fração do lado). */
  opening: number;
  shape: "round" | "square";
}

export interface PublishedEmblem {
  id: string;
  kind: "emblem";
  name: string;
  rarity: string;
  /** PNG 1024 transparente (URL absoluta). */
  image: string;
  thumb: string;
  version: number;
}

/** O que um retrato precisa para desenhar a moldura. */
export interface FrameLook {
  image: string;
  opening: number;
  /** Formato do furo (o retrato é recortado nele). */
  shape: "round" | "square";
}

let frames = new Map<string, PublishedFrame>();
let emblems = new Map<string, PublishedEmblem>();
let myFrameId: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function apply(list: unknown): void {
  if (!Array.isArray(list)) return;
  const next = new Map<string, PublishedFrame>();
  const nextEmblems = new Map<string, PublishedEmblem>();
  for (const raw of list as Record<string, unknown>[]) {
    if (raw?.kind === "emblem" && typeof raw.id === "string" && typeof raw.image === "string" && typeof raw.thumb === "string") {
      nextEmblems.set(raw.id, {
        id: raw.id,
        kind: "emblem",
        name: String(raw.name ?? raw.id),
        rarity: String(raw.rarity ?? "common"),
        image: skinAssetUrl(raw.image),
        thumb: skinAssetUrl(raw.thumb),
        version: Number(raw.version ?? 1),
      });
      continue;
    }
    if (
      raw?.kind === "frame" &&
      typeof raw.id === "string" &&
      typeof raw.image === "string" &&
      typeof raw.thumb === "string" &&
      typeof raw.opening === "number" &&
      raw.opening >= 0.4 &&
      raw.opening <= 0.9
    ) {
      next.set(raw.id, {
        id: raw.id,
        kind: "frame",
        name: String(raw.name ?? raw.id),
        rarity: String(raw.rarity ?? "common"),
        image: skinAssetUrl(raw.image),
        thumb: skinAssetUrl(raw.thumb),
        version: Number(raw.version ?? 1),
        opening: raw.opening,
        shape: raw.shape === "square" ? "square" : "round",
      });
    }
  }
  frames = next;
  emblems = nextEmblems;
  emit();
}

let started = false;

export function loadPublishedCosmetics(): void {
  if (started) return;
  started = true;
  try {
    apply(JSON.parse(localStorage.getItem(CACHE_KEY) ?? "[]"));
    myFrameId = localStorage.getItem(MY_FRAME_KEY) || null;
  } catch {
    /* cache inválido: ignora */
  }
  fetch(`${API_BASE}/cosmetics`)
    .then((r) => (r.ok ? (r.json() as Promise<{ cosmetics: unknown[] }>) : null))
    .then((data) => {
      if (!data || !Array.isArray(data.cosmetics)) return;
      apply(data.cosmetics);
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(data.cosmetics));
      } catch {
        /* sem espaço: segue sem cache */
      }
    })
    .catch(() => {
      /* offline: fica o cache */
    });
}

/** Moldura publicada pelo id (null = sem moldura, despublicada ou desconhecida). */
export function frameLook(id: string | null | undefined): FrameLook | null {
  const f = id ? frames.get(id) : undefined;
  return f ? { image: f.image, opening: f.opening, shape: f.shape } : null;
}

export function publishedFrame(id: string | null | undefined): PublishedFrame | null {
  return (id && frames.get(id)) || null;
}

/** Re-renderiza quando a lista de molduras chega. */
export function useFrames(): Map<string, PublishedFrame> {
  return useSyncExternalStore(subscribe, () => frames);
}

/** Emblema publicado pelo id (null = do código, despublicado ou desconhecido). */
export function publishedEmblem(id: string | null | undefined): PublishedEmblem | null {
  return (id && emblems.get(id)) || null;
}

/** Re-renderiza quando a lista de emblemas chega. */
export function useEmblems(): Map<string, PublishedEmblem> {
  return useSyncExternalStore(subscribe, () => emblems);
}

/** Moldura equipada pelo piloto (id) — o servidor manda. */
export function setMyFrameId(id: string | null): void {
  if (id === myFrameId) return;
  myFrameId = id;
  try {
    if (id) localStorage.setItem(MY_FRAME_KEY, id);
    else localStorage.removeItem(MY_FRAME_KEY);
  } catch {
    /* ignora */
  }
  emit();
}

/** Do inventário do /me: o item equipado que é uma moldura (frm_ publicada ou frame_ do código). */
export function frameIdFromInventory(inv: { itemId: string; equipped: boolean }[] | undefined): string | null {
  const row = inv?.find((i) => i.equipped && (i.itemId.startsWith("frm_") || i.itemId.startsWith("frame_")));
  return row?.itemId ?? null;
}

export function useMyFrameId(): string | null {
  return useSyncExternalStore(subscribe, () => myFrameId);
}

/** Moldura do próprio piloto, pronta para o retrato. */
export function useMyFrame(): FrameLook | null {
  const id = useMyFrameId();
  useFrames();
  return frameLook(id);
}
