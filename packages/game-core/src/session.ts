import { Aircraft, Cam, PlayMode, type CheckpointRouteId } from "@afd/shared-types";
import { MapId, type MapId as MapIdValue } from "./world/maps";

export interface GameSession {
  playMode: PlayMode;
  /** Which world the flight mounts. Independent of play mode. */
  mapId: MapIdValue;
  aircraft: Aircraft;
  cameraMode: Cam;
  lookBackHold: boolean;
  paused: boolean;
  playerName: string;
  missionLevel: number;
  /** CheckPoint on an authored Pacific route instead of a numbered level. */
  checkpointRoute?: CheckpointRouteId | null;
}

export function createSession(partial?: Partial<GameSession>): GameSession {
  return {
    playMode: PlayMode.FREE_FLIGHT,
    mapId: MapId.PACIFIC,
    aircraft: Aircraft.F22_RAPTOR,
    cameraMode: Cam.CHASE,
    lookBackHold: false,
    paused: false,
    playerName: "DASHI-1",
    missionLevel: 1,
    ...partial,
  };
}

export function createFreeFlightSession(
  partial?: Partial<GameSession>,
): GameSession {
  return createSession({ playMode: PlayMode.FREE_FLIGHT, ...partial });
}

/** Play cameras, in Space-cycle order. */
const PLAY_CAMERAS: Cam[] = [Cam.CHASE, Cam.COCKPIT, Cam.REAR];

export function viewCamera(session: GameSession): Cam {
  if (session.lookBackHold) return Cam.REAR;
  return session.cameraMode;
}

export function cycleCamera(session: GameSession): Cam {
  const i = PLAY_CAMERAS.indexOf(session.cameraMode);
  const next = PLAY_CAMERAS[(i + 1) % PLAY_CAMERAS.length] ?? Cam.CHASE;
  session.cameraMode = next;
  return next;
}
