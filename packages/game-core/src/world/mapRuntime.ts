import { METRO_CHECKPOINT_START_ALT, PlayMode } from "@afd/shared-types";
import { CRUISE_ALT, MAP_SPAWN } from "../constants";
import { METRO_AIRPORT_SPAWN } from "./metroAirport";
import { METRO_CIRCLE_R, METRO_EDGE_BAND, METRO_EDGE_MARGIN } from "./metroGrid";
import { ARENA_HALF, ARENA_MARGIN, ARENA_SPAWN, MapId } from "./maps";
import type { MapDefinition, MapSpawn } from "./mapDefinition";
import { PACIFIC_MAP } from "./pacificMap";
import { SP_HALF, SP_MARGIN, SP_SPAWN, SP_START_ALT } from "./saoPaulo";

/** How a map keeps the jet in. */
export type MapBoundary =
  | { kind: "open" }
  | { kind: "box"; half: number; margin: number }
  | { kind: "circle"; radius: number; margin: number; band: number };

/**
 * What the flight scene needs to know about a map, so it never branches on a
 * map id (B8, §5): spawn, floor style, start altitude, boundary and alerts.
 */
export interface MapRuntime {
  id: MapId;
  spawn: MapSpawn;
  /** True when the jet starts in the air at a fixed altitude, not over sampled Pacific ground. */
  airStart: boolean;
  /** Start altitude for an air start, by mode. */
  startAlt(mode: PlayMode): number;
  boundary: MapBoundary;
  /** Tower proximity alert (Q2). */
  obstacleAlert: boolean;
  /** CheckPoint runs the map's authored gates instead of the Pacific levels. */
  fixedCheckpoint: boolean;
  /**
   * Baked heightfield the terrain queries read (`sampleHeight(x, z, terrain)`).
   * Absent for maps with their own terrain path (Arena is flat, Metropolitan streams its grid).
   */
  terrain?: MapDefinition;
}

const PACIFIC: MapRuntime = {
  id: MapId.PACIFIC,
  spawn: MAP_SPAWN,
  airStart: false,
  startAlt: () => CRUISE_ALT,
  boundary: { kind: "open" },
  obstacleAlert: false,
  fixedCheckpoint: false,
  terrain: PACIFIC_MAP,
};

const ARENA: MapRuntime = {
  id: MapId.ARENA,
  spawn: ARENA_SPAWN,
  airStart: true,
  startAlt: () => CRUISE_ALT,
  boundary: { kind: "box", half: ARENA_HALF, margin: ARENA_MARGIN },
  obstacleAlert: false,
  fixedCheckpoint: false,
};

const METROPOLITAN: MapRuntime = {
  id: MapId.METROPOLITAN,
  spawn: METRO_AIRPORT_SPAWN,
  airStart: true,
  startAlt: (mode) => (mode === PlayMode.CHECKPOINT ? METRO_CHECKPOINT_START_ALT : CRUISE_ALT),
  boundary: { kind: "circle", radius: METRO_CIRCLE_R, margin: METRO_EDGE_MARGIN, band: METRO_EDGE_BAND },
  obstacleAlert: true,
  fixedCheckpoint: true,
};

const SAO_PAULO: MapRuntime = {
  id: MapId.SAO_PAULO,
  spawn: SP_SPAWN,
  airStart: true,
  startAlt: () => SP_START_ALT,
  boundary: { kind: "box", half: SP_HALF, margin: SP_MARGIN },
  obstacleAlert: true,
  fixedCheckpoint: false,
  // sem `terrain`: o mapa tem o próprio caminho de terreno, como o Metropolitan
};

export function mapRuntime(id: MapId): MapRuntime {
  return id === MapId.ARENA
    ? ARENA
    : id === MapId.METROPOLITAN
      ? METROPOLITAN
      : id === MapId.SAO_PAULO
        ? SAO_PAULO
        : PACIFIC;
}
