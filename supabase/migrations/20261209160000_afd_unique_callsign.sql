-- Garante que nenhum jogador possa ter o mesmo callsign (sem diferenciar maiúsculas/minúsculas).
-- Se já existirem duplicatas anteriores, renomeia apenas as contas mais recentes
-- usando a sequência de convidados (P-XXXXXX) antes de criar o índice único.

do $$
declare
  dup record;
begin
  for dup in
    select player_id
    from (
      select
        player_id,
        row_number() over (
          partition by lower(callsign)
          order by created_at asc, player_id asc
        ) as rn
      from public.afd_player_accounts
    ) t
    where t.rn > 1
  loop
    update public.afd_player_accounts
       set callsign = public.afd_next_guest_callsign()
     where player_id = dup.player_id;
  end loop;
end $$;

create unique index if not exists afd_player_accounts_callsign_uidx
  on public.afd_player_accounts (lower(callsign));

notify pgrst, 'reload schema';
