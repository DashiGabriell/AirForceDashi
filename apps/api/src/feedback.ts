import { randomUUID } from "node:crypto";
import {
  EconomyError,
  FEEDBACK_LIMITS,
  FEEDBACK_STATUSES,
  validateFeedbackDraft,
  type EconomyService,
  type FeedbackStatus,
  type FeedbackStore,
} from "@afd/economy";
import type { Context, Hono } from "hono";
import { FailureLimiter } from "./auth/rateLimit";

/** Rotas públicas do formulário de feedback (as do painel ficam em admin.ts). */
export function registerFeedbackRoutes(
  app: Hono,
  deps: {
    eco: EconomyService;
    store: FeedbackStore;
    boot: () => Promise<void>;
    resolvePlayer: (authHeader: string | undefined) => Promise<string>;
    clientIp: (req: Request) => string;
  },
): void {
  const { eco, store } = deps;
  const byIp = new FailureLimiter(10, 60 * 60_000);

  const fail = (c: Context, e: unknown): Response => {
    if (e instanceof EconomyError) return c.json({ error: e.code }, e.status as 400);
    console.error("[afd-api] feedback failed", e);
    return c.json({ error: "feedback_failed" }, 500);
  };

  app.get("/feedback/form", async (c) => {
    await deps.boot().catch(() => undefined);
    c.header("Cache-Control", "no-store");
    return c.json({ form: eco.feedbackForm() });
  });

  app.post("/feedback", async (c) => {
    try {
      await deps.boot();
      const form = eco.feedbackForm();
      if (!form.enabled) throw new EconomyError("feedback_closed", 403);
      const draft = validateFeedbackDraft(form, await c.req.json().catch(() => null));

      // Sessão é opcional (a faixa aparece já no login); token vencido = anônimo.
      const auth = c.req.header("Authorization");
      const playerId = auth ? await deps.resolvePlayer(auth).catch(() => null) : null;
      const account = playerId ? eco.store.accounts.get(playerId) : undefined;

      const ip = deps.clientIp(c.req.raw);
      const since = new Date(eco.now().getTime() - 60 * 60_000).toISOString();
      const max = playerId ? FEEDBACK_LIMITS.perPlayerHour : FEEDBACK_LIMITS.anonymousHour;
      if (byIp.isBlocked(ip) || (await store.countSince(playerId, since)) >= max) {
        throw new EconomyError("too_many", 429);
      }

      await store.insert({
        id: `fb_${randomUUID().replaceAll("-", "")}`,
        playerId,
        callsign: account?.callsign ?? "",
        registered: Boolean(account?.email),
        ...draft,
        status: "new",
        reply: null,
        repliedAt: null,
        repliedBy: null,
        createdAt: eco.now().toISOString(),
      });
      byIp.fail(ip);
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e);
    }
  });
}

/** `?status=` do painel; outro valor = todos. */
export function feedbackStatusOf(v: unknown): FeedbackStatus | undefined {
  return FEEDBACK_STATUSES.includes(v as FeedbackStatus) ? (v as FeedbackStatus) : undefined;
}
