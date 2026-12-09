import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";
import { FailureLimiter } from "./auth/rateLimit";
import { hashPassword, verifyPassword } from "./auth/password";

const JSON_HEADERS = { "content-type": "application/json" };

function testApp() {
  return createApiApp(undefined, { persist: null });
}

type App = ReturnType<typeof testApp>["app"];

function post(app: App, path: string, body: unknown, token?: string) {
  return app.request(path, {
    method: "POST",
    headers: token
      ? { ...JSON_HEADERS, authorization: `Bearer ${token}` }
      : JSON_HEADERS,
    body: JSON.stringify(body),
  });
}

const OK = { email: "piloto@afd.test", password: "senha-forte-1", callsign: "VIPER-1" };

describe("password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const h = await hashPassword("correct horse");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(h).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("wrong horse", h)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
});

describe("FailureLimiter", () => {
  it("blocks after max failures and recovers after the window", () => {
    let t = 0;
    const lim = new FailureLimiter(3, 1000, () => t);
    lim.fail("k");
    lim.fail("k");
    expect(lim.isBlocked("k")).toBe(false);
    lim.fail("k");
    expect(lim.isBlocked("k")).toBe(true);
    t = 1001;
    expect(lim.isBlocked("k")).toBe(false);
  });
});

describe("POST /auth/register", () => {
  it("creates an account, never leaks the hash, and /me reports it", async () => {
    const { app } = testApp();
    const res = await post(app, "/auth/register", OK);
    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.email).toBe(OK.email);
    expect(body.callsign).toBe("VIPER-1");
    expect(typeof body.token).toBe("string");
    expect(JSON.stringify(body)).not.toContain("scrypt");

    const me = await app.request("/me", {
      headers: { authorization: `Bearer ${body.token as string}` },
    });
    expect(me.status).toBe(200);
    const snap = (await me.json()) as Record<string, unknown>;
    expect(snap.email).toBe(OK.email);
    expect(snap.registered).toBe(true);
    expect(JSON.stringify(snap)).not.toContain("scrypt");
  });

  it("normalizes e-mail case/whitespace and rejects duplicates", async () => {
    const { app } = testApp();
    expect((await post(app, "/auth/register", OK)).status).toBe(201);
    const dup = await post(app, "/auth/register", {
      ...OK,
      email: "  PILOTO@AFD.test ",
      callsign: "OTHER",
    });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { error: string }).error).toBe("email_taken");
  });

  it("validates e-mail, password and callsign", async () => {
    const { app } = testApp();
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...OK, email: "nope" }, "invalid_email"],
      [{ ...OK, password: "curta" }, "weak_password"],
      [{ ...OK, password: 12345678 }, "weak_password"],
      [{ ...OK, callsign: "ab" }, "invalid_callsign"],
      [{ ...OK, callsign: "bad name!" }, "invalid_callsign"],
      [{ email: OK.email, password: OK.password }, "invalid_callsign"],
    ];
    for (const [body, code] of cases) {
      const res = await post(app, "/auth/register", body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe(code);
    }
  });

  it("upgrades the current guest and keeps wallet/progress", async () => {
    const { app } = testApp();
    const g = (await (await post(app, "/auth/guest", { callsign: "GUEST-1" })).json()) as {
      token: string;
      playerId: string;
    };
    // Guest earns credits first.
    const grant = await post(
      app,
      "/rewards/grant",
      { matchId: "up-1", mode: "checkpoint", won: true, timeLeftSec: 10 },
      g.token,
    );
    expect(grant.status).toBe(200);
    const before = (await (
      await app.request("/me", { headers: { authorization: `Bearer ${g.token}` } })
    ).json()) as { wallet: { credits: number } };

    const res = await post(app, "/auth/register", { ...OK, callsign: "" }, g.token);
    expect(res.status).toBe(201);
    const reg = (await res.json()) as {
      token: string;
      playerId: string;
      upgraded: boolean;
      callsign: string;
    };
    expect(reg.upgraded).toBe(true);
    expect(reg.playerId).toBe(g.playerId);
    expect(reg.callsign).toBe("GUEST-1");

    const after = (await (
      await app.request("/me", { headers: { authorization: `Bearer ${reg.token}` } })
    ).json()) as { wallet: { credits: number } };
    expect(after.wallet.credits).toBe(before.wallet.credits);

    // A registered account can't be registered twice.
    const again = await post(
      app,
      "/auth/register",
      { ...OK, email: "outro@afd.test" },
      reg.token,
    );
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: string }).error).toBe("already_registered");
  });

  it("ignores an invalid token and creates a fresh account", async () => {
    const { app } = testApp();
    const res = await post(app, "/auth/register", OK, "t_stale");
    expect(res.status).toBe(201);
    expect(((await res.json()) as { upgraded: boolean }).upgraded).toBe(false);
  });
});

describe("POST /auth/login", () => {
  it("logs in with the right password (case-insensitive e-mail)", async () => {
    const { app } = testApp();
    const reg = (await (await post(app, "/auth/register", OK)).json()) as {
      token: string;
      playerId: string;
    };
    const res = await post(app, "/auth/login", {
      email: "Piloto@AFD.test",
      password: OK.password,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; playerId: string; callsign: string };
    expect(body.playerId).toBe(reg.playerId);
    expect(body.token).toBe(reg.token);
    expect(body.callsign).toBe("VIPER-1");
  });

  it("returns the same generic error for wrong password and unknown e-mail", async () => {
    const { app } = testApp();
    await post(app, "/auth/register", OK);
    const wrong = await post(app, "/auth/login", { email: OK.email, password: "errada-123" });
    const unknown = await post(app, "/auth/login", {
      email: "ninguem@afd.test",
      password: "errada-123",
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it("cannot log into a guest-only account", async () => {
    const { app } = testApp();
    await post(app, "/auth/guest", { callsign: "GUEST-2" });
    const res = await post(app, "/auth/login", { email: "guest@afd.test", password: "qualquer-1" });
    expect(res.status).toBe(401);
  });

  it("rate-limits repeated failures, even for the right password afterwards", async () => {
    const { app } = testApp();
    await post(app, "/auth/register", OK);
    for (let i = 0; i < 8; i++) {
      const r = await post(app, "/auth/login", { email: OK.email, password: `errada-${i}` });
      expect(r.status).toBe(401);
    }
    const blocked = await post(app, "/auth/login", { email: OK.email, password: OK.password });
    expect(blocked.status).toBe(429);
    expect(((await blocked.json()) as { error: string }).error).toBe("rate_limited");
  });

  it("rejects duplicate callsigns on register and rename (case-insensitive)", async () => {
    const { app } = testApp();
    const first = await post(app, "/auth/register", OK);
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { token: string; callsign: string };

    const dupReg = await post(app, "/auth/register", {
      email: "outro@afd.test",
      password: OK.password,
      callsign: "viper-1",
    });
    expect(dupReg.status).toBe(409);
    expect(((await dupReg.json()) as { error: string }).error).toBe("callsign_taken");

    const second = await post(app, "/auth/register", {
      email: "outro@afd.test",
      password: OK.password,
      callsign: "FALCON-2",
    });
    expect(second.status).toBe(201);
    const secondBody = (await second.json()) as { token: string };

    const dupRename = await app.request("/me/callsign", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${secondBody.token}`,
      },
      body: JSON.stringify({ callsign: "ViPeR-1" }),
    });
    expect(dupRename.status).toBe(409);
    expect(((await dupRename.json()) as { error: string }).error).toBe("callsign_taken");

    // Trocar apenas maiúsculas/minúsculas do próprio nome continua permitido.
    const selfCase = await app.request("/me/callsign", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${firstBody.token}`,
      },
      body: JSON.stringify({ callsign: "viper-1" }),
    });
    expect(selfCase.status).toBe(200);
    expect(await selfCase.json()).toEqual({ callsign: "viper-1" });

    // Convidado pedindo um nome já ocupado recebe P-XXXXXX em vez de duplicar.
    const guest = await post(app, "/auth/guest", { callsign: "VIPER-1" });
    expect(guest.status).toBe(200);
    const guestBody = (await guest.json()) as { callsign: string };
    expect(guestBody.callsign).toMatch(/^P-\d{6}$/);
  });
});
