-- AFD — capa do pacote de skins e cosméticos.
-- PNG 1280 × 720 (16:9), até 2 MB, no bucket público afd-skins com nome
-- versionado (<id>-<carimbo>.png): uma troca de capa nunca apaga a anterior.
-- Grava: apps/api (PUT /admin/bundles, service_role). Lê: loadLiveOpsCatalog.

alter table public.afd_bundles
  add column if not exists cover_url text
    check (cover_url is null or length(cover_url) between 1 and 600);

notify pgrst, 'reload schema';
