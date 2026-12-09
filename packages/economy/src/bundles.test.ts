import { describe, expect, it } from "vitest";
import { AdminService, MemoryAdminStore, catalogFromRows, mailFromRows, validateBundle } from "./admin";
import { BUNDLE_COVER, bundlesFromRows, checkBundleCover } from "./bundles";
import { EconomyService } from "./service";

/** PNG mínimo (assinatura + IHDR) com tamanho e tipo de cor. */
function png(width: number, height: number, colorType = 2, extra = 64): Uint8Array {
  const b = new Uint8Array(33 + extra);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  b.set([0, 0, 0, 13], 8);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, width);
  dv.setUint32(20, height);
  b[24] = 8;
  b[25] = colorType;
  return b;
}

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

  it("checks the cover: PNG 16:9, between 640x360 and 1920x1080, up to 2 MB", () => {
    expect(checkBundleCover(png(1280, 720))).toBeNull();
    expect(checkBundleCover(png(640, 360))).toBeNull();
    expect(checkBundleCover(png(1920, 1080, 6))).toBeNull();
    expect(checkBundleCover(png(1280, 800))).toBe("aspect");
    expect(checkBundleCover(png(320, 180))).toBe("too_small");
    expect(checkBundleCover(png(2560, 1440))).toBe("too_big");
    expect(checkBundleCover(new TextEncoder().encode("não é png..........................."))).toBe("not_png");
    expect(checkBundleCover(new Uint8Array(BUNDLE_COVER.maxFileBytes + 1))).toBe("too_large");
  });

  it("stores the cover, keeps it on edits and removes it on request", async () => {
    const { eco, mem, admin, actor } = setup();
    await mem.upsert("skins", [SKIN]);
    await mem.upsert("cosmetics", [EMBLEM]);
    const base = {
      id: "kit_capa",
      name: "Conjunto Capa",
      rarity: "rare",
      cost_dc: 300,
      active: true,
      items: ["skin_tempestade", "emb_raio"],
    };

    // Capa inválida não grava o pacote
    await expect(admin.saveBundle(actor, base, { cover: png(1280, 800) })).rejects.toThrow("invalid:cover");
    expect(eco.listBundles().some((b) => b.id === "kit_capa")).toBe(false);

    await admin.saveBundle(actor, base, { cover: png(1280, 720) });
    const first = eco.listBundles().find((b) => b.id === "kit_capa");
    expect(first?.coverUrl).toMatch(/^\/skin-files\/kit_capa-.*\.png$/);

    // Editar sem arquivo novo mantém a capa
    await admin.saveBundle(actor, { ...base, name: "Conjunto Capa 2" });
    expect(eco.listBundles().find((b) => b.id === "kit_capa")?.coverUrl).toBe(first?.coverUrl);

    // Tirar a capa
    await admin.saveBundle(actor, { ...base, remove_cover: true });
    expect(eco.listBundles().find((b) => b.id === "kit_capa")?.coverUrl).toBeUndefined();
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
