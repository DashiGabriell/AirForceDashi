-- Indicativo padrão do convidado: P-000001, P-000002, … único entre instâncias.
-- nextval é atômico. A função só o service_role chama.

create sequence if not exists public.afd_guest_callsign_seq;

create or replace function public.afd_next_guest_callsign()
returns text
language sql
volatile
security definer
set search_path = public
as $$
  select 'P-' || lpad(nextval('public.afd_guest_callsign_seq')::text, 6, '0');
$$;

revoke all on function public.afd_next_guest_callsign() from public, anon, authenticated;
grant execute on function public.afd_next_guest_callsign() to service_role;

notify pgrst, 'reload schema';
