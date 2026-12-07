-- Aeronaves por desafio (economia ideal): cada caça abre pelo próprio desafio.
-- Estado por jogador: desafio ativo, progresso por caça e trava do caça inicial.
alter table public.afd_player_blob
  add column if not exists challenges jsonb;

comment on column public.afd_player_blob.challenges is
  'Desafios de aeronave: {active, progress: {aircraftId: n}, starterLocked}. Ver packages/economy/src/challenges.ts.';
