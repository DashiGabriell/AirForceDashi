import { EconomyService, MemoryAdminStore, normalizeInstagram, type InstagramAdminRow } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

const json = { "content-type": "application/json" };

async function setup() {
  const eco = new EconomyService();
  const mem = new MemoryAdminStore(eco.store);
  const { app } = createApiApp(eco, { persist: null, admin: mem });

  const post = async (path: string, body: unknown) =>
    (await (await app.request(path, { method: "POST", headers: json, body: JSON.stringify(body) })).json()) as {
      token: string;
      playerId: string;
    };
  const auth = (g: { token: string }) => ({ ...json, authorization: `Bearer ${g.token}` });
  const register = (callsign: string) =>
    post("/auth/register", { email: `${callsign.toLowerCase()}@exemplo.com`, password: "senha-forte-123", callsign });

  const ace = await register("ACE");
  const viper = await register("VIPER");
  const ops = await post("/auth/guest", { callsign: "OPS" });
  mem.admins.add(ops.playerId);

  // Um resultado no ranking para o @ ter onde aparecer.
  eco.store.leaderboards.set("antidrone", [
    {
      playerId: ace.playerId,
      callsign: "ACE",
      mode: "antidrone",
      board: "antidrone",
      score: 100,
      matchId: "m1",
      updatedAt: new Date().toISOString(),
    },
  ]);

  const save = (g: { token: string }, body: unknown) =>
    app.request("/me/instagram", { method: "PUT", headers: auth(g), body: JSON.stringify(body) });
  const shown = async () =>
    ((await (await app.request("/leaderboard?mode=antidrone")).json()) as { entries: { instagram?: string }[] }).entries[0]?.instagram;
  const report = (g: { token: string }, playerId: string) =>
    app.request("/leaderboard/report-instagram", { method: "POST", headers: auth(g), body: JSON.stringify({ playerId }) });
  const list = async () =>
    ((await (await app.request("/admin/instagram", { headers: auth(ops) })).json()) as { rows: InstagramAdminRow[] }).rows;
  const moderate = (playerId: string, action: string, g = ops) =>
    app.request(`/admin/instagram/${playerId}`, { method: "PUT", headers: auth(g), body: JSON.stringify({ action }) });

  return { ace, viper, ops, save, shown, report, list, moderate };
}

describe("instagram handle", () => {
  it("accepts a handle, @handle or profile link and rejects the rest", () => {
    expect(normalizeInstagram(" @Ace.Pilot_1 ")).toBe("ace.pilot_1");
    expect(normalizeInstagram("https://www.instagram.com/ace/?hl=pt")).toBe("ace");
    for (const bad of ["", "a b", ".ace", "ace.", "a..b", "x".repeat(31), "ace<script>", null]) {
      expect(normalizeInstagram(bad)).toBeNull();
    }
  });

  it("stays hidden until the pilot chooses to show it", async () => {
    const { ace, save, shown } = await setup();
    expect((await save(ace, { handle: "@ace" })).status).toBe(200);
    expect(await shown()).toBeUndefined();
    await save(ace, { handle: "@ace", public: true });
    expect(await shown()).toBe("ace");
    await save(ace, { handle: null });
    expect(await shown()).toBeUndefined();
  });

  it("needs a registered account and a valid handle", async () => {
    const { ace, ops, save } = await setup();
    expect((await save(ops, { handle: "ops" })).status).toBe(403);
    expect((await save(ace, { handle: "a b" })).status).toBe(400);
  });

  it("lets pilots report and the panel remove, and the pilot cannot undo it", async () => {
    const { ace, viper, save, shown, report, list, moderate } = await setup();
    await save(ace, { handle: "famoso", public: true });
    expect((await report(ace, ace.playerId)).status).toBe(400);
    await report(viper, ace.playerId);
    await report(viper, ace.playerId);
    expect(await list()).toMatchObject([{ handle: "famoso", callsign: "ACE", reports: 1 }]);

    expect((await moderate(ace.playerId, "block", viper)).status).toBe(403);
    expect((await moderate(ace.playerId, "block")).status).toBe(200);
    expect(await shown()).toBeUndefined();
    expect((await save(ace, { handle: "famoso", public: true })).status).toBe(403);
    expect((await save(ace, { handle: null })).status).toBe(403);
    expect(await list()).toMatchObject([{ blocked: true, reports: 0 }]);

    await moderate(ace.playerId, "unblock");
    expect(await shown()).toBeUndefined();
    expect((await save(ace, { handle: "ace", public: true })).status).toBe(200);
    expect(await shown()).toBe("ace");
  });
});
