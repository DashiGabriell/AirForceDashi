-- AFD — @ do Instagram do piloto (opcional, oculto por padrão, sem verificação)
-- e as denúncias de @ indevido, tratadas na página Instagram do Ops.
-- Consome: apps/api/src/supabase/instagram.ts (service_role).

create table if not exists public.afd_player_instagram (
  player_id text primary key references public.afd_player_accounts(player_id) on delete cascade,
  handle text not null check (handle ~ '^[a-z0-9._]{1,30}$'),
  is_public boolean not null default false,
  blocked boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.afd_instagram_reports (
  player_id text not null references public.afd_player_accounts(player_id) on delete cascade,
  reporter_id text not null references public.afd_player_accounts(player_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (player_id, reporter_id)
);

alter table public.afd_player_instagram enable row level security;
alter table public.afd_instagram_reports enable row level security;
revoke all on table public.afd_player_instagram from anon, authenticated;
revoke all on table public.afd_instagram_reports from anon, authenticated;
grant all on table public.afd_player_instagram to service_role;
grant all on table public.afd_instagram_reports to service_role;

notify pgrst, 'reload schema';
