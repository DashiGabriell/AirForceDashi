-- AFD — avatar do piloto salvo na conta (antes só no progresso local do aparelho).
-- Ids 0..5 → apps/web/public/avatars/avatar_01..06.png (packages/game-core/src/progress/avatars.ts).
-- Consome: apps/api/src/supabase/persist.ts (hydrateAccount, persistAvatar) · PUT /me/avatar

alter table public.afd_player_accounts
  add column if not exists avatar_id smallint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'afd_player_accounts_avatar_id_check'
  ) then
    alter table public.afd_player_accounts
      add constraint afd_player_accounts_avatar_id_check check (avatar_id between 0 and 5);
  end if;
end $$;

notify pgrst, 'reload schema';
