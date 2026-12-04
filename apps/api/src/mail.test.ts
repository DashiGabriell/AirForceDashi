import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

describe("mail routes", () => {
  it("lists, claims once and claim-all", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "MAIL-1" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string };
    const headers = { authorization: `Bearer ${g.token}`, "content-type": "application/json" };

    eco.setMailBroadcasts([
      {
        id: "welcome",
        playerId: null,
        kind: "gift",
        title: "Bem-vindo",
        body: "",
        rewards: [{ kind: "credits", amount: 300 }],
        startsAt: "2026-01-01T00:00:00Z",
        expiresAt: null,
        includeNewPlayers: true,
      },
    ]);
    eco.sendMail(g.playerId, { title: "Pessoal", rewards: [{ kind: "dc", amount: 5 }] });

    const list = (await (await app.request("/mail", { headers })).json()) as {
      unread: number;
      claimable: number;
    };
    expect(list).toMatchObject({ unread: 2, claimable: 2 });

    const claim = await app.request("/mail/claim", {
      method: "POST",
      headers,
      body: JSON.stringify({ mailId: "welcome" }),
    });
    expect(claim.status).toBe(200);
    const again = await app.request("/mail/claim", {
      method: "POST",
      headers,
      body: JSON.stringify({ mailId: "welcome" }),
    });
    expect(again.status).toBe(409);

    const all = (await (
      await app.request("/mail/claim-all", { method: "POST", headers })
    ).json()) as { claimable: number; wallet: { dashiCoins: number } };
    expect(all.claimable).toBe(0);
    expect(all.wallet.dashiCoins).toBe(5);

    const bad = await app.request("/mail/claim", { method: "POST", headers, body: "{}" });
    expect(bad.status).toBe(400);
    const missing = await app.request("/mail/read", {
      method: "POST",
      headers,
      body: JSON.stringify({ mailId: "nope" }),
    });
    expect(missing.status).toBe(404);
  });
});
