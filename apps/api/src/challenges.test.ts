import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

async function guest() {
  const { app } = createApiApp(undefined, { persist: null });
  const auth = await app.request("/auth/guest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ callsign: "CH-1" }),
  });
  const g = (await auth.json()) as { token: string };
  const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };
  return { app, headers };
}

describe("aircraft challenge routes", () => {
  it("lists challenges, marks one and refuses to sell aircraft", async () => {
    const { app, headers } = await guest();
    const list = await app.request("/hangar/challenges", { headers });
    expect(list.status).toBe(200);
    const body = (await list.json()) as { active: string; starterSwappable: boolean; challenges: unknown[] };
    expect(body.active).toBe("f15");
    expect(body.starterSwappable).toBe(true);
    expect(body.challenges).toHaveLength(21);

    const mark = await app.request("/hangar/challenge", {
      method: "POST",
      headers,
      body: JSON.stringify({ aircraftId: "gripen" }),
    });
    expect(mark.status).toBe(200);
    expect(((await mark.json()) as { active: string }).active).toBe("gripen");

    const bad = await app.request("/hangar/challenge", {
      method: "POST",
      headers,
      body: JSON.stringify({ aircraftId: "nope" }),
    });
    expect(bad.status).toBe(400);

    const buy = await app.request("/hangar/purchase", {
      method: "POST",
      headers,
      body: JSON.stringify({ aircraftId: "f16" }),
    });
    expect(buy.status).toBe(410);
    expect(((await buy.json()) as { error: string }).error).toBe("aircraft_by_challenge");

    const grant = await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({ matchId: "c-1", mode: "antidrone", level: 10, won: true, kills: 7 }),
    });
    const r = (await grant.json()) as { challenge?: { aircraftId: string; after: number } };
    expect(r.challenge).toMatchObject({ aircraftId: "gripen", after: 7 });

    const me = (await (await app.request("/me", { headers })).json()) as {
      challenges: { active: string };
    };
    expect(me.challenges.active).toBe("gripen");
  });

  it("swaps the starter before the first match only", async () => {
    const { app, headers } = await guest();
    const swap = await app.request("/hangar/starter", {
      method: "POST",
      headers,
      body: JSON.stringify({ aircraftId: "f15" }),
    });
    expect(swap.status).toBe(200);
    expect(((await swap.json()) as { removed: string }).removed).toBe("f22");
    await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({ matchId: "c-2", mode: "attack", won: true }),
    });
    const again = await app.request("/hangar/starter", {
      method: "POST",
      headers,
      body: JSON.stringify({ aircraftId: "f22" }),
    });
    expect(again.status).toBe(409);
  });
});
