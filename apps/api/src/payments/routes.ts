import { EconomyError, type EconomyService } from "@afd/economy";
import type { Hono } from "hono";
import {
  CheckoutGatewayError,
  brlToCents,
  checkPayment,
  createCheckoutLink,
  proofFromBody,
  returnOrigin,
  webhookEvent,
  type WebhookEvent,
} from "./checkout";
import type { CheckoutOrder, CheckoutOrderStore } from "./orders";

const REUSE_MS = 30 * 60 * 1000;
const CREATE_WINDOW_MS = 10 * 60 * 1000;
const CREATE_MAX = 8;

export interface CheckoutRouteDeps {
  eco: EconomyService;
  orders: CheckoutOrderStore;
  apiKey: string;
  handle: string;
  webhookUrl: string;
  webOrigin: string;
  fetchImpl: typeof fetch;
  /** Recarrega o jogador do banco antes de creditar. Sem banco, não faz nada. */
  loadPlayerFresh: (playerId: string, orderNsu: string) => Promise<void>;
  readWallet: (playerId: string) => Promise<{ credits: number; dashiCoins: number }>;
  afterWrite: (playerId: string) => Promise<void>;
  resolvePlayer: (authHeader: string | undefined) => Promise<string>;
  ensureBoot: () => Promise<void>;
}

type Wallet = { credits: number; dashiCoins: number };

type Settled =
  | { http: 200; outcome: "paid"; already: boolean; creditedDc: number; delivered: boolean; wallet: Wallet }
  | { http: 200; outcome: "pending"; wallet: Wallet | null }
  | { http: 200; outcome: "ignored" }
  | { http: 400; outcome: "retry" };

export function registerCheckoutRoutes(app: Hono, deps: CheckoutRouteDeps) {
  const creates = new Map<string, number[]>();

  app.post("/payments/checkout", async (c) => {
    try {
      if (!deps.apiKey) return c.json({ error: "checkout_unconfigured" }, 503);
      const playerId = await deps.resolvePlayer(c.req.header("Authorization"));
      const account = deps.eco.getAccount(playerId);
      if (!account?.email) return c.json({ error: "account_required" }, 403);
      const body = (await c.req.json().catch(() => null)) as { kind?: string; packId?: string; offerId?: string } | null;
      const kind = body?.kind === "pass" ? "pass" : body?.kind === "dc_pack" ? "dc_pack" : null;
      const productId = kind === "pass" ? String(body?.offerId ?? "") : String(body?.packId ?? "");
      if (!kind || !productId) return c.json({ error: "invalid_body" }, 400);

      const reusable = await deps.orders.findReusable(
        playerId,
        kind,
        productId,
        new Date(Date.now() - REUSE_MS).toISOString(),
      );
      if (reusable?.checkoutUrl) return c.json({ url: reusable.checkoutUrl, orderNsu: reusable.orderNsu });
      if (tooMany(creates, playerId)) return c.json({ error: "checkout_limited" }, 429);

      const quote = deps.eco.quoteBrlCheckout(playerId, kind, productId);
      const priceCents = brlToCents(quote.priceBrl);
      const now = new Date().toISOString();
      const orderNsu = `ord_${crypto.randomUUID()}`;
      const order: CheckoutOrder = {
        orderNsu,
        playerId,
        kind,
        productId,
        description: quote.description,
        priceCents,
        dashiCoins: quote.dashiCoins,
        status: "pending",
        checkoutUrl: null,
        invoiceSlug: null,
        transactionNsu: null,
        captureMethod: null,
        receiptUrl: null,
        createdAt: now,
        updatedAt: now,
        paidAt: null,
      };
      await deps.orders.insert(order);
      const origin = returnOrigin(c.req.header("origin"), deps.webOrigin);
      try {
        const url = await createCheckoutLink(
          {
            apiKey: deps.apiKey,
            handle: deps.handle,
            orderNsu,
            description: quote.description,
            priceCents,
            redirectUrl: `${origin}/`,
            webhookUrl: deps.webhookUrl,
            customer: { name: account.callsign, email: account.email },
          },
          deps.fetchImpl,
        );
        await deps.orders.update(orderNsu, { checkoutUrl: url });
        return c.json({ url, orderNsu });
      } catch (e) {
        await deps.orders.update(orderNsu, { status: "failed" }).catch(() => undefined);
        throw e;
      }
    } catch (e) {
      return checkoutErr(c, e);
    }
  });

  app.post("/payments/checkout/confirm", async (c) => {
    try {
      if (!deps.apiKey) return c.json({ error: "checkout_unconfigured" }, 503);
      const playerId = await deps.resolvePlayer(c.req.header("Authorization"));
      const body = (await c.req.json().catch(() => null)) as {
        orderNsu?: string;
        slug?: string;
        transactionNsu?: string;
      } | null;
      const orderNsu = String(body?.orderNsu ?? "");
      const slug = String(body?.slug ?? "");
      const transactionNsu = String(body?.transactionNsu ?? "");
      if (!orderNsu || !slug || !transactionNsu) return c.json({ error: "invalid_body" }, 400);
      const order = await deps.orders.get(orderNsu);
      if (!order || order.playerId !== playerId) return c.json({ error: "not_found" }, 404);
      const settled = await settle(deps, order, {
        invoiceSlug: slug,
        transactionNsu,
        captureMethod: null,
        receiptUrl: null,
      }, "paid", false);
      if (settled.outcome === "paid") return c.json(confirmBody(order, settled));
      const wallet = "wallet" in settled && settled.wallet
        ? settled.wallet
        : await deps.readWallet(playerId).catch(() => ({ credits: 0, dashiCoins: 0 }));
      return c.json({
        ok: true as const,
        status: "pending" as const,
        kind: order.kind,
        productId: order.productId,
        creditedDc: 0,
        already: false,
        delivered: false,
        wallet,
      });
    } catch (e) {
      return checkoutErr(c, e);
    }
  });

  app.post("/payments/infinitepay", async (c) => {
    try {
      await deps.ensureBoot();
      const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return c.json({ ok: false }, 400);
      const proof = proofFromBody(body);
      if (!proof.orderNsu) return c.json({ ok: false }, 400);
      const order = await deps.orders.get(proof.orderNsu);
      if (!order) {
        console.warn("[afd-api] checkout webhook unknown order", proof.orderNsu);
        return c.json({ ok: true });
      }
      const event = webhookEvent(body);
      if (!proof.invoiceSlug || !proof.transactionNsu) {
        if ((event === "canceled" || event === "failed") && order.status === "pending") {
          await deps.orders.update(order.orderNsu, { status: event === "canceled" ? "canceled" : "failed" });
        }
        return c.json({ ok: true });
      }
      const settled = await settle(
        deps,
        order,
        {
          invoiceSlug: proof.invoiceSlug,
          transactionNsu: proof.transactionNsu,
          captureMethod: proof.captureMethod,
          receiptUrl: proof.receiptUrl,
        },
        event,
        event === "paid" || event === "unknown",
      );
      return c.json({ ok: settled.http === 200 }, settled.http);
    } catch (e) {
      console.error("[afd-api] checkout webhook", e instanceof Error ? e.message : e);
      return c.json({ ok: false }, 400);
    }
  });
}

function confirmBody(order: CheckoutOrder, settled: Settled) {
  const wallet = settled.http === 200 && "wallet" in settled && settled.wallet
    ? settled.wallet
    : { credits: 0, dashiCoins: 0 };
  if (settled.http === 200 && settled.outcome === "paid") {
    return {
      ok: true as const,
      status: "paid" as const,
      kind: order.kind,
      productId: order.productId,
      creditedDc: settled.creditedDc,
      already: settled.already,
      delivered: settled.delivered,
      wallet,
    };
  }
  return {
    ok: true as const,
    status: order.status === "paid" ? "paid" as const : "pending" as const,
    kind: order.kind,
    productId: order.productId,
    creditedDc: 0,
    already: false,
    delivered: false,
    wallet,
  };
}

async function settle(
  deps: CheckoutRouteDeps,
  order: CheckoutOrder,
  proof: { invoiceSlug: string; transactionNsu: string; captureMethod: string | null; receiptUrl: string | null },
  event: WebhookEvent,
  unpaidIsRetry: boolean,
): Promise<Settled> {
  if (order.status === "refunded") return { http: 200, outcome: "ignored" };
  if (order.status === "paid" && event !== "refunded") {
    const wallet = await deps.readWallet(order.playerId);
    return {
      http: 200,
      outcome: "paid",
      already: true,
      creditedDc: order.kind === "dc_pack" ? order.dashiCoins : 0,
      delivered: true,
      wallet,
    };
  }

  const check = await checkPayment(
    {
      apiKey: deps.apiKey,
      handle: deps.handle,
      orderNsu: order.orderNsu,
      transactionNsu: proof.transactionNsu,
      slug: proof.invoiceSlug,
    },
    deps.fetchImpl,
  );
  const captureMethod = check.captureMethod ?? proof.captureMethod;

  if (check.paid && check.amount !== order.priceCents) {
    console.error("[afd-api] checkout amount mismatch", order.orderNsu, check.amount, order.priceCents);
    await deps.orders.transition(order.orderNsu, ["pending", "canceled", "failed", "fulfilling"], "failed", {
      invoiceSlug: proof.invoiceSlug,
      transactionNsu: proof.transactionNsu,
      captureMethod,
      receiptUrl: proof.receiptUrl,
    });
    return { http: 200, outcome: "ignored" };
  }

  if (!check.paid) {
    if (event === "refunded" && (order.status === "paid" || order.status === "refunding")) {
      return reverse(deps, order, proof, captureMethod);
    }
    if ((event === "canceled" || event === "failed") && order.status === "pending") {
      await deps.orders.update(order.orderNsu, {
        status: event === "canceled" ? "canceled" : "failed",
        invoiceSlug: proof.invoiceSlug,
        transactionNsu: proof.transactionNsu,
        captureMethod,
        receiptUrl: proof.receiptUrl,
      });
    }
    if (unpaidIsRetry) return { http: 400, outcome: "retry" };
    const wallet = await deps.readWallet(order.playerId).catch(() => null);
    return { http: 200, outcome: "pending", wallet };
  }

  const claimed = await deps.orders.transition(
    order.orderNsu,
    ["pending", "canceled", "failed", "fulfilling"],
    "fulfilling",
    {
      invoiceSlug: proof.invoiceSlug,
      transactionNsu: proof.transactionNsu,
      captureMethod,
      receiptUrl: proof.receiptUrl,
    },
  );
  if (!claimed) {
    const current = await deps.orders.get(order.orderNsu);
    if (current?.status === "paid") {
      const wallet = await deps.readWallet(order.playerId);
      return {
        http: 200,
        outcome: "paid",
        already: true,
        creditedDc: order.kind === "dc_pack" ? order.dashiCoins : 0,
        delivered: true,
        wallet,
      };
    }
    return { http: 400, outcome: "retry" };
  }

  try {
    await deps.loadPlayerFresh(order.playerId, order.orderNsu);
    const result = deps.eco.fulfillPaidCheckout(order.playerId, order);
    await deps.afterWrite(order.playerId);
    await deps.orders.update(order.orderNsu, {
      status: "paid",
      paidAt: new Date().toISOString(),
      invoiceSlug: proof.invoiceSlug,
      transactionNsu: proof.transactionNsu,
      captureMethod,
      receiptUrl: proof.receiptUrl,
    });
    console.info("[afd-api] checkout paid", order.orderNsu, order.kind, order.productId);
    return {
      http: 200,
      outcome: "paid",
      already: result.already,
      creditedDc: result.creditedDc,
      delivered: result.delivered,
      wallet: { credits: result.wallet.credits, dashiCoins: result.wallet.dashiCoins },
    };
  } catch (e) {
    await deps.orders.update(order.orderNsu, { status: "pending" }).catch(() => undefined);
    throw e;
  }
}

async function reverse(
  deps: CheckoutRouteDeps,
  order: CheckoutOrder,
  proof: { invoiceSlug: string; transactionNsu: string; receiptUrl: string | null },
  captureMethod: string | null,
): Promise<Settled> {
  const claimed = await deps.orders.transition(order.orderNsu, ["paid", "refunding"], "refunding", {
    invoiceSlug: proof.invoiceSlug,
    transactionNsu: proof.transactionNsu,
    captureMethod,
    receiptUrl: proof.receiptUrl,
  });
  if (!claimed) {
    const current = await deps.orders.get(order.orderNsu);
    if (current?.status === "refunded") return { http: 200, outcome: "ignored" };
    return { http: 400, outcome: "retry" };
  }
  try {
    await deps.loadPlayerFresh(order.playerId, order.orderNsu);
    const result = deps.eco.reversePaidCheckout(order.playerId, order);
    await deps.afterWrite(order.playerId);
    await deps.orders.update(order.orderNsu, { status: "refunded" });
    if (!result.reversed) {
      console.error("[afd-api] checkout refund without clawback", order.orderNsu);
    }
    return { http: 200, outcome: "ignored" };
  } catch (e) {
    await deps.orders.update(order.orderNsu, { status: "paid" }).catch(() => undefined);
    throw e;
  }
}

function tooMany(creates: Map<string, number[]>, playerId: string): boolean {
  const now = Date.now();
  const recent = (creates.get(playerId) ?? []).filter((t) => now - t < CREATE_WINDOW_MS);
  if (recent.length >= CREATE_MAX) {
    creates.set(playerId, recent);
    return true;
  }
  recent.push(now);
  creates.set(playerId, recent);
  return false;
}

function checkoutErr(c: { json: (body: unknown, status?: number) => Response }, e: unknown) {
  if (e instanceof EconomyError) return c.json({ error: e.code }, e.status);
  if (e instanceof CheckoutGatewayError) return c.json({ error: e.code }, e.status);
  if (e instanceof Error && e.message === "invalid_price") return c.json({ error: "invalid_price" }, 400);
  console.error("[afd-api] checkout", e instanceof Error ? e.message : e);
  return c.json({ error: "internal" }, 500);
}
