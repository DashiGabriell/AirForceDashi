import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";
import { turnIceServers } from "./turn";

const cfg = {
  secret: "s3cret-s3cret-s3cret",
  urls: ["turn:voice.example:3478?transport=udp", "turn:voice.example:3478?transport=tcp"],
  ttlSec: 3600,
};

describe("TURN credentials", () => {
  it("signs <expiry>:<player> with the shared secret, as coturn checks it", () => {
    const [stun, turn] = turnIceServers(cfg, "p1", 1_000_000);
    expect(stun).toEqual({ urls: ["stun:voice.example:3478"] });
    expect(turn!.urls).toEqual(cfg.urls);
    expect(turn!.username).toBe("1003600:p1");
    const want = createHmac("sha1", cfg.secret).update("1003600:p1").digest("base64");
    expect(turn!.credential).toBe(want);
  });

  it("is off unless both TURN_SECRET (16+) and a turn: URL are set", () => {
    expect(loadConfig({}).turn).toBeNull();
    expect(loadConfig({ TURN_SECRET: "short", TURN_URLS: "turn:h:3478" }).turn).toBeNull();
    expect(loadConfig({ TURN_SECRET: "x".repeat(32), TURN_URLS: "http://nope" }).turn).toBeNull();
    const on = loadConfig({
      TURN_SECRET: "x".repeat(32),
      TURN_URLS: " turn:h:3478?transport=udp , turn:h:3478?transport=tcp ",
    }).turn;
    expect(on).toEqual({
      secret: "x".repeat(32),
      urls: ["turn:h:3478?transport=udp", "turn:h:3478?transport=tcp"],
      ttlSec: 12 * 3600,
    });
  });
});
