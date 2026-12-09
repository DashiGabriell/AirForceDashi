-- AFD — decalques equipados por aeronave e ponto (etapa 4).
-- Cada piloto pode aplicar o mesmo decalque em aeronaves diferentes (até 1 por
-- ponto: tail, nose, fuselage, wing_wide, wing_square).
-- Grava: apps/api (POST /inventory/decals, service_role).

create table if not exists public.afd_player_decals (
  player_id text not null references public.afd_player_accounts(player_id) on delete cascade,
  aircraft_id text not null,
  slot text not null check (slot in ('tail', 'nose', 'fuselage', 'wing_wide', 'wing_square')),
  item_id text not null,
  updated_at timestamptz not null default now(),
  primary key (player_id, aircraft_id, slot)
);

alter table public.afd_player_decals enable row level security;
revoke all on table public.afd_player_decals from anon, authenticated;
grant all on table public.afd_player_decals to service_role;

notify pgrst, 'reload schema';
