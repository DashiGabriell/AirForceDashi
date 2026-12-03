import type { NetClient } from "./NetClient";

/**
 * The lobby's server connection, kept outside React so a trip to the hangar
 * (Loadout) does not drop the player from the room. App closes it when the
 * player leaves the lobby/hangar pair.
 */
let current: NetClient | null = null;

export function lobbySession(): NetClient | null {
  if (current && !current.open) current = null;
  return current;
}

export function setLobbySession(client: NetClient | null): void {
  current = client;
}

export function closeLobbySession(): void {
  const c = current;
  current = null;
  c?.close();
}
