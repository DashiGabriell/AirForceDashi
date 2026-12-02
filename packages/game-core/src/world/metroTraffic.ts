import { AIRPORT_CENTER, RUNWAY_LENGTH, RUNWAY_OFFSET } from "./metroAirport";

/**
 * Background airliners over the Metropolitan airport (B11, Q21): landings on
 * the west runway from the north, take-offs from the east runway toward the
 * south. Silhouettes only: no collision, no radar, no interaction.
 */

export interface AirlinerPose {
  x: number;
  y: number;
  z: number;
  /** Direction of travel on the ground plane, radians (atan2(dx, dz)). */
  heading: number;
  pitch: number;
  /** False while parked off-screen between two passes. */
  visible: boolean;
}

const WEST_X = AIRPORT_CENTER.x - RUNWAY_OFFSET;
const EAST_X = AIRPORT_CENTER.x + RUNWAY_OFFSET;
/** North threshold of both runways; traffic moves toward +z. */
export const RUNWAY_NORTH_Z = AIRPORT_CENTER.z - RUNWAY_LENGTH / 2;
const GLIDE = Math.tan((3 * Math.PI) / 180);
const APPROACH_LEN = 16000;
const APPROACH_SPEED = 75;
const ROLLOUT = 1800;
const TAKEOFF_ROLL = 1700;
const CLIMB = 0.09;
const DEPART_LEN = 22000;
const DEPART_SPEED = 95;
/** One pass, then a pause before the next airliner on that path, seconds. */
export const TRAFFIC_CYCLE = 300;
/** Airliners per path, spread evenly over the cycle. */
export const TRAFFIC_PER_PATH = 2;

export type TrafficPath = "arrival" | "departure";

function arrival(s: number): AirlinerPose {
  // s: metres travelled from the approach start.
  const z0 = RUNWAY_NORTH_Z - APPROACH_LEN;
  const z = z0 + s;
  const toThreshold = RUNWAY_NORTH_Z - z;
  const y = Math.max(0, toThreshold * GLIDE) + 3;
  return { x: WEST_X, y, z, heading: 0, pitch: toThreshold > 0 ? -Math.atan(GLIDE) : 0, visible: true };
}

function departure(s: number): AirlinerPose {
  const z = RUNWAY_NORTH_Z + s;
  const air = Math.max(0, s - TAKEOFF_ROLL);
  const y = 3 + air * CLIMB;
  return { x: EAST_X, y, z, heading: 0, pitch: air > 0 ? Math.atan(CLIMB) : 0, visible: true };
}

/** Pose of airliner k on a path at time t, seconds. */
export function airlinerPose(path: TrafficPath, k: number, t: number): AirlinerPose {
  const phase = ((t + (k * TRAFFIC_CYCLE) / TRAFFIC_PER_PATH) % TRAFFIC_CYCLE + TRAFFIC_CYCLE) % TRAFFIC_CYCLE;
  if (path === "arrival") {
    const total = APPROACH_LEN + ROLLOUT;
    // Decelerate on the rollout: average half speed.
    const flyTime = APPROACH_LEN / APPROACH_SPEED;
    const rollTime = (2 * ROLLOUT) / APPROACH_SPEED;
    if (phase > flyTime + rollTime) return { ...arrival(total), visible: false };
    if (phase <= flyTime) return arrival(phase * APPROACH_SPEED);
    const u = (phase - flyTime) / rollTime;
    return arrival(APPROACH_LEN + ROLLOUT * (1 - (1 - u) * (1 - u)));
  }
  const time = DEPART_LEN / DEPART_SPEED;
  if (phase > time) return { ...departure(DEPART_LEN), visible: false };
  // Accelerate along the roll, then cruise speed.
  const rollTime = (2 * TAKEOFF_ROLL) / DEPART_SPEED;
  const s =
    phase < rollTime
      ? 0.5 * (DEPART_SPEED / rollTime) * phase * phase
      : TAKEOFF_ROLL + (phase - rollTime) * DEPART_SPEED;
  return departure(Math.min(s, DEPART_LEN));
}
