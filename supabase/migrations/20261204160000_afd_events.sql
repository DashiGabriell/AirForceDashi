-- AFD — motor de eventos: janelas com multiplicadores e missões próprias.
-- Ao vivo: now() em [starts_at, ends_at). Eventos simultâneos não se
-- multiplicam entre si: vale o MAIOR de cada multiplicador (teto 3x no código).
-- Missões do evento contam só dentro da janela; resgatar todas manda
-- final_rewards pela caixa de correio (afd_mail).
-- Consome: apps/api/src/supabase/persist.ts (loadLiveOpsCatalog)
--          packages/economy/src/events.ts (sanitizeEvents, eventBoostFor)
--
-- Exemplo — fim de semana Caça-Drone (XP e XP de temporada 2x no Anti-Drone):
--   insert into afd_events (id, name, description, starts_at, ends_at,
--                           xp_mult, season_xp_mult, credits_mult, modes, final_rewards)
--   values ('drone_wknd_01', 'Caça-Drone de Fim de Semana',
--           'XP em dobro no Anti-Drone e missões exclusivas.',
--           '2026-12-11T00:00:00Z', '2026-12-14T00:00:00Z',
--           2, 2, 1.5, '{antidrone}',
--           '[{"kind":"cosmetic","itemId":"emb_dronehunter","label":"Emblema Caça-Drone"}]');
--   insert into afd_event_missions (id, event_id, title, metric, target, reward_credits, reward_xp, sort) values
--     ('dw01_kills', 'drone_wknd_01', 'Destrua 60 drones', 'kills', 60, 300, 150, 1),
--     ('dw01_wins',  'drone_wknd_01', 'Vença 5 partidas',  'wins',   5, 300, 150, 2);

create table if not exists public.afd_events (
  id text primary key,
  name text not null check (length(name) between 1 and 60),
  description text not null default '' check (length(description) <= 500),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  credits_mult numeric(4, 2) not null default 1 check (credits_mult between 1 and 3),
  xp_mult numeric(4, 2) not null default 1 check (xp_mult between 1 and 3),
  season_xp_mult numeric(4, 2) not null default 1 check (season_xp_mult between 1 and 3),
  -- null = todos os modos
  modes text[],
  -- mesmo formato de afd_mail.rewards
  final_rewards jsonb not null default '[]'::jsonb check (jsonb_typeof(final_rewards) = 'array'),
  final_title text check (final_title is null or length(final_title) <= 80),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);

create table if not exists public.afd_event_missions (
  id text primary key,
  event_id text not null references public.afd_events (id) on delete cascade,
  title text not null check (length(title) between 1 and 80),
  metric text not null check (
    metric in ('matches', 'wins', 'kills', 'distinct_aircraft', 'distinct_modes', 'special_objectives')
  ),
  target integer not null check (target > 0),
  reward_credits integer not null default 0 check (reward_credits >= 0),
  reward_xp integer not null default 0 check (reward_xp >= 0),
  -- null = os modos do evento
  modes text[],
  sort integer not null default 0
);

create index if not exists afd_events_window_idx on public.afd_events (ends_at) where active;
create index if not exists afd_event_missions_event_idx on public.afd_event_missions (event_id);

alter table public.afd_events enable row level security;
alter table public.afd_event_missions enable row level security;
revoke all on table public.afd_events from anon, authenticated;
revoke all on table public.afd_event_missions from anon, authenticated;
grant all on table public.afd_events to service_role;
grant all on table public.afd_event_missions to service_role;

notify pgrst, 'reload schema';
