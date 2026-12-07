import { describe, expect, it } from "vitest";
import { DEFAULT_LIVEOPS_CATALOG } from "./liveops";
import { EconomyService } from "./service";
import {
  FEATURED_DISCOUNT,
  ROTATION_SLOTS,
  buildRotation,
  discountedPrice,
  sanitizeShopOffers,
  type ShopOfferDef,
} from "./shop";

const DAY = 86_400_000;

function setup(start = "2026-12-05T12:00:00Z", shopOffers: ShopOfferDef[] = []) {
  const eco = new EconomyService();
  let t = Date.parse(start);
  eco.now = () => new Date(t);
  eco.setLiveOpsCatalog({ ...DEFAULT_LIVEOPS_CATALOG, shopOffers });
  const g = eco.authGuest();
  return {
    eco,
    playerId: g.playerId,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("discountedPrice", () => {
  it("rounds down to a clean value and never reaches zero", () => {
    expect(discountedPrice(500, "cr", 15)).toBe(420);
    expect(discountedPrice(5000, "cr", 35)).toBe(3250);
    expect(discountedPrice(100, "dc", 35)).toBe(65);
    expect(discountedPrice(3, "dc", 80)).toBe(1);
  });
});

describe("buildRotation", () => {
  const base = { now: new Date("2026-12-05T12:00:00Z"), dayEndsAt: "2026-12-06T00:00:00.000Z" };

  it("draws the same showcase for the same day, a different one the next day", () => {
    const a = buildRotation({ ...base, dayKey: "2026-12-05", scheduled: [] });
    const b = buildRotation({ ...base, dayKey: "2026-12-05", scheduled: [] });
    const c = buildRotation({ ...base, dayKey: "2026-12-06", scheduled: [] });
    expect(a).toEqual(b);
    expect(a).toHaveLength(ROTATION_SLOTS);
    expect(new Set(a.map((o) => o.itemId)).size).toBe(ROTATION_SLOTS);
    expect(a.map((o) => o.itemId)).not.toEqual(c.map((o) => o.itemId));
    expect(a.filter((o) => o.featured)).toHaveLength(1);
    expect(a[0]!.featured).toBe(true);
    expect(a[0]!.discountPct).toBe(FEATURED_DISCOUNT);
    for (const o of a) expect(o.price).toBeLessThan(o.basePrice);
  });

  it("puts live scheduled offers first and ignores ended or unknown ones", () => {
    const scheduled: ShopOfferDef[] = [
      { id: "s1", itemId: "skin_midnight", discountPct: 50, startsAt: "2026-12-05T00:00:00Z", endsAt: "2026-12-08T00:00:00Z", featured: true },
      { id: "old", itemId: "emb_star", discountPct: 50, startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-02T00:00:00Z" },
      { id: "ghost", itemId: "nope", discountPct: 50, startsAt: "2026-12-05T00:00:00Z", endsAt: "2026-12-08T00:00:00Z" },
    ];
    const r = buildRotation({ ...base, dayKey: "2026-12-05", scheduled });
    expect(r[0]).toMatchObject({ offerId: "s1", itemId: "skin_midnight", featured: true, discountPct: 50, currency: "dc" });
    expect(r[0]!.endsAt).toBe("2026-12-08T00:00:00Z");
    expect(r.filter((o) => o.featured)).toHaveLength(1);
    expect(r.map((o) => o.offerId)).not.toContain("old");
    expect(r).toHaveLength(ROTATION_SLOTS);
  });
});

describe("sanitizeShopOffers", () => {
  it("drops unknown items, out-of-range discounts and bad windows", () => {
    const ok = { id: "a", item_id: "emb_star", discount_pct: 30, starts_at: "2026-12-05", ends_at: "2026-12-06", featured: true };
    const { offers, rejected } = sanitizeShopOffers([
      ok,
      { ...ok, id: "b", item_id: "nope" },
      { ...ok, id: "c", discount_pct: 95 },
      { ...ok, id: "d", ends_at: "2026-12-04" },
    ]);
    expect(offers.map((o) => o.id)).toEqual(["a"]);
    expect(offers[0]!.featured).toBe(true);
    expect(rejected).toEqual(["shop_offer:b", "shop_offer:c", "shop_offer:d"]);
  });
});

describe("purchaseRotationOffer", () => {
  it("charges the showcase price once and marks the item as owned", () => {
    const { eco, playerId } = setup();
    const offer = eco.listShopRotation(playerId).offers[0]!;
    eco.store.appendTx(playerId, 0, "test", "seed", 5_000);
    const before = eco.store.getWallet(playerId)!;
    const credits = before.credits;
    const dc = before.dashiCoins;
    const res = eco.purchaseRotationOffer(playerId, offer.offerId);
    expect(res.price).toBe(offer.price);
    // Loja só em Dashi Coin: o saldo de créditos não muda.
    expect(res.wallet.dashiCoins).toBe(dc - offer.price);
    expect(res.wallet.credits).toBe(credits);
    expect(res.offers.find((o) => o.offerId === offer.offerId)!.owned).toBe(true);
    expect(eco.store.inventory.get(playerId)!.some((i) => i.itemId === offer.itemId)).toBe(true);
    expect(() => eco.purchaseRotationOffer(playerId, offer.offerId)).toThrow("already_owned");
    expect(() => eco.purchaseItem(playerId, offer.itemId)).toThrow();
  });

  it("charges Dashi Coins for premium offers and refuses without balance", () => {
    const scheduled: ShopOfferDef[] = [
      { id: "s1", itemId: "skin_midnight", discountPct: 50, startsAt: "2026-12-05T00:00:00Z", endsAt: "2026-12-08T00:00:00Z" },
    ];
    const { eco, playerId } = setup("2026-12-05T12:00:00Z", scheduled);
    expect(() => eco.purchaseRotationOffer(playerId, "s1")).toThrow("insufficient_dc");
    eco.store.appendTx(playerId, 0, "test", "seed_dc", 500);
    const res = eco.purchaseRotationOffer(playerId, "s1");
    expect(res.currency).toBe("dc");
    expect(res.wallet.dashiCoins).toBe(500 - res.price);
  });

  it("never sells in credits: every showcase offer is in Dashi Coins", () => {
    const { eco, playerId, advance } = setup();
    for (let d = 0; d < 14; d++) {
      expect(eco.listShopRotation(playerId).offers.every((o) => o.currency === "dc")).toBe(true);
      advance(DAY);
    }
  });

  it("refuses an offer that is no longer in the showcase", () => {
    const { eco, playerId, advance } = setup();
    const offer = eco.listShopRotation(playerId).offers.find((o) => o.offerId.startsWith("rot_"))!;
    advance(DAY);
    expect(() => eco.purchaseRotationOffer(playerId, offer.offerId)).toThrow("offer_expired");
    expect(() => eco.purchaseRotationOffer(playerId, "nope")).toThrow("offer_expired");
  });
});
