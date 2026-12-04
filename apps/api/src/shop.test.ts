import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

describe("shop rotation routes", () => {
  it("shows the showcase to anyone and sells an offer to a signed-in player", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    const open = (await (await app.request("/shop/rotation")).json()) as {
      offers: { offerId: string; currency: string; price: number; owned: boolean }[];
      refreshesAt: string;
    };
    expect(open.offers.length).toBeGreaterThan(0);
    expect(open.offers.every((o) => !o.owned)).toBe(true);
    expect(Date.parse(open.refreshesAt)).toBeGreaterThan(Date.now());

    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "SHOP-1" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string };
    const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };
    eco.store.appendTx(g.playerId, 100_000, "test", "seed", 1_000);

    const offer = open.offers[0]!;
    const buy = await app.request("/shop/rotation/purchase", {
      method: "POST",
      headers,
      body: JSON.stringify({ offerId: offer.offerId }),
    });
    expect(buy.status).toBe(200);
    const res = (await buy.json()) as { price: number; offers: { offerId: string; owned: boolean }[] };
    expect(res.price).toBe(offer.price);
    expect(res.offers.find((o) => o.offerId === offer.offerId)!.owned).toBe(true);

    const mine = (await (await app.request("/shop/rotation", { headers })).json()) as {
      offers: { offerId: string; owned: boolean }[];
    };
    expect(mine.offers.find((o) => o.offerId === offer.offerId)!.owned).toBe(true);

    const again = await app.request("/shop/rotation/purchase", {
      method: "POST",
      headers,
      body: JSON.stringify({ offerId: offer.offerId }),
    });
    expect(again.status).toBe(409);
    const gone = await app.request("/shop/rotation/purchase", {
      method: "POST",
      headers,
      body: JSON.stringify({ offerId: "rot_2000-01-01_emb_star" }),
    });
    expect(gone.status).toBe(410);
    expect((await app.request("/shop/rotation/purchase", { method: "POST", headers, body: "{}" })).status).toBe(400);
    expect((await app.request("/shop/rotation/purchase", { method: "POST", body: "{}" })).status).toBe(401);
  });
});
