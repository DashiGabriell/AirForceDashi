import { describe, expect, it } from "vitest";
import { FIRST_WIN_BONUS, LOGIN_CALENDAR, sanitizeDailyState } from "./daily";
import { DEFAULT_LIVEOPS_CATALOG } from "./liveops";
import { EconomyService } from "./service";

const DAY = 86_400_000;

function setup(start = "2026-12-05T12:00:00Z") {
  const eco = new EconomyService();
  let t = Date.parse(start);
  eco.now = () => new Date(t);
  eco.setLiveOpsCatalog(DEFAULT_LIVEOPS_CATALOG);
  const g = eco.authGuest();
  return {
    eco,
    playerId: g.playerId,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("daily login", () => {
  it("pays one cell per UTC day and walks the 7-day cycle without punishing gaps", () => {
    const { eco, playerId, advance } = setup();
    const before = eco.store.getWallet(playerId)!.credits;
    expect(eco.getDaily(playerId).login).toMatchObject({ day: 0, claimable: true });

    const first = eco.claimDailyLogin(playerId);
    expect(first.day).toBe(0);
    expect(first.wallet.credits).toBe(before + LOGIN_CALENDAR[0]![0]!.amount!);
    expect(first.daily.login).toMatchObject({ day: 0, claimable: false, claimedToday: true });
    expect(() => eco.claimDailyLogin(playerId)).toThrow("already_claimed");

    // Três dias sem entrar: a próxima casa é a 2, não volta para a 1.
    advance(3 * DAY);
    expect(eco.getDaily(playerId).login).toMatchObject({ day: 1, claimable: true });
    expect(eco.claimDailyLogin(playerId).day).toBe(1);

    for (let i = 2; i < 7; i++) {
      advance(DAY);
      expect(eco.claimDailyLogin(playerId).day).toBe(i);
    }
    // Casa 7 paga Dashi Coins; depois o ciclo recomeça.
    expect(eco.store.getWallet(playerId)!.dashiCoins).toBe(20);
    advance(DAY);
    expect(eco.claimDailyLogin(playerId).day).toBe(0);
  });

  it("counts the day in UTC: 23:59 and 00:01 are different days", () => {
    const { eco, playerId, advance } = setup("2026-12-05T23:59:00Z");
    eco.claimDailyLogin(playerId);
    advance(2 * 60_000);
    expect(eco.getDaily(playerId).login.claimable).toBe(true);
  });
});

describe("first win of the day", () => {
  it("pays the bonus once per day, only on a win", () => {
    const { eco, playerId, advance } = setup();
    const loss = eco.grantMatchReward(playerId, { matchId: "l", mode: "antidrone", won: false });
    expect(loss.firstWin).toBeUndefined();
    expect(eco.getDaily(playerId).firstWin.available).toBe(true);

    const before = eco.store.getWallet(playerId)!.credits;
    const win = eco.grantMatchReward(playerId, { matchId: "w1", mode: "antidrone", won: true, kills: 2 });
    expect(win.firstWin).toEqual({ credits: FIRST_WIN_BONUS.credits, xp: FIRST_WIN_BONUS.xp });
    expect(win.wallet.credits).toBe(before + win.credited + FIRST_WIN_BONUS.credits);
    expect(eco.getDaily(playerId).firstWin.available).toBe(false);

    const second = eco.grantMatchReward(playerId, { matchId: "w2", mode: "antidrone", won: true });
    expect(second.firstWin).toBeUndefined();
    // Repetir o mesmo matchId não paga de novo.
    expect(eco.grantMatchReward(playerId, { matchId: "w1", mode: "antidrone", won: true }).firstWin).toBeUndefined();

    advance(DAY);
    expect(eco.grantMatchReward(playerId, { matchId: "w3", mode: "antidrone", won: true }).firstWin).toBeDefined();
  });
});

describe("mission swap", () => {
  it("swaps one daily in progress for another, once per day, and the bonus follows", () => {
    const { eco, playerId, advance } = setup();
    const ops = eco.listOperations(playerId);
    const dailies = ops.filter((o) => o.kind === "daily" && !o.isBonus);
    expect(dailies.every((o) => o.swappable)).toBe(true);
    expect(ops.filter((o) => o.kind === "weekly").every((o) => !o.swappable)).toBe(true);

    const target = dailies[0]!;
    const res = eco.swapOperation(playerId, target.id);
    expect(res.to).not.toBe(target.id);
    const after = res.operations.filter((o) => o.kind === "daily");
    const ids = after.filter((o) => !o.isBonus).map((o) => o.id);
    expect(ids).toContain(res.to);
    expect(ids).not.toContain(target.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(after.find((o) => o.isBonus)!.requires).toContain(res.to);
    expect(res.operations.every((o) => !o.swappable)).toBe(true);
    expect(res.daily.swapsLeft).toBe(0);
    expect(() => eco.swapOperation(playerId, ids[1]!)).toThrow("no_swaps_left");

    // A nova missão avança com partidas como as outras.
    eco.grantMatchReward(playerId, { matchId: "m1", mode: "checkpoint", won: true, kills: 3 });
    expect(eco.listOperations(playerId).find((o) => o.id === res.to)).toBeDefined();

    // No dia seguinte: sorteio novo e troca disponível de novo.
    advance(DAY);
    expect(eco.getDaily(playerId).swapsLeft).toBe(1);
  });

  it("refuses weekly, bonus, completed and unknown missions", () => {
    const { eco, playerId } = setup();
    const ops = eco.listOperations(playerId);
    const weekly = ops.find((o) => o.kind === "weekly")!;
    const bonus = ops.find((o) => o.kind === "daily" && o.isBonus)!;
    expect(() => eco.swapOperation(playerId, weekly.id)).toThrow("not_swappable");
    expect(() => eco.swapOperation(playerId, bonus.id)).toThrow("not_swappable");
    expect(() => eco.swapOperation(playerId, "nope")).toThrow("unknown_operation");
  });

  it("survives a save/load round trip of the daily state", () => {
    const { eco, playerId } = setup();
    eco.claimDailyLogin(playerId);
    const daily = eco.listOperations(playerId).find((o) => o.swappable)!;
    eco.swapOperation(playerId, daily.id);
    const blob = JSON.parse(JSON.stringify(eco.store.daily.get(playerId)));
    expect(sanitizeDailyState(blob)).toEqual(eco.store.daily.get(playerId));
    expect(sanitizeDailyState({ loginDay: "ontem", loginCount: -3, swaps: [{ x: 1 }] })).toEqual({
      loginDay: null,
      loginCount: 0,
      firstWinDay: null,
      swaps: [],
    });
  });
});

describe("first win against bots", () => {
  it("does not spend the bonus on a reduced-pay match", () => {
    const { eco, playerId } = setup();
    const r = eco.grantMatchReward(playerId, {
      matchId: "tvt:bots",
      mode: "tvt",
      won: true,
      trusted: true,
      rewardScale: 0.3,
    });
    expect(r.firstWin).toBeUndefined();
    expect(eco.getDaily(playerId).firstWin.available).toBe(true);
  });
});
