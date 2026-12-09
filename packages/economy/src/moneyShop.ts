/**
 * Cópia do seed de afd_shop_items (20261209180000_afd_money_products.sql)
 * para testes que rodam sem banco. O jogo não vende a partir daqui:
 * a loja e o checkout só enxergam o que o catálogo carregou do banco.
 */
import type { LiveOpsCatalog } from "./liveops";
import type { ShopItemOverride } from "./shopItems";

export function moneyShopSeed(): ShopItemOverride[] {
  return [
    { id: "dc_100", name: "100 DC", dashiCoins: 100, priceBrl: 4.9, active: true, product: "pack" },
    { id: "dc_250", name: "250 DC", dashiCoins: 250, priceBrl: 9.9, active: true, product: "pack" },
    { id: "dc_600", name: "600 DC", dashiCoins: 600, priceBrl: 19.9, active: true, product: "pack" },
    { id: "dc_1500", name: "1.500 DC", dashiCoins: 1500, priceBrl: 39.9, active: true, product: "pack" },
    { id: "dc_3500", name: "3.500 DC", dashiCoins: 3500, priceBrl: 79.9, active: true, product: "pack" },
    {
      id: "starter_pack",
      name: "Starter Pack",
      dashiCoins: 200,
      priceBrl: 9.9,
      active: true,
      product: "pack",
      oneTime: true,
    },
    {
      id: "premium_pass",
      name: "Passe Premium",
      priceBrl: 24.9,
      costDashiCoins: 800,
      active: true,
      product: "pass",
    },
  ];
}

/** Instala o seed num serviço em memória. Não substitui linhas que já existem. */
export function installMoneyShop(eco: {
  liveOps: LiveOpsCatalog;
  setLiveOpsCatalog(catalog: LiveOpsCatalog): void;
}): void {
  const have = new Set((eco.liveOps.shopItems ?? []).map((s) => s.id));
  const shopItems = [...(eco.liveOps.shopItems ?? []), ...moneyShopSeed().filter((s) => !have.has(s.id))];
  eco.setLiveOpsCatalog({ ...eco.liveOps, shopItems });
}
