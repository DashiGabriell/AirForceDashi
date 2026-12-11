import {
  EconomyError,
  EconomyService,
  PASSWORD_MAX,
  isAircraftId,
  isLeaderboardPeriod,
  isValidEmail,
  isValidPassword,
  isLegacyGuestCallsign,
  normalizeCallsign,
  normalizeEmail,
  type ServerMatchReport,
} from "@afd/economy";
import { parseCheckpointBoardKey } from "@afd/shared-types";
import { timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { MemoryFeedbackStore, MemoryInstagramStore, type AdminStore, type FeedbackStore, type InstagramStore } from "@afd/economy";
import { registerFeedbackRoutes } from "./feedback";
import { LEGAL_VERSION, MemoryLegalStore, type LegalStore } from "@afd/economy";
import { SupabaseLegalStore } from "./supabase/legal";
import { registerInstagramRoutes } from "./instagram";
import { SupabaseInstagramStore } from "./supabase/instagram";
import { SupabaseFeedbackStore } from "./supabase/feedback";
import { createAdminService, registerAdminRoutes } from "./admin";
import { burnPasswordCheck, hashPassword, verifyPassword } from "./auth/password";
import { FailureLimiter } from "./auth/rateLimit";
import { resolveCheckoutConfig, type CheckoutOverrides } from "./payments/checkout";
import { MemoryCheckoutOrders, SupabaseCheckoutOrders, type CheckoutOrderStore } from "./payments/orders";
import { releasePlayerCache } from "./payments/playerCache";
import { registerCheckoutRoutes } from "./payments/routes";
import { createAfdSupabase } from "./supabase/client";
import { SupabaseEconomyPersist } from "./supabase/persist";

export function createApiApp(
  eco = new EconomyService(),
  options?: {
    persist?: SupabaseEconomyPersist | null;
    /** Shared with the game server; defaults to GAME_SERVER_SECRET. Unset = route off. */
    gameServerSecret?: string;
    /** Painel de operações; padrão: Supabase com banco, memória sem (ADMIN_PLAYER_IDS). */
    admin?: AdminStore | null;
    /** Feedbacks; padrão: Supabase com banco, memória sem. */
    feedback?: FeedbackStore;
    /** @ do Instagram; padrão: Supabase com banco, memória sem. */
    instagram?: InstagramStore;
    /** Aceites dos termos; padrão: Supabase com banco, memória sem. */
    legal?: LegalStore;
    /** Exigir o aceite no cadastro e no convidado; só os testes desligam (LEGAL_ENFORCE=off). */
    requireTerms?: boolean;
    /** Checkout InfinitePay. Sem `apiKey` no objeto, lê INFINITYPAY_API_KEY. */
    checkout?: CheckoutOverrides & {
      fetchImpl?: typeof fetch;
      orders?: CheckoutOrderStore;
    };
  },
) {
  const app = new Hono();
  // Por instância: e-mail (8 falhas/15min), IP (40 falhas/15min), cadastros por IP (10/h).
  const loginFailures = new FailureLimiter(8);
  const ipFailures = new FailureLimiter(40);
  const registerLimiter = new FailureLimiter(10, 60 * 60_000);
  const db = options?.persist === undefined ? createAfdSupabase() : null;
  const persist =
    options?.persist === undefined
      ? db
        ? new SupabaseEconomyPersist(db)
        : null
      : options.persist;
  const checkout = resolveCheckoutConfig(options?.checkout);
  const orders =
    options?.checkout?.orders ??
    (db ? new SupabaseCheckoutOrders(db) : new MemoryCheckoutOrders());
  const fetchImpl = options?.checkout?.fetchImpl ?? fetch;

  const instagram =
    options?.instagram ??
    (db ? new SupabaseInstagramStore(db) : new MemoryInstagramStore((id) => eco.store.accounts.get(id)?.callsign ?? id));

  const legal = options?.legal ?? (db ? new SupabaseLegalStore(db) : new MemoryLegalStore());
  const requireTerms = options?.requireTerms ?? process.env.LEGAL_ENFORCE !== "off";

  function assertTerms(accepted: unknown): void {
    if (requireTerms && accepted !== LEGAL_VERSION) throw new EconomyError("terms_required", 400);
  }

  async function saveAcceptance(c: Context, playerId: string): Promise<void> {
    await legal.save({
      playerId,
      version: LEGAL_VERSION,
      acceptedAt: eco.now().toISOString(),
      ip: clientIp(c.req.raw),
      userAgent: (c.req.header("User-Agent") ?? "").slice(0, 300),
    });
  }

  /** No cadastro, uma falha aqui não derruba a conta: o jogo pede o aceite de novo. */
  async function tryAcceptance(c: Context, playerId: string, accepted: unknown): Promise<void> {
    if (accepted !== LEGAL_VERSION) return;
    try {
      await saveAcceptance(c, playerId);
    } catch (e) {
      console.error("[afd-api] legal acceptance failed", e);
    }
  }

  let bootstrapped = false;
  async function ensureBoot(): Promise<void> {
    if (!persist) return;
    await refreshLiveOps();
    if (bootstrapped) return;
    bootstrapped = true;
    try {
      await persist.loadTelemetry(eco.store);
      await persist.loadLeaderboards(eco.store);
    } catch (e) {
      console.warn("[afd-api] supabase boot load failed", e);
    }
  }

  // Catálogo LiveOps: relido a cada LIVEOPS_TTL_MS, para mudanças no banco
  // (nova temporada, missão desligada) valerem sem deploy.
  const LIVEOPS_TTL_MS = 5 * 60_000;
  let liveOpsLoadedAt = -Infinity;
  let liveOpsLoading: Promise<void> | null = null;
  function refreshLiveOps(): Promise<void> {
    if (!persist || Date.now() - liveOpsLoadedAt < LIVEOPS_TTL_MS) {
      return Promise.resolve();
    }
    liveOpsLoading ??= (async () => {
      try {
        const [loaded, mail] = await Promise.all([
          persist.loadLiveOpsCatalog(),
          persist.loadBroadcastMail(),
        ]);
        if (loaded) {
          eco.setLiveOpsCatalog(loaded.catalog);
          if (loaded.rejected.length) {
            console.warn("[afd-api] liveops rows rejected", loaded.rejected);
          }
        }
        if (mail) {
          eco.setMailBroadcasts(mail.mail);
          if (mail.rejected.length) console.warn("[afd-api] mail rows rejected", mail.rejected);
        }
      } catch (e) {
        // Mantém o catálogo atual (padrão ou o último carregado).
        console.warn("[afd-api] liveops load failed", e);
      } finally {
        liveOpsLoadedAt = Date.now();
        liveOpsLoading = null;
      }
    })();
    return liveOpsLoading;
  }

  async function resolvePlayer(authHeader: string | undefined): Promise<string> {
    await ensureBoot();
    const token = bearer(authHeader);
    if (!token) throw new EconomyError("unauthorized", 401);
    let playerId = eco.store.playerIdFromToken(token);
    if (!playerId && persist) {
      playerId = await persist.hydrateByToken(eco.store, token);
    }
    if (!playerId) throw new EconomyError("unauthorized", 401);
    await settleCredits(playerId);
    // Medalhas que a conta já merece (inclusive as criadas depois que ela jogou).
    if (eco.syncMedals(playerId).length > 0) await afterWrite(playerId);
    return playerId;
  }

  /**
   * Fim dos créditos (Fase 5): o saldo antigo vira XP na primeira vez que o
   * jogador aparece depois do deploy, e o resultado é gravado na hora.
   * Feito aqui (e não por SQL) para uma instância com o jogador em memória
   * nunca regravar o saldo antigo por cima da conversão.
   */
  async function settleCredits(playerId: string): Promise<void> {
    if (eco.retireCredits(playerId) > 0) await afterWrite(playerId);
  }

  async function afterWrite(playerId: string): Promise<void> {
    if (!persist) return;
    try {
      await persist.persistPlayer(eco.store, playerId);
      await persist.persistLeaderboard(eco.store);
      await persist.persistTelemetry(eco.store.telemetry);
    } catch (e) {
      console.error("[afd-api] supabase persist failed", e);
    }
  }

  app.use(
    "*",
    cors({
      origin: corsOriginAllow,
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      exposeHeaders: ["X-AFD-Medals"],
    }),
  );

  /**
   * Medalhas na hora: o que a ação deste pedido liberou (compra, missão,
   * partida) sai no cabeçalho `X-AFD-Medals: id1,id2;total` da própria resposta.
   */
  app.use("*", async (c, next) => {
    await next();
    const token = bearer(c.req.header("Authorization"));
    const playerId = token ? eco.store.playerIdFromToken(token) : null;
    if (!playerId) return;
    if (eco.syncMedals(playerId).length > 0) await afterWrite(playerId);
    const news = eco.takeMedalNews(playerId);
    if (news.length) {
      c.res.headers.set("X-AFD-Medals", `${news.join(",")};${eco.store.medals.get(playerId)?.length ?? 0}`);
    }
  });

  app.get("/health", (c) =>
    c.json({
      ok: true,
      service: "afd-economy",
      persist: Boolean(persist),
      project: "pkcupqxmeftiakpzdxls",
    }),
  );

  const isUniqueCallsignError = (e: unknown): boolean => {
    const msg = e instanceof Error ? e.message : String(e ?? "");
    return msg.includes("afd_player_accounts_callsign_uidx") || msg.includes("duplicate key");
  };

  app.post("/auth/guest", async (c) => {
    await ensureBoot();
    const body = (await c.req.json().catch(() => ({}))) as { callsign?: string; acceptedTerms?: unknown };
    try {
      assertTerms(body.acceptedTerms);
    } catch (e) {
      return err(c, e);
    }
    const wanted = normalizeCallsign(body.callsign);
    // Sem nome escolhido, padrão antigo (DASHI-1) ou nome já em uso: P-000001, P-000002, …
    let callsign = wanted;
    const taken =
      wanted && !isLegacyGuestCallsign(wanted)
        ? Boolean(eco.store.accountByCallsign(wanted)) ||
          (persist ? await persist.isCallsignTaken(wanted) : false)
        : false;
    if (!wanted || isLegacyGuestCallsign(wanted) || taken) {
      callsign = persist ? await persist.nextGuestCallsign() : "";
    }
    const g = eco.authGuest(callsign);
    await afterWrite(g.playerId);
    await tryAcceptance(c, g.playerId, body.acceptedTerms);
    return c.json(g);
  });

  /**
   * Cadastro e-mail + senha (sem confirmação de e-mail por enquanto).
   * Se vier um token de guest válido, a conta guest é promovida e mantém
   * wallet/progresso; senão nasce uma conta nova.
   */
  app.post("/auth/register", async (c) => {
    try {
      await ensureBoot();
      const ip = clientIp(c.req.raw);
      if (registerLimiter.isBlocked(ip)) throw new EconomyError("rate_limited", 429);

      const body = (await c.req.json().catch(() => ({}))) as {
        email?: unknown;
        password?: unknown;
        callsign?: unknown;
        acceptedTerms?: unknown;
      };
      const email = normalizeEmail(body.email);
      if (!isValidEmail(email)) throw new EconomyError("invalid_email", 400);
      if (!isValidPassword(body.password)) throw new EconomyError("weak_password", 400);
      assertTerms(body.acceptedTerms);
      registerLimiter.fail(ip);

      // Instância fria: o e-mail pode já existir no banco.
      if (persist) await persist.hydrateByEmail(eco.store, email);

      let upgradePlayerId: string | null = null;
      if (bearer(c.req.header("Authorization"))) {
        upgradePlayerId = await resolvePlayer(c.req.header("Authorization")).catch(
          () => null,
        );
      }

      const wantedCallsign = normalizeCallsign(body.callsign);
      if (persist && wantedCallsign) {
        if (await persist.isCallsignTaken(wantedCallsign, upgradePlayerId ?? undefined)) {
          throw new EconomyError("callsign_taken", 409);
        }
      }

      const passwordHash = await hashPassword(body.password);
      const result = eco.registerAccount({
        email,
        passwordHash,
        callsign: wantedCallsign,
        upgradePlayerId,
      });

      if (persist) {
        try {
          await persist.persistPlayer(eco.store, result.playerId);
        } catch (e) {
          // Sem persistir a conta sumiria no próximo cold start — desfaz e avisa.
          eco.store.clearCredentials(result.playerId, { callsign: result.prevCallsign });
          if (isUniqueCallsignError(e)) {
            throw new EconomyError("callsign_taken", 409);
          }
          console.error("[afd-api] register persist failed", e);
          throw new EconomyError("persist_failed", 503);
        }
        await afterWrite(result.playerId);
      }
      await tryAcceptance(c, result.playerId, body.acceptedTerms);

      return c.json(
        {
          token: result.token,
          playerId: result.playerId,
          callsign: result.callsign,
          email: result.email,
          wallet: result.wallet,
          upgraded: !result.created,
        },
        201,
      );
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/auth/login", async (c) => {
    try {
      await ensureBoot();
      const ip = clientIp(c.req.raw);
      const body = (await c.req.json().catch(() => ({}))) as {
        email?: unknown;
        password?: unknown;
      };
      const email = normalizeEmail(body.email);
      const password = typeof body.password === "string" ? body.password : "";
      if (!isValidEmail(email) || !password || password.length > PASSWORD_MAX) {
        throw new EconomyError("invalid_credentials", 401);
      }
      if (loginFailures.isBlocked(email) || ipFailures.isBlocked(ip)) {
        throw new EconomyError("rate_limited", 429);
      }

      let account = eco.accountByEmail(email);
      if (!account && persist) {
        await persist.hydrateByEmail(eco.store, email);
        account = eco.accountByEmail(email);
      }

      let ok = false;
      if (account?.passwordHash) {
        ok = await verifyPassword(password, account.passwordHash);
      } else {
        await burnPasswordCheck(password);
      }
      if (!ok || !account) {
        loginFailures.fail(email);
        ipFailures.fail(ip);
        throw new EconomyError("invalid_credentials", 401);
      }

      loginFailures.clear(email);
      await settleCredits(account.playerId);
      return c.json({
        token: account.token,
        playerId: account.playerId,
        callsign: account.callsign,
        email: account.email,
        wallet: eco.store.getWallet(account.playerId),
      });
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/me", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const email = eco.store.accounts.get(playerId)?.email ?? null;
      // Sem resposta do banco, o campo some e o jogo não bloqueia ninguém.
      const legalAccepted = await legal.has(playerId, LEGAL_VERSION).catch((e) => {
        console.warn("[afd-api] legal lookup failed", e);
        return undefined;
      });
      return c.json({ ...eco.getSnapshot(playerId), email, registered: email !== null, legalAccepted });
    } catch (e) {
      return err(c, e);
    }
  });

  /** Aceite de quem já tinha conta ou quando os termos mudam. */
  app.post("/me/legal", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = (await c.req.json().catch(() => null)) as { acceptedTerms?: unknown } | null;
      if (body?.acceptedTerms !== LEGAL_VERSION) throw new EconomyError("terms_required", 400);
      try {
        await saveAcceptance(c, playerId);
      } catch (e) {
        console.error("[afd-api] legal acceptance failed", e);
        throw new EconomyError("persist_failed", 503);
      }
      return c.json({ ok: true });
    } catch (e) {
      return err(c, e);
    }
  });

  /** Troca de callsign pelo Perfil (mesmas regras do cadastro). */
  app.put("/me/callsign", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = (await c.req.json().catch(() => null)) as { callsign?: unknown } | null;
      const wanted = normalizeCallsign(body?.callsign);
      if (persist && wanted && (await persist.isCallsignTaken(wanted, playerId))) {
        throw new EconomyError("callsign_taken", 409);
      }
      const { callsign, prevCallsign } = eco.setCallsign(playerId, body?.callsign);
      if (persist) {
        try {
          await persist.persistCallsign(eco.store, playerId);
        } catch (e) {
          eco.revertCallsign(playerId, prevCallsign);
          if (isUniqueCallsignError(e)) {
            throw new EconomyError("callsign_taken", 409);
          }
          console.error("[afd-api] supabase callsign persist failed", e);
          throw new EconomyError("persist_failed", 503);
        }
      }
      return c.json({ callsign });
    } catch (e) {
      return err(c, e);
    }
  });

  /** Carreira (abates, mísseis, tempo de voo, por modo) e histórico de partidas. */
  app.get("/me/record", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json(eco.getRecord(playerId));
    } catch (e) {
      return err(c, e);
    }
  });

  /** Fim de um voo livre. Não paga: só registra o tempo no ar. */
  app.post("/me/sortie", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = (await c.req.json().catch(() => null)) as {
        matchId?: unknown;
        durationSec?: unknown;
        missiles?: unknown;
        mapId?: unknown;
        aircraftId?: unknown;
      } | null;
      if (!body || typeof body.matchId !== "string") return c.json({ error: "invalid_body" }, 400);
      const aircraftId = isAircraftId(body.aircraftId) ? body.aircraftId : undefined;
      const result = eco.recordFreeFlight(playerId, {
        matchId: body.matchId,
        ...(body.durationSec != null ? { durationSec: Number(body.durationSec) } : {}),
        ...(body.missiles != null ? { missiles: Number(body.missiles) } : {}),
        ...(typeof body.mapId === "string" ? { mapId: body.mapId } : {}),
        ...(aircraftId ? { aircraftId } : {}),
      });
      if (result.recorded) await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  /** Retrato do piloto escolhido no Perfil (id 0..5). */
  app.put("/me/avatar", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = (await c.req.json().catch(() => null)) as { avatarId?: unknown } | null;
      const { avatarId, prevAvatarId } = eco.setAvatar(playerId, body?.avatarId);
      if (persist) {
        try {
          await persist.persistAvatar(eco.store, playerId);
        } catch (e) {
          eco.setAvatar(playerId, prevAvatarId);
          console.error("[afd-api] supabase avatar persist failed", e);
          throw new EconomyError("persist_failed", 503);
        }
      }
      return c.json({ avatarId });
    } catch (e) {
      return err(c, e);
    }
  });

  /** Configurações da tela Config: o cliente manda o objeto inteiro. */
  app.put("/settings", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      const settings = eco.setSettings(playerId, body?.settings);
      if (persist) {
        try {
          await persist.persistSettings(eco.store, playerId);
        } catch (e) {
          console.error("[afd-api] supabase settings persist failed", e);
          return c.json({ error: "persist_failed" }, 503);
        }
      }
      return c.json({ settings });
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/wallet", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json(eco.getSnapshot(playerId).wallet);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/rewards/grant", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.matchId || !body?.mode) {
        return c.json({ error: "invalid_body" }, 400);
      }
      const aircraftId = isAircraftId(body?.aircraftId) ? body.aircraftId : undefined;
      const mode =
        body.mode === "antidrone" ||
        body.mode === "freeflight" ||
        body.mode === "checkpoint" ||
        body.mode === "attack" ||
        body.mode === "targetpractice" ||
        body.mode === "tvt"
          ? body.mode
          : null;
      if (!mode) return c.json({ error: "invalid_mode" }, 400);
      // TvT results come only from the game server (/server/match-result).
      if (mode === "tvt") return c.json({ error: "tvt_server_only" }, 403);
      const result = eco.grantMatchReward(playerId, {
        matchId: String(body.matchId),
        mode,
        won: Boolean(body.won),
        abandoned: Boolean(body.abandoned),
        performanceBonus: Number(body.performanceBonus ?? 0),
        ...(body.kills != null ? { kills: Number(body.kills) } : {}),
        ...(body.timeLeftSec != null ? { timeLeftSec: Number(body.timeLeftSec) } : {}),
        ...(body.mapId != null ? { mapId: String(body.mapId) } : {}),
        ...(body.level != null ? { level: Number(body.level) } : {}),
        ...(body.missiles != null ? { missiles: Number(body.missiles) } : {}),
        ...(body.durationSec != null ? { durationSec: Number(body.durationSec) } : {}),
        ...(body.worldId != null ? { worldId: String(body.worldId) } : {}),
        ...(aircraftId ? { aircraftId } : {}),
        // No client `score`: the server computes every ranking from the result.
      });
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  /**
   * The game server reports a finished TvT match; every player is paid (or
   * fined for leaving) here. Authenticated with GAME_SERVER_SECRET, never with
   * a player token. Each player is keyed on (matchId, playerId): a resent
   * report pays nobody twice.
   */
  app.post("/server/match-result", async (c) => {
    const secret = options?.gameServerSecret ?? process.env.GAME_SERVER_SECRET ?? "";
    if (secret.length < 16) return c.json({ error: "disabled" }, 503);
    if (!sameSecret(bearer(c.req.header("Authorization")), secret)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    try {
      await ensureBoot();
      const report = parseMatchReport(await c.req.json().catch(() => null));
      if (!report) return c.json({ error: "invalid_body" }, 400);
      if (persist) {
        for (const p of report.players) {
          if (!eco.store.accounts.has(p.playerId)) {
            await persist.hydrateByPlayerId(eco.store, p.playerId);
          }
          if (eco.store.accounts.has(p.playerId)) await settleCredits(p.playerId);
        }
      }
      const players = eco.grantServerMatch(report);
      for (const p of players) {
        if (p.status === "paid") await afterWrite(p.playerId);
      }
      return c.json({ matchId: report.matchId, players });
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/hangar/purchase", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      const aircraftId = isAircraftId(body?.aircraftId) ? body.aircraftId : null;
      if (!aircraftId) return c.json({ error: "invalid_aircraft" }, 400);
      const result = eco.purchaseAircraft(playerId, aircraftId);
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  /** Desafios de aeronave: todos os caças, progresso e o desafio em vigor. */
  app.get("/hangar/challenges", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json(eco.getChallenges(playerId));
    } catch (e) {
      return err(c, e);
    }
  });

  /** Marca o desafio que avança nas próximas partidas. */
  app.post("/hangar/challenge", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      const aircraftId = isAircraftId(body?.aircraftId) ? body.aircraftId : null;
      if (!aircraftId) return c.json({ error: "invalid_aircraft" }, 400);
      const result = eco.setActiveChallenge(playerId, aircraftId);
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  /** Primeira sessão: troca o caça inicial (F-22 ↔ F-15) antes de voar. */
  app.post("/hangar/starter", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      const aircraftId = isAircraftId(body?.aircraftId) ? body.aircraftId : null;
      if (!aircraftId) return c.json({ error: "invalid_aircraft" }, 400);
      const result = eco.chooseStarter(playerId, aircraftId);
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/shop/catalog", async (c) => {
    try {
      // Sem conta também vê o catálogo (sem marcar o que já tem).
      const token = bearer(c.req.header("Authorization"));
      const playerId = token ? await resolvePlayer(c.req.header("Authorization")) : null;
      return c.json({
        items: eco.listShop(playerId ?? undefined),
        bundles: eco.listBundles(playerId ?? undefined),
        flags: eco.flags,
      });
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/shop/purchase", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.itemId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.purchaseItem(playerId, String(body.itemId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/shop/bundles/purchase", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.bundleId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.purchaseBundle(playerId, String(body.bundleId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  // ── Vitrine do dia ──
  app.get("/shop/rotation", async (c) => {
    try {
      // Sem conta também vê a vitrine (sem marcar o que já tem).
      const token = bearer(c.req.header("Authorization"));
      const playerId = token ? await resolvePlayer(c.req.header("Authorization")) : null;
      return c.json(eco.listShopRotation(playerId ?? undefined));
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/shop/rotation/purchase", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.offerId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.purchaseRotationOffer(playerId, String(body.offerId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/inventory/equip", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.itemId) return c.json({ error: "invalid_body" }, 400);
      const inventory = eco.equipItem(playerId, String(body.itemId));
      await afterWrite(playerId);
      return c.json({ inventory });
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/inventory/unequip", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      const inventory = eco.unequipKind(playerId, body?.kind);
      await afterWrite(playerId);
      return c.json({ inventory });
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/inventory/decals", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      const decalLoadout = eco.setDecal(
        playerId,
        body?.aircraftId,
        body?.slot,
        body?.itemId ?? null,
      );
      if (persist) await persist.persistDecals(eco.store, playerId);
      return c.json({ decalLoadout });
    } catch (e) {
      return err(c, e);
    }
  });

  // ── Painel de operações (admin) ──
  const admin = createAdminService(eco, {
    db,
    store: options?.admin,
    // Quem salvou já vê a mudança; as outras instâncias releem em até LIVEOPS_TTL_MS.
    refresh: async () => {
      // Uma leitura já em andamento pode ter começado antes da gravação.
      if (liveOpsLoading) await liveOpsLoading;
      liveOpsLoadedAt = -Infinity;
      await refreshLiveOps();
    },
  });

  // Gravação de partida: o jogo só mostra o gravador a quem o admin liberou.
  app.get("/me/recorder", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json({ allowed: await admin.canRecord(playerId) });
    } catch (e) {
      return err(c, e);
    }
  });

  const feedback =
    options?.feedback ?? (db ? new SupabaseFeedbackStore(db) : new MemoryFeedbackStore());
  registerFeedbackRoutes(app, { eco, store: feedback, boot: ensureBoot, resolvePlayer, clientIp });

  registerInstagramRoutes(app, { eco, store: instagram, resolvePlayer });

  registerAdminRoutes(app, {
    eco,
    feedback,
    instagram,
    resolvePlayer,
    // Ficha do piloto: hidrata do banco quem ainda não está na memória.
    ensurePlayer: async (playerId) => {
      if (eco.store.accounts.has(playerId)) return true;
      if (!persist) return false;
      const id = await persist.hydrateByPlayerId(eco.store, playerId);
      return !!id;
    },
    admin,
  });

  // Skins de textura publicadas no painel: o jogo baixa ao abrir.
  // Molduras, emblemas e decalques publicados (inclui inativos para desenhar itens já comprados).
  app.get("/cosmetics", async (c) => {
    await ensureBoot().catch(() => undefined);
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ cosmetics: eco.allPublishedCosmetics() });
  });

  app.get("/skins", async (c) => {
    await ensureBoot().catch(() => undefined);
    c.header("Cache-Control", "public, max-age=60");
    return c.json({ skins: eco.publishedSkins() });
  });

  // Faixa de aviso dos menus: pública (aparece já na tela de login).
  app.get("/banner", async (c) => {
    await ensureBoot().catch(() => undefined);
    c.header("Cache-Control", "public, max-age=30");
    return c.json({ banner: eco.siteBanner() });
  });

  app.get("/flags", (c) => c.json(eco.flags));

  app.get("/telemetry/summary", async (c) => {
    await ensureBoot();
    return c.json(eco.telemetrySummary());
  });

  // ── Eventos ──
  app.get("/events", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json(eco.listEvents(playerId));
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/events/claim", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.eventId || !body?.missionId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.claimEventMission(playerId, String(body.eventId), String(body.missionId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  // ── Caixa de correio ──
  app.get("/mail", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      if (persist) {
        try {
          await persist.loadPlayerMail(eco.store, playerId);
        } catch (e) {
          console.warn("[afd-api] player mail load failed", e);
        }
      }
      return c.json(eco.listMail(playerId));
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/mail/read", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.mailId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.readMail(playerId, String(body.mailId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/mail/claim", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.mailId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.claimMail(playerId, String(body.mailId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/mail/claim-all", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const result = eco.claimAllMail(playerId);
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/operations", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json({
        operations: eco.listOperations(playerId),
        claimable: eco.listOperations(playerId).filter((o) => o.claimable).length,
      });
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/operations/claim", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.defId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.claimOperation(playerId, String(body.defId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/operations/swap", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.defId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.swapOperation(playerId, String(body.defId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  // ── Retorno diário ──
  app.get("/daily", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json(eco.getDaily(playerId));
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/daily/login", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const result = eco.claimDailyLogin(playerId);
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/mastery", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json({
        mastery: eco.getMastery(playerId),
        combatBuff: eco.masteryAffectsCombat(),
      });
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/medals", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json({ medals: eco.listMedals(playerId) });
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/leaderboard", async (c) => {
    await ensureBoot();
    const modeRaw = c.req.query("mode") ?? "checkpoint";
    const mode =
      modeRaw === "antidrone" ||
      modeRaw === "freeflight" ||
      modeRaw === "checkpoint" ||
      modeRaw === "attack" ||
      modeRaw === "targetpractice" ||
      modeRaw === "tvt"
        ? modeRaw
        : "checkpoint";
    let board: string = mode;
    if (mode === "checkpoint") {
      // CheckPoint ranks each course apart: ?course=lv7 or ?course=metropolitan.
      board = `checkpoint:${c.req.query("course") ?? "lv1"}`;
      if (!parseCheckpointBoardKey(board)) return c.json({ error: "invalid_course" }, 400);
    }
    const periodRaw = c.req.query("period") ?? "all";
    if (!isLeaderboardPeriod(periodRaw)) return c.json({ error: "invalid_period" }, 400);
    const limitRaw = Number(c.req.query("limit") ?? 50);
    const limit = Number.isFinite(limitRaw) ? limitRaw : 50;
    // Logged in: the answer also carries the player's own row ("Sua posição").
    // A bad or missing token just leaves it out; the ranking itself is public.
    const playerId = c.req.header("Authorization")
      ? await resolvePlayer(c.req.header("Authorization")).catch(() => null)
      : null;
    const view = eco.leaderboardView(board, periodRaw, playerId, limit);
    // O @ é um extra: se a leitura falhar, o ranking sai sem ele.
    const ids = view.entries.map((e) => e.playerId);
    if (view.me) ids.push(view.me.playerId);
    const handles = await instagram.publicHandles(ids).catch(() => new Map<string, string>());
    const withHandle = <T extends { playerId: string }>(row: T) => {
      const handle = handles.get(row.playerId);
      return handle ? { ...row, instagram: handle } : row;
    };
    return c.json({ mode, ...view, entries: view.entries.map(withHandle), me: view.me && withHandle(view.me) });
  });

  app.get("/shop/premium", async (c) => {
    try {
      const token = bearer(c.req.header("Authorization"));
      const playerId = token ? await resolvePlayer(c.req.header("Authorization")) : null;
      return c.json({
        packs: eco.listDcPacks(playerId ?? undefined),
        items: eco.listPremiumShop(),
        passes: eco.listPassOffers(),
      });
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/payments/stub/checkout", async (c) => {
    try {
      if (checkout.apiKey) return c.json({ error: "checkout_required" }, 410);
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.packId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.stubCheckoutDc(playerId, String(body.packId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/shop/premium/purchase", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.itemId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.purchasePremiumItem(playerId, String(body.itemId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.get("/season", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      return c.json(eco.getSeasonSnapshot(playerId));
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/payments/stub/pass", async (c) => {
    try {
      if (checkout.apiKey) return c.json({ error: "checkout_required" }, 410);
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      if (!body?.offerId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.stubBuyPass(playerId, String(body.offerId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  /** Passe premium pago com Dashi Coins (800 DC, mesmo passe do R$ 24,90). */
  app.post("/season/buy-dc", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json().catch(() => null);
      if (!body?.offerId) return c.json({ error: "invalid_body" }, 400);
      const result = eco.buyPassWithDc(playerId, String(body.offerId));
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/season/claim", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const body = await c.req.json();
      const track = body?.track === "premium" ? "premium" : "free";
      const level = Number(body?.level);
      if (!Number.isFinite(level)) return c.json({ error: "invalid_body" }, 400);
      const result = eco.claimPassReward(playerId, level, track);
      await afterWrite(playerId);
      return c.json(result);
    } catch (e) {
      return err(c, e);
    }
  });

  app.post("/lobby/create", async (c) => {
    try {
      const playerId = await resolvePlayer(c.req.header("Authorization"));
      const account = eco.getAccount(playerId);
      return c.json(eco.createLobby(playerId, account?.callsign ?? "DASHI-1"));
    } catch (e) {
      return err(c, e);
    }
  });

  registerCheckoutRoutes(app, {
    eco,
    orders,
    apiKey: checkout.apiKey,
    handle: checkout.handle,
    webhookUrl: checkout.webhookUrl,
    webOrigin: checkout.webOrigin,
    fetchImpl,
    loadPlayerFresh: async (playerId, orderNsu) => {
      if (!persist) {
        if (!eco.store.accounts.has(playerId)) throw new EconomyError("not_found", 404);
        return;
      }
      releasePlayerCache(eco.store, playerId, orderNsu);
      const id = await persist.hydrateByPlayerId(eco.store, playerId);
      if (!id) throw new EconomyError("not_found", 404);
    },
    readWallet: async (playerId) => {
      if (persist) {
        const row = await persist.readWallet(playerId);
        if (row) return row;
      }
      const wallet = eco.store.getWallet(playerId);
      if (!wallet) throw new EconomyError("not_found", 404);
      return { credits: wallet.credits, dashiCoins: wallet.dashiCoins };
    },
    afterWrite,
    resolvePlayer,
    ensureBoot,
  });

  return { app, eco, persist };
}

function corsOriginAllow(origin: string): string | undefined {
  const fromEnv = (process.env.CORS_ORIGIN ?? process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allow = new Set<string>([
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    ...fromEnv,
  ]);
  if (!origin) return origin;
  if (allow.has(origin)) return origin;
  // Produção e previews deste projeto (não qualquer *.vercel.app).
  if (ALLOWED_VERCEL_ORIGIN.test(origin)) return origin;
  return undefined;
}

const ALLOWED_VERCEL_ORIGIN =
  /^https:\/\/(airforcedashi\.vercel\.app|airforcedashi-[a-z0-9-]+-gabriells-projects-e500fc5c\.vercel\.app)$/i;

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}

/** Constant-time compare, so the secret cannot be guessed byte by byte. */
function sameSecret(given: string, secret: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

const MAX_MATCH_PLAYERS = 8;

/** Validates the game server's report; null when anything is off. */
export function parseMatchReport(raw: unknown): ServerMatchReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.matchId !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(r.matchId)) return null;
  if (r.winner !== 0 && r.winner !== 1 && r.winner !== null) return null;
  if (r.reason !== "kills" && r.reason !== "time" && r.reason !== "forfeit") return null;
  const durationSec = Number(r.durationSec);
  if (!Number.isFinite(durationSec) || durationSec < 0 || durationSec > 3 * 3600) return null;
  if (!Array.isArray(r.players) || !r.players.length || r.players.length > MAX_MATCH_PLAYERS) {
    return null;
  }
  const count = (v: unknown) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 1000 ? n : null;
  };
  const players: ServerMatchReport["players"] = [];
  const seen = new Set<string>();
  for (const raw of r.players) {
    if (!raw || typeof raw !== "object") return null;
    const p = raw as Record<string, unknown>;
    if (typeof p.playerId !== "string" || !p.playerId || p.playerId.length > 64) return null;
    if (seen.has(p.playerId)) return null;
    seen.add(p.playerId);
    if (p.team !== 0 && p.team !== 1) return null;
    const kills = count(p.kills);
    const deaths = count(p.deaths);
    if (kills === null || deaths === null) return null;
    const botKills = p.botKills === undefined ? 0 : count(p.botKills);
    if (botKills === null || botKills > kills) return null;
    const missiles = p.missiles === undefined ? 0 : count(p.missiles);
    if (missiles === null || missiles > 80) return null;
    players.push({
      playerId: p.playerId,
      team: p.team,
      kills,
      deaths,
      abandoned: p.abandoned === true,
      ...(botKills > 0 ? { botKills } : {}),
      ...(missiles > 0 ? { missiles } : {}),
      ...(isAircraftId(p.aircraftId) ? { aircraftId: p.aircraftId } : {}),
    });
  }
  const bots = r.bots === undefined ? 0 : Number(r.bots);
  if (!Number.isInteger(bots) || bots < 0 || bots + players.length > MAX_MATCH_PLAYERS) return null;
  return {
    matchId: r.matchId,
    winner: r.winner,
    reason: r.reason,
    durationSec: Math.round(durationSec),
    ...(bots > 0 ? { bots } : {}),
    players,
  };
}

function bearer(header: string | undefined): string {
  if (!header?.startsWith("Bearer ")) return "";
  return header.slice(7).trim();
}

function err(c: { json: (body: unknown, status?: number) => Response }, e: unknown) {
  if (e instanceof EconomyError) {
    return c.json({ error: e.code }, e.status);
  }
  return c.json({ error: "internal" }, 500);
}
