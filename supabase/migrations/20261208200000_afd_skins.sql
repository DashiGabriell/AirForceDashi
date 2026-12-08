-- AFD — skins de textura publicadas pelo painel Ops (aba Skins).
-- Cada linha é um cosmético da loja (kind "skin") preso a uma aeronave
-- (valor do enum Aircraft, 0..20). Comprar coloca o id no inventário; o jogo
-- só mostra no hangar a skin que o jogador tem.
-- Arquivos (textura WebP 2048 + miniatura) ficam no bucket público afd-skins,
-- com nome versionado (<id>-<carimbo>.webp): uma edição nunca apaga a anterior
-- de quem ainda está com o jogo aberto.
-- Grava: apps/api (POST /admin/skins, service_role). Lê: loadLiveOpsCatalog
-- (apps/api/src/supabase/persist.ts) → GET /skins e /shop/catalog.

create table if not exists public.afd_skins (
  id text primary key check (id ~ '^skin_[a-z0-9][a-z0-9_-]{1,47}$'),
  aircraft integer not null check (aircraft between 0 and 20),
  name text not null check (length(name) between 2 and 40),
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary')),
  cost_dc integer not null check (cost_dc between 0 and 100000),
  texture_url text not null check (length(texture_url) between 1 and 600),
  thumb_url text not null check (length(thumb_url) between 1 and 600),
  -- Projeto da ferramenta de skins (skins/data/projects/<id>), só referência.
  project_id text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists afd_skins_aircraft_idx on public.afd_skins (aircraft) where active;

alter table public.afd_skins enable row level security;
revoke all on table public.afd_skins from anon, authenticated;
grant all on table public.afd_skins to service_role;

-- Bucket público (leitura por URL); só a API (service_role) grava.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('afd-skins', 'afd-skins', true, 6291456, array['image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

notify pgrst, 'reload schema';
