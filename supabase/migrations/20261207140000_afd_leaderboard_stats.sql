-- Ranking v2: semanal / temporada / geral e placar de TvT.
--
-- A coluna `mode` já guarda a chave do ranking (`checkpoint:lv7`, `tvt`); os
-- períodos entram na mesma chave (`tvt@w:2026-W49`, `checkpoint:lv7@s:<temporada>`),
-- então não muda a chave primária. O TvT soma partidas, vitórias, abates e
-- quedas por piloto: ficam em `stats`.
alter table public.afd_leaderboard_entries
  add column if not exists stats jsonb;

comment on column public.afd_leaderboard_entries.stats is
  'TvT: {matches, wins, kills, deaths} somados no período. Nulo nos outros modos.';
