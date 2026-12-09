import { installMoneyShop } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

/** Unit tests always run in-memory (no live Supabase). */
function testApp() {
  const created = createApiApp(undefined, { persist: null, checkout: { apiKey: "" } });
  installMoneyShop(created.eco);
  return created;
}

describe("API routes", () => {
  it("guest auth → grant → idempotent retry", async () => {
    const { app } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "API-1" }),
    });
    expect(auth.status).toBe(200);
    const g = (await auth.json()) as { token: string; wallet: { credits: number } };
    const headers = {
      authorization: `Bearer ${g.token}`,
      "content-type": "application/json",
    };

    const grant1 = await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({
        matchId: "match-api-1",
        mode: "checkpoint",
        won: true,
        timeLeftSec: 12,
      }),
    });
    expect(grant1.status).toBe(200);
    const r1 = (await grant1.json()) as { credited: number; xp: number; idempotent: boolean };

    const grant2 = await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({
        matchId: "match-api-1",
        mode: "checkpoint",
        won: true,
      }),
    });
    const r2 = (await grant2.json()) as { credited: number; idempotent: boolean };
    expect(r2.idempotent).toBe(true);
    // Economia ideal: a partida paga XP, não crédito.
    expect(r1).toMatchObject({ credited: 0, xp: 100 });

    const me = await app.request("/me", { headers });
    expect(me.status).toBe(200);
  });

  it("saves settings in the profile and returns them in /me", async () => {
    const { app } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "CFG-1" }),
    });
    const { token } = (await auth.json()) as { token: string };
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

    const fresh = (await (await app.request("/me", { headers })).json()) as {
      settings: Record<string, unknown>;
    };
    expect(fresh.settings).toEqual({});

    const settings = { masterVolume: 0.4, invertY: true, language: "en", hudOpacity: 70 };
    const put = await app.request("/settings", {
      method: "PUT",
      headers,
      body: JSON.stringify({ settings }),
    });
    expect(put.status).toBe(200);

    const me = (await (await app.request("/me", { headers })).json()) as {
      settings: Record<string, unknown>;
    };
    expect(me.settings).toEqual(settings);

    for (const bad of [null, [], { nested: { a: 1 } }, { "bad key": 1 }, { s: "x".repeat(33) }]) {
      const res = await app.request("/settings", {
        method: "PUT",
        headers,
        body: JSON.stringify({ settings: bad }),
      });
      expect(res.status).toBe(400);
    }
    const noAuth = await app.request("/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ settings }),
    });
    expect(noAuth.status).toBe(401);
  });

  it("names guests P-000001 and leaves them off the ranking", async () => {
    const { app } = testApp();
    const postGuest = (body: unknown) =>
      app.request("/auth/guest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const first = (await (await postGuest({})).json()) as { callsign: string; token: string };
    const legacy = (await (await postGuest({ callsign: "Dashi-1" })).json()) as { callsign: string };
    const named = (await (await postGuest({ callsign: "VIPER" })).json()) as { callsign: string };
    expect(first.callsign).toBe("P-000001");
    expect(legacy.callsign).toBe("P-000002");
    expect(named.callsign).toBe("VIPER");

    const grant = await app.request("/rewards/grant", {
      method: "POST",
      headers: { authorization: `Bearer ${first.token}`, "content-type": "application/json" },
      body: JSON.stringify({ matchId: "guest-rank", mode: "checkpoint", level: 1, won: true, timeLeftSec: 20 }),
    });
    expect(grant.status).toBe(200);
    expect(((await grant.json()) as { ranked: boolean }).ranked).toBe(false);
    const lb = (await (await app.request("/leaderboard?mode=checkpoint&course=lv1")).json()) as { total: number };
    expect(lb.total).toBe(0);
  });

  it("changes the callsign from the profile, also on the leaderboard", async () => {
    const { app, eco } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "OLD-1" }),
    });
    const { token, playerId } = (await auth.json()) as { token: string; playerId: string };
    eco.store.setCredentials(playerId, "old@ranked.test", "hash");
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({ matchId: "cs-match-1", mode: "checkpoint", level: 1, won: true, timeLeftSec: 30 }),
    });

    const put = await app.request("/me/callsign", {
      method: "PUT",
      headers,
      body: JSON.stringify({ callsign: "  Viper_2  " }),
    });
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ callsign: "Viper_2" });

    const me = (await (await app.request("/me", { headers })).json()) as { callsign: string };
    expect(me.callsign).toBe("Viper_2");
    const lb = (await (await app.request("/leaderboard?mode=checkpoint")).json()) as unknown;
    expect(JSON.stringify(lb)).toContain("Viper_2");
    expect(JSON.stringify(lb)).not.toContain("OLD-1");

    for (const bad of ["ab", "x".repeat(17), "com espaço", "a!b", 123, null]) {
      const res = await app.request("/me/callsign", {
        method: "PUT",
        headers,
        body: JSON.stringify({ callsign: bad }),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("invalid_callsign");
    }
    const noAuth = await app.request("/me/callsign", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "Viper_3" }),
    });
    expect(noAuth.status).toBe(401);
  });

  it("saves the pilot avatar on the account and returns it in /me", async () => {
    const { app } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "AVA-1" }),
    });
    const { token } = (await auth.json()) as { token: string };
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const me0 = (await (await app.request("/me", { headers })).json()) as { avatarId: number };
    expect(me0.avatarId).toBe(0);

    const put = await app.request("/me/avatar", {
      method: "PUT",
      headers,
      body: JSON.stringify({ avatarId: 3 }),
    });
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ avatarId: 3 });
    const me = (await (await app.request("/me", { headers })).json()) as { avatarId: number };
    expect(me.avatarId).toBe(3);

    for (const bad of [-1, 6, 2.5, "2", null]) {
      const res = await app.request("/me/avatar", {
        method: "PUT",
        headers,
        body: JSON.stringify({ avatarId: bad }),
      });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("invalid_avatar");
    }
    const noAuth = await app.request("/me/avatar", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ avatarId: 1 }),
    });
    expect(noAuth.status).toBe(401);
  });

  it("shop catalog has 10–15 credit items", async () => {
    const { app } = testApp();
    const res = await app.request("/shop/catalog");
    const body = (await res.json()) as { items: unknown[] };
    expect(body.items.length).toBeGreaterThanOrEqual(10);
    expect(body.items.length).toBeLessThanOrEqual(15);
  });

  it("premium stub + season + lobby", async () => {
    const { app } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "M8" }),
    });
    const g = (await auth.json()) as { token: string };
    const headers = {
      authorization: `Bearer ${g.token}`,
      "content-type": "application/json",
    };

    const prem = await app.request("/shop/premium", { headers });
    expect(prem.status).toBe(200);
    const checkout = await app.request("/payments/stub/checkout", {
      method: "POST",
      headers,
      body: JSON.stringify({ packId: "dc_100" }),
    });
    expect(checkout.status).toBe(200);
    const season = await app.request("/season", { headers });
    expect(season.status).toBe(200);
    const pass = await app.request("/payments/stub/pass", {
      method: "POST",
      headers,
      body: JSON.stringify({ offerId: "premium_pass" }),
    });
    expect(pass.status).toBe(200);
    const lobby = await app.request("/lobby/create", {
      method: "POST",
      headers,
    });
    expect(lobby.status).toBe(200);
  });

  it("operations mastery medals leaderboard", async () => {
    const { app, eco } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "M6" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string };
    eco.store.setCredentials(g.playerId, "m6@ranked.test", "hash");
    // O servidor só ranqueia níveis que viu liberados.
    eco.store.cpUnlocked.set(g.playerId, 3);
    const headers = {
      authorization: `Bearer ${g.token}`,
      "content-type": "application/json",
    };

    await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({
        matchId: "m6-1",
        mode: "checkpoint",
        won: true,
        level: 3,
        aircraftId: "f22",
        timeLeftSec: 12,
        // Ignored: the server computes the ranking score.
        score: 999_999,
      }),
    });

    const ops = await app.request("/operations", { headers });
    expect(ops.status).toBe(200);
    const mastery = await app.request("/mastery", { headers });
    expect(mastery.status).toBe(200);
    const mBody = (await mastery.json()) as { combatBuff: boolean };
    expect(mBody.combatBuff).toBe(false);
    const medals = await app.request("/medals", { headers });
    expect(medals.status).toBe(200);
    const lb = await app.request("/leaderboard?mode=checkpoint&course=lv3");
    expect(lb.status).toBe(200);
    const board = (await lb.json()) as { board: string; entries: { score: number }[] };
    expect(board.board).toBe("checkpoint:lv3");
    expect(board.entries[0]?.score).toBe(1120);
    const other = await app.request("/leaderboard?mode=checkpoint&course=metropolitan");
    expect(((await other.json()) as { entries: unknown[] }).entries).toHaveLength(0);
    const bad = await app.request("/leaderboard?mode=checkpoint&course=lv99");
    expect(bad.status).toBe(400);
  });
});

describe("TvT rewards", () => {
  const SECRET = "test-secret-0123456789";
  const guest = async (app: ReturnType<typeof createApiApp>["app"], callsign: string) => {
    const res = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign }),
    });
    return (await res.json()) as { token: string; playerId: string; wallet: { credits: number } };
  };
  const report = (a: string, b: string, over: Record<string, unknown> = {}) => ({
    matchId: "0f8c2d4e-1111-4a2b-9c3d-123456789abc",
    winner: 0,
    reason: "kills",
    durationSec: 240,
    players: [
      { playerId: a, team: 0, kills: 2, deaths: 0, abandoned: false, aircraftId: "f22" },
      { playerId: b, team: 1, kills: 0, deaths: 2, abandoned: false },
    ],
    ...over,
  });
  const post = (app: ReturnType<typeof createApiApp>["app"], body: unknown, secret = SECRET) =>
    app.request("/server/match-result", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("a client can no longer grant itself a TvT reward", async () => {
    const { app } = createApiApp(undefined, { persist: null, gameServerSecret: SECRET });
    const g = await guest(app, "CHEAT");
    const res = await app.request("/rewards/grant", {
      method: "POST",
      headers: { authorization: `Bearer ${g.token}`, "content-type": "application/json" },
      body: JSON.stringify({ matchId: "fake", mode: "tvt", won: true, kills: 99 }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "tvt_server_only" });
  });

  it("refuses the report without the right secret, or when no secret is set", async () => {
    const { app } = createApiApp(undefined, { persist: null, gameServerSecret: SECRET });
    const a = await guest(app, "A");
    const b = await guest(app, "B");
    expect((await post(app, report(a.playerId, b.playerId), "wrong-secret-0123456789")).status).toBe(401);
    // A player's own token is not the server secret.
    expect((await post(app, report(a.playerId, b.playerId), a.token)).status).toBe(401);
    const off = createApiApp(undefined, { persist: null, gameServerSecret: "" });
    expect((await post(off.app, report(a.playerId, b.playerId))).status).toBe(503);
  });

  it("rejects a malformed report", async () => {
    const { app } = createApiApp(undefined, { persist: null, gameServerSecret: SECRET });
    const a = await guest(app, "A");
    const b = await guest(app, "B");
    for (const bad of [
      report(a.playerId, b.playerId, { matchId: "x" }),
      report(a.playerId, b.playerId, { winner: 2 }),
      report(a.playerId, b.playerId, { players: [] }),
      report(a.playerId, b.playerId, {
        players: [
          { playerId: a.playerId, team: 0, kills: 1, deaths: 0 },
          { playerId: a.playerId, team: 1, kills: 1, deaths: 0 },
        ],
      }),
      report(a.playerId, b.playerId, {
        players: [{ playerId: a.playerId, team: 0, kills: -1, deaths: 0 }],
      }),
      // More bot kills than kills, a negative bot count, or more than 8 pilots in all.
      report(a.playerId, b.playerId, {
        players: [{ playerId: a.playerId, team: 0, kills: 1, deaths: 0, botKills: 2 }],
      }),
      report(a.playerId, b.playerId, { bots: -1 }),
      report(a.playerId, b.playerId, { bots: 7 }),
    ]) {
      expect((await post(app, bad)).status).toBe(400);
    }
  });

  it("pays a match against bots less than the same match against a person", async () => {
    const { app } = createApiApp(undefined, { persist: null, gameServerSecret: SECRET });
    const a = await guest(app, "A");
    const b = await guest(app, "B");
    const c = await guest(app, "C");
    type Body = { players: { playerId: string; status: string; credited: number; xp: number }[] };
    const people = (await (await post(app, report(a.playerId, b.playerId))).json()) as Body;
    const vsBot = (await (
      await post(app, {
        ...report(c.playerId, b.playerId),
        matchId: "0f8c2d4e-2222-4a2b-9c3d-123456789abc",
        bots: 1,
        players: [{ playerId: c.playerId, team: 0, kills: 2, deaths: 0, abandoned: false, botKills: 2 }],
      })
    ).json()) as Body;
    const pa = people.players.find((p) => p.playerId === a.playerId)!;
    const pc = vsBot.players.find((p) => p.playerId === c.playerId)!;
    expect(pc.status).toBe("paid");
    expect(pc.xp).toBeGreaterThan(0);
    expect(pc.xp).toBeLessThan(pa.xp / 2);
  });

  it("pays both players once; a resent report pays nobody again", async () => {
    const { app } = createApiApp(undefined, { persist: null, gameServerSecret: SECRET });
    const a = await guest(app, "A");
    const b = await guest(app, "B");
    const startA = a.wallet.credits;
    const res = await post(app, report(a.playerId, b.playerId));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      players: { playerId: string; status: string; won: boolean; credited: number; balance: number }[];
    };
    const pa = body.players.find((p) => p.playerId === a.playerId)!;
    const pb = body.players.find((p) => p.playerId === b.playerId)!;
    expect(pa).toMatchObject({ status: "paid", won: true });
    expect(pb).toMatchObject({ status: "paid", won: false });
    expect(pa.balance).toBe(startA + pa.credited);
    const again = (await (await post(app, report(a.playerId, b.playerId))).json()) as typeof body;
    expect(again.players.every((p) => p.status === "repeat" && p.credited === 0)).toBe(true);
    const wallet = await app.request("/wallet", { headers: { authorization: `Bearer ${a.token}` } });
    expect(((await wallet.json()) as { credits: number }).credits).toBe(pa.balance);
  });

  it("ranks TvT by period, with the asking player's own row and patente", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null, gameServerSecret: SECRET });
    const a = await guest(app, "ACE");
    const b = await guest(app, "BOB");
    eco.store.setCredentials(a.playerId, "ace@ranked.test", "hash");
    eco.store.setCredentials(b.playerId, "bob@ranked.test", "hash");
    expect((await post(app, report(a.playerId, b.playerId))).status).toBe(200);
    type View = {
      mode: string;
      period: string;
      total: number;
      entries: { rank: number; callsign: string; rankName: string; avatarId: number; stats: { kills: number } }[];
      me: { rank: number; callsign: string } | null;
    };
    for (const period of ["week", "season", "all"]) {
      const res = await app.request(`/leaderboard?mode=tvt&period=${period}`, {
        headers: { authorization: `Bearer ${b.token}` },
      });
      expect(res.status).toBe(200);
      const v = (await res.json()) as View;
      expect(v).toMatchObject({ mode: "tvt", period, total: 2, me: { rank: 2, callsign: "BOB" } });
      expect(v.entries[0]).toMatchObject({ rank: 1, callsign: "ACE", stats: { kills: 2 } });
      expect(typeof v.entries[0]!.rankName).toBe("string");
    }
    // Public without a token; a bad token only leaves "me" out.
    const anon = (await (await app.request("/leaderboard?mode=tvt")).json()) as View;
    expect(anon.me).toBeNull();
    const bad = await app.request("/leaderboard?mode=tvt", { headers: { authorization: "Bearer nope" } });
    expect(bad.status).toBe(200);
    expect(((await bad.json()) as View).me).toBeNull();
    expect((await app.request("/leaderboard?mode=tvt&period=month")).status).toBe(400);
  });

  it("records combat stats and match history on the profile", async () => {
    const { app } = testApp();
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "LOG-1" }),
    });
    const { token } = (await auth.json()) as { token: string };
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const grant = await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({
        matchId: "profile-match-1",
        mode: "attack",
        won: true,
        level: 2,
        kills: 6,
        missiles: 4,
        durationSec: 95,
        worldId: "sao-paulo",
      }),
    });
    expect(grant.status).toBe(200);

    const record = (await (await app.request("/me/record", { headers })).json()) as {
      career: { kills: number; missiles: number; flightSec: number; matches: number; wins: number };
      history: { result: string; mapId: string; level: number; kills: number }[];
    };
    expect(record.career).toMatchObject({ kills: 6, missiles: 4, flightSec: 95, matches: 1, wins: 1 });
    expect(record.history[0]).toMatchObject({ result: "clear", mapId: "sao-paulo", level: 2, kills: 6 });

    const again = await app.request("/rewards/grant", {
      method: "POST",
      headers,
      body: JSON.stringify({ matchId: "profile-match-1", mode: "attack", won: true, kills: 99 }),
    });
    expect(((await again.json()) as { idempotent: boolean }).idempotent).toBe(true);
    const still = (await (await app.request("/me/record", { headers })).json()) as { career: { matches: number } };
    expect(still.career.matches).toBe(1);

    const bad = await app.request("/me/sortie", {
      method: "POST",
      headers,
      body: JSON.stringify({ matchId: "short", durationSec: 30 }),
    });
    expect(bad.status).toBe(400);
    const anon = await app.request("/me/record");
    expect(anon.status).toBe(401);
  });
});

