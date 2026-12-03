-- AFD — configurações do jogador (tela Config) salvas no perfil.
-- Um objeto JSON plano: { "masterVolume": 0.8, "invertY": false, "language": "pt-BR", ... }.
-- A API valida o formato (chaves conhecidas, valores simples, tamanho) e o cliente
-- normaliza ao ler (packages/game-core/src/progress/settings.ts).
-- Consome: apps/api/src/supabase/persist.ts (hydrateByToken, persistSettings) · PUT /settings

alter table public.afd_player_blob
  add column if not exists settings jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
