/** InfinitePay Checkout — link, consulta e preço em centavos. A chave não sai do servidor. */

export const DEFAULT_HANDLE = "gabriel-farias-499";
export const DEFAULT_WEB_ORIGIN = "https://airforcedashi.vercel.app";
export const DEFAULT_WEBHOOK_URL = "https://airforcedashi.vercel.app/api/payments/infinitepay";
export const LINKS_URL = "https://api.checkout.infinitepay.io/links";
export const PAYMENT_CHECK_URL = "https://api.checkout.infinitepay.io/payment_check";

const LINK_TTL_MS = 24 * 60 * 60 * 1000;

export class CheckoutGatewayError extends Error {
  constructor(
    readonly code: "checkout_failed" | "checkout_disabled",
    readonly status: number,
  ) {
    super(code);
    this.name = "CheckoutGatewayError";
  }
}

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^\$+/, "");
}

/** R$ 24,90 → 2490. A API da InfinitePay recebe centavos. */
export function brlToCents(priceBrl: number): number {
  const cents = Math.round(priceBrl * 100);
  if (!Number.isSafeInteger(cents) || cents < 100) throw new Error("invalid_price");
  return cents;
}

export interface CheckoutOverrides {
  apiKey?: string;
  handle?: string;
  webhookUrl?: string;
  webOrigin?: string;
}

export function resolveCheckoutConfig(
  overrides?: CheckoutOverrides,
  env: Record<string, string | undefined> = process.env,
) {
  const apiKey = (overrides && "apiKey" in overrides ? overrides.apiKey : env.INFINITYPAY_API_KEY) ?? "";
  const webOrigin = (overrides?.webOrigin || env.PUBLIC_WEB_ORIGIN || DEFAULT_WEB_ORIGIN).replace(/\/$/, "");
  return {
    apiKey: apiKey.trim(),
    handle: normalizeHandle(overrides?.handle || env.INFINITYPAY_HANDLE || DEFAULT_HANDLE),
    webhookUrl: (overrides?.webhookUrl || env.CHECKOUT_WEBHOOK_URL || DEFAULT_WEBHOOK_URL).trim(),
    webOrigin,
  };
}

/** Origem do navegador que pode receber o jogador de volta. A configuração do servidor também vale. */
export function returnOrigin(requestOrigin: string | undefined, fallback: string): string {
  if (requestOrigin && isAllowedReturnOrigin(requestOrigin)) return new URL(requestOrigin).origin;
  try {
    return new URL(fallback).origin;
  } catch {
    return DEFAULT_WEB_ORIGIN;
  }
}

export function isAllowedReturnOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const host = url.hostname;
  if (url.protocol === "http:" && (host === "localhost" || host === "127.0.0.1")) return true;
  if (url.protocol !== "https:") return false;
  if (host === "airforcedashi.vercel.app") return true;
  return /^airforcedashi-[a-z0-9-]+-gabriells-projects-e500fc5c\.vercel\.app$/.test(host);
}

export function buildCheckoutLinkBody(input: {
  handle: string;
  orderNsu: string;
  description: string;
  priceCents: number;
  redirectUrl: string;
  webhookUrl: string;
  customer?: { name: string; email: string };
  now?: number;
}) {
  const expires = new Date((input.now ?? Date.now()) + LINK_TTL_MS).toISOString();
  return {
    handle: input.handle,
    order_nsu: input.orderNsu,
    items: [{ quantity: 1, price: input.priceCents, description: input.description }],
    redirect_url: input.redirectUrl,
    webhook: {
      url: input.webhookUrl,
      events: ["paid", "refunded", "canceled", "payment_failed"],
    },
    ...(input.customer ? { customer: input.customer } : {}),
    options: {
      single_payment: true,
      require_delivery_address: false,
      payment_methods_enabled: ["credit_card", "pix"],
      valid_until: expires,
    },
  };
}

export function checkoutUrlFromResponse(body: unknown): string {
  if (!body || typeof body !== "object") throw new CheckoutGatewayError("checkout_failed", 502);
  const rec = body as Record<string, unknown>;
  const url = rec.url ?? rec.link ?? rec.checkout_url;
  if (typeof url !== "string" || !url.startsWith("https://")) {
    throw new CheckoutGatewayError("checkout_failed", 502);
  }
  return url;
}

export type WebhookEvent = "paid" | "refunded" | "canceled" | "failed" | "unknown";

export function webhookEvent(body: Record<string, unknown>): WebhookEvent {
  const raw = String(body.event ?? body.type ?? body.name ?? "").toLowerCase();
  if (raw.includes("refund")) return "refunded";
  if (raw.includes("cancel")) return "canceled";
  if (raw.includes("fail")) return "failed";
  if (raw.includes("paid") || raw.includes("settled")) return "paid";
  return "unknown";
}

export function proofFromBody(body: Record<string, unknown>) {
  const invoiceSlug = stringField(body.invoice_slug) || stringField(body.slug);
  const transactionNsu = stringField(body.transaction_nsu);
  const orderNsu = stringField(body.order_nsu);
  const captureMethod = stringField(body.capture_method);
  const receiptUrl = stringField(body.receipt_url);
  return {
    orderNsu,
    invoiceSlug,
    transactionNsu,
    captureMethod: captureMethod || null,
    receiptUrl: receiptUrl || null,
  };
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function postJson(
  url: string,
  body: unknown,
  apiKey: string,
  fetchImpl: typeof fetch,
) {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Api-Key": apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, text: text.slice(0, 300) };
}

function gatewayFailure(text: string): CheckoutGatewayError {
  if (text.includes("external_checkout_not_enabled") || text.includes("External checkout is not enabled")) {
    return new CheckoutGatewayError("checkout_disabled", 403);
  }
  return new CheckoutGatewayError("checkout_failed", 502);
}

export async function createCheckoutLink(
  input: Parameters<typeof buildCheckoutLinkBody>[0] & { apiKey: string },
  fetchImpl: typeof fetch,
): Promise<string> {
  const { apiKey, ...bodyInput } = input;
  const result = await postJson(LINKS_URL, buildCheckoutLinkBody(bodyInput), apiKey, fetchImpl);
  if (!result.ok) {
    console.error("[afd-api] infinitepay link", result.status, result.text);
    throw gatewayFailure(result.text);
  }
  return checkoutUrlFromResponse(result.json);
}

export interface PaymentCheck {
  paid: boolean;
  amount: number | null;
  captureMethod: string | null;
}

export async function checkPayment(
  input: { apiKey: string; handle: string; orderNsu: string; transactionNsu: string; slug: string },
  fetchImpl: typeof fetch,
): Promise<PaymentCheck> {
  const result = await postJson(
    PAYMENT_CHECK_URL,
    {
      handle: input.handle,
      order_nsu: input.orderNsu,
      transaction_nsu: input.transactionNsu,
      slug: input.slug,
    },
    input.apiKey,
    fetchImpl,
  );
  if (!result.ok) {
    console.error("[afd-api] infinitepay payment_check", result.status, result.text);
    throw gatewayFailure(result.text);
  }
  const body = (result.json ?? {}) as { success?: boolean; paid?: boolean; amount?: number; capture_method?: string };
  return {
    paid: body.paid === true && body.success !== false,
    amount: typeof body.amount === "number" ? body.amount : null,
    captureMethod: typeof body.capture_method === "string" ? body.capture_method : null,
  };
}
