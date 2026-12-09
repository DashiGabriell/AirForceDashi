import { installMoneyShop } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

describe("season pass routes", () => {
  it("shows 40 levels of 700 XP and sells premium for 800 DC, once", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    installMoneyShop(eco);
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "PASS-1" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string };
    const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };

    const season = (await (await app.request("/season", { headers })).json()) as {
      level: number;
      maxLevel: number;
      xpPerLevel: number;
      offers: { id: string; priceBrl: number; priceDc: number }[];
    };
    expect(season).toMatchObject({ level: 0, maxLevel: 40, xpPerLevel: 700 });
    expect(season.offers).toEqual([
      expect.objectContaining({ id: "premium_pass", priceBrl: 24.9, priceDc: 800 }),
    ]);

    const buy = (body: unknown) =>
      app.request("/season/buy-dc", { method: "POST", headers, body: JSON.stringify(body) });
    expect((await buy({})).status).toBe(400);
    expect((await buy({ offerId: "premium_pass" })).status).toBe(402);

    eco.store.appendTx(g.playerId, 0, "fund", "fund_dc", 800);
    const ok = await buy({ offerId: "premium_pass" });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { wallet: { dashiCoins: number }; season: { hasPremium: boolean } };
    expect(body.wallet.dashiCoins).toBe(0);
    expect(body.season.hasPremium).toBe(true);
    expect((await buy({ offerId: "premium_pass" })).status).toBe(409);
  });
});
