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

function setup() {
  // Em dev os admins vêm de ADMIN_PLAYER_IDS; aqui o teste escolhe quem é admin.
  const eco = new EconomyService();
  const mem = new MemoryAdminStore(eco.store);
  const { app } = createApiApp(eco, { persist: null, admin: mem });
  return { app, eco, mem };
}

describe("admin routes", () => {
  it("needs a signed-in admin", async () => {
    const { app } = setup();
    expect((await app.request("/admin/me")).status).toBe(401);
    const p = await guest(app, "PILOT");
    expect((await app.request("/admin/me", { headers: p.headers })).status).toBe(403);
    const put = await app.request("/admin/missions", { method: "PUT", headers: p.headers, body: "{}" });
    expect(put.status).toBe(403);
  });

  it("lets an admin edit content, see it live and read the audit log", async () => {
    const { app, eco, mem } = setup();
    const a = await guest(app, "OPS");
    mem.admins.add(a.playerId);

    const me = (await (await app.request("/admin/me", { headers: a.headers })).json()) as { admin: boolean };
    expect(me.admin).toBe(true);

    const state = (await (await app.request("/admin/state", { headers: a.headers })).json()) as {
      rows: { mission_pool: unknown[] };
      items: unknown[];
    };
    expect(state.rows.mission_pool.length).toBeGreaterThan(0);
    // Banco vazio: as ofertas só listam itens que existem nele.
    expect(state.items).toEqual([]);

    const bad = await app.request("/admin/shop-offers", {
      method: "PUT",
      headers: a.headers,
      body: JSON.stringify({ id: "x1", item_id: "skin_midnight", discount_pct: 99, starts_at: "2026-01-01", ends_at: "2030-01-01" }),
    });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid:discount_pct");

    const ok = await app.request("/admin/shop-offers", {
      method: "PUT",
      headers: a.headers,
      body: JSON.stringify({ id: "x1", item_id: "skin_midnight", discount_pct: 40, starts_at: "2026-01-01", ends_at: "2030-01-01", featured: true }),
    });
    expect(ok.status).toBe(200);
    const saved = (await ok.json()) as { ok: boolean; state: { rows: { shop_offers: { id: string }[] } } };
    expect(saved.state.rows.shop_offers.map((o) => o.id)).toContain("x1");
    expect(eco.listShopRotation().offers[0]!.offerId).toBe("x1");

    const toggle = await app.request("/admin/toggle", {
      method: "POST",
      headers: a.headers,
      body: JSON.stringify({ entity: "shop_offers", id: "x1", active: false }),
    });
    expect(toggle.status).toBe(200);
    expect(eco.listShopRotation().offers.some((o) => o.offerId === "x1")).toBe(false);

    const audit = (await (await app.request("/admin/audit", { headers: a.headers })).json()) as {
      entries: { action: string; adminCallsign: string }[];
    };
    expect(audit.entries.map((e) => e.action)).toEqual(["toggle", "create"]);
    expect(audit.entries[0]!.adminCallsign).toBe("OPS");

    const overview = await app.request("/admin/overview?days=7", { headers: a.headers });
    expect(overview.status).toBe(200);
    expect(((await overview.json()) as { series: unknown[] }).series).toHaveLength(7);

    const players = (await (await app.request("/admin/players?q=ops", { headers: a.headers })).json()) as {
      players: { playerId: string }[];
    };
    expect(players.players[0]!.playerId).toBe(a.playerId);
    const listed = (await (await app.request("/admin/players", { headers: a.headers })).json()) as {
      players: { callsign: string }[];
      total: number;
    };
    expect(listed.total).toBeGreaterThan(0);
    expect(listed.players.some((p) => p.callsign === "OPS")).toBe(true);
    const letter = (await (await app.request("/admin/players?q=o&account=guest", { headers: a.headers })).json()) as {
      players: { playerId: string }[];
    };
    expect(letter.players.some((p) => p.playerId === a.playerId)).toBe(true);

    const dossier = (await (
      await app.request(`/admin/players/${encodeURIComponent(a.playerId)}`, { headers: a.headers })
    ).json()) as {
      account: { playerId: string; callsign: string; isAdmin: boolean };
      wallet: { credits: number };
      transactions: unknown[];
    };
    expect(dossier.account.playerId).toBe(a.playerId);
    expect(dossier.account.callsign).toBe("OPS");
    expect(dossier.account.isAdmin).toBe(true);
    expect(dossier.wallet).toBeTruthy();
    expect(Array.isArray(dossier.transactions)).toBe(true);
    expect((await app.request("/admin/players/p_missing", { headers: a.headers })).status).toBe(404);

    const mail = await app.request("/admin/mail", {
      method: "POST",
      headers: a.headers,
      body: JSON.stringify({ kind: "gift", title: "Presente", player_id: a.playerId, rewards: [{ kind: "dc", amount: 10 }] }),
    });
    expect(mail.status).toBe(200);
    const inbox = (await (await app.request("/mail", { headers: a.headers })).json()) as {
      mail: { title: string }[];
    };
    expect(inbox.mail.some((m) => m.title === "Presente")).toBe(true);

    const junk = await app.request("/admin/missions", { method: "PUT", headers: a.headers, body: "not json" });
    expect(junk.status).toBe(400);
  });
});

describe("match recording permission", () => {
  it("only an admin grants it, and the player sees the change", async () => {
    const { app, mem } = setup();
    const a = await guest(app, "OPS");
    const p = await guest(app, "PILOT");
    mem.admins.add(a.playerId);

    const allowed = async () =>
      ((await (await app.request("/me/recorder", { headers: p.headers })).json()) as { allowed: boolean }).allowed;
    const put = (who: typeof a, id: string, body: unknown) =>
      app.request(`/admin/players/${id}/recorder`, { method: "PUT", headers: who.headers, body: JSON.stringify(body) });

    expect((await app.request("/me/recorder")).status).toBe(401);
    expect(await allowed()).toBe(false);
    // O próprio jogador não se libera.
    expect((await put(p, p.playerId, { allowed: true })).status).toBe(403);
    expect((await put(a, "p_missing", { allowed: true })).status).toBe(404);
    expect((await put(a, p.playerId, { allowed: "yes" })).status).toBe(400);
    expect(await allowed()).toBe(false);

    expect((await put(a, p.playerId, { allowed: true })).status).toBe(200);
    expect(await allowed()).toBe(true);
    const list = (await (await app.request("/admin/players", { headers: a.headers })).json()) as {
      players: { playerId: string; canRecord: boolean }[];
    };
    expect(list.players.find((x) => x.playerId === p.playerId)?.canRecord).toBe(true);
    const detail = (await (await app.request(`/admin/players/${p.playerId}`, { headers: a.headers })).json()) as {
      account: { canRecord: boolean };
    };
    expect(detail.account.canRecord).toBe(true);

    expect((await put(a, p.playerId, { allowed: false })).status).toBe(200);
    expect(await allowed()).toBe(false);
  });
});
