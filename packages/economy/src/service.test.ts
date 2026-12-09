import { checkpointBounds, checkpointScore } from "@afd/shared-types";
import { describe, expect, it } from "vitest";
import { ITEM_CATALOG } from "./catalog";
import { DEFAULT_LIVEOPS_CATALOG } from "./liveops";
import { installMoneyShop } from "./moneyShop";
import {
  EconomyService,
  checkCheckpointRun,
  TVT_ABANDON_PENALTY,
  TVT_MIN_FORFEIT_WIN_SEC,
  botMatchScale,
  LEADERBOARD_PERIODS,
  TVT_BOARD_POINTS,
  type GrantMatchInput,
  type ServerMatchReport,
} from "./service";

/** Conta com e-mail: só ela entra no ranking. */
function registered(eco: EconomyService, callsign?: string) {
  const g = eco.authGuest(callsign);
  eco.store.setCredentials(g.playerId, `${g.playerId}@ranked.test`, "hash");
  return g;
}

describe("EconomyService", () => {
  it("creates guest with starter F-22 and wallet", () => {
    const eco = new EconomyService();
    const g = eco.authGuest("TEST-1");
    expect(g.wallet.credits).toBe(0); // sem crédito: conta nova começa zerada
    const snap = eco.getSnapshot(g.playerId);
    expect(snap.aircraft.some((a) => a.aircraftId === "f22")).toBe(true);
  });

  it("turns old credits into career XP once, with the Pioneer emblem, medal and a letter", () => {
    const eco = new EconomyService();
    const g = eco.authGuest("VET-1");
    eco.store.wallets.get(g.playerId)!.credits = 11_365; // saldo de antes da economia nova
    const seasonBefore = eco.getSnapshot(g.playerId).season?.xp ?? 0;

    expect(eco.retireCredits(g.playerId)).toBe(11_365);
    expect(eco.store.getWallet(g.playerId)!.credits).toBe(0);
    const prog = eco.store.progression.get(g.playerId)!;
    expect(prog.xp).toBe(11_365);
    expect(prog.level).toBeGreaterThan(1);
    // Só carreira: o passe da temporada não recebe o XP convertido.
    expect(eco.getSnapshot(g.playerId).season?.xp ?? 0).toBe(seasonBefore);
    expect(eco.store.inventory.get(g.playerId)!.some((i) => i.itemId === "emb_pioneer")).toBe(true);
    expect(eco.listMedals(g.playerId).find((m) => m.id === "pioneer")?.unlocked).toBe(true);
    const mail = eco.listMail(g.playerId).mail.filter((m) => m.title === "Seus créditos viraram XP");
    expect(mail).toHaveLength(1);
    expect(mail[0]!.body).toContain("11.365 créditos viraram 11.365 XP");
    expect(eco.store.txs.some((t) => t.playerId === g.playerId && t.reason === "credits_to_xp" && t.deltaCredits === -11_365)).toBe(true);

    // De novo: nada muda (saldo zerado).
    expect(eco.retireCredits(g.playerId)).toBe(0);
    expect(eco.store.progression.get(g.playerId)!.xp).toBe(11_365);
    expect(eco.listMail(g.playerId).mail.filter((m) => m.title === "Seus créditos viraram XP")).toHaveLength(1);
  });

  it("does nothing for a new pilot (no credits, no Pioneer)", () => {
    const eco = new EconomyService();
    const g = eco.authGuest("NEW-1");
    expect(eco.retireCredits(g.playerId)).toBe(0);
    expect(eco.listMedals(g.playerId).find((m) => m.id === "pioneer")?.unlocked).toBe(false);
    expect(eco.listMail(g.playerId).mail).toHaveLength(0);
  });

  it("grants match reward idempotently", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    const a = eco.grantMatchReward(g.playerId, {
      matchId: "m1",
      mode: "checkpoint",
      won: true,
      timeLeftSec: 20,
    });
    // Economia ideal: um número de XP, sem crédito e sem bônus de tempo.
    expect(a).toMatchObject({ credited: 0, xp: 100, seasonXp: 100 });
    const bal = a.wallet.credits;
    const xp = eco.getSnapshot(g.playerId).progression.xp;
    const b = eco.grantMatchReward(g.playerId, {
      matchId: "m1",
      mode: "checkpoint",
      won: true,
    });
    expect(b.idempotent).toBe(true);
    expect(b.wallet.credits).toBe(bal);
    expect(eco.getSnapshot(g.playerId).progression.xp).toBe(xp);
  });

  it("pays one XP number per mode: 100/120 won, 40 solo / 50 TvT lost, 0 free flight", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    const pay = (mode: GrantMatchInput["mode"], won: boolean, kills?: number) =>
      eco.grantMatchReward(g.playerId, {
        matchId: `${mode}-${won}-${kills ?? 0}`,
        mode,
        won,
        trusted: true,
        ...(kills != null ? { kills } : {}),
      }).xp;
    expect(pay("checkpoint", true)).toBe(100);
    expect(pay("targetpractice", true)).toBe(100);
    expect(pay("antidrone", true, 40)).toBe(120);
    expect(pay("attack", true)).toBe(120);
    expect(pay("tvt", true)).toBe(120);
    expect(pay("antidrone", false)).toBe(40);
    expect(pay("tvt", false)).toBe(50);
    expect(pay("freeflight", true)).toBe(0);
  });

  it("the same XP fills the career and the season pass", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    const before = eco.getSeasonSnapshot(g.playerId).xp;
    eco.grantMatchReward(g.playerId, { matchId: "x1", mode: "attack", won: true });
    eco.grantMatchReward(g.playerId, { matchId: "x2", mode: "attack", won: true });
    // 2 partidas: 240 de partida + 100 da 1ª vitória do dia.
    expect(eco.getSnapshot(g.playerId).progression.xp).toBe(340);
    expect(eco.getSeasonSnapshot(g.playerId).xp - before).toBe(340);
  });

  describe("CheckPoint validation and per-course ranking", () => {
    const metroMax = checkpointBounds({ kind: "metropolitan" }).maxTimeLeft;
    const lv5Max = checkpointBounds({ kind: "level", level: 5 }).maxTimeLeft;

    it("ranks a plausible Metropolitan clear on its own board", () => {
      const eco = new EconomyService();
      const g = registered(eco, "METRO");
      const r = eco.grantMatchReward(g.playerId, {
        matchId: "metro-ok",
        mode: "checkpoint",
        mapId: "metropolitan",
        won: true,
        timeLeftSec: 60,
      });
      expect(r.ranked).toBe(true);
      expect(eco.getLeaderboard("checkpoint:metropolitan")[0]?.score).toBe(checkpointScore(60));
      expect(eco.getLeaderboard("checkpoint:lv1")).toHaveLength(0);
    });

    it("ranks each Pacific route on its own board, open from the start", () => {
      const eco = new EconomyService();
      const g = registered(eco, "ROUTE");
      const max = checkpointBounds({ kind: "route", route: "pacific-crater" }).maxTimeLeft;
      const ok = eco.grantMatchReward(g.playerId, {
        matchId: "route-ok",
        mode: "checkpoint",
        mapId: "pacific-crater",
        won: true,
        timeLeftSec: 10,
      });
      expect(ok.ranked).toBe(true);
      expect(eco.getLeaderboard("checkpoint:pacific-crater")[0]?.score).toBe(checkpointScore(10));
      expect(eco.getLeaderboard("checkpoint:lv1")).toHaveLength(0);
      // A route clear does not open procedural levels.
      expect(eco.checkpointUnlocked(g.playerId)).toBe(1);
      const cheat = eco.grantMatchReward(g.playerId, {
        matchId: "route-cheat",
        mode: "checkpoint",
        mapId: "pacific-islands",
        won: true,
        timeLeftSec: checkpointBounds({ kind: "route", route: "pacific-islands" }).maxTimeLeft + 5,
      });
      expect(cheat.rankRejected).toBe("implausible_time");
      expect(max).toBeGreaterThan(0);
      expect(checkCheckpointRun({ won: true, timeLeftSec: 1, mapId: "pacific-nowhere" }).rejected).toBe(
        "unknown_course",
      );
    });

    it("ranks each São Paulo route on its own board", () => {
      const eco = new EconomyService();
      const g = registered(eco, "SPROUTE");
      const ok = eco.grantMatchReward(g.playerId, {
        matchId: "sp-route-ok",
        mode: "checkpoint",
        mapId: "sp-marginais",
        won: true,
        timeLeftSec: 20,
      });
      expect(ok.ranked).toBe(true);
      expect(eco.getLeaderboard("checkpoint:sp-marginais")[0]?.score).toBe(checkpointScore(20));
      expect(eco.checkpointUnlocked(g.playerId)).toBe(1);
      const cheat = eco.grantMatchReward(g.playerId, {
        matchId: "sp-route-cheat",
        mode: "checkpoint",
        mapId: "sp-jaragua",
        won: true,
        timeLeftSec: checkpointBounds({ kind: "route", route: "sp-jaragua" }).maxTimeLeft + 5,
      });
      expect(cheat.rankRejected).toBe("implausible_time");
    });

    it("keeps a faster-than-possible clear off the ranking and pays no time bonus", () => {
      const eco = new EconomyService();
      const g = eco.authGuest();
      const cheat = eco.grantMatchReward(g.playerId, {
        matchId: "metro-cheat",
        mode: "checkpoint",
        mapId: "metropolitan",
        won: true,
        timeLeftSec: metroMax + 5,
      });
      const honest = eco.grantMatchReward(eco.authGuest().playerId, {
        matchId: "metro-zero",
        mode: "checkpoint",
        mapId: "metropolitan",
        won: true,
        timeLeftSec: 0,
      });
      expect(cheat.ranked).toBe(false);
      expect(cheat.rankRejected).toBe("implausible_time");
      // Still paid the clear itself, just no time bonus.
      expect(cheat.credited).toBe(honest.credited);
      expect(
        eco.getLeaderboard("checkpoint:metropolitan").some((e) => e.playerId === g.playerId),
      ).toBe(false);
    });

    it("accepts a clear at the bound (within tolerance) and caps it there", () => {
      const eco = new EconomyService();
      const g = registered(eco, "EDGE");
      eco.store.cpUnlocked.set(g.playerId, 5);
      const r = eco.grantMatchReward(g.playerId, {
        matchId: "lv5-edge",
        mode: "checkpoint",
        level: 5,
        won: true,
        timeLeftSec: lv5Max + 0.3,
      });
      expect(r.ranked).toBe(true);
      expect(eco.getLeaderboard("checkpoint:lv5")[0]?.score).toBe(checkpointScore(lv5Max));
    });

    it("refuses a level the server never saw unlocked (tampered client)", () => {
      const eco = new EconomyService();
      const g = eco.authGuest();
      const before = eco.store.getWallet(g.playerId)!.credits;
      const r = eco.grantMatchReward(g.playerId, {
        matchId: "lv20-forged",
        mode: "checkpoint",
        level: 20,
        won: true,
        timeLeftSec: 5,
      });
      expect(r.rankRejected).toBe("locked_level");
      expect(r.ranked).toBe(false);
      expect(eco.getLeaderboard("checkpoint:lv20")).toHaveLength(0);
      // Paga só a participação (sem bônus de tempo) e não abre o nível 21.
      const firstWin = r.firstWin?.credits ?? 0;
      expect(r.credited + firstWin).toBe(eco.store.getWallet(g.playerId)!.credits - before);
      expect(eco.checkpointUnlocked(g.playerId)).toBe(1);
    });

    it("unlocks the next level only after a verified clear", () => {
      const eco = new EconomyService();
      const g = registered(eco, "LEVELS");
      const run = (id: string, level: number, won: boolean, t: number) =>
        eco.grantMatchReward(g.playerId, { matchId: id, mode: "checkpoint", level, won, timeLeftSec: t });
      run("l1-lost", 1, false, 0);
      expect(eco.checkpointUnlocked(g.playerId)).toBe(1);
      run("l1-fake", 1, true, 10_000); // tempo impossível
      expect(eco.checkpointUnlocked(g.playerId)).toBe(1);
      const ok = run("l1-ok", 1, true, 5);
      expect(ok.unlocks).toEqual({ checkpoint: 2 });
      expect(run("l2", 2, true, 5).ranked).toBe(true);
      expect(eco.checkpointUnlocked(g.playerId)).toBe(3);
      expect(eco.getSnapshot(g.playerId).unlocks).toEqual({ checkpoint: 3 });
    });

    it("starts older accounts from the levels they already have ranked", () => {
      const eco = new EconomyService();
      const g = eco.authGuest();
      eco.store.leaderboards.set("checkpoint:lv7", [
        {
          playerId: g.playerId,
          callsign: "OLD",
          mode: "checkpoint",
          board: "checkpoint:lv7",
          score: 1,
          matchId: "old",
          updatedAt: new Date().toISOString(),
        },
      ]);
      expect(eco.checkpointUnlocked(g.playerId)).toBe(8);
    });

    it("ranks each level apart and keeps a player's best per level", () => {
      const eco = new EconomyService();
      const g = registered(eco, "LEVELS");
      const grant = (id: string, level: number, t: number) =>
        eco.grantMatchReward(g.playerId, {
          matchId: id,
          mode: "checkpoint",
          level,
          won: true,
          timeLeftSec: t,
        });
      grant("a", 1, 20);
      grant("b", 1, 10);
      grant("c", 2, 40);
      expect(eco.getLeaderboard("checkpoint:lv1")[0]?.score).toBe(checkpointScore(20));
      expect(eco.getLeaderboard("checkpoint:lv2")[0]?.score).toBe(checkpointScore(40));
    });

    it("gives a guest P-000001 and keeps them off the ranking", () => {
      const eco = new EconomyService();
      const first = eco.authGuest();
      const legacy = eco.authGuest("DASHI-1");
      const named = eco.authGuest("VIPER");
      expect(first.callsign).toBe("P-000001");
      expect(legacy.callsign).toBe("P-000002");
      expect(named.callsign).toBe("VIPER");
      const r = eco.grantMatchReward(first.playerId, {
        matchId: "guest-cp",
        mode: "checkpoint",
        level: 1,
        won: true,
        timeLeftSec: 20,
      });
      expect(r.ranked).toBe(false);
      expect(eco.getLeaderboard("checkpoint:lv1")).toHaveLength(0);
      expect(eco.leaderboardView("checkpoint:lv1", "all", first.playerId).total).toBe(0);
      expect(eco.checkpointUnlocked(first.playerId)).toBe(2);
    });

    it("does not rank a run with no known course, a bad time or a defeat", () => {
      const eco = new EconomyService();
      const g = eco.authGuest();
      const noCourse = eco.grantMatchReward(g.playerId, {
        matchId: "no-course",
        mode: "checkpoint",
        won: true,
        timeLeftSec: 10,
      });
      expect(noCourse.rankRejected).toBe("unknown_course");
      for (const level of [0, 31, 2.5]) {
        expect(
          checkCheckpointRun({ won: true, timeLeftSec: 1, level }).rejected,
        ).toBe("unknown_course");
      }
      expect(checkCheckpointRun({ won: true, timeLeftSec: Number.NaN, level: 1 }).rejected).toBe(
        "invalid_time",
      );
      expect(checkCheckpointRun({ won: true, timeLeftSec: -1, level: 1 }).rejected).toBe(
        "invalid_time",
      );
      const lost = eco.grantMatchReward(g.playerId, {
        matchId: "lost",
        mode: "checkpoint",
        level: 1,
        won: false,
        timeLeftSec: 0,
      });
      expect(lost.ranked).toBe(false);
      expect(eco.getLeaderboard("checkpoint:lv1")).toHaveLength(0);
    });
  });

  it("does not punish defeat economically", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    const before = g.wallet.credits;
    const r = eco.grantMatchReward(g.playerId, {
      matchId: "lose1",
      mode: "antidrone",
      won: false,
    });
    // A derrota com participação ainda paga XP; o saldo não cai.
    expect(r.xp).toBe(40);
    expect(r.wallet.credits).toBe(before);
  });

  it("abandons grant zero credits", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    const r = eco.grantMatchReward(g.playerId, {
      matchId: "ab1",
      mode: "checkpoint",
      won: false,
      abandoned: true,
    });
    expect(r.credited).toBe(0);
  });

  it("aircraft are never sold: credits do not open the F-15", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    eco.store.appendTx(g.playerId, 200000, "test_fund", "fund1");
    expect(() => eco.purchaseAircraft(g.playerId, "f15")).toThrow("aircraft_by_challenge");
    expect(() => eco.purchaseAircraft(g.playerId, "f22")).toThrow("already_owned");
    expect(eco.store.ownsAircraft(g.playerId, "f15")).toBe(false);
  });

  it("the F-15 opens with its challenge: 4 finished solo matches", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    expect(eco.getChallenges(g.playerId).active).toBe("f15");
    const play = (n: number, extra: Partial<GrantMatchInput> = {}) =>
      eco.grantMatchReward(g.playerId, { matchId: `ch${n}`, mode: "checkpoint", won: n % 2 === 0, ...extra });
    // Abandono e voo livre não contam.
    play(90, { abandoned: true });
    expect(play(91, { mode: "freeflight" }).challenge).toBeUndefined();
    for (let i = 1; i <= 3; i++) expect(play(i).challenge?.after).toBe(i);
    // Repetir a mesma partida não conta de novo.
    expect(play(3).challenge).toBeUndefined();
    const last = play(4).challenge!;
    expect(last).toMatchObject({ aircraftId: "f15", after: 4, target: 4, unlocked: true, next: "f16" });
    expect(eco.store.ownsAircraft(g.playerId, "f15")).toBe(true);
    expect(eco.store.inventory.get(g.playerId)?.some((i) => i.itemId === "ach_f15")).toBe(true);
    expect(eco.getChallenges(g.playerId).active).toBe("f16");
  });

  it("kill challenges cap at 10 per match and only count their mode", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    eco.setActiveChallenge(g.playerId, "gripen");
    const r1 = eco.grantMatchReward(g.playerId, { matchId: "k1", mode: "antidrone", level: 30, won: true, kills: 25 });
    expect(r1.challenge).toMatchObject({ aircraftId: "gripen", before: 0, after: 10, target: 20 });
    const r2 = eco.grantMatchReward(g.playerId, { matchId: "k2", mode: "attack", won: true, kills: 9 });
    expect(r2.challenge).toBeUndefined();
    // Trocar o alvo não apaga o progresso.
    eco.setActiveChallenge(g.playerId, "f15");
    eco.setActiveChallenge(g.playerId, "gripen");
    const views = eco.getChallenges(g.playerId).challenges;
    expect(views.find((c) => c.aircraftId === "gripen")?.progress).toBe(10);
    expect(() => eco.setActiveChallenge(g.playerId, "f22")).toThrow("already_owned");
  });

  it("TvT kills of people advance the air-target challenges", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    eco.setActiveChallenge(g.playerId, "rafale");
    const [out] = eco.grantServerMatch({
      matchId: "m1",
      winner: 0,
      reason: "kills",
      durationSec: 300,
      bots: 2,
      players: [{ playerId: g.playerId, team: 0, kills: 6, deaths: 1, abandoned: false, botKills: 2 }],
    });
    expect(out?.challenge).toMatchObject({ aircraftId: "rafale", after: 4 });
  });

  it("the starter can be swapped for the F-15 only before the first match", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    expect(eco.getChallenges(g.playerId).starterSwappable).toBe(true);
    const r = eco.chooseStarter(g.playerId, "f15");
    expect(r.removed).toBe("f22");
    expect(eco.store.ownsAircraft(g.playerId, "f15")).toBe(true);
    expect(eco.store.ownsAircraft(g.playerId, "f22")).toBe(false);
    expect(eco.store.removedAircraft.get(g.playerId)?.has("f22")).toBe(true);
    expect(r.active).toBe("f22");
    eco.grantMatchReward(g.playerId, { matchId: "s1", mode: "attack", won: true });
    expect(eco.getChallenges(g.playerId).starterSwappable).toBe(false);
    expect(() => eco.chooseStarter(g.playerId, "f22")).toThrow("starter_locked");
    expect(() => eco.chooseStarter(g.playerId, "f16")).toThrow("invalid_starter");
  });

  it("shop sells only non-combat cosmetics", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    expect(ITEM_CATALOG.every((i) => i.combatEffect === false)).toBe(true);
    const item = ITEM_CATALOG[0]!;
    // Créditos não compram mais nada na loja: só Dashi Coin.
    eco.store.appendTx(g.playerId, 20000, "test_fund", "fund2");
    expect(() => eco.purchaseItem(g.playerId, item.id)).toThrow("insufficient_dc");
    eco.store.appendTx(g.playerId, 0, "test_fund", "fund_dc", 1000);
    const buy = eco.purchaseItem(g.playerId, item.id);
    expect(buy.ok).toBe(true);
    expect(buy.cost).toBe(item.costDashiCoins);
    expect(buy.wallet.dashiCoins).toBe(1000 - item.costDashiCoins);
    expect(eco.listShop().every((i) => i.costDashiCoins > 0)).toBe(true);
    const inv = eco.equipItem(g.playerId, item.id);
    expect(inv.find((i) => i.itemId === item.id)?.equipped).toBe(true);
  });

  it("exposes telemetry earned/spent", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    eco.grantMatchReward(g.playerId, {
      matchId: "t1",
      mode: "checkpoint",
      won: true,
    });
    eco.store.appendTx(g.playerId, 5000, "fund", "f");
    eco.store.appendTx(g.playerId, -100, "spend", "s");
    eco.store.appendTx(g.playerId, 0, "fund_dc", "fd", 100);
    eco.purchaseItem(g.playerId, "emb_star");
    const tel = eco.telemetrySummary();
    expect(tel.creditsEarned).toBeGreaterThan(0);
    expect(tel.creditsSpent).toBeGreaterThan(0);
    expect(tel.purchases).toBeGreaterThan(0);
    expect(tel.avgWallet).toBeGreaterThan(0);
  });

  it("progresses daily ops and claims idempotently", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    // A diária padrão é uma só: conclua 2 partidas.
    expect(eco.listOperations(g.playerId).filter((o) => o.kind === "daily").map((o) => o.id)).toEqual([
      "daily_matches",
    ]);
    eco.grantMatchReward(g.playerId, {
      matchId: "op1",
      mode: "checkpoint",
      won: true,
      aircraftId: "f22",
    });
    eco.grantMatchReward(g.playerId, {
      matchId: "op2",
      mode: "antidrone",
      won: true,
      kills: 10,
      aircraftId: "f15",
    });
    const ops = eco.listOperations(g.playerId);
    const matches = ops.find((o) => o.id === "daily_matches")!;
    expect(matches.complete).toBe(true);
    const xp = eco.getSnapshot(g.playerId).progression.xp;
    const claim = eco.claimOperation(g.playerId, "daily_matches");
    expect(claim).toMatchObject({ credited: 0, xp: 200 });
    expect(eco.getSnapshot(g.playerId).progression.xp).toBe(xp + 200);
    expect(eco.listMedals(g.playerId).find((m) => m.id === "daily_complete")?.unlocked).toBe(true);
    expect(() => eco.claimOperation(g.playerId, "daily_matches")).toThrow();
  });

  it("mastery never affects combat and grants cosmetics/credits only", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    expect(eco.masteryAffectsCombat()).toBe(false);
    for (let i = 0; i < 3; i++) {
      eco.grantMatchReward(g.playerId, {
        matchId: `mk${i}`,
        mode: "checkpoint",
        won: true,
        aircraftId: "f22",
      });
    }
    const m = eco.getMastery(g.playerId).find((r) => r.aircraftId === "f22")!;
    expect(m.level).toBeGreaterThanOrEqual(2);
    expect(m.combatBuff).toBe(false);
  });

  it("unlocks medals and exposes leaderboard from granted matches", () => {
    const eco = new EconomyService();
    const g = registered(eco, "MEDALS");
    eco.grantMatchReward(g.playerId, {
      matchId: "lb1",
      mode: "checkpoint",
      level: 1,
      won: true,
      timeLeftSec: 30,
      // A caller's score never reaches a CheckPoint ranking.
      score: 999_999,
    });
    const medals = eco.listMedals(g.playerId);
    expect(medals.find((m) => m.id === "first_flight")?.unlocked).toBe(true);
    expect(medals.find((m) => m.id === "checkpoint_clear")?.unlocked).toBe(true);
    const board = eco.getLeaderboard("checkpoint:lv1");
    expect(board[0]?.playerId).toBe(g.playerId);
    expect(board[0]?.score).toBe(checkpointScore(30));
  });

  it("stub DC checkout and premium purchase without combat", () => {
    const eco = new EconomyService();
    installMoneyShop(eco);
    const g = eco.authGuest();
    const buy = eco.stubCheckoutDc(g.playerId, "dc_100");
    expect(buy.stub).toBe(true);
    expect(buy.wallet.dashiCoins).toBe(100);
    const item = eco.purchasePremiumItem(g.playerId, "fx_smoke_gold");
    expect(item.ok).toBe(true);
    expect(eco.listPremiumShop().every((i) => i.combatEffect === false)).toBe(true);
    expect(() => eco.stubCheckoutDc(g.playerId, "starter_pack")).not.toThrow();
    expect(() => eco.stubCheckoutDc(g.playerId, "starter_pack")).toThrow();
  });

  it("battle pass stub unlock and claim free reward", () => {
    const eco = new EconomyService();
    installMoneyShop(eco);
    const g = eco.authGuest();
    eco.grantMatchReward(g.playerId, {
      matchId: "s1",
      mode: "checkpoint",
      won: true,
    });
    const season = eco.getSeasonSnapshot(g.playerId);
    // 100 da partida + 100 da 1ª vitória: ainda no nível 0 (700 por nível).
    expect(season).toMatchObject({ level: 0, xp: 200, maxLevel: 40, xpPerLevel: 700 });
    expect(() => eco.claimPassReward(g.playerId, 1, "premium")).toThrow();
    // Sem pacote com níveis: o premium só libera a trilha.
    expect(season.offers.map((o) => o.id)).toEqual(["premium_pass"]);
    eco.stubBuyPass(g.playerId, "premium_pass");
    const after = eco.getSeasonSnapshot(g.playerId);
    expect(after.hasPremium).toBe(true);
    expect(after.level).toBe(0);
    expect(() => eco.stubBuyPass(g.playerId, "premium_pass")).toThrow();
    eco.store.seasons.get(g.playerId)!.xp = 700;
    const claim = eco.claimPassReward(g.playerId, 1, "premium");
    expect(claim.ok).toBe(true);
  });

  it("buys the premium pass with 800 DC and pays the free track DC drip at 20 and 40", () => {
    const eco = new EconomyService();
    installMoneyShop(eco);
    const g = eco.authGuest();
    expect(() => eco.buyPassWithDc(g.playerId, "premium_pass")).toThrow("insufficient_dc");
    eco.store.appendTx(g.playerId, 0, "fund", "fund_dc", 900);
    const r = eco.buyPassWithDc(g.playerId, "premium_pass");
    expect(r.wallet.dashiCoins).toBe(100);
    expect(r.season.hasPremium).toBe(true);
    expect(() => eco.buyPassWithDc(g.playerId, "premium_pass")).toThrow("already_premium");

    const rewards = eco.getSeasonSnapshot(g.playerId).rewards;
    const freeDc = rewards.filter((x) => x.track === "free" && x.kind === "dc");
    expect(freeDc.map((x) => x.level)).toEqual([20, 40]);
    expect(freeDc.reduce((t, x) => t + (x.amount ?? 0), 0)).toBe(100);
    // Nenhuma recompensa paga crédito; marcos dourados a cada 5 níveis.
    expect(rewards.some((x) => x.kind === "credits")).toBe(false);
    for (const lv of [5, 10, 15, 20, 25, 30, 35, 40]) {
      expect(rewards.find((x) => x.level === lv && x.track === "premium")?.milestone).toBe(true);
    }
    eco.store.seasons.get(g.playerId)!.xp = 20 * 700;
    const dc = eco.claimPassReward(g.playerId, 20, "free");
    expect(dc.wallet.dashiCoins).toBe(150);
  });

  it("grants a catalog cosmetic and skips a generated battle pass id", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    eco.getSeasonSnapshot(g.playerId);
    const row = eco.store.seasons.get(g.playerId)!;
    row.xp = 700;
    row.hasPremium = true;
    eco.claimPassReward(g.playerId, 1, "premium");
    expect(eco.store.inventory.get(g.playerId) ?? []).toEqual([]);

    eco.setLiveOpsCatalog({
      ...DEFAULT_LIVEOPS_CATALOG,
      seasons: [
        {
          ...DEFAULT_LIVEOPS_CATALOG.seasons[0]!,
          rewards: [{ level: 1, track: "free", kind: "cosmetic", itemId: "skin_aurora", label: "Aurora" }],
        },
      ],
    });
    eco.claimPassReward(g.playerId, 1, "free");
    expect(eco.store.inventory.get(g.playerId)!.some((i) => i.itemId === "skin_aurora")).toBe(true);
  });

  it("stops season xp outside the window and still grants career xp", () => {
    const eco = new EconomyService();
    eco.now = () => new Date("2027-02-01T00:00:00Z");
    const g = eco.authGuest();
    const r = eco.grantMatchReward(g.playerId, { matchId: "after", mode: "checkpoint", won: true });
    expect(r.xp).toBeGreaterThan(0);
    expect(r.seasonXp).toBe(0);
    expect(eco.getSnapshot(g.playerId).progression.xp).toBeGreaterThan(0);
    const season = eco.getSeasonSnapshot(g.playerId);
    expect(season.xp).toBe(0);
    expect(season.seasonId).toBe("s1_lake_dusk");
  });

  it("refuses a TvT reward claimed by the client", () => {
    const eco = new EconomyService();
    const g = eco.authGuest();
    expect(() =>
      eco.grantMatchReward(g.playerId, { matchId: "tvt1", mode: "tvt", won: true }),
    ).toThrow("tvt_server_only");
    expect(eco.getSnapshot(g.playerId).wallet.credits).toBe(g.wallet.credits);
  });

  describe("grantServerMatch", () => {
    const setup = () => {
      const eco = new EconomyService();
      const a = eco.authGuest("A");
      const b = eco.authGuest("B");
      const report = (over: Partial<ServerMatchReport> = {}): ServerMatchReport => ({
        matchId: "m-1",
        winner: 0,
        reason: "kills",
        durationSec: 300,
        players: [
          { playerId: a.playerId, team: 0, kills: 1, deaths: 0, abandoned: false },
          { playerId: b.playerId, team: 1, kills: 0, deaths: 1, abandoned: false },
        ],
        ...over,
      });
      // authGuest hands back the live wallet: keep the starting balances as numbers.
      const start = { a: a.wallet.credits, b: b.wallet.credits };
      return { eco, a, b, report, start };
    };

    it("pays each player once, the winners more", () => {
      const { eco, a, b, report, start } = setup();
      const out = eco.grantServerMatch(report());
      const oa = out.find((o) => o.playerId === a.playerId)!;
      const ob = out.find((o) => o.playerId === b.playerId)!;
      expect(oa).toMatchObject({ status: "paid", won: true });
      expect(ob).toMatchObject({ status: "paid", won: false });
      // Sem crédito: vitória 120 XP (+100 da 1ª vitória do dia), derrota 50.
      expect(oa).toMatchObject({ credited: 0, xp: 220 });
      expect(ob).toMatchObject({ credited: 0, xp: 50 });
      expect(oa.balance).toBe(start.a);
      // The server retries: nothing is paid twice.
      const again = eco.grantServerMatch(report());
      expect(again.every((o) => o.status === "repeat" && o.xp === 0)).toBe(true);
      expect(eco.getSnapshot(a.playerId).progression.xp).toBe(220);
    });

    it("pays a match against bots much less, and bot kills earn no bonus", () => {
      const full = setup();
      const people = full.eco.grantServerMatch(
        full.report({
          players: [
            { playerId: full.a.playerId, team: 0, kills: 5, deaths: 0, abandoned: false },
            { playerId: full.b.playerId, team: 1, kills: 0, deaths: 5, abandoned: false },
          ],
        }),
      );
      const vsBots = setup();
      const bots = vsBots.eco.grantServerMatch(
        vsBots.report({
          bots: 2,
          players: [
            { playerId: vsBots.a.playerId, team: 0, kills: 5, deaths: 0, abandoned: false, botKills: 5 },
          ],
        }),
      );
      const paidPeople = people.find((o) => o.playerId === full.a.playerId)!;
      const paidBots = bots.find((o) => o.playerId === vsBots.a.playerId)!;
      expect(paidBots).toMatchObject({ status: "paid", won: true });
      expect(paidBots.xp).toBeGreaterThan(0);
      // One person and two bots: at most a sixth of what the same win against people pays.
      expect(paidBots.xp).toBeLessThanOrEqual(Math.ceil(120 / 6) + 1);
      expect(paidBots.xp).toBeLessThan(paidPeople.xp);
    });

    it("scales bot matches between the floor and half pay", () => {
      expect(botMatchScale(2, 0)).toBe(1);
      expect(botMatchScale(1, 1)).toBeCloseTo(0.25);
      expect(botMatchScale(1, 7)).toBeCloseTo(0.1);
      expect(botMatchScale(7, 1)).toBeLessThanOrEqual(0.5);
    });

    it("an abandon pays zero and fines nothing", () => {
      const { eco, a, b, report, start } = setup();
      const out = eco.grantServerMatch(
        report({
          reason: "forfeit",
          players: [
            { playerId: a.playerId, team: 0, kills: 0, deaths: 0, abandoned: false },
            { playerId: b.playerId, team: 1, kills: 0, deaths: 0, abandoned: true },
          ],
        }),
      );
      const ob = out.find((o) => o.playerId === b.playerId)!;
      expect(ob).toMatchObject({ status: "paid", won: false, credited: 0, xp: 0, penalty: 0 });
      expect(TVT_ABANDON_PENALTY).toBe(0);
      expect(ob.balance).toBe(start.b);
      expect(eco.getSnapshot(b.playerId).progression.xp).toBe(0);
    });

    it("an early forfeit is not a win, and unknown players are skipped", () => {
      const { eco, a, report } = setup();
      const out = eco.grantServerMatch(
        report({
          reason: "forfeit",
          durationSec: TVT_MIN_FORFEIT_WIN_SEC - 1,
          players: [
            { playerId: a.playerId, team: 0, kills: 0, deaths: 0, abandoned: false },
            { playerId: "nobody", team: 1, kills: 0, deaths: 0, abandoned: true },
          ],
        }),
      );
      expect(out[0]).toMatchObject({ status: "paid", won: false });
      expect(out[1]).toMatchObject({ status: "unknown", balance: null });
    });
  });

  describe("ranking v2: periods, TvT and the player's own row", () => {
    const tvtReport = (id: string, a: string, b: string, over: Partial<ServerMatchReport> = {}): ServerMatchReport => ({
      matchId: id,
      winner: 0,
      reason: "kills",
      durationSec: 300,
      players: [
        { playerId: a, team: 0, kills: 3, deaths: 1, abandoned: false },
        { playerId: b, team: 1, kills: 1, deaths: 3, abandoned: false },
      ],
      ...over,
    });

    it("adds up TvT matches on every period, ranks by points and K/D", () => {
      const eco = new EconomyService();
      const a = registered(eco, "ACE");
      const b = registered(eco, "BOB");
      eco.grantServerMatch(tvtReport("t1", a.playerId, b.playerId));
      eco.grantServerMatch(tvtReport("t2", a.playerId, b.playerId, { winner: 1 }));
      eco.grantServerMatch(tvtReport("t2", a.playerId, b.playerId, { winner: 1 })); // repeat
      for (const period of LEADERBOARD_PERIODS) {
        const v = eco.leaderboardView("tvt", period, b.playerId);
        expect(v.total).toBe(2);
        const [first, second] = v.entries;
        expect(first).toMatchObject({ rank: 1, callsign: "ACE", stats: { matches: 2, wins: 1, kills: 6, deaths: 2 } });
        expect(first!.score).toBe(TVT_BOARD_POINTS.win + 6 * TVT_BOARD_POINTS.kill);
        expect(second).toMatchObject({ rank: 2, stats: { matches: 2, wins: 1, kills: 2, deaths: 6 } });
        expect(v.me).toMatchObject({ rank: 2, playerId: b.playerId, rankName: expect.any(String), level: expect.any(Number) });
      }
    });

    it("leaves matches with bots, abandons and bot kills off the TvT ranking", () => {
      const eco = new EconomyService();
      const a = registered(eco, "ACE");
      const b = registered(eco, "BOB");
      eco.grantServerMatch(tvtReport("bots", a.playerId, b.playerId, { bots: 2 }));
      expect(eco.leaderboardView("tvt").total).toBe(0);
      eco.grantServerMatch(
        tvtReport("left", a.playerId, b.playerId, {
          players: [
            { playerId: a.playerId, team: 0, kills: 2, deaths: 0, abandoned: false },
            { playerId: b.playerId, team: 1, kills: 0, deaths: 2, abandoned: true },
          ],
        }),
      );
      const v = eco.leaderboardView("tvt");
      expect(v.entries.map((e) => e.callsign)).toEqual(["ACE"]);
    });

    it("keeps a week ranking apart from the all-time one", () => {
      const eco = new EconomyService();
      const a = registered(eco, "ACE");
      const b = registered(eco, "BOB");
      eco.now = () => new Date("2026-11-30T12:00:00Z"); // week 49
      eco.grantServerMatch(tvtReport("old", a.playerId, b.playerId));
      eco.now = () => new Date("2026-12-08T12:00:00Z"); // week 50
      eco.grantServerMatch(tvtReport("new", b.playerId, a.playerId));
      expect(eco.leaderboardView("tvt", "all").entries[0]!.stats!.matches).toBe(2);
      const week = eco.leaderboardView("tvt", "week");
      expect(week.entries.every((e) => e.stats!.matches === 1)).toBe(true);
      expect(week.entries[0]!.playerId).toBe(b.playerId);
    });

    it("ranks a CheckPoint best time on the week, season and all-time boards", () => {
      const eco = new EconomyService();
      const g = registered(eco, "CP");
      eco.grantMatchReward(g.playerId, { matchId: "cp-1", mode: "checkpoint", level: 1, won: true, timeLeftSec: 20 });
      for (const period of LEADERBOARD_PERIODS) {
        const v = eco.leaderboardView("checkpoint:lv1", period, g.playerId);
        expect(v.total).toBe(1);
        expect(v.me?.score).toBe(checkpointScore(20));
      }
      // The old call still reads the all-time board.
      expect(eco.getLeaderboard("checkpoint:lv1")).toHaveLength(1);
    });

    it("gives the player's own row even below the rows returned, and none to a stranger", () => {
      const eco = new EconomyService();
      const ids = Array.from({ length: 5 }, (_, i) => registered(eco, `P${i}`).playerId);
      ids.forEach((id, i) =>
        // Nível 1 vence com 3 abates; o nível vencido ordena o ranking.
        eco.grantMatchReward(id, { matchId: `ad-${i}`, mode: "antidrone", level: i + 1, won: true, kills: 30 }),
      );
      const v = eco.leaderboardView("antidrone", "all", ids[0]!, 2);
      expect(v.entries).toHaveLength(2);
      expect(v.total).toBe(5);
      expect(v.me).toMatchObject({ rank: 5, playerId: ids[0] });
      expect(eco.leaderboardView("antidrone", "all", "nobody").me).toBeNull();
    });
  });
});
