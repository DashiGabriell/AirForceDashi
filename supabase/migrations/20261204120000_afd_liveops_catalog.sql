-- AFD LiveOps — catálogo de conteúdo com data (temporadas + pool de missões).
-- O código é dono da lógica (métricas, sorteio, níveis); estas tabelas são donas
-- do conteúdo e do calendário. Editar aqui muda o jogo sem deploy (a API relê o
-- catálogo a cada poucos minutos).
-- Consome: apps/api/src/supabase/persist.ts (loadLiveOpsCatalog)
--          packages/economy/src/liveops.ts (activeSeason, rollOperations, sanitizeCatalog)

-- ── Temporadas (passe de batalha) ──
-- Em vigor: a que tem now() em [starts_at, ends_at). Entre temporadas vale a
-- última já iniciada.
create table if not exists public.afd_seasons (
  id text primary key,
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  levels integer not null default 35 check (levels > 0),
  xp_per_level integer not null default 1000 check (xp_per_level > 0),
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);

-- Trilha do passe. Sem linhas para uma temporada = trilha gerada pelo código
-- (buildSeasonRewards em packages/economy/src/monetization.ts).
create table if not exists public.afd_season_rewards (
  season_id text not null references public.afd_seasons (id) on delete cascade,
  level integer not null check (level >= 1),
  track text not null check (track in ('free', 'premium')),
  kind text not null check (kind in ('credits', 'cosmetic', 'dc')),
  amount integer check (amount is null or amount > 0),
  item_id text,
  label text not null,
  primary key (season_id, level, track),
  check (
    (kind = 'cosmetic' and item_id is not null)
    or (kind in ('credits', 'dc') and amount is not null)
  )
);

-- ── Pool de missões diárias/semanais ──
-- Todo período sorteia `slots` missões (afd_liveops_settings) por peso, sem
-- repetir; o sorteio é o mesmo para todos os jogadores. A linha is_bonus de
-- cada kind entra sempre e exige as sorteadas.
create table if not exists public.afd_mission_pool (
  id text primary key,
  kind text not null check (kind in ('daily', 'weekly')),
  title text not null,
  metric text not null check (
    metric in ('matches', 'wins', 'kills', 'distinct_aircraft', 'distinct_modes', 'special_objectives')
  ),
  target integer not null check (target > 0),
  reward_credits integer not null default 0 check (reward_credits >= 0),
  reward_xp integer not null default 0 check (reward_xp >= 0),
  weight integer not null default 10 check (weight >= 0),
  -- null = qualquer modo; ex.: '{antidrone}'
  modes text[],
  is_bonus boolean not null default false,
  -- janela opcional em que a missão pode ser sorteada
  starts_at timestamptz,
  ends_at timestamptz,
  -- desligar sem apagar (some do sorteio no próximo período)
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create unique index if not exists afd_mission_pool_one_bonus_uidx
  on public.afd_mission_pool (kind) where is_bonus and active;

create table if not exists public.afd_liveops_settings (
  id smallint primary key default 1 check (id = 1),
  daily_slots integer not null default 3 check (daily_slots between 1 and 8),
  weekly_slots integer not null default 3 check (weekly_slots between 1 and 8),
  updated_at timestamptz not null default now()
);

-- ── Seed (espelha DEFAULT_LIVEOPS_CATALOG) ──
insert into public.afd_liveops_settings (id) values (1) on conflict (id) do nothing;

insert into public.afd_seasons (id, name, starts_at, ends_at, levels, xp_per_level) values
  ('s1_lake_dusk', 'Temporada 1 — Crepúsculo do Lago', '2026-12-01T00:00:00Z', '2027-01-26T00:00:00Z', 35, 1000)
on conflict (id) do nothing;

insert into public.afd_mission_pool
  (id, kind, title, metric, target, reward_credits, reward_xp, weight, modes, is_bonus) values
  ('daily_matches',         'daily',  'Complete 2 partidas',               'matches',            2, 100, 100, 10, null,          false),
  ('daily_kills',           'daily',  'Destrua 10 drones ou alvos',        'kills',             10, 100, 100, 10, null,          false),
  ('daily_aircraft',        'daily',  'Utilize uma aeronave diferente',    'distinct_aircraft',  2, 100, 100, 10, null,          false),
  ('daily_wins',            'daily',  'Vença 2 partidas',                  'wins',               2, 120, 100,  8, null,          false),
  ('daily_antidrone_kills', 'daily',  'Destrua 15 drones no Anti-Drone',   'kills',             15, 120, 100,  6, '{antidrone}', false),
  ('daily_checkpoint',      'daily',  'Complete 1 CheckPoint',             'wins',               1, 100, 100,  6, '{checkpoint}',false),
  ('daily_bonus',           'daily',  'Complete os 3 desafios',            'matches',            1, 150, 100,  0, null,          true),
  ('weekly_matches',        'weekly', '15 partidas',                       'matches',           15, 500, 300, 10, null,          false),
  ('weekly_modes',          'weekly', 'Jogue 3 missões diferentes',        'distinct_modes',     3, 400, 300, 10, null,          false),
  ('weekly_special',        'weekly', '10 objetivos especiais',            'special_objectives',10, 300, 300, 10, null,          false),
  ('weekly_kills',          'weekly', 'Destrua 80 alvos',                  'kills',             80, 450, 300,  8, null,          false),
  ('weekly_aircraft',       'weekly', 'Voe com 4 aeronaves diferentes',    'distinct_aircraft',  4, 400, 300,  6, null,          false),
  ('weekly_tvt_wins',       'weekly', 'Vença 5 partidas TvT',              'wins',               5, 500, 300,  5, '{tvt}',       false),
  ('weekly_bonus',          'weekly', 'Complete todos os semanais',        'matches',            1, 300, 300,  0, null,          true)
on conflict (id) do nothing;

-- Só service_role (mesmo padrão de 20251120120000_afd_economy.sql).
alter table public.afd_seasons enable row level security;
alter table public.afd_season_rewards enable row level security;
alter table public.afd_mission_pool enable row level security;
alter table public.afd_liveops_settings enable row level security;

revoke all on table public.afd_seasons from anon, authenticated;
revoke all on table public.afd_season_rewards from anon, authenticated;
revoke all on table public.afd_mission_pool from anon, authenticated;
revoke all on table public.afd_liveops_settings from anon, authenticated;

grant all on table public.afd_seasons to service_role;
grant all on table public.afd_season_rewards to service_role;
grant all on table public.afd_mission_pool to service_role;
grant all on table public.afd_liveops_settings to service_role;

notify pgrst, 'reload schema';
