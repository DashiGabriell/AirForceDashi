import { PlayMode } from "@afd/shared-types";

/** Playable maps. Metropolitan is the work-in-progress test (free flight + CheckPoint). */
export const MapId = {
  PACIFIC: "pacific",
  ARENA: "arena",
  METROPOLITAN: "metropolitan",
  SAO_PAULO: "sao-paulo",
} as const;

export type MapId = (typeof MapId)[keyof typeof MapId];

/** Soft box half-extent. 32 km from edge to edge. */
export const ARENA_HALF = 16000;
/** Distance inside the wall where the nose starts turning back. */
export const ARENA_MARGIN = 1800;

/** Air spawn, nose toward the center (+Z). */
export const ARENA_SPAWN = { x: 0, z: -4000, heading: Math.PI };

export interface MapInfo {
  id: MapId;
  name: string;
  /** One line for the briefing. */
  blurb: string;
  /** Modes this map can host. Attack: authored targets on the Pacific, generated elsewhere. */
  modes: readonly PlayMode[];
}

const AIR_MODES: readonly PlayMode[] = [
  PlayMode.FREE_FLIGHT,
  PlayMode.CHECKPOINT,
  PlayMode.ANTI_DRONE,
  PlayMode.TARGET_PRACTICE,
  PlayMode.ATTACK,
];

export const MAPS: readonly MapInfo[] = [
  {
    id: MapId.PACIFIC,
    name: "Pacific Islands",
    blurb: "Ilhas, costa e base. Passeio e missões no terreno.",
    modes: AIR_MODES,
  },
  {
    id: MapId.ARENA,
    name: "Arena",
    blurb: "Céu, nuvens altas e mar. Combate sem distração.",
    modes: AIR_MODES,
  },
  {
    id: MapId.METROPOLITAN,
    name: "Metropolitan (em construção)",
    blurb: "As 8 regiões em blockout: Downtown, Financial, Residential, Industrial, Green Zone, aeroporto, porto e orla com estádio, 3 pontes e o percurso de 12 portais. Voo livre, CheckPoint e Ataque.",
    modes: [PlayMode.FREE_FLIGHT, PlayMode.CHECKPOINT, PlayMode.ATTACK],
  },
  {
    id: MapId.SAO_PAULO,
    name: "São Paulo",
    blurb: "Cidade real em escala 1:1. Relevo, rios, avenidas, viadutos e prédios altos. Voo livre, CheckPoint e Ataque.",
    modes: [PlayMode.FREE_FLIGHT, PlayMode.CHECKPOINT, PlayMode.ATTACK],
  },
];

export function mapById(id: MapId | undefined): MapInfo {
  return MAPS.find((m) => m.id === id) ?? MAPS[0]!;
}

export function mapAllows(id: MapId, mode: PlayMode): boolean {
  return mapById(id).modes.includes(mode);
}

/** Falls back to Pacific when the chosen map cannot host the mode. */
export function resolveMap(id: MapId | undefined, mode: PlayMode): MapId {
  const map = mapById(id);
  return map.modes.includes(mode) ? map.id : MapId.PACIFIC;
}
