-- Economia ideal · Fase 2 (docs/economia-ideal.html §6, §7, §9): XP único e passe.
--
-- O código já paga as partidas só em XP e usa o mesmo XP na carreira e no
-- passe. Esta migration põe o catálogo LiveOps do banco no mesmo padrão de
-- DEFAULT_LIVEOPS_CATALOG (packages/economy/src/liveops.ts):
--   · passe da temporada 1: 40 níveis × 700 XP (era 35 × 1000);
--   · uma diária só, "Conclua 2 partidas", +200 XP (as outras ficam inativas);
--   · semanais: 400 XP cada, sem crédito; o bônus vira o selo da semana.
-- Nada é apagado: as diárias antigas só saem do sorteio (active = false).

update public.afd_seasons
   set levels = 40, xp_per_level = 700
 where id = 's1_lake_dusk';

update public.afd_liveops_settings
   set daily_slots = 1, updated_at = now()
 where id = 1;

update public.afd_mission_pool
   set title = 'Conclua 2 partidas', reward_credits = 0, reward_xp = 200, active = true
 where id = 'daily_matches';

update public.afd_mission_pool
   set active = false
 where kind = 'daily' and id <> 'daily_matches';

update public.afd_mission_pool
   set reward_credits = 0, reward_xp = 400
 where kind = 'weekly' and not is_bonus;

update public.afd_mission_pool
   set title = 'Conclua 15 partidas'
 where id = 'weekly_matches';

update public.afd_mission_pool
   set title = 'Selo da semana: feche as 3 semanais', reward_credits = 0, reward_xp = 0
 where id = 'weekly_bonus';
