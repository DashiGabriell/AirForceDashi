import { describe, expect, it } from "vitest";
import { MEDAL_CATALOG, medalsFromMatch, medalsFromState, medalsLive } from "./medals";
import { emptyRecord } from "./record";
import { EconomyService } from "./service";

const unlocked = (eco: EconomyService, id: string) =>
  eco.listMedals(id).filter((m) => m.unlocked).map((m) => m.id);

describe("medals", () => {
  it("lists 50 distinct medals", () => {
    expect(MEDAL_CATALOG).toHaveLength(50);
    expect(new Set(MEDAL_CATALOG.map((m) => m.id)).size).toBe(50);
    expect(new Set(MEDAL_CATALOG.map((m) => m.name)).size).toBe(50);
  });

  it("only hands out ids that exist, and every medal has a way in", () => {
    const state = {
      career: {
        kills: 5000,
        missiles: 5000,
        flightSec: 100 * 3600,
        matches: 999,
        wins: 999,
        modes: (["tvt", "targetpractice", "attack"] as const).map((mode) => ({
          mode,
          matches: 99,
          wins: 99,
          kills: 999,
          missiles: 0,
          flightSec: 0,
        })),
      },
      aircraftOwned: 21,
      fleetSize: 21,
      aircraftFlown: 21,
      masteryLevels: [10, 5, 5, 5, 5],
      careerLevel: 50,
      checkpointCleared: 29,
      weeklySeals: 1,
    };
    const all = new Set([
      ...medalsFromState(state),
      ...medalsFromMatch({ mode: "tvt", won: true, kills: 12, deaths: 0, level: null }),
      ...(["checkpoint", "antidrone", "targetpractice", "attack"] as const).flatMap((mode) =>
        medalsFromMatch({ mode, won: true, kills: 0, level: 30 }),
      ),
    ]);
    const known = new Set(MEDAL_CATALOG.map((m) => m.id));
    for (const id of all) expect(known.has(id), id).toBe(true);
    // Fora daqui: pioneiro (conversão de créditos) e as de diárias (resgate).
    expect([...known].filter((id) => !all.has(id)).sort()).toEqual(
      ["daily_30", "daily_7", "daily_complete", "pioneer"],
    );
  });

  it("gives nothing to an account that has not played", () => {
    expect(
      medalsFromState({
        career: emptyRecord().career,
        aircraftOwned: 1,
        fleetSize: 21,
        aircraftFlown: 0,
        masteryLevels: [1],
        careerLevel: 1,
        checkpointCleared: 0,
        weeklySeals: 0,
      }),
    ).toEqual([]);
  });

  it("needs a win for level medals and counts only people in TvT ace", () => {
    expect(medalsFromMatch({ mode: "antidrone", won: false, kills: 0, level: 25 })).toEqual(["first_flight"]);
    expect(medalsFromMatch({ mode: "antidrone", won: true, kills: 0, level: 25 })).toEqual(
      expect.arrayContaining(["ad_10", "ad_20"]),
    );
    expect(medalsFromMatch({ mode: "tvt", won: true, kills: 4, deaths: 1, level: null })).toEqual([
      "first_flight",
      "tvt_debut",
    ]);
  });

  it("unlocks from a real match once, including the career ones", () => {
    const eco = new EconomyService();
    const { account } = eco.store.createGuest("Medalha");
    const res = eco.grantMatchReward(account.playerId, {
      matchId: "tvt:medal-1",
      mode: "tvt",
      won: true,
      trusted: true,
      kills: 6,
      deaths: 0,
    });
    expect(res.medalsUnlocked).toEqual(
      expect.arrayContaining(["first_flight", "tvt_debut", "tvt_ace", "tvt_flawless", "tvt_win_1"]),
    );
    expect(eco.syncMedals(account.playerId)).toEqual([]);
  });

  it("does not trust a CheckPoint level the server never unlocked", () => {
    const eco = new EconomyService();
    const { account } = eco.store.createGuest("Atalho");
    eco.grantMatchReward(account.playerId, {
      matchId: "cp-30",
      mode: "checkpoint",
      won: true,
      level: 30,
      timeLeftSec: 5,
    });
    expect(unlocked(eco, account.playerId)).not.toContain("cp_10");
  });

  it("pays past progress to an account that played before the medals existed", () => {
    const eco = new EconomyService();
    const { account } = eco.store.createGuest("Antigo");
    eco.store.cpUnlocked.set(account.playerId, 21);
    expect(eco.syncMedals(account.playerId)).toEqual(
      expect.arrayContaining(["checkpoint_clear", "cp_10", "cp_20"]),
    );
    expect(unlocked(eco, account.playerId)).not.toContain("cp_30");
  });
});

describe("medalhas em pleno voo", () => {
  it("avisa só o que a partida já cumpriu, somando a carreira", () => {
    const base = { careerKills: 95, careerMissiles: 99 };
    expect(medalsLive({ ...base, kills: 0, missiles: 0 })).toEqual([]);
    expect(medalsLive({ ...base, kills: 5, missiles: 1 })).toEqual(["kills_100", "missiles_100"]);
    expect(medalsLive({ ...base, kills: 10, missiles: 0 })).toEqual(["ten_kills", "kills_100"]);
  });
});
