import { EconomyService, LEGAL_VERSION } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

const strict = () => createApiApp(new EconomyService(), { persist: null, requireTerms: true }).app;
const post = (app: ReturnType<typeof createApiApp>["app"], path: string, body: unknown, token?: string) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
const me = async (app: ReturnType<typeof createApiApp>["app"], token: string) =>
  (await (await app.request("/me", { headers: { authorization: `Bearer ${token}` } })).json()) as {
    legalAccepted?: boolean;
  };

const account = { email: "piloto@exemplo.com", password: "senha-forte-123", callsign: "VIPER-9" };

describe("aceite dos termos", () => {
  it("recusa convidado e cadastro sem a versão vigente", async () => {
    const app = strict();
    for (const [path, body] of [
      ["/auth/guest", {}],
      ["/auth/guest", { acceptedTerms: "2000-01-01" }],
      ["/auth/register", account],
    ] as const) {
      const res = await post(app, path, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "terms_required" });
    }
  });

  it("registra o aceite de convidado e de cadastro", async () => {
    const app = strict();
    for (const [path, body] of [
      ["/auth/guest", {}],
      ["/auth/register", account],
    ] as const) {
      const res = await post(app, path, { ...body, acceptedTerms: LEGAL_VERSION });
      expect(res.ok).toBe(true);
      const { token } = (await res.json()) as { token: string };
      expect((await me(app, token)).legalAccepted).toBe(true);
    }
  });

  it("conta sem aceite fica pendente até aceitar em /me/legal", async () => {
    const app = createApiApp(new EconomyService(), { persist: null, requireTerms: false }).app;
    const { token } = (await (await post(app, "/auth/guest", {})).json()) as { token: string };
    expect((await me(app, token)).legalAccepted).toBe(false);
    expect((await post(app, "/me/legal", {}, token)).status).toBe(400);
    expect((await post(app, "/me/legal", { acceptedTerms: LEGAL_VERSION }, token)).status).toBe(200);
    expect((await me(app, token)).legalAccepted).toBe(true);
  });
});
