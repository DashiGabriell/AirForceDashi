-- Pedidos do checkout InfinitePay. A entrega (Coins ou Passe) só acontece
-- depois do payment_check. Acesso só via service_role.

create table if not exists public.afd_checkout_orders (
  order_nsu text primary key,
  player_id text not null
    references public.afd_player_accounts (player_id) on delete cascade,
  kind text not null check (kind in ('dc_pack', 'pass')),
  product_id text not null,
  description text not null,
  price_cents integer not null check (price_cents >= 100),
  dashi_coins integer not null default 0 check (dashi_coins >= 0),
  status text not null default 'pending'
    check (status in ('pending', 'fulfilling', 'paid', 'refunding', 'refunded', 'canceled', 'failed')),
  checkout_url text,
  invoice_slug text,
  transaction_nsu text,
  capture_method text,
  receipt_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists afd_checkout_orders_player_idx
  on public.afd_checkout_orders (player_id, created_at desc);

alter table public.afd_checkout_orders enable row level security;

revoke all on table public.afd_checkout_orders from anon, authenticated;
grant all on table public.afd_checkout_orders to service_role;
