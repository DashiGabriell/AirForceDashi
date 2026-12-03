import {
  VOICE_PROX_CLOSE_M,
  VOICE_PROX_OPEN_M,
  type PlayerId,
  type TeamId,
  type VoiceChannel,
} from "@afd/net-protocol";
import type { Point } from "./combat";

/**
 * Who may talk to whom. The server decides it (never the client): a client
 * that picked its own voice peers could listen to enemies across the map and
 * learn where they are.
 *
 * - team: same team, both opted in to team radio. Any phase (lobby included).
 * - prox: opposite teams, both opted in, both flying and alive, closer than
 *   VOICE_PROX_OPEN_M. An open link holds until VOICE_PROX_CLOSE_M, so a pair
 *   flying along the edge does not connect and drop over and over.
 */
export interface VoiceMember {
  id: PlayerId;
  team: TeamId;
  wantTeam: boolean;
  wantProx: boolean;
  /** Jet position while flying and alive; null otherwise (no proximity voice). */
  pos: Point | null;
}

/** Order-free key of a pair: the smaller id first. */
export function pairKey(a: PlayerId, b: PlayerId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

const dist2 = (a: Point, b: Point) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
};

/** Allowed links now, by {@link pairKey}. `prev` is the last result (for the hysteresis). */
export function computeVoiceLinks(
  members: readonly VoiceMember[],
  prev: ReadonlyMap<string, VoiceChannel>,
): Map<string, VoiceChannel> {
  const out = new Map<string, VoiceChannel>();
  for (let i = 0; i < members.length; i++) {
    const a = members[i]!;
    for (let j = i + 1; j < members.length; j++) {
      const b = members[j]!;
      const key = pairKey(a.id, b.id);
      if (a.team === b.team) {
        if (a.wantTeam && b.wantTeam) out.set(key, "team");
        continue;
      }
      if (!a.wantProx || !b.wantProx || !a.pos || !b.pos) continue;
      const r = prev.get(key) === "prox" ? VOICE_PROX_CLOSE_M : VOICE_PROX_OPEN_M;
      if (dist2(a.pos, b.pos) < r * r) out.set(key, "prox");
    }
  }
  return out;
}
