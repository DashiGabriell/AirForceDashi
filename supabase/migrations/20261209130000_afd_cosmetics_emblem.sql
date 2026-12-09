-- AFD — emblemas publicados pelo painel Ops (página Cosméticos, editor de camadas).
-- A tabela afd_cosmetics (20261209120000_afd_cosmetics.sql) passa a aceitar
-- kind "emblem", com id emb_<…> (o mesmo prefixo dos emblemas do código; o
-- painel recusa id que já exista no catálogo).
--   emblem: PNG 1024×1024 transparente. meta = { "layers": [...] } — as camadas
--           (formas, texto, imagem) guardadas só para reeditar no painel.

alter table public.afd_cosmetics drop constraint if exists afd_cosmetics_id_check;
alter table public.afd_cosmetics drop constraint if exists afd_cosmetics_kind_check;
alter table public.afd_cosmetics drop constraint if exists afd_cosmetics_prefix;

alter table public.afd_cosmetics
  add constraint afd_cosmetics_id_check check (id ~ '^(frm|emb|dcl)_[a-z0-9][a-z0-9_-]{1,47}$'),
  add constraint afd_cosmetics_kind_check check (kind in ('frame', 'emblem', 'decal')),
  add constraint afd_cosmetics_prefix check (
    (kind = 'frame' and id like 'frm\_%')
    or (kind = 'emblem' and id like 'emb\_%')
    or (kind = 'decal' and id like 'dcl\_%')
  );

notify pgrst, 'reload schema';
