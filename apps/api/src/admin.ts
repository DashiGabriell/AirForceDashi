import {
  AdminService,
  EconomyError,
  MemoryAdminStore,
  catalogFromRows,
  mailFromRows,
  type AdminActor,
  type AdminStore,
  type EconomyService,
} from "@afd/economy";
import type { Context, Hono } from "hono";
import type { AfdSupabase } from "./supabase/client";
import { SupabaseAdminStore } from "./supabase/admin";

/**
 * Monta o serviço do painel: Supabase em produção; memória em dev/testes
 * (admins por ADMIN_PLAYER_IDS, separados por vírgula).
 */
export function createAdminService(
  eco: EconomyService,
  opts: {
    db: AfdSupabase | null;
    store?: AdminStore | null | undefined;
    /** Força o jogo a reler o catálogo do banco (produção). */
    refresh: () => Promise<void>;
  },
): AdminService {
  const store =
    opts.store ??
    (opts.db
      ? new SupabaseAdminStore(opts.db)
      : new MemoryAdminStore(
          eco.store,
          (process.env.ADMIN_PLAYER_IDS ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        ));
  const reload =
    store instanceof MemoryAdminStore ? async () => applyMemoryRows(eco, store) : opts.refresh;
  return new AdminService(store, reload, () => eco.now());
}

/** Memória: as linhas do painel viram o catálogo e as cartas do jogo na hora. */
function applyMemoryRows(eco: EconomyService, mem: MemoryAdminStore): void {
  const { catalog } = catalogFromRows(mem.tables, eco.now());
  eco.setLiveOpsCatalog(catalog);
  const mail = mailFromRows(mem.tables.mail);
  eco.setMailBroadcasts(mail.broadcasts);
  const adminIds = new Set(mem.tables.mail.map((r) => String(r.id)));
  const players = new Set([...mail.personal.keys(), ...mem.tables.mail.map((r) => String(r.player_id ?? ""))]);
  for (const playerId of players) {
    if (!playerId) continue;
    // Cartas que não vieram do painel (ex.: prêmio final de evento) ficam.
    const others = (eco.store.personalMail.get(playerId) ?? []).filter((m) => !adminIds.has(m.id));
    eco.store.personalMail.set(playerId, [...others, ...(mail.personal.get(playerId) ?? [])]);
  }
}

/** Rotas /admin/* — só para contas em afd_admins (conferido em toda chamada). */
export function registerAdminRoutes(
  app: Hono,
  deps: {
    eco: EconomyService;
    admin: AdminService;
    resolvePlayer: (authHeader: string | undefined) => Promise<string>;
  },
): void {
  const { eco, admin } = deps;

  async function actor(c: Context): Promise<AdminActor> {
    const playerId = await deps.resolvePlayer(c.req.header("Authorization"));
    await admin.requireAdmin(playerId);
    return { playerId, callsign: eco.store.accounts.get(playerId)?.callsign ?? playerId };
  }

  async function body(c: Context): Promise<Record<string, unknown>> {
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new EconomyError("invalid_body", 400);
    return b as Record<string, unknown>;
  }

  const handle =
    (fn: (c: Context) => Promise<unknown>) =>
    async (c: Context): Promise<Response> => {
      try {
        return c.json(await fn(c));
      } catch (e) {
        if (e instanceof EconomyError) return c.json({ error: e.code }, e.status as 400);
        console.error("[afd-api] admin failed", e);
        return c.json({ error: "admin_failed" }, 500);
      }
    };

  /** Depois de gravar: a linha salva + o estado novo do painel. */
  const saved = async (row: unknown) => ({ ok: true, row, state: await admin.state() });

  app.get(
    "/admin/me",
    handle(async (c) => {
      const a = await actor(c);
      return { admin: true, playerId: a.playerId, callsign: a.callsign };
    }),
  );

  app.get(
    "/admin/state",
    handle(async (c) => {
      await actor(c);
      return admin.state();
    }),
  );

  app.get(
    "/admin/overview",
    handle(async (c) => {
      await actor(c);
      return admin.overview(Number(c.req.query("days") ?? 14));
    }),
  );

  app.get(
    "/admin/players",
    handle(async (c) => {
      await actor(c);
      return admin.players({
        q: c.req.query("q") ?? "",
        account: c.req.query("account"),
        sort: c.req.query("sort"),
      });
    }),
  );

  app.get(
    "/admin/audit",
    handle(async (c) => {
      await actor(c);
      return { entries: await admin.audit(Number(c.req.query("limit") ?? 50)) };
    }),
  );

  app.put(
    "/admin/missions",
    handle(async (c) => saved(await admin.saveMission(await actor(c), await body(c)))),
  );
  app.put(
    "/admin/seasons",
    handle(async (c) => saved(await admin.saveSeason(await actor(c), await body(c)))),
  );
  app.put(
    "/admin/settings",
    handle(async (c) => saved(await admin.saveSettings(await actor(c), await body(c)))),
  );
  app.put(
    "/admin/events",
    handle(async (c) => saved(await admin.saveEvent(await actor(c), await body(c)))),
  );
  app.put(
    "/admin/shop-offers",
    handle(async (c) => saved(await admin.saveShopOffer(await actor(c), await body(c)))),
  );
  app.post(
    "/admin/mail",
    handle(async (c) => saved(await admin.sendMail(await actor(c), await body(c)))),
  );
  app.post(
    "/admin/toggle",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      return saved(await admin.setActive(a, b.entity, b.id, b.active));
    }),
  );
}
