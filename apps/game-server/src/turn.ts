import { createHmac } from "node:crypto";
import type { IceServerInfo } from "@afd/net-protocol";

/**
 * coturn with `use-auth-secret` (TURN REST API): the server and coturn share a
 * secret; each player gets a username `<expiry>:<playerId>` and its HMAC-SHA1
 * as the password. Nothing to store, and a leaked credential dies on its own.
 */
export interface TurnConfig {
  /** Same as coturn's static-auth-secret. */
  secret: string;
  /** turn:/turns: URLs, e.g. turn:host:3478?transport=udp. */
  urls: string[];
  /** Credential lifetime, seconds. */
  ttlSec: number;
}

export const DEFAULT_TURN_TTL_SEC = 12 * 3600;

/** STUN on the same host and port as each turn: URL (coturn answers both). */
function stunUrls(urls: readonly string[]): string[] {
  const out = new Set<string>();
  for (const u of urls) {
    const m = /^turn:([^?]+)/.exec(u);
    if (m) out.add(`stun:${m[1]}`);
  }
  return [...out];
}

export function turnIceServers(cfg: TurnConfig, playerId: string, nowSec = Date.now() / 1000): IceServerInfo[] {
  const username = `${Math.floor(nowSec) + cfg.ttlSec}:${playerId}`;
  const credential = createHmac("sha1", cfg.secret).update(username).digest("base64");
  const servers: IceServerInfo[] = [];
  const stun = stunUrls(cfg.urls);
  if (stun.length) servers.push({ urls: stun });
  servers.push({ urls: [...cfg.urls], username, credential });
  return servers;
}
