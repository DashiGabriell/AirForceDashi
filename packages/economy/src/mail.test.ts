import { describe, expect, it } from "vitest";
import { mailVisibleTo, sanitizeMail, type MailDef } from "./mail";
import { EconomyService } from "./service";

const NOW = new Date("2026-12-04T12:00:00Z");

function broadcast(p: Partial<MailDef> = {}): MailDef {
  return {
    id: "b1",
    playerId: null,
    kind: "compensation",
    title: "Compensação",
    body: "",
    rewards: [{ kind: "credits", amount: 500 }, { kind: "dc", amount: 20 }],
    startsAt: "2026-12-04T10:00:00Z",
    expiresAt: "2026-12-11T10:00:00Z",
    includeNewPlayers: false,
    ...p,
  };
}

function setup() {
  const eco = new EconomyService();
  eco.now = () => NOW;
  const g = eco.authGuest();
  // Conta "antiga": existia antes da compensação.
  eco.store.accounts.get(g.playerId)!.createdAt = "2026-12-01T00:00:00Z";
  return { eco, playerId: g.playerId };
}

describe("sanitizeMail", () => {
  it("accepts a valid row and rejects bad rewards / windows", () => {
    const ok = sanitizeMail({
      id: "m1",
      title: " Oi ",
      rewards: [{ kind: "credits", amount: "300" }],
      starts_at: "2026-12-04T00:00:00Z",
    });
    expect(ok?.title).toBe("Oi");
    expect(ok?.rewards).toEqual([{ kind: "credits", amount: 300 }]);
    expect(ok?.playerId).toBeNull();

    const base = { id: "x", title: "t", starts_at: "2026-12-04T00:00:00Z" };
    expect(sanitizeMail({ ...base, rewards: [{ kind: "dc", amount: 999_999 }] })).toBeNull();
    expect(sanitizeMail({ ...base, rewards: [{ kind: "cosmetic" }] })).toBeNull();
    expect(sanitizeMail({ ...base, rewards: [{ kind: "gold", amount: 1 }] })).toBeNull();
    expect(sanitizeMail({ ...base, expires_at: "2026-12-03T00:00:00Z" })).toBeNull();
  });
});

describe("mailVisibleTo", () => {
  const old = { playerId: "p", createdAt: "2026-12-01T00:00:00Z" };
  const fresh = { playerId: "p", createdAt: "2026-12-04T11:00:00Z" };
  it("respects window, target player and new-player rule", () => {
    expect(mailVisibleTo(broadcast(), old, NOW)).toBe(true);
    expect(mailVisibleTo(broadcast(), fresh, NOW)).toBe(false);
    expect(mailVisibleTo(broadcast({ includeNewPlayers: true }), fresh, NOW)).toBe(true);
    expect(mailVisibleTo(broadcast({ startsAt: "2026-12-05T00:00:00Z" }), old, NOW)).toBe(false);
    expect(mailVisibleTo(broadcast({ expiresAt: "2026-12-04T11:00:00Z" }), old, NOW)).toBe(false);
    expect(mailVisibleTo(broadcast({ playerId: "other" }), old, NOW)).toBe(false);
  });
});

describe("EconomyService mail", () => {
  it("claims a broadcast once, paying credits and DC in one transaction", () => {
    const { eco, playerId } = setup();
    eco.setMailBroadcasts([broadcast()]);
    const before = eco.store.getWallet(playerId)!;
    const credits0 = before.credits;
    let box = eco.listMail(playerId);
    expect(box.unread).toBe(1);
    expect(box.claimable).toBe(1);

    const res = eco.claimMail(playerId, "b1");
    expect(res.wallet.credits).toBe(credits0 + 500);
    expect(res.wallet.dashiCoins).toBe(20);
    expect(res.granted).toEqual(["500 Credits", "20 Dashi Coins"]);
    expect(eco.store.txs.filter((t) => t.refId === `mail_b1_${playerId}`)).toHaveLength(1);
    expect(() => eco.claimMail(playerId, "b1")).toThrow();

    box = eco.listMail(playerId);
    expect(box.unread).toBe(0);
    expect(box.mail[0]!.claimed).toBe(true);
  });

  it("never pays twice even if the per-player state is lost", () => {
    const { eco, playerId } = setup();
    eco.setMailBroadcasts([broadcast()]);
    eco.claimMail(playerId, "b1");
    eco.store.mailState.delete(playerId);
    expect(() => eco.claimMail(playerId, "b1")).toThrow(/already_claimed/);
  });

  it("marks reward-less mail as read, and hides expired mail", () => {
    const { eco, playerId } = setup();
    eco.setMailBroadcasts([
      broadcast({ id: "news", rewards: [], kind: "system" }),
      broadcast({ id: "old", expiresAt: "2026-12-04T11:00:00Z" }),
    ]);
    let box = eco.listMail(playerId);
    expect(box.mail.map((m) => m.id)).toEqual(["news"]);
    expect(box.mail[0]!.claimable).toBe(false);
    box = eco.readMail(playerId, "news");
    expect(box.unread).toBe(0);
    expect(() => eco.claimMail(playerId, "news")).toThrow(/not_claimable/);
  });

  it("sends personal mail (idempotent by id) and claim-all grants everything", () => {
    const { eco, playerId } = setup();
    eco.setMailBroadcasts([broadcast()]);
    eco.sendMail(playerId, {
      id: "evt_win",
      title: "Evento",
      kind: "event",
      rewards: [{ kind: "cosmetic", itemId: "skin_evt" }, { kind: "season_xp", amount: 1000 }],
    });
    eco.sendMail(playerId, { id: "evt_win", title: "Evento", rewards: [] });
    expect(eco.store.personalMail.get(playerId)).toHaveLength(1);

    const res = eco.claimAllMail(playerId);
    expect(res.granted).toHaveLength(2);
    expect(res.claimable).toBe(0);
    expect(eco.store.inventory.get(playerId)!.some((i) => i.itemId === "skin_evt")).toBe(true);
    // 1.000 XP de temporada com 700 por nível: nível 1.
    expect(eco.getSeasonSnapshot(playerId).level).toBe(1);
    expect(eco.getSnapshot(playerId).mail).toEqual({ unread: 0, claimable: 0 });
  });

  it("rejects unsafe rewards when sending", () => {
    const { eco, playerId } = setup();
    expect(() =>
      eco.sendMail(playerId, { title: "x", rewards: [{ kind: "dc", amount: 1e9 }] }),
    ).toThrow(/invalid_reward/);
  });
});
