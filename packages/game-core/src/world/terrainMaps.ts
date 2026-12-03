import type { MapDefinition } from "./mapDefinition";
import { PACIFIC_MAP } from "./pacificMap";

/**
 * Maps whose terrain is the baked heightfield behind the chunk streamer.
 * Workers get a map id (a `MapDefinition` holds a large typed array) and
 * resolve it here. Metropolitan and Arena have their own terrain paths.
 */
const TERRAIN_MAPS: Readonly<Record<string, MapDefinition>> = {
  [PACIFIC_MAP.id]: PACIFIC_MAP,
};

export function terrainMapById(id: string): MapDefinition {
  const map = TERRAIN_MAPS[id];
  if (!map) throw new Error(`No heightfield terrain for map "${id}"`);
  return map;
}
