import { antidroneBounds } from "@afd/shared-types";
import { describe, expect, it } from "vitest";
import { antidroneScore, checkAntidroneRun, EconomyService } from "./service";

function registered(eco: EconomyService) {
  const g = eco.authGuest();
  eco.store.setCredentials(g.playerId, `${g.playerId}@ranked.test`, "hash");
  return g;
}

describe("anti-drone run check", () => {
  it("caps kills at the drones the level has", () => {
    const { total } = antidroneBounds(1);
    expect(checkAntidroneRun({ won: true, level: 1, kills: 999 }).kills).toBe(total);
    expect(checkAntidroneRun({ won: false, level: 1, kills: -4 }).kills).toBe(0);
  });

  it("holds a run with no level to the level 1 cap and keeps it off the ranking", () => {
    const r = checkAntidroneRun({ won: true, kills: 10 });
    expect(r.kills).toBe(antidroneBounds(1).total);
    expect(r.score).toBeNull();
    expect(r.rejected).toBe("unknown_level");
  });

  it("rejects a win with too few kills to be real", () => {
    const b = antidroneBounds(30);
    const r = checkAntidroneRun({ won: true, level: 30, kills: b.minWinKills - 1 });
    expect(r.rejected).toBe("implausible_win");
    expect(r.score).toBeNull();
    const ok = checkAntidroneRun({ won: true, level: 30, kills: b.total });
    expect(ok.rejected).toBeNull();
    expect(ok.score).toBe(antidroneScore(30, b.total));
  });

  it("feeds only the capped kills to the aircraft challenge", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    eco.setActiveChallenge(g.playerId, "gripen");
    const r = eco.grantMatchReward(g.playerId, { matchId: "f1", mode: "antidrone", won: false, kills: 10 });
    expect(r.challenge).toMatchObject({ aircraftId: "gripen", after: antidroneBounds(1).total });
  });

  it("ranks with the server's score, never the client's", () => {
    const eco = new EconomyService();
    const g = registered(eco);
    const r = eco.grantMatchReward(g.playerId, {
      matchId: "s1",
      mode: "antidrone",
      level: 2,
      won: true,
      kills: 4,
      score: 999_999,
    });
    expect(r.ranked).toBe(true);
    const row = eco.leaderboardView("antidrone", "all", g.playerId).me;
    expect(row?.score).toBe(antidroneScore(2, 4));
  });
});
