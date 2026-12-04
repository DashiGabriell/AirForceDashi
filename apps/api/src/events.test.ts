import { describe, expect, it } from "vitest";
import { DEFAULT_LIVEOPS_CATALOG } from "@afd/economy";
import { createApiApp } from "./app";

describe("event routes", () => {
  it("lists live events, boosts a match and claims a mission", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    const start = new Date(Date.now() - 3600_000).toISOString();
    const end = new Date(Date.now() + 86_400_000).toISOString();
    eco.setLiveOpsCatalog({
      ...DEFAULT_LIVEOPS_CATALOG,
      events: [
        {
          id: "e1",
          name: "Dobro",
          description: "",
          startsAt: start,
          endsAt: end,
          multipliers: { credits: 2, xp: 2, seasonXp: 1 },
          missions: [
            { id: "e1_m", title: "1 partida", metric: "matches", target: 1, rewardCredits: 50, rewardXp: 10 },
          ],
          finalRewards: [{ kind: "dc", amount: 10 }],
        },
      ],
    });
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "EVT-1" }),
    });
    const g = (await auth.json()) as { token: string };
    const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };

    const grant = (await (
      await app.request("/rewards/grant", {
        method: "POST",
        headers,
        body: JSON.stringify({ matchId: "evt-m1", mode: "antidrone", won: true, kills: 2 }),
      })
    ).json()) as { eventBoost?: { eventIds: string[] } };
    expect(grant.eventBoost?.eventIds).toEqual(["e1"]);

    const list = (await (await app.request("/events", { headers })).json()) as {
      live: { missions: { claimable: boolean }[] }[];
    };
    expect(list.live[0]!.missions[0]!.claimable).toBe(true);

    const claim = await app.request("/events/claim", {
      method: "POST",
      headers,
      body: JSON.stringify({ eventId: "e1", missionId: "e1_m" }),
    });
    expect(claim.status).toBe(200);
    expect(((await claim.json()) as { finalMail: string | null }).finalMail).toMatch(/^evt_e1_final_/);

    const mail = (await (await app.request("/mail", { headers })).json()) as { claimable: number };
    expect(mail.claimable).toBe(1);

    const bad = await app.request("/events/claim", { method: "POST", headers, body: "{}" });
    expect(bad.status).toBe(400);
  });
});
