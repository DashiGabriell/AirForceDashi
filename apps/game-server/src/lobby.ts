import { makeRoomCode, type TeamSize } from "@afd/net-protocol";
import { Room, type Peer, type RoomKind, type RoomOptions } from "./room";

/** Size of the rooms quick match opens: small, so they fill and start sooner. */
export const QUICK_TEAM_SIZE: TeamSize = 2;

/** All live rooms, by code. */
export class Lobby {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly opts: RoomOptions) {}

  create(host: Peer, teamSize: TeamSize, kind: RoomKind = "private"): Room {
    let code = makeRoomCode();
    while (this.rooms.has(code)) code = makeRoomCode();
    const room = new Room(code, teamSize, host, this.opts, kind);
    this.rooms.set(code, room);
    return room;
  }

  /**
   * Quick match: joins the open room with the most people (ties go to the ones
   * that start by themselves), or opens a new one.
   */
  quick(peer: Peer): { room: Room; created: boolean } {
    const open = [...this.rooms.values()]
      .filter((r) => r.joinableByQuick)
      .sort((a, b) => b.humans - a.humans || Number(b.kind === "quick") - Number(a.kind === "quick"));
    for (const room of open) {
      if (!room.join(peer)) return { room, created: false };
    }
    return { room: this.create(peer, QUICK_TEAM_SIZE, "quick"), created: true };
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  /** Remove a player from a room, dropping the room once empty. */
  leave(room: Room, id: string): void {
    room.leave(id);
    if (room.empty) this.rooms.delete(room.code);
  }

  /** One sim tick for every room. */
  step(): void {
    for (const room of this.rooms.values()) room.step();
  }

  stats(): { rooms: number; players: number; bots: number; live: number } {
    let players = 0;
    let bots = 0;
    let live = 0;
    for (const r of this.rooms.values()) {
      players += r.humans;
      bots += r.bots;
      if (r.live) live++;
    }
    return { rooms: this.rooms.size, players, bots, live };
  }
}
