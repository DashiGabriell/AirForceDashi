-- AFD — itens da loja editáveis no painel Ops (página "Itens da loja") e
-- acabamento das skins de textura.
--
-- afd_shop_items: só o que o painel mudou num item do código (ITEM_CATALOG,
-- PREMIUM_CATALOG e DC_PACKS em packages/economy). Coluna nula = valor do
-- código; apagar a linha restaura o padrão. active = false tira da loja (quem
-- já comprou continua com o item).
-- Grava: apps/api (PUT/DELETE /admin/shop-items, POST /admin/toggle; service_role).
-- Lê: loadLiveOpsCatalog (apps/api/src/supabase/persist.ts).

create table if not exists public.afd_shop_items (
  id text primary key check (length(id) between 1 and 60),
  name text check (name is null or length(name) between 2 and 40),
  rarity text check (rarity is null or rarity in ('common', 'rare', 'epic', 'legendary')),
  cost_dc integer check (cost_dc is null or cost_dc between 0 and 100000),
  -- Pacotes de Dashi Coin: quantidade entregue e preço em reais.
  dashi_coins integer check (dashi_coins is null or dashi_coins between 1 and 100000),
  price_brl numeric(8, 2) check (price_brl is null or price_brl between 0.5 and 2000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.afd_shop_items enable row level security;
revoke all on table public.afd_shop_items from anon, authenticated;
grant all on table public.afd_shop_items to service_role;

-- Acabamento da pintura (fosco, acetinado, brilhante, metálico). Nulo = o do modelo.
alter table public.afd_skins
  add column if not exists finish text
  check (finish is null or finish in ('matte', 'satin', 'gloss', 'metallic'));

notify pgrst, 'reload schema';
