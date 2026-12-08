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

/** WebP mínimo (cabeçalho RIFF....WEBP) em base64. */
function webpB64(): string {
  const b = Buffer.alloc(48);
  b.write("RIFF", 0, "latin1");
  b.write("WEBP", 8, "latin1");
  return `data:image/webp;base64,${b.toString("base64")}`;
}

const ROW = { id: "skin_f22_selva", aircraft: 0, name: "Selva", rarity: "epic", cost_dc: 450, active: true };

describe("skins routes", () => {
  it("only an admin publishes; the game lists, serves and sells it", async () => {
    const eco = new EconomyService();
    const mem = new MemoryAdminStore(eco.store);
    const { app } = createApiApp(eco, { persist: null, admin: mem });
    const p = await guest(app, "PILOT");
    const body = JSON.stringify({ row: ROW, texture: webpB64(), thumb: webpB64() });

    expect((await app.request("/admin/skins", { method: "POST", headers: p.headers, body })).status).toBe(403);

    const a = await guest(app, "OPS");
    mem.admins.add(a.playerId);
    const res = await app.request("/admin/skins", { method: "POST", headers: a.headers, body });
    expect(res.status).toBe(200);

    const { skins } = (await (await app.request("/skins")).json()) as {
      skins: { id: string; texture: string; thumb: string }[];
    };
    expect(skins.map((s) => s.id)).toEqual([ROW.id]);
    const file = await app.request(skins[0]!.texture);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/webp");
    expect((await app.request("/skin-files/nope.webp")).status).toBe(404);

    const shop = (await (await app.request("/shop/catalog", { headers: p.headers })).json()) as {
      items: { id: string; thumb?: string }[];
    };
    expect(shop.items.find((i) => i.id === ROW.id)?.thumb).toBe(skins[0]!.thumb);

    const bad = JSON.stringify({ row: ROW, texture: "data:image/webp;base64,AAAA" });
    expect((await app.request("/admin/skins", { method: "POST", headers: a.headers, body: bad })).status).toBe(400);
  });
});
