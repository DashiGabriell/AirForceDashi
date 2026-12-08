/**
 * CheckPoint course numbers shared by the game (builds the gates) and the API
 * (checks a reported result). Pure math only: no world or terrain here.
 */

export const CP_LEVEL_COUNT = 30;
/** Straight run to the first gate so it is not on top of the jet. */
export const CHECKPOINT_FIRST_LEAD = 1800;

/** Metropolitan CheckPoint course (Mapa 02): 12 gates, ~44 km, 210 s limit. */
export const METRO_CHECKPOINT_GATE_COUNT = 12;
export const METRO_CHECKPOINT_TIME_LIMIT = 210;
export const METRO_CHECKPOINT_START_ALT = 400;
/**
 * Lower bound (m) of the straight-line run through the 12 Metropolitan gates,
 * already less the gate slack. game-core's test checks it against the real gates.
 */
export const METRO_CHECKPOINT_MIN_PATH_M = 43_000;

/** Authored Pacific CheckPoint routes, each with its own ranking. */
export type PacificRouteId = "pacific-crater" | "pacific-slopes" | "pacific-islands";
/** Authored São Paulo CheckPoint routes (gates over the real city). */
export type SaoPauloRouteId = "sp-marginais" | "sp-paulista" | "sp-jaragua";
/** Any authored CheckPoint route; each ranks on its own board. */
export type CheckpointRouteId = PacificRouteId | SaoPauloRouteId;
/** Map that hosts a route (game-core MapId values). */
export type CheckpointRouteMap = "pacific" | "sao-paulo";

export interface CheckpointRouteDef {
  id: CheckpointRouteId;
  map: CheckpointRouteMap;
  /** Display name (pt-BR). */
  name: string;
  /** One line for the menus. */
  line: string;
  gates: number;
  timeLimit: number;
  /**
   * Lower bound (m) of the straight run through the gates, already less the
   * gate slack. game-core's test checks it against the real gates.
   */
  minPathM: number;
}

export const CHECKPOINT_ROUTES: Readonly<Record<CheckpointRouteId, CheckpointRouteDef>> = {
  "pacific-crater": {
    id: "pacific-crater",
    map: "pacific",
    name: "Cratera",
    line: "Uma volta no fosso do Pico da Cratera e saída por cima do cume.",
    gates: 13,
    timeLimit: 65,
    minPathM: 4_600,
  },
  "pacific-slopes": {
    id: "pacific-slopes",
    map: "pacific",
    name: "Encostas",
    line: "Zigue-zague baixo pelas encostas e vales do maciço.",
    gates: 12,
    timeLimit: 80,
    minPathM: 8_250,
  },
  "pacific-islands": {
    id: "pacific-islands",
    map: "pacific",
    name: "Entre Ilhas",
    line: "Rasante sobre o mar, entre a ilha principal e a da vila.",
    gates: 12,
    timeLimit: 85,
    minPathM: 12_800,
  },
  "sp-marginais": {
    id: "sp-marginais",
    map: "sao-paulo",
    name: "Marginais",
    line: "Rasante sobre o Pinheiros e o Tietê, da Estaiada até o Centro.",
    gates: 13,
    timeLimit: 150,
    minPathM: 23_200,
  },
  "sp-paulista": {
    id: "sp-paulista",
    map: "sao-paulo",
    name: "Paulista",
    line: "Do Ibirapuera pela Avenida Paulista, rente aos prédios do Centro.",
    gates: 10,
    timeLimit: 110,
    minPathM: 15_200,
  },
  "sp-jaragua": {
    id: "sp-jaragua",
    map: "sao-paulo",
    name: "Pico do Jaraguá",
    line: "Uma volta em torno do pico mais alto da cidade e saída por cima do cume.",
    gates: 13,
    timeLimit: 80,
    minPathM: 8_600,
  },
};

export const CHECKPOINT_ROUTE_IDS = Object.keys(CHECKPOINT_ROUTES) as CheckpointRouteId[];

export function isCheckpointRouteId(id: string): id is CheckpointRouteId {
  return Object.prototype.hasOwnProperty.call(CHECKPOINT_ROUTES, id);
}

/** Routes hosted by one map, in menu order. */
export function checkpointRoutesOn(map: string): CheckpointRouteId[] {
  return CHECKPOINT_ROUTE_IDS.filter((id) => CHECKPOINT_ROUTES[id].map === map);
}

/**
 * Highest peak speed (m/s) of any flyable aircraft. game-core's test checks
 * every handling profile against it.
 */
export const MAX_AIRCRAFT_SPEED_MS = 800;

/** A gate counts within this distance of its plane (see isThroughGate). */
export const GATE_PLANE_SLACK_M = 18;

export interface CheckpointDef {
  level: number;
  name: string;
  rings: number;
  radius: number;
  /** Path step length between consecutive gates (m). */
  spacing: number;
  timeLimit: number;
  /** Max yaw change per gate (rad). */
  turnAmp: number;
  /** Max path pitch magnitude (rad). */
  altAmp: number;
  startAlt: number;
}

const NAMES = [
  "FIRST GATES", "LAKE LANE", "EASY SWEEP", "SHORE HOPS", "GENTLE S",
  "VALLEY RUN", "LOW STRAFE", "RIDGE LINE", "CITY EDGE", "TEN GATES",
  "TIGHT TURN", "ALTITUDE WAVE", "NEEDLE PASS", "STEEP ENTRY", "MID RANGE",
  "ZIPPER", "CROSSWIND S", "SKY LADDER", "NARROW GATES", "TWENTY",
  "HARD BANK", "SPLIT PATH", "PRESSURE", "THIN AIR", "RAPID GATES",
  "FINAL APPROACH", "ACE RUN", "BLACK DIAMOND", "LAST LIGHT", "CHECKMATE",
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function checkpointDef(level: number): CheckpointDef {
  const lv = Math.min(CP_LEVEL_COUNT, Math.max(1, level));
  const t = (lv - 1) / (CP_LEVEL_COUNT - 1);
  // Front-load so early levels already diverge (lv1 ≠ lv4 ≠ lv10).
  const ease = 1 - (1 - t) * (1 - t);
  const rings = Math.min(4 + Math.floor(ease * 8), 12);
  const turnAmp = lerp(0.38, 1.15, ease);
  /** 0 on the first levels (rings stay upright). Climbs appear from ~lv 6. */
  const altAmp = t < 0.12 ? 0 : lerp(0.15, 0.95, ease);
  return {
    level: lv,
    name: NAMES[lv - 1] ?? `LEVEL ${lv}`,
    rings,
    radius: lerp(55, 22, t),
    spacing: lerp(480, 820, ease),
    // Extra budget for banking / climbing the designed path.
    timeLimit:
      lerp(78, 105, t) +
      rings * lerp(10, 7.5, t) +
      turnAmp * 28 +
      altAmp * 36,
    turnAmp,
    altAmp,
    startAlt: lerp(240, 520, t),
  };
}

/** One ranked CheckPoint course: a procedural level, the Metropolitan route or an authored route. */
export type CheckpointCourseRef =
  | { kind: "level"; level: number }
  | { kind: "metropolitan" }
  | { kind: "route"; route: CheckpointRouteId };

/** Leaderboard key of a course: `checkpoint:lv7`, `checkpoint:metropolitan`, `checkpoint:pacific-crater`. */
export function checkpointBoardKey(course: CheckpointCourseRef): string {
  if (course.kind === "metropolitan") return "checkpoint:metropolitan";
  if (course.kind === "route") return `checkpoint:${course.route}`;
  return `checkpoint:lv${course.level}`;
}

export function parseCheckpointBoardKey(key: string): CheckpointCourseRef | null {
  if (key === "checkpoint:metropolitan") return { kind: "metropolitan" };
  if (key.startsWith("checkpoint:")) {
    const id = key.slice("checkpoint:".length);
    if (isCheckpointRouteId(id)) return { kind: "route", route: id };
  }
  const m = /^checkpoint:lv(\d{1,2})$/.exec(key);
  if (!m) return null;
  const level = Number(m[1]);
  return Number.isInteger(level) && level >= 1 && level <= CP_LEVEL_COUNT
    ? { kind: "level", level }
    : null;
}

/**
 * Path a run can save by touching each gate's counting zone instead of its
 * centre: up to one slack on the way in and one on the way out of every gate
 * (only the way in on the last).
 */
export function gateSlackPath(gates: number, radius: number): number {
  const slack = Math.hypot(GATE_PLANE_SLACK_M, radius);
  return Math.max(0, 2 * gates - 1) * slack;
}

export interface CheckpointBounds {
  timeLimit: number;
  /** Fastest possible clear (s): shortest path at the top speed of any jet. */
  minClearSec: number;
  /** Most time a real clear can have left: timeLimit − minClearSec. */
  maxTimeLeft: number;
}

/**
 * Time bounds of a course. The procedural gates are a ribbon of straight legs
 * (first lead + spacing), so their sum is a lower bound of the distance flown;
 * each gate may count up to its slack early.
 */
export function checkpointBounds(course: CheckpointCourseRef): CheckpointBounds {
  let timeLimit: number;
  let minPath: number;
  if (course.kind === "metropolitan") {
    timeLimit = METRO_CHECKPOINT_TIME_LIMIT;
    minPath = METRO_CHECKPOINT_MIN_PATH_M;
  } else if (course.kind === "route") {
    const r = CHECKPOINT_ROUTES[course.route];
    timeLimit = r.timeLimit;
    minPath = r.minPathM;
  } else {
    const d = checkpointDef(course.level);
    timeLimit = d.timeLimit;
    // The ribbon is lifted clear of terrain after it is built, which can bring
    // the first gate level with the jet: only its horizontal run is certain.
    const firstLeg = CHECKPOINT_FIRST_LEAD * Math.cos(d.altAmp);
    const straight = firstLeg + d.spacing * (d.rings - 1);
    minPath = straight - gateSlackPath(d.rings, d.radius);
  }
  const minClearSec = Math.max(0, minPath) / MAX_AIRCRAFT_SPEED_MS;
  return { timeLimit, minClearSec, maxTimeLeft: Math.max(0, timeLimit - minClearSec) };
}

/** Solo ranking points of a CheckPoint clear (higher = better). */
export function checkpointScore(timeLeftSec: number): number {
  return 1000 + Math.max(0, Math.floor(timeLeftSec * 10));
}

/** Clear time (s) back from the score, for a course's time limit. */
export function checkpointClearTime(score: number, timeLimit: number): number {
  return Math.max(0, timeLimit - (score - 1000) / 10);
}
