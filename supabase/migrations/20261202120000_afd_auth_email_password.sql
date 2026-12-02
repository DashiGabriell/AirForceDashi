-- AFD auth — login por e-mail + senha (sem confirmação de e-mail por enquanto).
-- Contas guest continuam existindo: email/password_hash ficam NULL até o jogador
-- criar conta (a API "promove" o guest e preserva wallet/progresso).
-- Consome: apps/api/src/supabase/persist.ts · apps/api/src/app.ts (/auth/register, /auth/login)

alter table public.afd_player_accounts
  add column if not exists email text,
  add column if not exists password_hash text;

-- e-mail sempre gravado em minúsculo pela API; o índice garante unicidade
-- mesmo com várias instâncias serverless concorrentes.
create unique index if not exists afd_player_accounts_email_uidx
  on public.afd_player_accounts (lower(email))
  where email is not null;

notify pgrst, 'reload schema';
