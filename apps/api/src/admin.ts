import {
  AdminService,
  EconomyError,
  INSTAGRAM_ACTIONS,
  MemoryAdminStore,
  catalogFromRows,
  mailFromRows,
  type AdminActor,
  type AdminStore,
  type EconomyService,
  type FeedbackStore,
  type InstagramAction,
  type InstagramStore,
} from "@afd/economy";
import type { Context, Hono } from "hono";
import type { AfdSupabase } from "./supabase/client";
import { SupabaseAdminStore } from "./supabase/admin";
import { feedbackStatusOf } from "./feedback";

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
    feedback: FeedbackStore;
    instagram: InstagramStore;
    resolvePlayer: (authHeader: string | undefined) => Promise<string>;
    /**
     * Garante que o piloto está na memória (hidrata do banco se preciso).
     * Devolve false se o id não existe.
     */
    ensurePlayer?: (playerId: string) => Promise<boolean>;
  },
): void {
  const { eco, admin } = deps;
  const ensurePlayer = deps.ensurePlayer ?? (async (playerId: string) => eco.store.accounts.has(playerId));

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
    "/admin/players/:playerId",
    handle(async (c) => {
      await actor(c);
      const playerId = String(c.req.param("playerId") ?? "").trim();
      if (!playerId || !(await ensurePlayer(playerId))) throw new EconomyError("not_found", 404);
      return admin.playerDetail(eco, playerId);
    }),
  );

  app.put(
    "/admin/players/:playerId/recorder",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      return admin.setRecorder(a, String(c.req.param("playerId") ?? "").trim(), b.allowed);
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
    "/admin/banner",
    handle(async (c) => saved(await admin.saveBanner(await actor(c), await body(c)))),
  );
  app.put(
    "/admin/feedback-form",
    handle(async (c) => saved(await admin.saveFeedbackForm(await actor(c), await body(c)))),
  );
  app.get(
    "/admin/feedback",
    handle(async (c) => {
      await actor(c);
      const status = feedbackStatusOf(c.req.query("status"));
      const offset = Math.max(0, Math.floor(Number(c.req.query("offset") ?? 0)) || 0);
      return deps.feedback.list({ ...(status ? { status } : {}), limit: 30, offset });
    }),
  );
  app.post(
    "/admin/feedback/:id/reply",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      return { entry: await admin.replyFeedback(a, deps.feedback, c.req.param("id") ?? "", b.message) };
    }),
  );
  // Arquivar ou reabrir. Reabrir um já respondido volta para "respondido".
  app.put(
    "/admin/feedback/:id/status",
    handle(async (c) => {
      await actor(c);
      const b = await body(c);
      if (typeof b.archived !== "boolean") throw new EconomyError("invalid:archived", 400);
      const entry = await deps.feedback.get(c.req.param("id") ?? "");
      if (!entry) throw new EconomyError("not_found", 404);
      const status = b.archived ? "archived" : entry.reply ? "answered" : "new";
      await deps.feedback.update(entry.id, { status });
      return { entry: { ...entry, status } };
    }),
  );
  app.get(
    "/admin/instagram",
    handle(async (c) => {
      await actor(c);
      return { rows: await deps.instagram.list(200) };
    }),
  );
  app.put(
    "/admin/instagram/:playerId",
    handle(async (c) => {
      const a = await actor(c);
      const action = (await body(c)).action as InstagramAction;
      if (!INSTAGRAM_ACTIONS.includes(action)) throw new EconomyError("invalid:action", 400);
      const link = await deps.instagram.get(c.req.param("playerId") ?? "");
      if (!link) throw new EconomyError("not_found", 404);
      if (action !== "dismiss") {
        // Liberado volta oculto: quem decide mostrar é o piloto.
        await deps.instagram.save({ ...link, blocked: action === "block", public: false, updatedAt: eco.now().toISOString() });
      }
      await deps.instagram.clearReports(link.playerId);
      await admin.noteInstagram(a, link.playerId, action, link.handle);
      return { ok: true };
    }),
  );
  app.put(
    "/admin/events",
    handle(async (c) => saved(await admin.saveEvent(await actor(c), await body(c)))),
  );
  app.put(
    "/admin/shop-offers",
    handle(async (c) => saved(await admin.saveShopOffer(await actor(c), await body(c)))),
  );
  // Itens da loja do código (página Itens da loja): editar e restaurar o padrão.
  app.put(
    "/admin/shop-items",
    handle(async (c) => saved(await admin.saveShopItem(await actor(c), await body(c)))),
  );
  app.delete(
    "/admin/shop-items/:id",
    handle(async (c) => {
      const a = await actor(c);
      await admin.resetShopItem(a, c.req.param("id"));
      return { ok: true, state: await admin.state() };
    }),
  );
  // Pacotes de skins e cosméticos (página Pacotes).
  // Capa do pacote (PNG em base64, opcional).
  app.put(
    "/admin/bundles",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      return saved(await admin.saveBundle(a, b, { cover: decodeFile(b.cover, "cover") }));
    }),
  );
  app.delete(
    "/admin/bundles/:id",
    handle(async (c) => {
      const a = await actor(c);
      await admin.deleteBundle(a, c.req.param("id"));
      return { ok: true, state: await admin.state() };
    }),
  );
  app.post(
    "/admin/mail",
    handle(async (c) => saved(await admin.sendMail(await actor(c), await body(c)))),
  );
  // Skins de textura (aba Skins do painel). Arquivos chegam em base64 (WebP).
  app.post(
    "/admin/skins",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      const row = b.row;
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new EconomyError("invalid_body", 400);
      return saved(
        await admin.saveSkin(a, row as Record<string, unknown>, {
          texture: decodeFile(b.texture, "texture"),
          thumb: decodeFile(b.thumb, "thumb"),
        }),
      );
    }),
  );

  // Molduras, emblemas e decalques (página Cosméticos). Arquivos chegam em base64 (PNG).
  app.post(
    "/admin/cosmetics",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      const row = b.row;
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new EconomyError("invalid_body", 400);
      return saved(
        await admin.saveCosmetic(a, row as Record<string, unknown>, {
          image: decodeFile(b.image, "image"),
          thumb: decodeFile(b.thumb, "thumb"),
        }),
      );
    }),
  );

  // Arquivos das skins na API em memória (dev); em produção vêm do Storage.
  app.get("/skin-files/:name", (c) => {
    const store = admin.store;
    const file = store instanceof MemoryAdminStore ? store.files.get(c.req.param("name")) : undefined;
    if (!file) return c.json({ error: "not_found" }, 404);
    return c.body(file.bytes as unknown as ArrayBuffer, 200, {
      "Content-Type": file.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    });
  });

  app.post(
    "/admin/toggle",
    handle(async (c) => {
      const a = await actor(c);
      const b = await body(c);
      return saved(await admin.setActive(a, b.entity, b.id, b.active));
    }),
  );
}

/** Base64 (ou data URL) → bytes; ausente = sem arquivo novo. */
function decodeFile(v: unknown, field: string): Uint8Array | null {
  if (v == null || v === "") return null;
  if (typeof v !== "string") throw new EconomyError(`invalid:${field}`, 400);
  const b64 = v.replace(/^data:[^;,]+;base64,/, "");
  // ~6 MB de arquivo cabem em ~8.2 MB de base64.
  if (b64.length > 8_400_000 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw new EconomyError(`invalid:${field}`, 400);
  return new Uint8Array(Buffer.from(b64, "base64"));
}
