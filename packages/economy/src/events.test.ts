import { describe, expect, it } from "vitest";
import { eventBoostFor, sanitizeEvents, type EventDef } from "./events";
import { DEFAULT_LIVEOPS_CATALOG } from "./liveops";
import { EconomyService, eventFinalMailId } from "./service";

const NOW = new Date("2026-12-05T12:00:00Z");

function drone(p: Partial<EventDef> = {}): EventDef {
  return {
    id: "drone_wknd",
    name: "Caça-Drone",
    description: "",
    startsAt: "2026-12-05T00:00:00Z",
    endsAt: "2026-12-08T00:00:00Z",
    multipliers: { credits: 1.5, xp: 2, seasonXp: 2 },
    modes: ["antidrone"],
    missions: [
      { id: "evt_kills", title: "Destrua 20 drones", metric: "kills", target: 20, rewardCredits: 200, rewardXp: 100 },
      { id: "evt_wins", title: "Vença 2", metric: "wins", target: 2, rewardCredits: 150, rewardXp: 100 },
    ],
    finalRewards: [{ kind: "cosmetic", itemId: "emb_dronehunter", label: "Emblema Caça-Drone" }],
    ...p,
  };
}

function setup(events: EventDef[]) {
  const eco = new EconomyService();
  eco.now = () => NOW;
  eco.setLiveOpsCatalog({ ...DEFAULT_LIVEOPS_CATALOG, events });
  const g = eco.authGuest();
  return { eco, playerId: g.playerId };
}

describe("eventBoostFor", () => {
  it("takes the largest multiplier among live events that cover the mode", () => {
    const a = drone();
    const { modes: _allModes, ...b } = drone({ id: "b", multipliers: { credits: 2, xp: 1.2, seasonXp: 1 } });
    const ended = drone({ id: "old", endsAt: "2026-12-05T06:00:00Z", multipliers: { credits: 3, xp: 3, seasonXp: 3 } });
    const boost = eventBoostFor([a, b, ended], "antidrone", NOW);
    expect(boost).toMatchObject({ credits: 2, xp: 2, seasonXp: 2 });
    expect(boost.eventIds.sort()).toEqual(["b", "drone_wknd"]);
    expect(eventBoostFor([a], "checkpoint", NOW)).toMatchObject({ credits: 1, xp: 1, eventIds: [] });
  });
});

describe("sanitizeEvents", () => {
  it("caps multipliers, drops bad events and bad missions", () => {
    const { events, rejected } = sanitizeEvents(
      [
        { id: "ok", name: "Ok", starts_at: "2026-12-01", ends_at: "2026-12-02", xp_mult: 30, credits_mult: 0.5, modes: ["antidrone", "nope"] },
        { id: "bad_dates", name: "X", starts_at: "2026-12-02", ends_at: "2026-12-01" },
        { id: "bad_reward", name: "X", starts_at: "2026-12-01", ends_at: "2026-12-02", final_rewards: [{ kind: "dc", amount: 1e9 }] },
      ],
      [
        { id: "m1", event_id: "ok", title: "t", metric: "kills", target: 5, reward_credits: 10 },
        { id: "m2", event_id: "ok", title: "t", metric: "flying", target: 5 },
      ],
    );
    expect(events).toHaveLength(1);
    expect(events[0]!.multipliers).toEqual({ credits: 1, xp: 3, seasonXp: 1 });
    expect(events[0]!.modes).toEqual(["antidrone"]);
    expect(events[0]!.missions.map((m) => m.id)).toEqual(["m1"]);
    expect(rejected.sort()).toEqual(["event:bad_dates", "event:bad_reward", "event_mission:m2"]);
  });
});

describe("EconomyService events", () => {
  it("boosts rewards only in covered modes during the window", () => {
    const base = setup([]);
    const plain = base.eco.grantMatchReward(base.playerId, { matchId: "p", mode: "antidrone", won: true, kills: 3 });
    const { eco, playerId } = setup([drone()]);
    const boosted = eco.grantMatchReward(playerId, { matchId: "b", mode: "antidrone", won: true, kills: 3 });
    expect(boosted.credited).toBe(Math.round(plain.credited * 1.5));
    expect(boosted.xp).toBe(plain.xp * 2);
    expect(boosted.seasonXp).toBe(plain.seasonXp * 2);
    expect(boosted.eventBoost?.eventIds).toEqual(["drone_wknd"]);
    const other = eco.grantMatchReward(playerId, { matchId: "c", mode: "checkpoint", won: false });
    expect(other.eventBoost).toBeUndefined();
  });

  it("applies a season-only multiplier to the pass and keeps career xp on the xp multiplier", () => {
    const base = setup([]);
    const plain = base.eco.grantMatchReward(base.playerId, { matchId: "p", mode: "antidrone", won: true, kills: 3 });
    const passOnly = setup([drone({ multipliers: { credits: 1, xp: 1, seasonXp: 3 } })]);
    const pass = passOnly.eco.grantMatchReward(passOnly.playerId, { matchId: "s", mode: "antidrone", won: true, kills: 3 });
    expect(pass.xp).toBe(plain.xp);
    expect(pass.seasonXp).toBe(plain.seasonXp * 3);
    const careerOnly = setup([drone({ multipliers: { credits: 1, xp: 2, seasonXp: 1 } })]);
    const career = careerOnly.eco.grantMatchReward(careerOnly.playerId, { matchId: "c2", mode: "antidrone", won: true, kills: 3 });
    expect(career.xp).toBe(plain.xp * 2);
    expect(career.seasonXp).toBe(plain.seasonXp * 2);
  });

  it("tracks event missions, pays each once and mails the final prize", () => {
    const { eco, playerId } = setup([drone()]);
    eco.grantMatchReward(playerId, { matchId: "1", mode: "antidrone", level: 30, won: true, kills: 12 });
    eco.grantMatchReward(playerId, { matchId: "2", mode: "checkpoint", won: true, timeLeftSec: 5 });
    let ev = eco.listEvents(playerId).live[0]!;
    expect(ev.missions.map((m) => m.progress)).toEqual([12, 1]); // checkpoint não conta
    eco.grantMatchReward(playerId, { matchId: "3", mode: "antidrone", level: 30, won: true, kills: 10 });
    ev = eco.listEvents(playerId).live[0]!;
    expect(ev.missions.every((m) => m.claimable)).toBe(true);

    const creditsBefore = eco.store.getWallet(playerId)!.credits;
    const first = eco.claimEventMission(playerId, "drone_wknd", "evt_kills");
    // Evento paga XP e visual, nunca crédito (mesmo com crédito na linha antiga).
    expect(first).toMatchObject({ credited: 0, xp: 100 });
    expect(first.wallet.credits).toBe(creditsBefore);
    expect(first.finalMail).toBeNull();
    expect(() => eco.claimEventMission(playerId, "drone_wknd", "evt_kills")).toThrow(/already_claimed/);

    const last = eco.claimEventMission(playerId, "drone_wknd", "evt_wins");
    expect(last.finalMail).toBe(eventFinalMailId("drone_wknd", playerId));
    expect(last.events.live[0]!.finalSent).toBe(true);
    const box = eco.listMail(playerId);
    expect(box.mail.find((m) => m.id === last.finalMail)!.title).toContain("Caça-Drone");
    eco.claimMail(playerId, last.finalMail!);
    expect(eco.store.inventory.get(playerId)!.some((i) => i.itemId === "emb_dronehunter")).toBe(true);
  });

  it("refuses claims outside the window and lists upcoming events", () => {
    const { eco, playerId } = setup([drone({ id: "soon", startsAt: "2026-12-07T00:00:00Z", endsAt: "2026-12-09T00:00:00Z" })]);
    const list = eco.listEvents(playerId);
    expect(list.live).toHaveLength(0);
    expect(list.upcoming.map((e) => e.id)).toEqual(["soon"]);
    expect(() => eco.claimEventMission(playerId, "soon", "evt_kills")).toThrow(/event_not_live/);
    expect(eco.getSnapshot(playerId).events).toEqual([]);
  });

  it("keeps daily/weekly rows alongside event rows", () => {
    const { eco, playerId } = setup([drone()]);
    eco.grantMatchReward(playerId, { matchId: "x", mode: "antidrone", won: true, kills: 1 });
    const keys = new Set(eco.store.operations.get(playerId)!.map((r) => r.periodKey));
    expect(keys.has("evt:drone_wknd")).toBe(true);
    expect(keys.has("2026-12-05")).toBe(true);
  });
});
