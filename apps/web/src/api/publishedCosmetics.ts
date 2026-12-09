/**
 * Molduras, emblemas e decalques publicados no painel (GET /cosmetics), além
 * da moldura e dos decalques equipados pelo piloto. Carregados ao abrir o jogo
 * e guardados no localStorage para aparecerem já na próxima abertura (ou offline).
 *
 * A moldura e os decalques equipados vêm do servidor (/me) e mudam de forma
 * otimista ao escolher no Perfil ou no Hangar.
 */
import { useSyncExternalStore } from "react";
import {
  Aircraft,
  AIRCRAFT_ID_BY_ENUM,
  DECAL_SLOT_IDS,
  type DecalSlotId,
} from "@afd/shared-types";
import type { JetDecalLook } from "@afd/game-render";
import { skinAssetUrl } from "./publishedSkins";

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");
const CACHE_KEY = "afd_published_cosmetics_v1";
const MY_FRAME_KEY = "afd_my_frame_v1";
const MY_DECALS_KEY = "afd_my_decals_v1";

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
  active: boolean;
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
  active: boolean;
}

export interface PublishedDecal {
  id: string;
  kind: "decal";
  name: string;
  rarity: string;
  /** PNG transparente (URL absoluta). */
  image: string;
  thumb: string;
  version: number;
  slot: DecalSlotId;
  tintable: boolean;
  active: boolean;
}

/** O que um retrato precisa para desenhar a moldura. */
export interface FrameLook {
  image: string;
  opening: number;
  /** Formato do furo (o retrato é recortado nele). */
  shape: "round" | "square";
}

export type ClientDecalLoadout = Record<string, Partial<Record<DecalSlotId, string>>>;

const VALID_SLOTS = new Set<string>(DECAL_SLOT_IDS);

let frames = new Map<string, PublishedFrame>();
let emblems = new Map<string, PublishedEmblem>();
let decals = new Map<string, PublishedDecal>();
let myFrameId: string | null = null;
let myDecalLoadout: ClientDecalLoadout = {};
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
  const nextDecals = new Map<string, PublishedDecal>();
  for (const raw of list as Record<string, unknown>[]) {
    const active = raw?.active !== false;
    if (
      raw?.kind === "decal" &&
      typeof raw.id === "string" &&
      typeof raw.image === "string" &&
      typeof raw.thumb === "string" &&
      typeof raw.slot === "string" &&
      VALID_SLOTS.has(raw.slot)
    ) {
      nextDecals.set(raw.id, {
        id: raw.id,
        kind: "decal",
        name: String(raw.name ?? raw.id),
        rarity: String(raw.rarity ?? "common"),
        image: skinAssetUrl(raw.image),
        thumb: skinAssetUrl(raw.thumb),
        version: Number(raw.version ?? 1),
        slot: raw.slot as DecalSlotId,
        tintable: raw.tintable === true,
        active,
      });
      continue;
    }
    if (
      raw?.kind === "emblem" &&
      typeof raw.id === "string" &&
      typeof raw.image === "string" &&
      typeof raw.thumb === "string"
    ) {
      nextEmblems.set(raw.id, {
        id: raw.id,
        kind: "emblem",
        name: String(raw.name ?? raw.id),
        rarity: String(raw.rarity ?? "common"),
        image: skinAssetUrl(raw.image),
        thumb: skinAssetUrl(raw.thumb),
        version: Number(raw.version ?? 1),
        active,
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
        active,
      });
    }
  }
  frames = next;
  emblems = nextEmblems;
  decals = nextDecals;
  emit();
}

let started = false;

export function loadPublishedCosmetics(): void {
  if (started) return;
  started = true;
  try {
    apply(JSON.parse(localStorage.getItem(CACHE_KEY) ?? "[]"));
    myFrameId = localStorage.getItem(MY_FRAME_KEY) || null;
    const savedDecals = JSON.parse(localStorage.getItem(MY_DECALS_KEY) ?? "{}");
    if (savedDecals && typeof savedDecals === "object" && !Array.isArray(savedDecals)) {
      myDecalLoadout = savedDecals as ClientDecalLoadout;
    }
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

/** Decalque publicado pelo id (inclui inativos para quem já comprou). */
export function publishedDecal(id: string | null | undefined): PublishedDecal | null {
  return (id && decals.get(id)) || null;
}

/** Re-renderiza quando a lista de decalques chega. */
export function useDecals(): Map<string, PublishedDecal> {
  return useSyncExternalStore(subscribe, () => decals);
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

/** Substitui o mapa de decalques equipados do piloto (vindo do /me ou resposta da API). */
export function setMyDecalLoadout(next: ClientDecalLoadout): void {
  myDecalLoadout = next ?? {};
  try {
    localStorage.setItem(MY_DECALS_KEY, JSON.stringify(myDecalLoadout));
  } catch {
    /* ignora */
  }
  emit();
}

/** Atualização otimista de um ponto de decalque de uma aeronave. */
export function setMyDecalOptimistic(
  aircraftId: string,
  slot: DecalSlotId,
  itemId: string | null,
): void {
  const cur = myDecalLoadout[aircraftId] ?? {};
  const nextSlots = { ...cur };
  if (itemId) nextSlots[slot] = itemId;
  else delete nextSlots[slot];
  const next: ClientDecalLoadout = { ...myDecalLoadout };
  if (Object.keys(nextSlots).length) next[aircraftId] = nextSlots;
  else delete next[aircraftId];
  setMyDecalLoadout(next);
}

export function useMyDecalLoadout(): ClientDecalLoadout {
  return useSyncExternalStore(subscribe, () => myDecalLoadout);
}

/** Decalques equipados pelo piloto na aeronave (mapa slot → itemId). */
export function myDecalsForAircraft(aircraft: Aircraft): Partial<Record<DecalSlotId, string>> {
  const id = AIRCRAFT_ID_BY_ENUM[aircraft];
  return (id && myDecalLoadout[id]) || {};
}

/** Resolve lista de `{ slot, itemId }` (ou mapa slot → itemId) para `JetDecalLook[]`. */
export function resolveDecalLooks(
  input:
    | readonly { slot: DecalSlotId; itemId: string }[]
    | Partial<Record<DecalSlotId, string>>
    | undefined,
): JetDecalLook[] {
  if (!input) return [];
  const pairs: { slot: DecalSlotId; itemId: string }[] = Array.isArray(input)
    ? [...input]
    : Object.entries(input).flatMap(([slot, itemId]) =>
        itemId && VALID_SLOTS.has(slot) ? [{ slot: slot as DecalSlotId, itemId }] : [],
      );
  const out: JetDecalLook[] = [];
  for (const { slot, itemId } of pairs) {
    const def = decals.get(itemId);
    if (!def || def.slot !== slot) continue;
    out.push({ slot, image: def.image });
  }
  return out;
}

/** Decalques do piloto prontos para passar para `attachFlightJet` / `FlightScene`. */
export function myDecalLooks(aircraft: Aircraft): JetDecalLook[] {
  return resolveDecalLooks(myDecalsForAircraft(aircraft));
}

/** Formato compacto para o `hello`/`loadout` do multiplayer. */
export function myNetDecals(aircraft: Aircraft): { slot: DecalSlotId; itemId: string }[] {
  const bySlot = myDecalsForAircraft(aircraft);
  const out: { slot: DecalSlotId; itemId: string }[] = [];
  for (const [slot, itemId] of Object.entries(bySlot)) {
    if (itemId && VALID_SLOTS.has(slot)) {
      out.push({ slot: slot as DecalSlotId, itemId });
    }
  }
  return out;
}

/** Hook reativo para os decalques do piloto numa aeronave. */
export function useMyDecals(aircraft: Aircraft): Partial<Record<DecalSlotId, string>> {
  const all = useMyDecalLoadout();
  const id = AIRCRAFT_ID_BY_ENUM[aircraft];
  return (id && all[id]) || {};
}
