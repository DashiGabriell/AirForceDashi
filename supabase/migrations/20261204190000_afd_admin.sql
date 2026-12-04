-- AFD — painel de operações (admin): quem pode administrar, log de auditoria,
-- retorno diário editável e a telemetria agregada do painel.
-- Consome: apps/api/src/supabase/admin.ts (SupabaseAdminStore)
--          packages/economy/src/admin.ts (validação, catálogo, AdminService)
--
-- Dar acesso ao painel a uma conta (o player_id aparece em Perfil/Config):
--   insert into afd_admins (player_id, note) values ('<player_id>', 'dono');
-- Tirar o acesso:
--   delete from afd_admins where player_id = '<player_id>';

-- ── Quem é admin ──
create table if not exists public.afd_admins (
  player_id text primary key references public.afd_player_accounts (player_id) on delete cascade,
  note text check (note is null or length(note) <= 120),
  created_at timestamptz not null default now()
);

-- ── Auditoria: toda alteração feita pelo painel ──
create table if not exists public.afd_admin_audit (
  id text primary key,
  admin_id text not null,
  admin_callsign text not null default '',
  action text not null check (length(action) between 1 and 20),
  entity text not null check (length(entity) between 1 and 40),
  entity_id text not null default '',
  summary text not null default '' check (length(summary) <= 200),
  created_at timestamptz not null default now()
);

create index if not exists afd_admin_audit_created_idx on public.afd_admin_audit (created_at desc);

-- ── Retorno diário editável (null = padrão do código, packages/economy/src/daily.ts) ──
alter table public.afd_liveops_settings
  add column if not exists login_calendar jsonb
    check (login_calendar is null or jsonb_typeof(login_calendar) = 'array'),
  add column if not exists first_win_credits integer
    check (first_win_credits is null or first_win_credits between 0 and 10000),
  add column if not exists first_win_xp integer
    check (first_win_xp is null or first_win_xp between 0 and 10000);

-- ── Telemetria do painel (uma chamada, tudo agregado no banco) ──
create or replace function public.afd_admin_overview(p_days integer default 14)
returns jsonb
language sql
stable
set search_path = public
as $$
  with span as (
    select greatest(1, least(coalesce(p_days, 14), 90)) as n
  ),
  bounds as (
    select (current_date - (n - 1))::date as from_day, n from span
  ),
  days as (
    select generate_series(b.from_day, current_date, interval '1 day')::date as day from bounds b
  ),
  tx as (
    select t.* from afd_wallet_transactions t, bounds b
    where t.created_at >= b.from_day::timestamptz
  ),
  seen as (
    select player_id, max(created_at) as at from afd_wallet_transactions
    where created_at >= now() - interval '7 days'
    group by player_id
  )
  select jsonb_build_object(
    'generatedAt', now(),
    'days', (select n from span),
    'players', jsonb_build_object(
      'total', (select count(*) from afd_player_accounts),
      'registered', (select count(*) from afd_player_accounts where email is not null),
      'new24h', (select count(*) from afd_player_accounts where created_at >= now() - interval '24 hours'),
      'new7d', (select count(*) from afd_player_accounts where created_at >= now() - interval '7 days'),
      'active24h', (select count(*) from seen where at >= now() - interval '24 hours'),
      'active7d', (select count(*) from seen)
    ),
    'economy', jsonb_build_object(
      'credits', (select coalesce(sum(credits), 0) from afd_player_wallets),
      'dashiCoins', (select coalesce(sum(dashi_coins), 0) from afd_player_wallets)
    ),
    'series', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', to_char(d.day, 'YYYY-MM-DD'),
        'newPlayers', (select count(*) from afd_player_accounts a where a.created_at::date = d.day),
        'activePlayers', (select count(distinct x.player_id) from tx x where x.created_at::date = d.day),
        'creditsEarned', (select coalesce(sum(greatest(x.delta_credits, 0)), 0) from tx x where x.created_at::date = d.day),
        'creditsSpent', (select coalesce(sum(greatest(-x.delta_credits, 0)), 0) from tx x where x.created_at::date = d.day),
        'dcSpent', (select coalesce(sum(greatest(-x.delta_dashi_coins, 0)), 0) from tx x where x.created_at::date = d.day),
        'transactions', (select count(*) from tx x where x.created_at::date = d.day)
      ) order by d.day), '[]'::jsonb)
      from days d
    ),
    'reasons', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'reason', r.reason, 'count', r.count,
        'creditsIn', r.credits_in, 'creditsOut', r.credits_out,
        'dcIn', r.dc_in, 'dcOut', r.dc_out
      ) order by r.count desc, r.reason), '[]'::jsonb)
      from (
        select reason, count(*) as count,
          coalesce(sum(greatest(delta_credits, 0)), 0) as credits_in,
          coalesce(sum(greatest(-delta_credits, 0)), 0) as credits_out,
          coalesce(sum(greatest(delta_dashi_coins, 0)), 0) as dc_in,
          coalesce(sum(greatest(-delta_dashi_coins, 0)), 0) as dc_out
        from tx group by reason
      ) r
    ),
    'topItems', (
      select coalesce(jsonb_agg(jsonb_build_object('itemId', i.item_id, 'count', i.count)
        order by i.count desc, i.item_id), '[]'::jsonb)
      from (
        select item_id, count(*) as count from afd_player_inventory, bounds b
        where acquired_at >= b.from_day::timestamptz
        group by item_id order by count(*) desc, item_id limit 8
      ) i
    )
  );
$$;

-- Só service_role (mesmo padrão das outras tabelas afd_*).
alter table public.afd_admins enable row level security;
alter table public.afd_admin_audit enable row level security;
revoke all on table public.afd_admins from anon, authenticated;
revoke all on table public.afd_admin_audit from anon, authenticated;
grant all on table public.afd_admins to service_role;
grant all on table public.afd_admin_audit to service_role;

revoke all on function public.afd_admin_overview(integer) from public, anon, authenticated;
grant execute on function public.afd_admin_overview(integer) to service_role;

notify pgrst, 'reload schema';
