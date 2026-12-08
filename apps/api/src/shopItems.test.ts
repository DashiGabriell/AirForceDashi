import { EconomyService, MemoryAdminStore } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

async function guest(app: ReturnType<typeof createApiApp>["app"], callsign: string) {
  const res = await app.request("/auth/guest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ callsign }),
  });
  const g = (await res.json()) as { token: string; playerId: string };
  return { ...g, headers: { authorization: `Bearer ${g.token}`, "content-type": "application/json" } };
}

type Item = { id: string; name: string; costDashiCoins: number };

describe("shop items routes", () => {
  it("admin edits, hides and restores a shop item; the shop follows", async () => {
    const eco = new EconomyService();
    const mem = new MemoryAdminStore(eco.store);
    const { app } = createApiApp(eco, { persist: null, admin: mem });
    const p = await guest(app, "PILOT");
    const edit = JSON.stringify({ id: "emb_star", name: "Estrela Real", cost_dc: 75, rarity: "rare", active: true });

    expect((await app.request("/admin/shop-items", { method: "PUT", headers: p.headers, body: edit })).status).toBe(403);

    const a = await guest(app, "OPS");
    mem.admins.add(a.playerId);
    const res = await app.request("/admin/shop-items", { method: "PUT", headers: a.headers, body: edit });
    expect(res.status).toBe(200);
    const saved = (await res.json()) as { state: { shopItems: { id: string; effective: { name: string } }[] } };
    expect(saved.state.shopItems.find((i) => i.id === "emb_star")?.effective.name).toBe("Estrela Real");

    const shop = async () =>
      ((await (await app.request("/shop/catalog", { headers: p.headers })).json()) as { items: Item[] }).items;
    expect((await shop()).find((i) => i.id === "emb_star")).toMatchObject({ name: "Estrela Real", costDashiCoins: 75 });

    const off = await app.request("/admin/toggle", {
      method: "POST",
      headers: a.headers,
      body: JSON.stringify({ entity: "shop_items", id: "emb_star", active: false }),
    });
    expect(off.status).toBe(200);
    expect((await shop()).some((i) => i.id === "emb_star")).toBe(false);

    const bad = JSON.stringify({ id: "emb_star", cost_dc: -5 });
    const badRes = await app.request("/admin/shop-items", { method: "PUT", headers: a.headers, body: bad });
    expect(badRes.status).toBe(400);
    expect(((await badRes.json()) as { error: string }).error).toBe("invalid:cost_dc");

    const reset = await app.request("/admin/shop-items/emb_star", { method: "DELETE", headers: a.headers });
    expect(reset.status).toBe(200);
    expect((await shop()).find((i) => i.id === "emb_star")).toMatchObject({ name: "Emblema Estrela", costDashiCoins: 50 });
    expect((await app.request("/admin/shop-items/emb_star", { method: "DELETE", headers: a.headers })).status).toBe(404);
  });
});
