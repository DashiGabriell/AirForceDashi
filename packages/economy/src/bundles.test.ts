import { describe, expect, it } from "vitest";
import { AdminService, MemoryAdminStore, catalogFromRows, mailFromRows, validateBundle } from "./admin";
import { bundlesFromRows } from "./bundles";
import { EconomyService } from "./service";

const NOW = new Date("2026-12-09T12:00:00Z");

const SKIN = {
  id: "skin_tempestade",
  aircraft: 1,
  name: "Tempestade",
  rarity: "epic",
  cost_dc: 400,
  texture_url: "/s/t.webp",
  thumb_url: "/s/th.webp",
  active: true,
};

const EMBLEM = {
  id: "emb_raio",
  kind: "emblem",
  name: "Raio",
  rarity: "rare",
  cost_dc: 150,
  image_url: "/c/e.png",
  thumb_url: "/c/et.png",
  version: 1,
  active: true,
  meta: {},
};

const FRAME = {
  id: "frm_ouro",
  kind: "frame",
  name: "Ouro",
  rarity: "epic",
  cost_dc: 250,
  image_url: "/c/f.png",
  thumb_url: "/c/ft.png",
  version: 1,
  active: true,
  meta: { opening: 0.7 },
};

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
  return { eco, mem, admin, actor: { playerId: g.playerId, callsign: "ADMIN-1" } };
}

describe("bundles", () => {
  it("validates bundle fields and requires 2..8 unique published items", () => {
    const pub = new Set(["skin_tempestade", "emb_raio"]);
    const ok = validateBundle(
      { id: "kit_tempestade", name: "Conjunto Tempestade", rarity: "epic", cost_dc: 450, items: ["skin_tempestade", "emb_raio"] },
      pub,
    );
    expect(ok.bundle).toMatchObject({ id: "kit_tempestade", cost_dc: 450, active: true });
    expect(ok.items).toEqual([
      { bundle_id: "kit_tempestade", item_id: "skin_tempestade", position: 0 },
      { bundle_id: "kit_tempestade", item_id: "emb_raio", position: 1 },
    ]);
    // Prefixo obrigatório kit_
    expect(() =>
      validateBundle({ id: "pack_1", name: "Teste", rarity: "epic", cost_dc: 100, items: ["skin_tempestade", "emb_raio"] }, pub),
    ).toThrow("invalid:id");
    // Menos de 2 peças
    expect(() =>
      validateBundle({ id: "kit_01", name: "Teste", rarity: "epic", cost_dc: 100, items: ["skin_tempestade"] }, pub),
    ).toThrow("invalid:items");
    // Peça repetida
    expect(() =>
      validateBundle({ id: "kit_01", name: "Teste", rarity: "epic", cost_dc: 100, items: ["emb_raio", "emb_raio"] }, pub),
    ).toThrow("invalid:items");
    // Item do catálogo de código (mock) não entra
    expect(() =>
      validateBundle({ id: "kit_01", name: "Teste", rarity: "epic", cost_dc: 100, items: ["emb_raio", "emb_star"] }, pub),
    ).toThrow("invalid:items");
  });

  it("rejects active bundle when any piece is no longer published", () => {
    const res = bundlesFromRows(
      [{ id: "kit_a", name: "Kit A", rarity: "rare", cost_dc: 300, active: true }],
      [
        { bundle_id: "kit_a", item_id: "skin_tempestade", position: 0 },
        { bundle_id: "kit_a", item_id: "emb_sumiu", position: 1 },
      ],
      new Set(["skin_tempestade"]),
    );
    expect(res.bundles).toHaveLength(0);
    expect(res.rejected).toEqual(["bundle:kit_a"]);
  });

  it("saves, lists, purchases with DC and deletes a bundle", async () => {
    const { eco, mem, admin, actor } = setup();
    await mem.upsert("skins", [SKIN]);
    await mem.upsert("cosmetics", [EMBLEM, FRAME]);

    await admin.saveBundle(actor, {
      id: "kit_tempestade",
      name: "Conjunto Tempestade",
      rarity: "epic",
      cost_dc: 500,
      active: true,
      items: ["skin_tempestade", "emb_raio", "frm_ouro"],
    });

    const buyer = eco.authGuest("PILOT-1");
    // Dá 600 DC e já concede 1 das 3 peças antes da compra
    eco.store.appendTx(buyer.playerId, 0, "dc_purchase", "seed_dc", 600);
    eco.store.inventory.set(buyer.playerId, [
      { playerId: buyer.playerId, itemId: "emb_raio", equipped: false, acquiredAt: NOW.toISOString() },
    ]);

    const listed = eco.listBundles(buyer.playerId);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: "kit_tempestade",
      costDashiCoins: 500,
      totalDc: 800,
      owned: false,
    });

    // Compra debita 500 DC uma vez e entrega só as 2 peças que faltavam
    const bought = eco.purchaseBundle(buyer.playerId, "kit_tempestade");
    expect(bought.cost).toBe(500);
    expect(bought.granted).toEqual(["skin_tempestade", "frm_ouro"]);
    expect(bought.wallet.dashiCoins).toBe(100);
    const invIds = (eco.store.inventory.get(buyer.playerId) ?? []).map((i) => i.itemId);
    expect(invIds.sort()).toEqual(["emb_raio", "frm_ouro", "skin_tempestade"]);
    // Não coloca o id do pacote no inventário
    expect(invIds).not.toContain("kit_tempestade");
    // Agora aparece como possuído e não compra de novo
    expect(eco.listBundles(buyer.playerId)[0]!.owned).toBe(true);
    expect(() => eco.purchaseBundle(buyer.playerId, "kit_tempestade")).toThrow("already_owned");

    // Apagar remove da loja mas mantém as peças no inventário do jogador
    await admin.deleteBundle(actor, "kit_tempestade");
    expect(eco.listBundles(buyer.playerId)).toHaveLength(0);
    expect((eco.store.inventory.get(buyer.playerId) ?? []).map((i) => i.itemId).sort()).toEqual([
      "emb_raio",
      "frm_ouro",
      "skin_tempestade",
    ]);
  });
});
