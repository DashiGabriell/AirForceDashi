-- AFD — pacotes de skins e cosméticos (comprados com Dashi Coins).
--
-- afd_bundles: cabeçalho do pacote (id kit_<slug>, nome, raridade, preço em DC, ativo).
-- afd_bundle_items: peças publicadas que compõem o pacote, na ordem de exibição.
-- Grava: apps/api (PUT/DELETE /admin/bundles, POST /admin/toggle; service_role).
-- Lê: loadLiveOpsCatalog (apps/api/src/supabase/persist.ts).

create table if not exists public.afd_bundles (
  id text primary key check (id ~ '^kit_[a-z0-9][a-z0-9_-]{1,47}$'),
  name text not null check (length(name) between 2 and 40),
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary')),
  cost_dc integer not null check (cost_dc between 1 and 100000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.afd_bundle_items (
  bundle_id text not null references public.afd_bundles(id) on delete cascade,
  item_id text not null check (length(item_id) between 1 and 60),
  position integer not null check (position >= 0 and position < 8),
  primary key (bundle_id, item_id),
  unique (bundle_id, position)
);

alter table public.afd_bundles enable row level security;
revoke all on table public.afd_bundles from anon, authenticated;
grant all on table public.afd_bundles to service_role;

alter table public.afd_bundle_items enable row level security;
revoke all on table public.afd_bundle_items from anon, authenticated;
grant all on table public.afd_bundle_items to service_role;

notify pgrst, 'reload schema';
