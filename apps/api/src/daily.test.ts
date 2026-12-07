import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

describe("daily routes", () => {
  it("claims the login prize once, swaps a mission and reports the first win", async () => {
    const { app } = createApiApp(undefined, { persist: null });
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "DAY-1" }),
    });
    const g = (await auth.json()) as { token: string };
    const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };

    const daily = (await (await app.request("/daily", { headers })).json()) as {
      login: { claimable: boolean; calendar: unknown[] };
      swapsLeft: number;
    };
    expect(daily.login.claimable).toBe(true);
    expect(daily.login.calendar).toHaveLength(7);
    expect(daily.swapsLeft).toBe(1);

    const claim = await app.request("/daily/login", { method: "POST", headers });
    expect(claim.status).toBe(200);
    expect(((await claim.json()) as { granted: string[] }).granted.length).toBeGreaterThan(0);
    expect((await app.request("/daily/login", { method: "POST", headers })).status).toBe(409);

    const ops = (await (await app.request("/operations", { headers })).json()) as {
      operations: { id: string; swappable: boolean }[];
    };
    const target = ops.operations.find((o) => o.swappable)!;
    const swap = await app.request("/operations/swap", {
      method: "POST",
      headers,
      body: JSON.stringify({ defId: target.id }),
    });
    expect(swap.status).toBe(200);
    const again = await app.request("/operations/swap", {
      method: "POST",
      headers,
      body: JSON.stringify({ defId: target.id }),
    });
    expect(again.status).toBe(404);
    expect((await app.request("/operations/swap", { method: "POST", headers, body: "{}" })).status).toBe(400);

    const win = (await (
      await app.request("/rewards/grant", {
        method: "POST",
        headers,
        body: JSON.stringify({ matchId: "day-w1", mode: "antidrone", won: true, kills: 1 }),
      })
    ).json()) as { firstWin?: { credits: number; xp: number } };
    expect(win.firstWin).toEqual({ credits: 0, xp: 100 });

    const me = (await (await app.request("/me", { headers })).json()) as {
      daily: { firstWin: { available: boolean }; login: { claimable: boolean } };
    };
    expect(me.daily.firstWin.available).toBe(false);
    expect(me.daily.login.claimable).toBe(false);
  });

  it("needs a session", async () => {
    const { app } = createApiApp(undefined, { persist: null });
    expect((await app.request("/daily")).status).toBe(401);
    expect((await app.request("/daily/login", { method: "POST" })).status).toBe(401);
  });
});
