import { EconomyService, MemoryAdminStore, type FeedbackPage } from "@afd/economy";
import { describe, expect, it } from "vitest";
import { createApiApp } from "./app";

type App = ReturnType<typeof createApiApp>["app"];
const json = { "content-type": "application/json" };

async function setup(open = true) {
  const eco = new EconomyService();
  const mem = new MemoryAdminStore(eco.store);
  const { app } = createApiApp(eco, { persist: null, admin: mem });
  const admin = await guest(app, "OPS");
  mem.admins.add(admin.playerId);
  if (open) {
    const res = await app.request("/admin/feedback-form", {
      method: "PUT",
      headers: admin.headers,
      body: JSON.stringify({ enabled: true, questions: ["Qual aeronave?"] }),
    });
    expect(res.status).toBe(200);
  }
  const send = (body: unknown, headers: Record<string, string> = json) =>
    app.request("/feedback", { method: "POST", headers, body: JSON.stringify(body) });
  const list = async (status = "") =>
    (await (await app.request(`/admin/feedback?status=${status}`, { headers: admin.headers })).json()) as FeedbackPage;
  const reply = (id: string, message: string) =>
    app.request(`/admin/feedback/${id}/reply`, { method: "POST", headers: admin.headers, body: JSON.stringify({ message }) });
  return { app, admin, send, list, reply };
}

async function guest(app: App, callsign: string) {
  const res = await app.request("/auth/guest", { method: "POST", headers: json, body: JSON.stringify({ callsign }) });
  const g = (await res.json()) as { token: string; playerId: string };
  return { ...g, headers: { ...json, authorization: `Bearer ${g.token}` } };
}

async function registered(app: App) {
  const res = await app.request("/auth/register", {
    method: "POST",
    headers: json,
    body: JSON.stringify({ email: "piloto@exemplo.com", password: "senha-forte-123", callsign: "ACE" }),
  });
  expect(res.status).toBeLessThan(300);
  const g = (await res.json()) as { token: string };
  return { ...json, authorization: `Bearer ${g.token}` };
}

const msg = { category: "Bug", message: "O míssil atravessou o alvo.", rating: 4, answers: ["F-22"] };

describe("player feedback", () => {
  it("is closed until the panel opens the form", async () => {
    const { app, send } = await setup(false);
    expect(((await (await app.request("/feedback/form")).json()) as { form: { enabled: boolean } }).form.enabled).toBe(false);
    expect((await send(msg)).status).toBe(403);
  });

  it("replies to a linked account through the in-game mail, only once", async () => {
    const { app, send, list, reply } = await setup();
    const headers = await registered(app);
    expect((await send(msg, headers)).status).toBe(200);

    const [entry] = (await list("new")).entries;
    expect(entry).toMatchObject({
      callsign: "ACE",
      registered: true,
      rating: 4,
      answers: [{ question: "Qual aeronave?", answer: "F-22" }],
    });

    expect((await reply(entry!.id, "Corrigido, obrigado!")).status).toBe(200);
    expect((await reply(entry!.id, "De novo")).status).toBe(409);
    const box = (await (await app.request("/mail", { headers })).json()) as { mail: { title: string; body: string }[] };
    const letters = box.mail.filter((m) => m.title === "Resposta ao seu feedback");
    expect(letters).toHaveLength(1);
    expect(letters[0]!.body).toContain("Corrigido, obrigado!");
    expect((await list()).counts).toEqual({ new: 0, answered: 1, archived: 0 });
  });

  it("takes feedback from guests and signed-out players but cannot reply to them", async () => {
    const { app, send, list, reply } = await setup();
    expect((await send(msg, (await guest(app, "G")).headers)).status).toBe(200);
    expect((await send(msg)).status).toBe(200);
    const { entries } = await list();
    expect(entries.map((e) => e.registered)).toEqual([false, false]);
    for (const e of entries) expect((await reply(e.id, "Oi")).status).toBe(409);
  });

  it("refuses bad input and floods", async () => {
    const { app, send, list } = await setup();
    expect((await send({ ...msg, category: "Outra" })).status).toBe(400);
    expect((await send({ ...msg, message: "oi" })).status).toBe(400);
    expect((await send({ ...msg, rating: 9 })).status).toBe(400);
    const { headers } = await guest(app, "SPAM");
    for (let i = 0; i < 5; i++) expect((await send(msg, headers)).status).toBe(200);
    expect((await send(msg, headers)).status).toBe(429);
    expect((await list()).total).toBe(5);
  });

  it("keeps the admin routes for admins", async () => {
    const { app } = await setup();
    const p = await guest(app, "PILOT");
    expect((await app.request("/admin/feedback", { headers: p.headers })).status).toBe(403);
    expect((await app.request("/admin/feedback/x/reply", { method: "POST", headers: p.headers, body: "{}" })).status).toBe(403);
  });
});
