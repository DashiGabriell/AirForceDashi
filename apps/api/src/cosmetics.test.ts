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

/** PNG RGBA mínimo (assinatura + IHDR) em base64. */
function pngB64(width: number, height: number, colorType = 6): string {
  const b = Buffer.alloc(33 + 64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b[24] = 8;
  b[25] = colorType;
  return `data:image/png;base64,${b.toString("base64")}`;
}

describe("cosmetics routes", () => {
  it("admin publishes a frame; the game lists it; a pilot buys, equips and removes it", async () => {
    const eco = new EconomyService();
    const mem = new MemoryAdminStore(eco.store);
    const { app } = createApiApp(eco, { persist: null, admin: mem });
    const row = { id: "frm_ouro", kind: "frame", name: "Ouro", rarity: "epic", cost_dc: 40, meta: { opening: 0.7 } };
    const body = JSON.stringify({ row, image: pngB64(1024, 1024), thumb: pngB64(256, 256) });

    const p = await guest(app, "PILOT");
    expect((await app.request("/admin/cosmetics", { method: "POST", headers: p.headers, body })).status).toBe(403);

    const a = await guest(app, "OPS");
    mem.admins.add(a.playerId);
    const noAlpha = JSON.stringify({ row, image: pngB64(1024, 1024, 2), thumb: pngB64(256, 256) });
    const refused = await app.request("/admin/cosmetics", { method: "POST", headers: a.headers, body: noAlpha });
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toBe("invalid:image_no_alpha");

    const res = await app.request("/admin/cosmetics", { method: "POST", headers: a.headers, body });
    expect(res.status).toBe(200);
    const saved = (await res.json()) as { row: { image_url: string; version: number } };
    expect(saved.row.version).toBe(1);
    expect((await app.request(saved.row.image_url)).status).toBe(200);

    const list = (await (await app.request("/cosmetics")).json()) as { cosmetics: { id: string; opening: number }[] };
    expect(list.cosmetics).toEqual([expect.objectContaining({ id: "frm_ouro", opening: 0.7 })]);

    eco.store.appendTx(p.playerId, 0, "test_fund", "f", 100);
    expect((await app.request("/shop/purchase", { method: "POST", headers: p.headers, body: JSON.stringify({ itemId: "frm_ouro" }) })).status).toBe(200);
    const eq = await app.request("/inventory/equip", { method: "POST", headers: p.headers, body: JSON.stringify({ itemId: "frm_ouro" }) });
    expect(((await eq.json()) as { inventory: { itemId: string; equipped: boolean }[] }).inventory).toContainEqual(
      expect.objectContaining({ itemId: "frm_ouro", equipped: true }),
    );
    const un = await app.request("/inventory/unequip", { method: "POST", headers: p.headers, body: JSON.stringify({ kind: "frame" }) });
    expect(((await un.json()) as { inventory: { itemId: string; equipped: boolean }[] }).inventory).toContainEqual(
      expect.objectContaining({ itemId: "frm_ouro", equipped: false }),
    );
    expect((await app.request("/inventory/unequip", { method: "POST", headers: p.headers, body: JSON.stringify({ kind: "x" }) })).status).toBe(400);
  });

  it("admin publishes a decal; pilot buys, equips per aircraft, reads in /me and removes it", async () => {
    const eco = new EconomyService();
    const mem = new MemoryAdminStore(eco.store);
    const { app } = createApiApp(eco, { persist: null, admin: mem });
    const a = await guest(app, "OPS");
    mem.admins.add(a.playerId);
    const p = await guest(app, "PILOT");

    const decalRow = {
      id: "dcl_raio",
      kind: "decal",
      name: "Raio",
      rarity: "rare",
      cost_dc: 50,
      meta: { slot: "tail" },
    };
    const pub = await app.request("/admin/cosmetics", {
      method: "POST",
      headers: a.headers,
      body: JSON.stringify({ row: decalRow, image: pngB64(1024, 1024), thumb: pngB64(256, 256) }),
    });
    expect(pub.status).toBe(200);

    const list = (await (await app.request("/cosmetics")).json()) as {
      cosmetics: { id: string; kind: string; slot?: string }[];
    };
    expect(list.cosmetics).toContainEqual(
      expect.objectContaining({ id: "dcl_raio", kind: "decal", slot: "tail" }),
    );

    // Sem posse → 404
    const noOwn = await app.request("/inventory/decals", {
      method: "POST",
      headers: p.headers,
      body: JSON.stringify({ aircraftId: "f22", slot: "tail", itemId: "dcl_raio" }),
    });
    expect(noOwn.status).toBe(404);

    eco.store.appendTx(p.playerId, 0, "test_fund", "f", 100);
    expect(
      (
        await app.request("/shop/purchase", {
          method: "POST",
          headers: p.headers,
          body: JSON.stringify({ itemId: "dcl_raio" }),
        })
      ).status,
    ).toBe(200);

    // Ponto errado → 400
    const badSlot = await app.request("/inventory/decals", {
      method: "POST",
      headers: p.headers,
      body: JSON.stringify({ aircraftId: "f22", slot: "nose", itemId: "dcl_raio" }),
    });
    expect(badSlot.status).toBe(400);

    // Equipa no F-22
    const eq = await app.request("/inventory/decals", {
      method: "POST",
      headers: p.headers,
      body: JSON.stringify({ aircraftId: "f22", slot: "tail", itemId: "dcl_raio" }),
    });
    expect(eq.status).toBe(200);
    expect(((await eq.json()) as { decalLoadout: unknown }).decalLoadout).toEqual({
      f22: { tail: "dcl_raio" },
    });

    // Aparece no /me
    const me = (await (await app.request("/me", { headers: p.headers })).json()) as {
      decalLoadout: unknown;
    };
    expect(me.decalLoadout).toEqual({ f22: { tail: "dcl_raio" } });

    // Remove do F-22
    const rm = await app.request("/inventory/decals", {
      method: "POST",
      headers: p.headers,
      body: JSON.stringify({ aircraftId: "f22", slot: "tail", itemId: null }),
    });
    expect(rm.status).toBe(200);
    expect(((await rm.json()) as { decalLoadout: unknown }).decalLoadout).toEqual({});
  });
});
