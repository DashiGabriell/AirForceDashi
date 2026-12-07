import { describe, expect, it } from "vitest";
import { FIRST_WIN_BONUS, LOGIN_CALENDAR, LOGIN_CYCLE_ITEM_ID, sanitizeDailyState } from "./daily";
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
    const credits = eco.store.getWallet(playerId)!.credits;
    const xp = () => eco.getSnapshot(playerId).progression.xp;
    expect(eco.getDaily(playerId).login).toMatchObject({ day: 0, claimable: true });

    const first = eco.claimDailyLogin(playerId);
    expect(first.day).toBe(0);
    // Login paga XP (carreira e passe), não crédito.
    expect(first.wallet.credits).toBe(credits);
    expect(xp()).toBe(LOGIN_CALENDAR[0]![0]!.amount!);
    expect(eco.getSeasonSnapshot(playerId).xp).toBe(xp());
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
    // Dias 1–6 pagam XP crescente; a casa 7 dá o cosmético do ciclo.
    expect(xp()).toBe(50 + 70 + 90 + 110 + 130 + 150 + 150);
    expect(eco.getSnapshot(playerId).inventory.some((i) => i.itemId === LOGIN_CYCLE_ITEM_ID)).toBe(true);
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
    const xp = eco.getSnapshot(playerId).progression.xp;
    const win = eco.grantMatchReward(playerId, { matchId: "w1", mode: "antidrone", won: true, kills: 2 });
    expect(win.firstWin).toEqual({ credits: 0, xp: 100 });
    expect(FIRST_WIN_BONUS).toEqual({ credits: 0, xp: 100 });
    expect(win.wallet.credits).toBe(before);
    expect(eco.getSnapshot(playerId).progression.xp).toBe(xp + 120 + 100);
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
  it("swaps one weekly in progress for another, once per day, and the seal follows", () => {
    const { eco, playerId, advance } = setup();
    const ops = eco.listOperations(playerId);
    const weeklies = ops.filter((o) => o.kind === "weekly" && !o.isBonus);
    expect(weeklies).toHaveLength(3);
    expect(weeklies.every((o) => o.swappable)).toBe(true);
    expect(ops.filter((o) => o.kind === "daily").every((o) => !o.swappable)).toBe(true);

    const target = weeklies[0]!;
    const res = eco.swapOperation(playerId, target.id);
    expect(res.to).not.toBe(target.id);
    const after = res.operations.filter((o) => o.kind === "weekly");
    const ids = after.filter((o) => !o.isBonus).map((o) => o.id);
    expect(ids).toContain(res.to);
    expect(ids).not.toContain(target.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(after.find((o) => o.isBonus)!.requires).toContain(res.to);
    expect(res.operations.every((o) => !o.swappable)).toBe(true);
    expect(res.daily.swapsLeft).toBe(0);
    expect(() => eco.swapOperation(playerId, ids[1]!)).toThrow("no_swaps_left");

    // No dia seguinte (mesma semana): a troca de ontem continua e há outra troca.
    advance(DAY);
    expect(eco.getDaily(playerId).swapsLeft).toBe(1);
    const next = eco.listOperations(playerId).filter((o) => o.kind === "weekly" && !o.isBonus);
    expect(next.map((o) => o.id)).toContain(res.to);
    const res2 = eco.swapOperation(playerId, next[1]!.id);
    expect([res.to, target.id]).not.toContain(res2.to);
  });

  it("closing the three weeklies pays 400 XP each and the seal of the week", () => {
    const { eco, playerId } = setup();
    const weekly = eco.listOperations(playerId).filter((o) => o.kind === "weekly");
    expect(weekly.filter((o) => !o.isBonus).every((o) => o.rewardXp === 400 && o.rewardCredits === 0)).toBe(true);
    // Fecha as três à força e resgata.
    const rows = eco.store.operations.get(playerId) ?? [];
    for (const o of weekly.filter((x) => !x.isBonus)) {
      const row = rows.find((r) => r.defId === o.id && r.periodKey === o.periodKey);
      if (row) row.progress = o.target;
      else rows.push({ defId: o.id, periodKey: o.periodKey, progress: o.target, claimed: false });
    }
    eco.store.operations.set(playerId, rows);
    for (const o of weekly.filter((x) => !x.isBonus)) eco.claimOperation(playerId, o.id);
    const seal = weekly.find((o) => o.isBonus)!;
    const r = eco.claimOperation(playerId, seal.id);
    expect(r.itemId).toBe(`seal_${seal.periodKey}`);
    expect(eco.getSnapshot(playerId).inventory.some((i) => i.itemId === r.itemId)).toBe(true);
    expect(eco.getSnapshot(playerId).progression.xp).toBe(1200);
  });

  it("refuses daily, bonus, completed and unknown missions", () => {
    const { eco, playerId } = setup();
    const ops = eco.listOperations(playerId);
    const daily = ops.find((o) => o.kind === "daily")!;
    const bonus = ops.find((o) => o.kind === "weekly" && o.isBonus)!;
    expect(() => eco.swapOperation(playerId, daily.id)).toThrow("not_swappable");
    expect(() => eco.swapOperation(playerId, bonus.id)).toThrow("not_swappable");
    expect(() => eco.swapOperation(playerId, "nope")).toThrow("unknown_operation");
  });

  it("survives a save/load round trip of the daily state", () => {
    const { eco, playerId } = setup();
    eco.claimDailyLogin(playerId);
    const weekly = eco.listOperations(playerId).find((o) => o.swappable)!;
    eco.swapOperation(playerId, weekly.id);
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
