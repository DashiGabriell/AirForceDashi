-- AFD — feedback dos jogadores (modal no jogo, aba Feedback do painel Ops).
-- afd_feedback_form: uma linha só (id = 1); `config` é o FeedbackForm de
-- packages/economy/src/feedback.ts (validado na API antes de gravar).
-- afd_feedback: uma linha por envio. A resposta do operador também vira uma
-- carta em afd_mail.
-- Grava e lê: apps/api (POST /feedback, /admin/feedback*; service_role).

create table if not exists public.afd_feedback_form (
  id integer primary key check (id = 1),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  updated_at timestamptz not null default now()
);

create table if not exists public.afd_feedback (
  id text primary key,
  -- Nulo: enviado sem sessão. Sem FK: o feedback fica mesmo se a conta sair.
  player_id text,
  callsign text not null default '',
  registered boolean not null default false,
  category text not null check (length(category) between 1 and 24),
  message text not null check (length(message) between 5 and 1000),
  rating integer check (rating is null or rating between 1 and 5),
  answers jsonb not null default '[]'::jsonb,
  context jsonb not null default '{}'::jsonb,
  status text not null default 'new' check (status in ('new', 'answered', 'archived')),
  reply text check (reply is null or length(reply) <= 700),
  replied_at timestamptz,
  replied_by text,
  created_at timestamptz not null default now()
);

create index if not exists afd_feedback_status_idx on public.afd_feedback (status, created_at desc);
create index if not exists afd_feedback_player_idx on public.afd_feedback (player_id, created_at desc);

alter table public.afd_feedback_form enable row level security;
alter table public.afd_feedback enable row level security;
revoke all on table public.afd_feedback_form from anon, authenticated;
revoke all on table public.afd_feedback from anon, authenticated;
grant all on table public.afd_feedback_form to service_role;
grant all on table public.afd_feedback to service_role;

notify pgrst, 'reload schema';
