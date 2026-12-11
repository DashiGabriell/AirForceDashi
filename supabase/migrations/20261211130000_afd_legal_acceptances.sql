-- AFD — prova do aceite dos termos: quem, qual versão, quando, de onde.
-- Consome: apps/api/src/supabase/legal.ts (service_role).

create table if not exists public.afd_legal_acceptances (
  player_id text not null references public.afd_player_accounts(player_id) on delete cascade,
  version text not null,
  accepted_at timestamptz not null default now(),
  ip text not null default '',
  user_agent text not null default '',
  primary key (player_id, version)
);

alter table public.afd_legal_acceptances enable row level security;
revoke all on table public.afd_legal_acceptances from anon, authenticated;
grant all on table public.afd_legal_acceptances to service_role;

notify pgrst, 'reload schema';
