-- AFD — quem pode gravar a partida. O admin libera na página Jogadores do Ops.
-- Linha presente = liberado; apagar a linha = bloqueado.
-- Grava: apps/api (PUT /admin/players/:id/recorder, service_role).

create table if not exists public.afd_recorders (
  player_id text primary key references public.afd_player_accounts(player_id) on delete cascade,
  granted_by text not null default '',
  created_at timestamptz not null default now()
);

alter table public.afd_recorders enable row level security;
revoke all on table public.afd_recorders from anon, authenticated;
grant all on table public.afd_recorders to service_role;

notify pgrst, 'reload schema';
