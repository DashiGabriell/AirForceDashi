import { describe, expect, it } from "vitest";
import { EconomyService } from "./service";
import {
  HISTORY_KEEP,
  appendSortie,
  emptyRecord,
  sanitizeRecord,
  type PlayerRecord,
} from "./record";

describe("sortie record", () => {
  it("keeps the last flights and rebuilds a career from a saved blob", () => {
    let rec = emptyRecord();
    const t0 = Date.parse("2026-12-08T12:00:00Z");
    for (let i = 0; i < HISTORY_KEEP + 3; i++) {
      rec = appendSortie(
        rec,
        { matchId: `m${i}`, mode: "attack", won: i % 2 === 0, kills: 1, missiles: 2, durationSec: 0 },
        40,
        new Date(t0 + i),
      )!;
    }
    expect(rec.history).toHaveLength(HISTORY_KEEP);
    expect(rec.history[0]!.matchId).toBe(`m${HISTORY_KEEP + 2}`);
    expect(rec.career.matches).toBe(HISTORY_KEEP + 3);
    expect(rec.career.kills).toBe(HISTORY_KEEP + 3);
    const loaded = sanitizeRecord(rec);
    expect(loaded?.career.matches).toBe(rec.career.matches);
    expect(loaded?.history).toHaveLength(HISTORY_KEEP);
    expect(sanitizeRecord({ career: { matches: 0 }, history: [] })).toBeNull();
    expect(sanitizeRecord(null)).toBeNull();
  });

  it("refuses flight time the clock could not have contained", () => {
    const now = new Date("2026-12-08T12:00:00Z");
    const first = appendSortie(
      emptyRecord(),
      { matchId: "a", mode: "checkpoint", won: true, durationSec: 90, mapId: "pacific-crater", level: 2 },
      80,
      now,
    )!;
    expect(first.history[0]).toMatchObject({ result: "clear", durationSec: 90, mapId: "pacific-crater", level: 2 });
    const soon = appendSortie(
      first,
      { matchId: "b", mode: "freeflight", won: false, durationSec: 3600 },
      0,
      new Date(now.getTime() + 10_000),
    );
    expect(soon).toBeNull();
    const later = appendSortie(
      first,
      { matchId: "c", mode: "tvt", won: false, draw: true, kills: 2, deaths: 2, durationSec: 500 },
      40,
      new Date(now.getTime() + 120_000),
    )!;
    expect(later.history[0]).toMatchObject({ result: "draw", durationSec: 120, kills: 2 });
    expect(later.career.wins).toBe(1);
  });
});

describe("EconomyService record", () => {
  it("logs a paid match once, then a free flight that fits the clock", () => {
    const eco = new EconomyService();
    const g = eco.authGuest("LOG-1");
    let t = Date.parse("2026-12-08T15:00:00Z");
    eco.now = () => new Date(t);

    eco.grantMatchReward(g.playerId, {
      matchId: "atk-1",
      mode: "attack",
      won: true,
      kills: 4,
      missiles: 200,
      durationSec: 180,
      worldId: "sao-paulo",
      level: 3,
      aircraftId: "f22",
    });
    const first = eco.getRecord(g.playerId);
    expect(first.career).toMatchObject({ kills: 4, missiles: 80, flightSec: 180, matches: 1, wins: 1 });
    expect(first.history[0]).toMatchObject({ result: "clear", mapId: "sao-paulo", level: 3, xp: first.history[0]!.xp });
    expect(first.history[0]!.xp).toBeGreaterThan(0);

    eco.grantMatchReward(g.playerId, {
      matchId: "atk-1",
      mode: "attack",
      won: true,
      kills: 99,
      durationSec: 999,
    });
    expect(eco.getRecord(g.playerId).career.matches).toBe(1);

    t += 10_000;
    expect(
      eco.recordFreeFlight(g.playerId, { matchId: "ff-too-short", durationSec: 100, mapId: "pacific" }).recorded,
    ).toBe(false);

    t += 60_000;
    expect(
      eco.recordFreeFlight(g.playerId, {
        matchId: "ff-real-01",
        durationSec: 50,
        missiles: 1,
        mapId: "pacific",
        aircraftId: "f15",
      }),
    ).toEqual({ recorded: true, idempotent: false });
    const done = eco.getRecord(g.playerId);
    expect(done.history[0]).toMatchObject({ result: "free", durationSec: 50, missiles: 1, mapId: "pacific" });
    expect(done.career.matches).toBe(2);
    expect(done.career.wins).toBe(1);
    expect(done.career.modes.map((m) => m.mode)).toEqual(["attack", "freeflight"]);

    expect(eco.recordFreeFlight(g.playerId, { matchId: "ff-real-01", durationSec: 50 }).idempotent).toBe(true);
    expect(eco.getRecord(g.playerId).career.flightSec).toBe(done.career.flightSec);
  });

  it("keeps an abandoned TvT sortie, with bot kills on the profile", () => {
    const eco = new EconomyService();
    const g = eco.authGuest("TVT-1");
    eco.now = () => new Date("2026-12-08T16:00:00Z");
    const [row] = eco.grantServerMatch({
      matchId: "11111111-2222-4333-8444-555555555555",
      winner: 0,
      reason: "forfeit",
      durationSec: 200,
      players: [
        {
          playerId: g.playerId,
          team: 1,
          kills: 3,
          deaths: 1,
          abandoned: true,
          botKills: 2,
          missiles: 5,
          aircraftId: "f22",
        },
      ],
    });
    expect(row).toMatchObject({ status: "paid", won: false, xp: 0 });
    const rec: PlayerRecord = eco.getRecord(g.playerId);
    expect(rec.history[0]).toMatchObject({
      result: "abandon",
      kills: 3,
      deaths: 1,
      missiles: 5,
      durationSec: 200,
      xp: 0,
    });
    expect(rec.career.wins).toBe(0);
    expect(rec.career.modes[0]).toMatchObject({ mode: "tvt", matches: 1, kills: 3 });
  });
});
