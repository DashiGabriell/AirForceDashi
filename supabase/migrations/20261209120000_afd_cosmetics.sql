-- AFD — molduras e decalques publicados pelo painel Ops (página Cosméticos).
-- Mesma família das skins (afd_skins): cada linha é um cosmético da loja
-- (kind "frame" | "decal"), com raridade, preço em DC e versão.
--   frame: moldura do retrato do piloto. meta = { "opening": 0.4..0.9 }
--   decal: decalque da aeronave. meta = { "slot": "tail" | "nose" | "fuselage"
--          | "wing_wide" | "wing_square", "tintable": bool }
--          Fica guardado (active = false, fora da loja) até ser aplicado no avião.
-- Arquivos (PNG com transparência + miniatura) vão para o bucket afd-skins,
-- com nome versionado (<id>-v<versão>-<carimbo>.png): editar nunca apaga o
-- arquivo que um jogo aberto ainda usa.
-- Grava: apps/api (POST /admin/cosmetics, service_role). Lê: loadLiveOpsCatalog
-- (apps/api/src/supabase/persist.ts) → GET /cosmetics e /shop/catalog.

create table if not exists public.afd_cosmetics (
  id text primary key check (id ~ '^(frm|dcl)_[a-z0-9][a-z0-9_-]{1,47}$'),
  kind text not null check (kind in ('frame', 'decal')),
  name text not null check (length(name) between 2 and 40),
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary')),
  cost_dc integer not null check (cost_dc between 0 and 100000),
  image_url text not null check (length(image_url) between 1 and 600),
  thumb_url text not null check (length(thumb_url) between 1 and 600),
  version integer not null default 1 check (version >= 1),
  meta jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint afd_cosmetics_prefix check (
    (kind = 'frame' and id like 'frm\_%') or (kind = 'decal' and id like 'dcl\_%')
  )
);

create index if not exists afd_cosmetics_kind_idx on public.afd_cosmetics (kind) where active;

alter table public.afd_cosmetics enable row level security;
revoke all on table public.afd_cosmetics from anon, authenticated;
grant all on table public.afd_cosmetics to service_role;

-- O bucket das skins passa a aceitar PNG (molduras e decalques têm transparência).
update storage.buckets
   set allowed_mime_types = array['image/webp', 'image/png']
 where id = 'afd-skins';

notify pgrst, 'reload schema';
