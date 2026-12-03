import type { GatePoint } from "../missions/checkpointLevels";
import { buildAirportBlockout, type MetroSlab } from "./metroAirport";
import { buildBridgesBlockout, buildMetroCheckpoint, type MetroBridge } from "./metroBridges";
import { buildCoastalBlockout } from "./metroCoastal";
import { buildDowntownBlockout, type MetroBuilding } from "./metroDowntown";
import { buildFinancialBlockout } from "./metroFinancial";
import { buildGreenBlockout, type MetroTree } from "./metroGreen";
import type { MetroTerrainData } from "./metroGrid";
import { buildHarborBlockout } from "./metroHarbor";
import { buildIndustrialBlockout } from "./metroIndustrial";
import { buildResidentialBlockout } from "./metroResidential";
import { buildMetroRoads, type MetroRoad } from "./metroRoads";

/** Every authored piece of the Metropolitan, in one place for the world, the tests and the SVG. */
export interface MetroCity {
  buildings: MetroBuilding[];
  slabs: MetroSlab[];
  trees: MetroTree[];
  /** Painted road pieces (B16): drawn through the terrain's road mask, no geometry. */
  roads: MetroRoad[];
  bridges: MetroBridge[];
  gates: GatePoint[];
  /** Volume count per region, for the budget table. */
  perRegion: Record<string, number>;
}

export function buildMetroCity(t: MetroTerrainData): MetroCity {
  const downtown = buildDowntownBlockout(t);
  const airport = buildAirportBlockout(t);
  const harbor = buildHarborBlockout(t);
  const coastal = buildCoastalBlockout(t);
  const bridges = buildBridgesBlockout(t);
  const financial = buildFinancialBlockout(t);
  const residential = buildResidentialBlockout(t);
  const industrial = buildIndustrialBlockout(t);
  const green = buildGreenBlockout(t);
  return {
    buildings: [
      ...downtown,
      ...airport.buildings,
      ...harbor.buildings,
      ...coastal.buildings,
      ...bridges.buildings,
      ...financial.buildings,
      ...residential,
      ...industrial.buildings,
    ],
    slabs: [
      ...airport.slabs,
      ...harbor.slabs,
      ...coastal.slabs,
      ...financial.slabs,
      ...industrial.slabs,
      ...green.slabs,
    ],
    trees: green.trees,
    roads: buildMetroRoads(t),
    bridges: bridges.bridges,
    gates: buildMetroCheckpoint(bridges.bridges),
    perRegion: {
      downtown: downtown.length,
      airport: airport.buildings.length,
      harbor: harbor.buildings.length,
      coastal: coastal.buildings.length,
      bridges: bridges.buildings.length,
      financial: financial.buildings.length,
      residential: residential.length,
      industrial: industrial.buildings.length,
      green: green.trees.length,
    },
  };
}
