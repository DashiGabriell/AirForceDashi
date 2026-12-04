import { describe, expect, it } from "vitest";
import { Aircraft } from "@afd/shared-types";
import { apiAuthenticator, devAuthenticator } from "./auth";
import { loadConfig } from "./config";
import { apiMatchReporter, reportBody } from "./rewards";
import type { RoomMatchReport } from "./room";

const report: RoomMatchReport = {
  code: "ABCDE",
  aircraft: { a: Aircraft.F22_RAPTOR, b: Aircraft.F15_EAGLE },
  result: {
    matchId: "11111111-2222-4333-8444-555555555555",
    winner: 0,
    reason: "kills",
    score: [10, 3],
    durationSec: 200,
    players: [
      { id: "a", callsign: "A", team: 0, kills: 10, deaths: 3, abandoned: false },
      { id: "b", callsign: "B", team: 1, kills: 3, deaths: 10, abandoned: true },
    ],
  },
  bots: 0,
  botKills: {},
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("match reporter", () => {
  it("sends players with their jet ids", () => {
    expect(reportBody(report)).toEqual({
      matchId: report.result.matchId,
      winner: 0,
      reason: "kills",
      durationSec: 200,
      bots: 0,
      players: [
        { playerId: "a", team: 0, kills: 10, deaths: 3, abandoned: false, aircraftId: "f22" },
        { playerId: "b", team: 1, kills: 3, deaths: 10, abandoned: true, aircraftId: "f15" },
      ],
    });
  });

  it("leaves bots out and sends the bot count and each person's bot kills", () => {
    const withBots: RoomMatchReport = {
      ...report,
      aircraft: { a: Aircraft.F22_RAPTOR, "bot-ABCDE-1": Aircraft.F16_FALCON },
      result: {
        ...report.result,
        players: [
          { id: "a", callsign: "A", team: 0, kills: 4, deaths: 1, abandoned: false },
          { id: "bot-ABCDE-1", callsign: "VIPER", team: 1, kills: 1, deaths: 4, abandoned: false, bot: true },
        ],
      },
      bots: 1,
      botKills: { a: 4 },
    };
    const body = reportBody(withBots);
    expect(body.bots).toBe(1);
    expect(body.players).toEqual([
      { playerId: "a", team: 0, kills: 4, deaths: 1, abandoned: false, botKills: 4, aircraftId: "f22" },
    ]);
  });

  it("posts with the secret and returns each paid player's reward", async () => {
    const calls: { url: string; auth: string | null }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: new Headers(init?.headers).get("Authorization") });
      return json(200, {
        players: [
          { playerId: "a", status: "paid", won: true, credited: 190, xp: 145, penalty: 0, balance: 690 },
          { playerId: "b", status: "paid", won: false, credited: 0, xp: 0, penalty: 25, balance: 475 },
          { playerId: "c", status: "unknown", balance: null },
        ],
      });
    }) as typeof fetch;
    const out = await apiMatchReporter("http://api.test/api/", "s3cret-s3cret-s3cret", { fetchImpl })(report);
    expect(calls).toEqual([{ url: "http://api.test/api/server/match-result", auth: "Bearer s3cret-s3cret-s3cret" }]);
    expect(out!.get("a")).toEqual({
      matchId: report.result.matchId,
      won: true,
      credits: 190,
      xp: 145,
      penalty: 0,
      balance: 690,
    });
    expect(out!.get("b")).toMatchObject({ penalty: 25, balance: 475 });
    expect(out!.has("c")).toBe(false);
  });

  it("retries server errors and network failures, then gives up", async () => {
    let n = 0;
    const fetchImpl = (async () => {
      n++;
      if (n === 1) throw new Error("ECONNRESET");
      if (n === 2) return json(503, {});
      return json(200, { players: [{ playerId: "a", status: "paid", won: true, credited: 1, xp: 1, penalty: 0, balance: 1 }] });
    }) as typeof fetch;
    const out = await apiMatchReporter("http://api.test", "x".repeat(16), { fetchImpl, retryDelaysMs: [1, 1, 1] })(report);
    expect(n).toBe(3);
    expect(out!.get("a")?.credits).toBe(1);

    let m = 0;
    const down = (async () => {
      m++;
      return json(500, {});
    }) as typeof fetch;
    expect(await apiMatchReporter("http://api.test", "x".repeat(16), { fetchImpl: down, retryDelaysMs: [1, 1] })(report)).toBeNull();
    expect(m).toBe(3);
  });

  it("does not retry a refusal (wrong secret, bad body)", async () => {
    let n = 0;
    const fetchImpl = (async () => {
      n++;
      return json(401, { error: "unauthorized" });
    }) as typeof fetch;
    expect(await apiMatchReporter("http://api.test", "x".repeat(16), { fetchImpl, retryDelaysMs: [1, 1] })(report)).toBeNull();
    expect(n).toBe(1);
  });
});

describe("/me cache", () => {
  const me = (aircraft: string[]) =>
    json(200, { playerId: "p1", callsign: "P", aircraft: aircraft.map((aircraftId) => ({ aircraftId })) });

  it("reuses a good answer for a while, asks again when fresh or expired", async () => {
    let calls = 0;
    let fleet = ["f22"];
    let t = 0;
    const fetchImpl = (async () => {
      calls++;
      return me(fleet);
    }) as typeof fetch;
    const auth = apiAuthenticator("http://api.test", fetchImpl, 1000, () => t);
    expect((await auth("tok", ""))!.aircraft).toEqual([Aircraft.F22_RAPTOR]);
    await auth("tok", "");
    expect(calls).toBe(1);
    // The player bought a jet: a fresh read sees it, and is cached from then on.
    fleet = ["f22", "f15"];
    expect((await auth("tok", "", { fresh: true }))!.aircraft).toContain(Aircraft.F15_EAGLE);
    expect(calls).toBe(2);
    await auth("tok", "");
    expect(calls).toBe(2);
    t = 1001;
    await auth("tok", "");
    expect(calls).toBe(3);
  });

  it("never caches a refused token", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return json(401, {});
    }) as typeof fetch;
    const auth = apiAuthenticator("http://api.test", fetchImpl);
    expect(await auth("bad", "")).toBeNull();
    expect(await auth("bad", "")).toBeNull();
    expect(calls).toBe(2);
  });

  it("dev auth gives the same id for the same token", async () => {
    const auth = devAuthenticator();
    const a1 = await auth("t1", "A");
    const a2 = await auth("t1", "A");
    const b = await auth("t2", "B");
    expect(a1!.playerId).toBe(a2!.playerId);
    expect(b!.playerId).not.toBe(a1!.playerId);
  });
});

describe("config", () => {
  it("reads the reconnection window and the rewards secret", () => {
    expect(loadConfig({})).toMatchObject({ reconnectSec: 20, gameServerSecret: "" });
    expect(loadConfig({ RECONNECT_SECONDS: "0", GAME_SERVER_SECRET: " abc " })).toMatchObject({
      reconnectSec: 0,
      gameServerSecret: "abc",
    });
    expect(loadConfig({ RECONNECT_SECONDS: "999" }).reconnectSec).toBe(120);
  });
});
