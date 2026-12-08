-- Carreira e histórico de voo, por conta.
--
-- `sortie` guarda { career, history }. A carreira soma abates, mísseis, tempo
-- de voo e o resultado de cada modo. O histórico traz as últimas 40 partidas.
alter table public.afd_player_blob
  add column if not exists sortie jsonb;

comment on column public.afd_player_blob.sortie is
  'Carreira e histórico de voo: {career, history}. O histórico guarda as últimas 40 partidas.';
