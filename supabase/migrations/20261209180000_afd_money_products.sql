-- Pacotes de Dashi Coin e o passe premium passam a ser produtos do banco.
-- A loja e o checkout não têm mais uma lista desses itens no código.
-- kind = pack | pass identifica o produto. Coluna nula continua sendo
-- só um ajuste de um cosmético que existe no código.
-- one_time = uma compra por conta (o pacote inicial).
-- O insert abaixo copia os produtos que estavam no código. Se a linha já
-- existir, preenche só o que estava vazio e não mexe no preço editado
-- nem em "à venda".

alter table public.afd_shop_items
  add column if not exists kind text
    check (kind is null or kind in ('pack', 'pass'));

alter table public.afd_shop_items
  add column if not exists one_time boolean not null default false;

-- Pacote criado no painel antes desta coluna: já tem nome, moedas e preço.
update public.afd_shop_items
set kind = 'pack'
where kind is null
  and name is not null
  and dashi_coins is not null
  and price_brl is not null
  and cost_dc is null
  and rarity is null;

insert into public.afd_shop_items
  (id, name, dashi_coins, price_brl, cost_dc, active, kind, one_time)
values
  ('dc_100', '100 DC', 100, 4.90, null, true, 'pack', false),
  ('dc_250', '250 DC', 250, 9.90, null, true, 'pack', false),
  ('dc_600', '600 DC', 600, 19.90, null, true, 'pack', false),
  ('dc_1500', '1.500 DC', 1500, 39.90, null, true, 'pack', false),
  ('dc_3500', '3.500 DC', 3500, 79.90, null, true, 'pack', false),
  ('starter_pack', 'Starter Pack', 200, 9.90, null, true, 'pack', true),
  ('premium_pass', 'Passe Premium', null, 24.90, 800, true, 'pass', false)
on conflict (id) do update set
  kind = excluded.kind,
  name = coalesce(public.afd_shop_items.name, excluded.name),
  dashi_coins = coalesce(public.afd_shop_items.dashi_coins, excluded.dashi_coins),
  price_brl = coalesce(public.afd_shop_items.price_brl, excluded.price_brl),
  cost_dc = coalesce(public.afd_shop_items.cost_dc, excluded.cost_dc),
  one_time = case
    when public.afd_shop_items.kind is null then excluded.one_time
    else public.afd_shop_items.one_time
  end;

notify pgrst, 'reload schema';
