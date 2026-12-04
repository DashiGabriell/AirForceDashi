-- AFD — caixa de correio (comunicados, compensações, presentes, recompensas de evento).
-- Uma linha com player_id = null vale para TODOS os jogadores (broadcast); com
-- player_id, só para aquele jogador. O estado por jogador (lida/resgatada) fica
-- em afd_player_blob.mail. Resgate é idempotente (grant `mail_<id>_<player>`).
-- Consome: apps/api/src/supabase/persist.ts (loadBroadcastMail, loadPlayerMail, persistPlayer)
--          packages/economy/src/mail.ts (sanitizeMail, regras de visibilidade)
--
-- Exemplo — compensação para todos que já tinham conta em 04/12, vale 7 dias:
--   insert into afd_mail (kind, title, body, rewards, starts_at, expires_at)
--   values ('compensation', 'Desculpe pela instabilidade',
--           'Servidores fora do ar por 2h. Obrigado pela paciência!',
--           '[{"kind":"credits","amount":500},{"kind":"dc","amount":20}]',
--           '2026-12-04T18:00:00Z', '2026-12-11T18:00:00Z');

create table if not exists public.afd_mail (
  id text primary key default ('m_' || replace(gen_random_uuid()::text, '-', '')),
  -- null = broadcast
  player_id text references public.afd_player_accounts (player_id) on delete cascade,
  kind text not null default 'system'
    check (kind in ('system', 'compensation', 'event', 'gift')),
  title text not null check (length(title) between 1 and 80),
  body text not null default '' check (length(body) <= 1000),
  -- [{"kind":"credits|dc|xp|season_xp|cosmetic","amount":N,"itemId":"...","label":"..."}]
  rewards jsonb not null default '[]'::jsonb check (jsonb_typeof(rewards) = 'array'),
  starts_at timestamptz not null default now(),
  -- null = não expira
  expires_at timestamptz,
  -- broadcast: false = só contas que já existiam em starts_at (compensação);
  -- true = também quem entrar depois (boas-vindas, evento)
  include_new_players boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (expires_at is null or starts_at < expires_at)
);

create index if not exists afd_mail_player_idx
  on public.afd_mail (player_id) where player_id is not null;
create index if not exists afd_mail_broadcast_idx
  on public.afd_mail (starts_at) where player_id is null and active;

alter table public.afd_player_blob
  add column if not exists mail jsonb not null default '{}'::jsonb;

alter table public.afd_mail enable row level security;
revoke all on table public.afd_mail from anon, authenticated;
grant all on table public.afd_mail to service_role;

notify pgrst, 'reload schema';
