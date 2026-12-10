import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

describe("aviso de medalha na resposta", () => {
  it("vai no cabeçalho uma única vez, com a carta no correio", async () => {
    const { app, eco } = createApiApp(undefined, { persist: null });
    const auth = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "MED-API" }),
    });
    const g = (await auth.json()) as { token: string; playerId: string };
    const headers = { authorization: `Bearer ${g.token}`, origin: "http://localhost:5173" };

    expect((await app.request("/medals", { headers })).headers.get("x-afd-medals")).toBeNull();
    eco.store.addXp(g.playerId, 10_000_000);

    const res = await app.request("/mail", { headers });
    const [ids, total] = res.headers.get("x-afd-medals")!.split(";");
    expect(Number(total)).toBe(ids!.split(",").length);
    expect(res.headers.get("access-control-expose-headers")).toContain("X-AFD-Medals");
    const box = (await res.json()) as { unread: number };
    expect(box.unread).toBe(Number(total));

    expect((await app.request("/mail", { headers })).headers.get("x-afd-medals")).toBeNull();
  });
});
