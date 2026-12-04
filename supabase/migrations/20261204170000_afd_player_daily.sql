-- AFD — retorno diário por jogador: prêmio de login (ciclo de 7 dias),
-- bônus da primeira vitória do dia e trocas de missão diária.
-- {"loginDay":"2026-12-05","loginCount":3,"firstWinDay":"2026-12-05",
--  "swaps":[{"periodKey":"2026-12-05","from":"daily_kills","to":"daily_wins"}]}
-- Os prêmios e regras ficam no código (packages/economy/src/daily.ts);
-- os resgates também ficam em grant_ids (login_<dia>_<player>, fw_<dia>_<player>).
-- Consome: apps/api/src/supabase/persist.ts (hydrateAccount, persistPlayer)

alter table public.afd_player_blob
  add column if not exists daily jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
