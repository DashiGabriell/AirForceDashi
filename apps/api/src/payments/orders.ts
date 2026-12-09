import type { AfdSupabase } from "../supabase/client";

export type CheckoutKind = "dc_pack" | "pass";

export type CheckoutStatus =
  | "pending"
  | "fulfilling"
  | "paid"
  | "refunding"
  | "refunded"
  | "canceled"
  | "failed";

export interface CheckoutOrder {
  orderNsu: string;
  playerId: string;
  kind: CheckoutKind;
  productId: string;
  description: string;
  priceCents: number;
  dashiCoins: number;
  status: CheckoutStatus;
  checkoutUrl: string | null;
  invoiceSlug: string | null;
  transactionNsu: string | null;
  captureMethod: string | null;
  receiptUrl: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
}

export interface CheckoutOrderStore {
  insert(order: CheckoutOrder): Promise<void>;
  get(orderNsu: string): Promise<CheckoutOrder | null>;
  findReusable(
    playerId: string,
    kind: CheckoutKind,
    productId: string,
    newerThanIso: string,
  ): Promise<CheckoutOrder | null>;
  /**
   * Muda o status se o atual está em `from`.
   * `fulfilling` e `refunding` só entram se a linha estiver parada há `staleMs`
   * (o worker anterior caiu no meio).
   */
  transition(
    orderNsu: string,
    from: CheckoutStatus[],
    to: CheckoutStatus,
    patch?: Partial<CheckoutOrder>,
    staleMs?: number,
  ): Promise<CheckoutOrder | null>;
  update(orderNsu: string, patch: Partial<CheckoutOrder>): Promise<CheckoutOrder | null>;
}

const STALE_LOCK_MS = 20_000;

export class MemoryCheckoutOrders implements CheckoutOrderStore {
  private readonly rows = new Map<string, CheckoutOrder>();

  async insert(order: CheckoutOrder): Promise<void> {
    if (this.rows.has(order.orderNsu)) throw new Error("checkout_duplicate");
    this.rows.set(order.orderNsu, { ...order });
  }

  async get(orderNsu: string): Promise<CheckoutOrder | null> {
    const row = this.rows.get(orderNsu);
    return row ? { ...row } : null;
  }

  async findReusable(playerId: string, kind: CheckoutKind, productId: string, newerThanIso: string) {
    const min = Date.parse(newerThanIso);
    let best: CheckoutOrder | null = null;
    for (const row of this.rows.values()) {
      if (row.playerId !== playerId || row.kind !== kind || row.productId !== productId) continue;
      if (row.status !== "pending" || !row.checkoutUrl) continue;
      if (Date.parse(row.createdAt) <= min) continue;
      if (!best || row.createdAt > best.createdAt) best = row;
    }
    return best ? { ...best } : null;
  }

  async transition(
    orderNsu: string,
    from: CheckoutStatus[],
    to: CheckoutStatus,
    patch: Partial<CheckoutOrder> = {},
    staleMs = STALE_LOCK_MS,
  ): Promise<CheckoutOrder | null> {
    const row = this.rows.get(orderNsu);
    if (!row || !from.includes(row.status)) return null;
    if ((row.status === "fulfilling" || row.status === "refunding") && Date.now() - Date.parse(row.updatedAt) < staleMs) {
      return null;
    }
    const next = applyPatch(row, { ...patch, status: to });
    this.rows.set(orderNsu, next);
    return { ...next };
  }

  async update(orderNsu: string, patch: Partial<CheckoutOrder>): Promise<CheckoutOrder | null> {
    const row = this.rows.get(orderNsu);
    if (!row) return null;
    const next = applyPatch(row, patch);
    this.rows.set(orderNsu, next);
    return { ...next };
  }
}

function applyPatch(row: CheckoutOrder, patch: Partial<CheckoutOrder>): CheckoutOrder {
  return {
    ...row,
    ...patch,
    orderNsu: row.orderNsu,
    playerId: row.playerId,
    kind: row.kind,
    productId: row.productId,
    priceCents: row.priceCents,
    dashiCoins: row.dashiCoins,
    updatedAt: new Date().toISOString(),
  };
}

interface CheckoutRow {
  order_nsu: string;
  player_id: string;
  kind: CheckoutKind;
  product_id: string;
  description: string;
  price_cents: number;
  dashi_coins: number;
  status: CheckoutStatus;
  checkout_url: string | null;
  invoice_slug: string | null;
  transaction_nsu: string | null;
  capture_method: string | null;
  receipt_url: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}

function fromRow(row: CheckoutRow): CheckoutOrder {
  return {
    orderNsu: row.order_nsu,
    playerId: row.player_id,
    kind: row.kind,
    productId: row.product_id,
    description: row.description,
    priceCents: row.price_cents,
    dashiCoins: row.dashi_coins,
    status: row.status,
    checkoutUrl: row.checkout_url,
    invoiceSlug: row.invoice_slug,
    transactionNsu: row.transaction_nsu,
    captureMethod: row.capture_method,
    receiptUrl: row.receipt_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    paidAt: row.paid_at,
  };
}

function toInsert(order: CheckoutOrder): CheckoutRow {
  return {
    order_nsu: order.orderNsu,
    player_id: order.playerId,
    kind: order.kind,
    product_id: order.productId,
    description: order.description,
    price_cents: order.priceCents,
    dashi_coins: order.dashiCoins,
    status: order.status,
    checkout_url: order.checkoutUrl,
    invoice_slug: order.invoiceSlug,
    transaction_nsu: order.transactionNsu,
    capture_method: order.captureMethod,
    receipt_url: order.receiptUrl,
    created_at: order.createdAt,
    updated_at: order.updatedAt,
    paid_at: order.paidAt,
  };
}

function toRowPatch(patch: Partial<CheckoutOrder>): Record<string, unknown> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status) row.status = patch.status;
  if (patch.description !== undefined) row.description = patch.description;
  if (patch.checkoutUrl !== undefined) row.checkout_url = patch.checkoutUrl;
  if (patch.invoiceSlug !== undefined) row.invoice_slug = patch.invoiceSlug;
  if (patch.transactionNsu !== undefined) row.transaction_nsu = patch.transactionNsu;
  if (patch.captureMethod !== undefined) row.capture_method = patch.captureMethod;
  if (patch.receiptUrl !== undefined) row.receipt_url = patch.receiptUrl;
  if (patch.paidAt !== undefined) row.paid_at = patch.paidAt;
  return row;
}

export class SupabaseCheckoutOrders implements CheckoutOrderStore {
  constructor(private readonly db: AfdSupabase) {}

  async insert(order: CheckoutOrder): Promise<void> {
    const { error } = await this.db.from("afd_checkout_orders").insert(toInsert(order));
    if (error) throw new Error(`checkout_insert: ${error.message}`);
  }

  async get(orderNsu: string): Promise<CheckoutOrder | null> {
    const { data, error } = await this.db
      .from("afd_checkout_orders")
      .select("*")
      .eq("order_nsu", orderNsu)
      .maybeSingle();
    if (error) throw new Error(`checkout_get: ${error.message}`);
    return data ? fromRow(data as CheckoutRow) : null;
  }

  async findReusable(playerId: string, kind: CheckoutKind, productId: string, newerThanIso: string) {
    const { data, error } = await this.db
      .from("afd_checkout_orders")
      .select("*")
      .eq("player_id", playerId)
      .eq("kind", kind)
      .eq("product_id", productId)
      .eq("status", "pending")
      .gt("created_at", newerThanIso)
      .not("checkout_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) throw new Error(`checkout_reuse: ${error.message}`);
    const row = (data?.[0] ?? null) as CheckoutRow | null;
    return row ? fromRow(row) : null;
  }

  async transition(
    orderNsu: string,
    from: CheckoutStatus[],
    to: CheckoutStatus,
    patch: Partial<CheckoutOrder> = {},
    staleMs = STALE_LOCK_MS,
  ): Promise<CheckoutOrder | null> {
    const rowPatch = toRowPatch({ ...patch, status: to });
    const immediate = from.filter((s) => s !== "fulfilling" && s !== "refunding");
    if (immediate.length) {
      const { data, error } = await this.db
        .from("afd_checkout_orders")
        .update(rowPatch)
        .eq("order_nsu", orderNsu)
        .in("status", immediate)
        .select("*");
      if (error) throw new Error(`checkout_transition: ${error.message}`);
      const row = (data?.[0] ?? null) as CheckoutRow | null;
      if (row) return fromRow(row);
    }
    const stale = from.filter((s) => s === "fulfilling" || s === "refunding");
    if (!stale.length) return null;
    const cutoff = new Date(Date.now() - staleMs).toISOString();
    const { data, error } = await this.db
      .from("afd_checkout_orders")
      .update(rowPatch)
      .eq("order_nsu", orderNsu)
      .in("status", stale)
      .lt("updated_at", cutoff)
      .select("*");
    if (error) throw new Error(`checkout_transition: ${error.message}`);
    const row = (data?.[0] ?? null) as CheckoutRow | null;
    return row ? fromRow(row) : null;
  }

  async update(orderNsu: string, patch: Partial<CheckoutOrder>): Promise<CheckoutOrder | null> {
    const { data, error } = await this.db
      .from("afd_checkout_orders")
      .update(toRowPatch(patch))
      .eq("order_nsu", orderNsu)
      .select("*");
    if (error) throw new Error(`checkout_update: ${error.message}`);
    const row = (data?.[0] ?? null) as CheckoutRow | null;
    return row ? fromRow(row) : null;
  }
}
