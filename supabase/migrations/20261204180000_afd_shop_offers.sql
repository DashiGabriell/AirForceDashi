-- AFD — vitrine do dia (loja rotativa): ofertas agendadas.
-- Sem linhas, a vitrine é sorteada todo dia (UTC) do catálogo, com desconto
-- (packages/economy/src/shop.ts). Uma linha ao vivo (now() em
-- [starts_at, ends_at)) entra antes do sorteio, com o desconto dela; o preço
-- cobrado é sempre recalculado no servidor a partir do preço cheio.
-- item_id: um cosmético de créditos (ITEM_CATALOG) ou premium (PREMIUM_CATALOG);
-- item desconhecido é ignorado. Até 4 ofertas por vez.
-- Consome: apps/api/src/supabase/persist.ts (loadLiveOpsCatalog)
--
-- Exemplo — Skin Meia-Noite pela metade no fim de semana, em destaque:
--   insert into afd_shop_offers (id, item_id, discount_pct, starts_at, ends_at, featured)
--   values ('wknd_midnight', 'skin_midnight', 50,
--           '2026-12-11T00:00:00Z', '2026-12-14T00:00:00Z', true);

create table if not exists public.afd_shop_offers (
  id text primary key,
  item_id text not null check (length(item_id) between 1 and 60),
  discount_pct integer not null check (discount_pct between 5 and 80),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  featured boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);

create index if not exists afd_shop_offers_window_idx on public.afd_shop_offers (ends_at) where active;

alter table public.afd_shop_offers enable row level security;
revoke all on table public.afd_shop_offers from anon, authenticated;
grant all on table public.afd_shop_offers to service_role;

notify pgrst, 'reload schema';
