import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIVEOPS_CATALOG,
  activeSeason,
  rollOperations,
  seasonScheduleNotes,
  sanitizeCatalog,
  type LiveOpsCatalog,
  type MissionPoolEntry,
} from "./liveops";
import { EconomyService } from "./service";

const S1 = DEFAULT_LIVEOPS_CATALOG.seasons[0]!;
const S2 = {
  id: "s2_test",
  name: "Temporada 2",
  startsAt: "2027-02-01T00:00:00.000Z",
  endsAt: "2027-03-29T00:00:00.000Z",
  levels: 20,
  xpPerLevel: 500,
};
const withS2: LiveOpsCatalog = { ...DEFAULT_LIVEOPS_CATALOG, seasons: [S1, S2] };

describe("activeSeason", () => {
  it("picks the season whose window contains now", () => {
    expect(activeSeason(withS2, new Date("2026-12-15T00:00:00Z")).id).toBe(S1.id);
    expect(activeSeason(withS2, new Date("2027-02-10T00:00:00Z")).id).toBe(S2.id);
  });

  it("keeps the last started season in a gap, and the first before any", () => {
    expect(activeSeason(withS2, new Date("2027-01-28T00:00:00Z")).id).toBe(S1.id);
    expect(activeSeason(withS2, new Date("2027-06-01T00:00:00Z")).id).toBe(S2.id);
    expect(activeSeason(withS2, new Date("2020-01-01T00:00:00Z")).id).toBe(S1.id);
  });
});

describe("seasonScheduleNotes", () => {
  it("flags a gap and an overlap, and accepts a season that starts when the previous ends", () => {
    const notes = seasonScheduleNotes([
      { id: "a", startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-14T03:00:00Z" },
      { id: "b", startsAt: "2026-12-14T03:00:00Z", endsAt: "2027-02-08T03:00:00Z" },
      { id: "c", startsAt: "2027-02-01T00:00:00Z", endsAt: "2027-03-01T00:00:00Z" },
      { id: "d", startsAt: "2027-04-01T00:00:00Z", endsAt: "2027-05-01T00:00:00Z" },
    ]);
    expect(notes).toEqual([
      { kind: "overlap", earlierId: "b", laterId: "c" },
      { kind: "gap", earlierId: "c", laterId: "d" },
    ]);
  });
});

describe("rollOperations", () => {
  const now = new Date("2026-12-04T12:00:00Z");

  it("is deterministic per period and fills the slots without repeats", () => {
    const a = rollOperations(DEFAULT_LIVEOPS_CATALOG, "weekly", "2026-W49", now);
    const b = rollOperations(DEFAULT_LIVEOPS_CATALOG, "weekly", "2026-W49", now);
    expect(a).toEqual(b);
    const regular = a.filter((o) => !o.isBonus);
    expect(regular).toHaveLength(3);
    expect(new Set(regular.map((o) => o.id)).size).toBe(3);
    const bonus = a.find((o) => o.isBonus)!;
    expect(bonus.requires).toEqual(regular.map((o) => o.id));
  });

  it("the default daily is a single 'finish 2 matches' for 200 XP", () => {
    const d = rollOperations(DEFAULT_LIVEOPS_CATALOG, "daily", "2026-12-04", now);
    expect(d).toEqual([
      expect.objectContaining({ id: "daily_matches", target: 2, rewardXp: 200, rewardCredits: 0 }),
    ]);
  });

  it("varies across periods", () => {
    const weeks = Array.from({ length: 14 }, (_, i) => `2026-W${String(i + 30)}`);
    const sets = new Set(
      weeks.map((d) =>
        rollOperations(DEFAULT_LIVEOPS_CATALOG, "weekly", d, now)
          .filter((o) => !o.isBonus)
          .map((o) => o.id)
          .sort()
          .join(","),
      ),
    );
    expect(sets.size).toBeGreaterThan(1);
  });

  it("never rolls weight 0 or out-of-window missions", () => {
    const pool: MissionPoolEntry[] = [
      { id: "a", kind: "daily", title: "a", metric: "matches", target: 1, rewardCredits: 1, rewardXp: 1, weight: 1 },
      { id: "off", kind: "daily", title: "off", metric: "matches", target: 1, rewardCredits: 1, rewardXp: 1, weight: 0 },
      { id: "later", kind: "daily", title: "later", metric: "matches", target: 1, rewardCredits: 1, rewardXp: 1, weight: 99, startsAt: "2027-01-01T00:00:00Z" },
    ];
    const ops = rollOperations({ ...DEFAULT_LIVEOPS_CATALOG, missionPool: pool }, "daily", "x", now);
    expect(ops.map((o) => o.id)).toEqual(["a"]);
  });
});

describe("sanitizeCatalog", () => {
  it("drops invalid rows and falls back to the default when nothing is left", () => {
    const { catalog, rejected } = sanitizeCatalog({
      seasons: [{ ...S2, endsAt: S2.startsAt }],
      missionPool: [
        { id: "bad", kind: "daily", title: "x", metric: "nope" as never, target: 1, rewardCredits: 0, rewardXp: 0, weight: 1 },
      ],
    });
    expect(rejected).toEqual(["season:s2_test", "mission:bad"]);
    expect(catalog.seasons).toEqual(DEFAULT_LIVEOPS_CATALOG.seasons);
    expect(catalog.missionPool).toEqual(DEFAULT_LIVEOPS_CATALOG.missionPool);
  });
});

describe("EconomyService + LiveOps", () => {
  it("rolls the season over: fresh progress, new level math, starter pack kept", () => {
    const eco = new EconomyService();
    eco.setLiveOpsCatalog(withS2);
    eco.now = () => new Date("2026-12-15T00:00:00Z");
    const g = eco.authGuest();
    eco.grantMatchReward(g.playerId, { matchId: "m1", mode: "antidrone", won: true, aircraftId: "f22" });
    eco.store.getSeason(g.playerId)!.starterPackOwned = true;
    expect(eco.getSeasonSnapshot(g.playerId).xp).toBeGreaterThan(0);

    eco.now = () => new Date("2027-02-10T00:00:00Z");
    const snap = eco.getSeasonSnapshot(g.playerId);
    expect(snap.seasonId).toBe("s2_test");
    expect(snap.xp).toBe(0);
    expect(snap.maxLevel).toBe(20);
    expect(snap.endsAt).toBe(S2.endsAt);
    expect(snap.starterPackOwned).toBe(true);
    expect(snap.rewards.some((r) => r.level === 20)).toBe(true);
  });

  it("progresses missions by metric and mode filter", () => {
    const eco = new EconomyService();
    const pool: MissionPoolEntry[] = [
      { id: "wins", kind: "daily", title: "w", metric: "wins", target: 2, rewardCredits: 10, rewardXp: 10, weight: 1 },
      { id: "ad_kills", kind: "daily", title: "k", metric: "kills", target: 15, rewardCredits: 10, rewardXp: 10, weight: 1, modes: ["antidrone"] },
      { id: "jets", kind: "daily", title: "j", metric: "distinct_aircraft", target: 2, rewardCredits: 10, rewardXp: 10, weight: 1 },
      { id: "bonus", kind: "daily", title: "b", metric: "matches", target: 1, rewardCredits: 50, rewardXp: 10, weight: 0, isBonus: true },
    ];
    eco.setLiveOpsCatalog({ ...DEFAULT_LIVEOPS_CATALOG, missionPool: pool, slots: { daily: 3, weekly: 3 } });
    const g = eco.authGuest();
    eco.grantMatchReward(g.playerId, { matchId: "a", mode: "checkpoint", won: true, kills: 20, aircraftId: "f22" });
    eco.grantMatchReward(g.playerId, { matchId: "b", mode: "checkpoint", won: true, kills: 0, aircraftId: "f22" });
    let ops = eco.listOperations(g.playerId);
    const by = (id: string) => ops.find((o) => o.id === id)!;
    expect(by("wins").complete).toBe(true);
    expect(by("ad_kills").progress).toBe(0); // checkpoint kills don't count
    expect(by("jets").progress).toBe(1); // same jet twice

    eco.grantMatchReward(g.playerId, { matchId: "c", mode: "antidrone", level: 30, won: false, kills: 15, aircraftId: "f15" });
    ops = eco.listOperations(g.playerId);
    expect(by("ad_kills").complete).toBe(true);
    expect(by("jets").complete).toBe(true);
    expect(by("bonus").claimable).toBe(true);
  });

  it("lets two players claim the same mission in the same period", () => {
    const eco = new EconomyService();
    eco.setLiveOpsCatalog({
      ...DEFAULT_LIVEOPS_CATALOG,
      missionPool: [
        { id: "one", kind: "daily", title: "1", metric: "matches", target: 1, rewardCredits: 10, rewardXp: 10, weight: 1 },
      ],
    });
    for (const _ of [0, 1]) {
      const g = eco.authGuest();
      eco.grantMatchReward(g.playerId, { matchId: `m_${g.playerId}`, mode: "checkpoint", won: true, aircraftId: "f22" });
      const before = eco.store.getWallet(g.playerId)!.credits;
      // Missão paga só XP: o crédito de uma linha antiga do banco é ignorado.
      const r = eco.claimOperation(g.playerId, "one");
      expect(r).toMatchObject({ credited: 0, xp: 10 });
      expect(r.wallet.credits).toBe(before);
    }
  });

  it("drops rows from finished periods", () => {
    const eco = new EconomyService();
    eco.now = () => new Date("2026-12-04T10:00:00Z");
    const g = eco.authGuest();
    eco.listOperations(g.playerId);
    eco.now = () => new Date("2026-12-20T10:00:00Z");
    eco.listOperations(g.playerId);
    const keys = new Set(eco.store.operations.get(g.playerId)!.map((r) => r.periodKey));
    expect([...keys].sort()).toEqual(["2026-12-20", "2026-W51"]);
  });
});
