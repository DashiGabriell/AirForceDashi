import { describe, expect, it } from "vitest";
import { AdminService, MemoryAdminStore, catalogFromRows, mailFromRows } from "./admin";
import { EconomyService } from "./service";
import { adminShopItems, normalizeShopItemRow, shopItemDefaults, shopItemsFromRows } from "./shopItems";
import { skinsFromRows } from "./skins";

const NOW = new Date("2026-12-08T12:00:00Z");

function setup() {
  const eco = new EconomyService();
  eco.now = () => NOW;
  const g = eco.authGuest("ADMIN-1");
  const mem = new MemoryAdminStore(eco.store, [g.playerId]);
  const admin = new AdminService(
    mem,
    async () => {
      eco.setLiveOpsCatalog(catalogFromRows(mem.tables, NOW).catalog);
      eco.setMailBroadcasts(mailFromRows(mem.tables.mail).broadcasts);
    },
    () => NOW,
  );
  const fund = (dc: number) => {
    const p = eco.authGuest(`P${Math.random().toString(36).slice(2, 8)}`).playerId;
    eco.store.appendTx(p, 0, "test_fund", `f_${p}`, dc);
    return p;
  };
  return { eco, mem, admin, fund, actor: { playerId: g.playerId, callsign: "ADMIN-1" } };
}

describe("itens da loja editáveis", () => {
  it("lista cosméticos, premium e pacotes do código", () => {
    const all = shopItemDefaults();
    expect(all.some((d) => d.section === "cosmetic" && d.id === "emb_star")).toBe(true);
    expect(all.some((d) => d.section === "premium" && d.id === "skin_midnight")).toBe(true);
    expect(all.some((d) => d.section === "pack" && d.id === "dc_600")).toBe(true);
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length);
  });

  it("nome, raridade e preço editados valem na loja e na compra", async () => {
    const { eco, admin, actor, fund } = setup();
    await admin.saveShopItem(actor, { id: "emb_star", name: "Estrela Dourada", rarity: "epic", cost_dc: 70, active: true });
    const item = eco.listShop().find((i) => i.id === "emb_star")!;
    expect(item).toMatchObject({ name: "Estrela Dourada", rarity: "epic", costDashiCoins: 70 });

    const p = fund(100);
    const res = eco.purchaseItem(p, "emb_star");
    expect(res.cost).toBe(70);
    expect(eco.store.getWallet(p)!.dashiCoins).toBe(30);
  });

  it("fora da loja some da vitrine e não vende; quem tem continua vendo", async () => {
    const { eco, admin, actor, fund } = setup();
    const p = fund(1000);
    eco.purchaseItem(p, "emb_lake");
    await admin.setActive(actor, "shop_items", "emb_lake", false);
    await admin.setActive(actor, "shop_items", "emb_wing", false);

    expect(eco.listShop().some((i) => i.id === "emb_wing")).toBe(false);
    expect(eco.listShop(p).find((i) => i.id === "emb_lake")?.owned).toBe(true);
    expect(() => eco.purchaseItem(fund(1000), "emb_wing")).toThrow("item_unavailable");
    expect(eco.shopRotation().some((o) => o.itemId === "emb_wing")).toBe(false);

    await admin.setActive(actor, "shop_items", "emb_wing", true);
    expect(eco.listShop().some((i) => i.id === "emb_wing")).toBe(true);
  });

  it("premium e pacotes de DC também são editáveis", async () => {
    const { eco, admin, actor, fund } = setup();
    await admin.saveShopItem(actor, { id: "skin_aurora", name: "Aurora Boreal", cost_dc: 450, rarity: "legendary" });
    expect(eco.listPremiumShop().find((i) => i.id === "skin_aurora")).toMatchObject({ name: "Aurora Boreal", costDashiCoins: 450 });
    const p = fund(500);
    expect(eco.purchasePremiumItem(p, "skin_aurora").costDc).toBe(450);

    await admin.saveShopItem(actor, { id: "dc_600", name: "Pacote 700", dashi_coins: 700, price_brl: 21.9 });
    expect(eco.listDcPacks().find((i) => i.id === "dc_600")).toMatchObject({ name: "Pacote 700", dashiCoins: 700, priceBrl: 21.9 });
    expect(eco.stubCheckoutDc(fund(0), "dc_600").creditedDc).toBe(700);

    await admin.setActive(actor, "shop_items", "dc_100", false);
    expect(eco.listDcPacks().some((i) => i.id === "dc_100")).toBe(false);
    expect(() => eco.stubCheckoutDc(fund(0), "dc_100")).toThrow("item_unavailable");
  });

  it("restaurar o padrão apaga a linha e volta aos valores do código", async () => {
    const { eco, mem, admin, actor } = setup();
    await admin.saveShopItem(actor, { id: "frame_red", name: "Moldura Rubi", cost_dc: 999 });
    expect(mem.tables.shop_items).toHaveLength(1);
    await admin.resetShopItem(actor, "frame_red");
    expect(mem.tables.shop_items).toHaveLength(0);
    expect(eco.listShop().find((i) => i.id === "frame_red")).toMatchObject({ name: "Moldura Vermelha", costDashiCoins: 150 });
    await expect(admin.resetShopItem(actor, "frame_red")).rejects.toThrow("not_found");
  });

  it("valida campos e o estado do painel mostra o efetivo", async () => {
    const { admin, actor } = setup();
    const bad = async (row: Record<string, unknown>, field: string) =>
      expect(admin.saveShopItem(actor, row)).rejects.toThrow(`invalid:${field}`);
    await bad({ id: "nao_existe" }, "id");
    await bad({ id: "emb_star", name: "X" }, "name");
    await bad({ id: "emb_star", rarity: "mythic" }, "rarity");
    await bad({ id: "emb_star", cost_dc: -1 }, "cost_dc");
    await bad({ id: "emb_star", cost_dc: 1.5 }, "cost_dc");
    await bad({ id: "dc_100", price_brl: 0.1 }, "price_brl");
    await bad({ id: "dc_100", price_brl: 4.999 }, "price_brl");
    await bad({ id: "dc_100", cost_dc: 10 }, "cost_dc");
    await bad({ id: "emb_star", dashi_coins: 10 }, "dashi_coins");

    await admin.saveShopItem(actor, { id: "decal_num", cost_dc: 65, active: false });
    const st = await admin.state();
    const item = st.shopItems.find((i) => i.id === "decal_num")!;
    expect(item.effective).toMatchObject({ costDashiCoins: 65, active: false, name: "Decalque Número" });
    expect(item.override).not.toBeNull();
  });

  it("valor igual ao padrão é guardado como nulo (segue o código)", () => {
    const res = normalizeShopItemRow({ id: "emb_star", name: "Emblema Estrela", cost_dc: 50, rarity: "common" });
    expect(res).toEqual({ row: { id: "emb_star", name: null, rarity: null, cost_dc: null, dashi_coins: null, price_brl: null, active: true } });
    expect(adminShopItems([]).every((i) => i.override === null && i.effective.active)).toBe(true);
    expect(shopItemsFromRows([{ id: "dc_100", price_brl: "5.90" }]).overrides[0]).toMatchObject({ priceBrl: 5.9 });
    expect(shopItemsFromRows([{ id: "???" }]).rejected).toEqual(["shop_item:???"]);
  });
});

describe("acabamento das skins", () => {
  const ROW = {
    id: "skin_f22_x",
    aircraft: 0,
    name: "X 1",
    rarity: "epic",
    cost_dc: 10,
    texture_url: "/skin-files/a.webp",
    thumb_url: "/skin-files/a_thumb.webp",
  };
  it("skinsFromRows leva o acabamento válido e ignora o inválido", () => {
    expect(skinsFromRows([{ ...ROW, finish: "metallic" }]).skins[0]!.finish).toBe("metallic");
    const { skins, rejected } = skinsFromRows([{ ...ROW, finish: "cromado" }]);
    expect(skins[0]!.finish).toBeUndefined();
    expect(rejected).toEqual([]);
  });
  it("o painel grava e valida o acabamento", async () => {
    const { admin, actor } = setup();
    const file = new Uint8Array(40);
    file.set([0x52, 0x49, 0x46, 0x46], 0);
    file.set([0x57, 0x45, 0x42, 0x50], 8);
    const base = { id: "skin_f22_fosca", aircraft: 0, name: "Fosca", rarity: "rare", cost_dc: 100 };
    const row = await admin.saveSkin(actor, { ...base, finish: "matte" }, { texture: file, thumb: file });
    expect(row.finish).toBe("matte");
    expect((await admin.saveSkin(actor, { ...base, name: "Fosca 2" })).finish).toBe("matte");
    expect((await admin.saveSkin(actor, { ...base, finish: null })).finish).toBeNull();
    await expect(admin.saveSkin(actor, { ...base, finish: "cromado" })).rejects.toThrow("invalid:finish");
  });
});
