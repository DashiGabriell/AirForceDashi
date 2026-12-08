import { AIRBASE, airbaseWorld } from "./airbaseLayout";
import { CONTROL_TOWER } from "./controlTower";
import type { MapDefinition } from "./mapDefinition";
import { CARRIER, LIGHTHOUSE, NORTH_RADAR } from "./pacificLandmarks";
import type { PlaceOfInterest } from "./places";
import { PACIFIC_HMAX, PACIFIC_HMIN, PACIFIC_RES, PACIFIC_U16 } from "./pacificHeights";

const AFB = (lx: number, lz: number) => airbaseWorld(lx, lz);

/** Northeast village — checkpoint courses always start here. */
export const NE_VILLAGE: PlaceOfInterest = {
  name: "NE Village",
  x: 3800,
  z: 3600,
  kind: "SUBURB",
};

/** Pacific Islands. Every number that only this map uses lives here. */
export const PACIFIC_MAP: MapDefinition = {
  id: "pacific",
  worldSize: 16000,
  // Approach from the west, nose toward runway 09.
  spawn: { x: -4200, z: -1800, heading: -Math.PI / 2 },
  heightfield: {
    res: PACIFIC_RES,
    hmin: PACIFIC_HMIN,
    hmax: PACIFIC_HMAX,
    u16: PACIFIC_U16,
  },
  village: { x: NE_VILLAGE.x, z: NE_VILLAGE.z, radius: 420 },
  airbase: { x: AIRBASE.x, z: AIRBASE.z, halfX: AIRBASE.halfX, halfZ: AIRBASE.halfZ },
  // Smooth slopes through the 31 m grid and up to ~9 m of micro-relief on the
  // peaks. The tower's summit pad on Crater Peak stays flat.
  relief: {
    bicubic: true,
    detail: 9,
    // The radar station and the lighthouse sit on level pads too.
    flat: [
      { x: CONTROL_TOWER.x, z: CONTROL_TOWER.z, radius: 90 },
      { x: NORTH_RADAR.x, z: NORTH_RADAR.z, radius: 70 },
      { x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, radius: 30 },
    ],
    // Crater Peak: basalt from ~650 m up, within 2.2 km of the summit.
    volcano: { x: 500, z: 400, radius: 2200 },
  },
  villageHouses: true,
  places: [
    { name: "Dashi AFB", x: AIRBASE.x, z: AIRBASE.z, kind: "AIRPORT" },
    { name: "Main Apron", ...AFB(-200, 280), kind: "AIRPORT" },
    { name: "Hangar Row", ...AFB(-620, 460), kind: "CITY" },
    { name: "Fuel Depot", ...AFB(-520, 180), kind: "FARM" },
    { name: "Ammo Dump", ...AFB(-1100, 280), kind: "FARM" },
    { name: "Admin Compound", ...AFB(420, 520), kind: "SUBURB" },
    { name: "Helipads", ...AFB(720, 460), kind: "AIRPORT" },
    { name: "Control Tower", x: 343.75, z: 625, kind: "CITY" },
    { name: "Crater Peak", x: 500, z: 400, kind: "CITY" },
    { name: "North Radar", x: NORTH_RADAR.x, z: NORTH_RADAR.z, kind: "CITY" },
    { name: "Lighthouse", x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, kind: "SUBURB" },
    { name: "West Chain", x: -5200, z: 4200, kind: "SUBURB" },
    { name: "SE Ridge", x: 4200, z: -4200, kind: "CITY" },
    NE_VILLAGE,
    { name: "Carrier Anchorage", x: CARRIER.x, z: CARRIER.z, kind: "AIRPORT" },
  ],
};
