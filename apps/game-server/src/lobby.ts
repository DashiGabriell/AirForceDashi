import { makeRoomCode, type TeamSize } from "@afd/net-protocol";
import { Room, type Peer, type RoomOptions } from "./room";

/** All live rooms, by code. */
export class Lobby {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly opts: RoomOptions) {}

  create(host: Peer, teamSize: TeamSize): Room {
    let code = makeRoomCode();
    while (this.rooms.has(code)) code = makeRoomCode();
    const room = new Room(code, teamSize, host, this.opts);
    this.rooms.set(code, room);
    return room;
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
