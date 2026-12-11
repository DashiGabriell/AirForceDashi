import { EconomyService, MemoryAdminStore } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

type Banner = { enabled: boolean; text: string; buttonUrl: string };

async function setup() {
  const eco = new EconomyService();
  const mem = new MemoryAdminStore(eco.store);
  const { app } = createApiApp(eco, { persist: null, admin: mem });
  const res = await app.request("/auth/guest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ callsign: "OPS" }),
  });
  const g = (await res.json()) as { token: string; playerId: string };
  const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };
  const publicBanner = async () => ((await (await app.request("/banner")).json()) as { banner: Banner }).banner;
  const put = (body: unknown) =>
    app.request("/admin/banner", { method: "PUT", headers, body: JSON.stringify(body) });
  return { app, mem, playerId: g.playerId, publicBanner, put };
}

describe("site banner", () => {
  it("is public and off until an admin turns it on", async () => {
    const { mem, playerId, publicBanner, put } = await setup();
    expect((await publicBanner()).enabled).toBe(false);
    expect((await put({ enabled: true })).status).toBe(403);

    mem.admins.add(playerId);
    const ok = await put({ enabled: true, text: "Beta aberto", buttonEnabled: true, buttonUrl: "https://discord.gg/x" });
    expect(ok.status).toBe(200);
    expect(await publicBanner()).toMatchObject({ enabled: true, text: "Beta aberto", buttonUrl: "https://discord.gg/x" });

    expect((await put({ enabled: false, text: "Beta aberto" })).status).toBe(200);
    expect((await publicBanner()).enabled).toBe(false);
  });

  it("refuses an unsafe link and keeps what was published", async () => {
    const { mem, playerId, publicBanner, put } = await setup();
    mem.admins.add(playerId);
    await put({ enabled: true, text: "Beta" });
    const bad = await put({ enabled: true, text: "Outro", buttonEnabled: true, buttonUrl: "javascript:alert(1)" });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid:buttonUrl");
    expect((await publicBanner()).text).toBe("Beta");
  });
});
