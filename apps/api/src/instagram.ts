import { EconomyError, normalizeInstagram, type EconomyService, type InstagramLink, type InstagramStore } from "@afd/economy";
import type { Context, Hono } from "hono";
import { FailureLimiter } from "./auth/rateLimit";

/** Rotas do jogador para o @ do Instagram (as do painel ficam em admin.ts). */
export function registerInstagramRoutes(
  app: Hono,
  deps: {
    eco: EconomyService;
    store: InstagramStore;
    resolvePlayer: (authHeader: string | undefined) => Promise<string>;
  },
): void {
  const { eco, store } = deps;
  const reportsBy = new FailureLimiter(10, 60 * 60_000);

  const fail = (c: Context, e: unknown): Response => {
    if (e instanceof EconomyError) return c.json({ error: e.code }, e.status as 400);
    console.error("[afd-api] instagram failed", e);
    return c.json({ error: "instagram_failed" }, 500);
  };

  /** Só conta com e-mail: convidado não entra no ranking, onde o @ aparece. */
  async function registered(c: Context): Promise<string> {
    const playerId = await deps.resolvePlayer(c.req.header("Authorization"));
    if (!eco.store.accounts.get(playerId)?.email) throw new EconomyError("account_required", 403);
    return playerId;
  }

  const view = (link: InstagramLink | null) =>
    link ? { handle: link.handle, public: link.public, blocked: link.blocked } : null;

  app.get("/me/instagram", async (c) => {
    try {
      const playerId = await registered(c);
      return c.json({ instagram: view(await store.get(playerId)) });
    } catch (e) {
      return fail(c, e);
    }
  });

  /** `handle: null` desvincula. `public` ausente = oculto. */
  app.put("/me/instagram", async (c) => {
    try {
      const playerId = await registered(c);
      const body = (await c.req.json().catch(() => null)) as { handle?: unknown; public?: unknown } | null;
      if (!body) throw new EconomyError("invalid_body", 400);
      const current = await store.get(playerId);
      if (current?.blocked) throw new EconomyError("instagram_blocked", 403);
      if (body.handle === null) {
        await store.remove(playerId);
        return c.json({ instagram: null });
      }
      const handle = normalizeInstagram(body.handle);
      if (!handle) throw new EconomyError("invalid_instagram", 400);
      const link: InstagramLink = {
        playerId,
        handle,
        public: body.public === true,
        blocked: false,
        updatedAt: eco.now().toISOString(),
      };
      await store.save(link);
      // Denúncias eram sobre o @ anterior.
      if (current && current.handle !== handle) await store.clearReports(playerId);
      return c.json({ instagram: view(link) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/leaderboard/report-instagram", async (c) => {
    try {
      const reporterId = await registered(c);
      const body = (await c.req.json().catch(() => null)) as { playerId?: unknown } | null;
      const target = typeof body?.playerId === "string" ? body.playerId : "";
      if (!target || target === reporterId) throw new EconomyError("invalid_body", 400);
      if (reportsBy.isBlocked(reporterId)) throw new EconomyError("rate_limited", 429);
      if (!(await store.publicHandles([target])).has(target)) throw new EconomyError("not_found", 404);
      await store.report(target, reporterId, eco.now().toISOString());
      reportsBy.fail(reporterId);
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e);
    }
  });
}
