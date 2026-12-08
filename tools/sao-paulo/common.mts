// Utilidades comuns dos scripts de São Paulo.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const OUT = join(ROOT, "assets", "maps", "sao-paulo");
export const SRC = join(OUT, "source");
export const PUBLIC = join(ROOT, "apps", "web", "public", "maps", "sao-paulo");

export const log = (...a: unknown[]) => console.log("[sp]", ...a);

/** Elemento cru do Overpass (`out body; >; out skel qt;`). */
export interface OsmNode {
  type: "node";
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}
export interface OsmWay {
  type: "way";
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
}
export interface OsmRelation {
  type: "relation";
  id: number;
  members: Array<{ type: string; ref: number; role: string }>;
  tags?: Record<string, string>;
}
export type OsmElement = OsmNode | OsmWay | OsmRelation;

export interface OsmDump {
  osm3s?: { timestamp_osm_base?: string };
  elements: OsmElement[];
}
