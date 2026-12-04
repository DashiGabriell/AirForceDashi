-- AFD — níveis liberados guardados no servidor (antes só no navegador).
-- {"checkpoint": N}: maior nível de CheckPoint que o servidor viu o jogador
-- liberar. Corrida de nível acima disso não entra no ranking nem ganha bônus
-- de tempo (EconomyService.checkpointUnlocked / rankRejected "locked_level").
-- Sem a chave, a conta começa pelo que já tem ranqueado (melhor nível + 1).
-- Consome: apps/api/src/supabase/persist.ts (hydrateAccount, persistPlayer)

alter table public.afd_player_blob
  add column if not exists unlocks jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
