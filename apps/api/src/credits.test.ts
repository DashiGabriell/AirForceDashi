import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

describe("fim dos créditos (Fase 5)", () => {
  it("converts an old balance into career XP on the pilot's next request", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "VET-API" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string; wallet: { credits: number } };
    expect(g.wallet.credits).toBe(0);
    // Saldo de antes da economia nova, como viria do banco.
    eco.store.wallets.get(g.playerId)!.credits = 500;

    const headers = { authorization: `Bearer ${g.token}` };
    const me = (await (await app.request("/me", { headers })).json()) as {
      wallet: { credits: number };
      progression: { xp: number };
      medals: { id: string; unlocked: boolean }[];
      mail: { unread: number };
    };
    expect(me.wallet.credits).toBe(0);
    expect(me.progression.xp).toBe(500);
    expect(me.medals.find((m) => m.id === "pioneer")?.unlocked).toBe(true);
    expect(me.mail.unread).toBeGreaterThanOrEqual(1);

    // Segunda chamada: nada muda.
    const again = (await (await app.request("/me", { headers })).json()) as { progression: { xp: number } };
    expect(again.progression.xp).toBe(500);
  });

  it("marks owned cosmetics in the catalog only for the pilot who bought them", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "OWN-1" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string };
    const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };
    eco.store.appendTx(g.playerId, 0, "fund", "fund_dc", 100);
    const buy = await app.request("/shop/purchase", { method: "POST", headers, body: JSON.stringify({ itemId: "emb_star" }) });
    expect(buy.status).toBe(200);

    type Cat = { items: { id: string; owned: boolean }[] };
    const mine = (await (await app.request("/shop/catalog", { headers })).json()) as Cat;
    expect(mine.items.find((i) => i.id === "emb_star")?.owned).toBe(true);
    expect(mine.items.find((i) => i.id === "emb_lake")?.owned).toBe(false);
    const anon = (await (await app.request("/shop/catalog")).json()) as Cat;
    expect(anon.items.every((i) => !i.owned)).toBe(true);
  });
});
