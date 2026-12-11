-- AFD — faixa de aviso no topo dos menus ("BETA"), editada no painel Ops.
-- Uma linha só (id = 1); o formato de `config` é o SiteBanner de
-- packages/economy/src/banner.ts (validado na API antes de gravar).
-- Grava: apps/api (PUT /admin/banner; service_role).
-- Lê: loadLiveOpsCatalog (apps/api/src/supabase/persist.ts) → GET /banner.

create table if not exists public.afd_site_banner (
  id integer primary key check (id = 1),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.afd_site_banner enable row level security;
revoke all on table public.afd_site_banner from anon, authenticated;
grant all on table public.afd_site_banner to service_role;

notify pgrst, 'reload schema';
