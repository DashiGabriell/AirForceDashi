import { describe, expect, it } from "vitest";
import { installMoneyShop } from "@afd/economy";
import { createApiApp } from "./app";
import { brlToCents, normalizeHandle } from "./payments/checkout";

const KEY = "inchk_test_key";
const WEBHOOK = "https://airforcedashi.vercel.app/api/payments/infinitepay";

function scriptedFetch(steps: Array<{ match: string; status?: number; json: unknown }>) {
  const calls: Array<{ url: string; body: Record<string, unknown> | null; apiKey: string }> = [];
  let cursor = 0;
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const apiKey = new Headers(init?.headers).get("x-api-key") ?? "";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, body, apiKey });
    const idx = steps.findIndex((step, n) => n >= cursor && url.includes(step.match));
    if (idx < 0) return new Response(JSON.stringify({ error: "no_step" }), { status: 500 });
    cursor = idx + 1;
    const step = steps[idx]!;
    return new Response(JSON.stringify(step.json), {
      status: step.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { impl, calls };
}

function liveApp(fetchImpl: typeof fetch) {
  const created = createApiApp(undefined, {
    persist: null,
    checkout: {
      apiKey: KEY,
      handle: "gabriel-farias-499",
      webhookUrl: WEBHOOK,
      webOrigin: "https://airforcedashi.vercel.app",
      fetchImpl,
    },
  });
  installMoneyShop(created.eco);
  return created;
}

async function buyer(app: ReturnType<typeof liveApp>["app"], eco: ReturnType<typeof liveApp>["eco"]) {
  const auth = await app.request("/auth/guest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ callsign: "PAY1" }),
  });
  const g = (await auth.json()) as { token: string; playerId: string };
  eco.store.setCredentials(g.playerId, "buyer@dashi.test", "hash");
  return g;
}

function headers(token: string, origin = "http://localhost:5173") {
  return {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    origin,
  };
}

describe("brlToCents", () => {
  it("converte os preços da loja para centavos", () => {
    expect(brlToCents(4.9)).toBe(490);
    expect(brlToCents(9.9)).toBe(990);
    expect(brlToCents(19.9)).toBe(1990);
    expect(brlToCents(24.9)).toBe(2490);
    expect(brlToCents(39.9)).toBe(3990);
    expect(brlToCents(79.9)).toBe(7990);
    expect(normalizeHandle("$gabriel-farias-499")).toBe("gabriel-farias-499");
  });
});

describe("InfinitePay checkout", () => {
  it("abre o link, credita uma vez e estorna quando o pagamento deixa de constar", async () => {
    const fetchMock = scriptedFetch([
      { match: "/links", json: { url: "https://checkout.infinitepay.io/gabriel-farias-499/abc" } },
      { match: "/payment_check", json: { success: true, paid: true, amount: 490, capture_method: "pix" } },
      { match: "/payment_check", json: { success: true, paid: false, amount: 490 } },
    ]);
    const { app, eco } = liveApp(fetchMock.impl);
    const g = await buyer(app, eco);

    const opened = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ kind: "dc_pack", packId: "dc_100" }),
    });
    expect(opened.status).toBe(200);
    const openedBody = (await opened.json()) as { url: string; orderNsu: string };
    expect(openedBody.url).toContain("https://checkout.infinitepay.io/");
    expect(JSON.stringify(openedBody)).not.toContain(KEY);

    const link = fetchMock.calls[0]!;
    expect(link.apiKey).toBe(KEY);
    expect(link.body).toMatchObject({
      handle: "gabriel-farias-499",
      order_nsu: openedBody.orderNsu,
      redirect_url: "http://localhost:5173/",
      items: [{ quantity: 1, price: 490, description: "100 Dashi Coins" }],
    });
    expect(link.body?.webhook).toMatchObject({ url: WEBHOOK });

    const hook = await app.request("/payments/infinitepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        invoice_slug: "slug-1",
        transaction_nsu: "tx-1",
        order_nsu: openedBody.orderNsu,
        capture_method: "pix",
      }),
    });
    expect(hook.status).toBe(200);
    expect(eco.store.getWallet(g.playerId)?.dashiCoins).toBe(100);

    const again = await app.request("/payments/infinitepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        invoice_slug: "slug-1",
        transaction_nsu: "tx-1",
        order_nsu: openedBody.orderNsu,
      }),
    });
    expect(again.status).toBe(200);
    expect(eco.store.getWallet(g.playerId)?.dashiCoins).toBe(100);

    const refund = await app.request("/payments/infinitepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        event: "refunded",
        invoice_slug: "slug-1",
        transaction_nsu: "tx-1",
        order_nsu: openedBody.orderNsu,
      }),
    });
    expect(refund.status).toBe(200);
    expect(eco.store.getWallet(g.playerId)?.dashiCoins).toBe(0);
  });

  it("não credita com valor divergente e só entrega quando o pagamento consta", async () => {
    const fetchMock = scriptedFetch([
      { match: "/links", json: { url: "https://checkout.infinitepay.io/gabriel-farias-499/def" } },
      { match: "/payment_check", json: { success: true, paid: true, amount: 100 } },
    ]);
    const { app, eco } = liveApp(fetchMock.impl);
    const g = await buyer(app, eco);
    const opened = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token, "https://evil.example"),
      body: JSON.stringify({ kind: "dc_pack", packId: "dc_100" }),
    });
    const { orderNsu } = (await opened.json()) as { orderNsu: string };
    expect(fetchMock.calls[0]?.body?.redirect_url).toBe("https://airforcedashi.vercel.app/");

    const mismatch = await app.request("/payments/infinitepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoice_slug: "s", transaction_nsu: "t", order_nsu: orderNsu }),
    });
    expect(mismatch.status).toBe(200);
    expect(eco.store.getWallet(g.playerId)?.dashiCoins).toBe(0);
  });

  it("segura o crédito enquanto o pagamento não consta e entrega no aviso seguinte", async () => {
    const fetchMock = scriptedFetch([
      { match: "/links", json: { url: "https://checkout.infinitepay.io/gabriel-farias-499/ghi" } },
      { match: "/payment_check", json: { success: true, paid: false } },
      { match: "/payment_check", json: { success: true, paid: true, amount: 2490, capture_method: "credit_card" } },
    ]);
    const { app, eco } = liveApp(fetchMock.impl);
    const g = await buyer(app, eco);
    const opened = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ kind: "pass", offerId: "premium_pass" }),
    });
    const { orderNsu } = (await opened.json()) as { orderNsu: string };
    expect(fetchMock.calls[0]?.body?.items).toMatchObject([{ price: 2490 }]);

    const early = await app.request("/payments/infinitepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoice_slug: "s", transaction_nsu: "t", order_nsu: orderNsu }),
    });
    expect(early.status).toBe(400);
    expect(eco.getSeasonSnapshot(g.playerId).hasPremium).toBe(false);

    const paid = await app.request("/payments/infinitepay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoice_slug: "s", transaction_nsu: "t", order_nsu: orderNsu }),
    });
    expect(paid.status).toBe(200);
    expect(eco.getSeasonSnapshot(g.playerId).hasPremium).toBe(true);

    const second = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ kind: "pass", offerId: "premium_pass" }),
    });
    expect(second.status).toBe(409);
  });

  it("reaproveita o link pendente e recusa convidado e o checkout de teste", async () => {
    const fetchMock = scriptedFetch([
      { match: "/links", json: { url: "https://checkout.infinitepay.io/gabriel-farias-499/reuse" } },
    ]);
    const { app, eco } = liveApp(fetchMock.impl);
    const g = await buyer(app, eco);
    const first = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ kind: "dc_pack", packId: "dc_250" }),
    });
    const second = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ kind: "dc_pack", packId: "dc_250" }),
    });
    expect((await first.json()) as { url: string }).toEqual(await second.json());
    expect(fetchMock.calls).toHaveLength(1);

    const guest = await app.request("/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ callsign: "GUEST" }),
    });
    const guestToken = ((await guest.json()) as { token: string }).token;
    const denied = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(guestToken),
      body: JSON.stringify({ kind: "dc_pack", packId: "dc_100" }),
    });
    expect(denied.status).toBe(403);

    const stub = await app.request("/payments/stub/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ packId: "dc_100" }),
    });
    expect(stub.status).toBe(410);
    expect(eco.store.getWallet(g.playerId)?.dashiCoins).toBe(0);
  });

  it("confirma na volta do jogador com slug e transaction_nsu", async () => {
    const fetchMock = scriptedFetch([
      { match: "/links", json: { url: "https://checkout.infinitepay.io/gabriel-farias-499/back" } },
      { match: "/payment_check", json: { success: true, paid: true, amount: 490, capture_method: "pix" } },
    ]);
    const { app, eco } = liveApp(fetchMock.impl);
    const g = await buyer(app, eco);
    const opened = await app.request("/payments/checkout", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ kind: "dc_pack", packId: "dc_100" }),
    });
    const { orderNsu } = (await opened.json()) as { orderNsu: string };
    const back = await app.request("/payments/checkout/confirm", {
      method: "POST",
      headers: headers(g.token),
      body: JSON.stringify({ orderNsu, slug: "slug-back", transactionNsu: "tx-back" }),
    });
    expect(back.status).toBe(200);
    const body = (await back.json()) as { status: string; creditedDc: number; wallet: { dashiCoins: number } };
    expect(body.status).toBe("paid");
    expect(body.creditedDc).toBe(100);
    expect(body.wallet.dashiCoins).toBe(100);
  });
});
