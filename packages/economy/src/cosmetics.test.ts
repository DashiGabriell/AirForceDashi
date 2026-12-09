import { describe, expect, it } from "vitest";
import { AdminService, MemoryAdminStore, catalogFromRows, mailFromRows } from "./admin";
import { checkCosmeticImage, cosmeticsFromRows, readPng } from "./cosmetics";
import { EconomyService } from "./service";

const NOW = new Date("2026-12-09T12:00:00Z");

/** Cabeçalho PNG válido (assinatura + IHDR) com tamanho e tipo de cor. */
function png(width: number, height: number, colorType = 6, extra = 64): Uint8Array {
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

const FRAME = { id: "frm_ouro", kind: "frame", name: "Ouro", rarity: "epic", cost_dc: 300, meta: { opening: 0.7 } };
const DECAL = { id: "dcl_tubarao", kind: "decal", name: "Tubarão", rarity: "rare", cost_dc: 150, meta: { slot: "fuselage" } };
const frameFiles = () => ({ image: png(1024, 1024), thumb: png(256, 256) });

describe("conferência do PNG", () => {
  it("lê o cabeçalho", () => {
    expect(readPng(png(2048, 1024))).toEqual({ width: 2048, height: 1024, colorType: 6 });
    expect(readPng(new Uint8Array(64))).toBeNull();
  });

  it("moldura: quadrada, com alpha, entre 512 e 1024", () => {
    expect(checkCosmeticImage(png(1024, 1024), "frame")).toBeNull();
    expect(checkCosmeticImage(png(512, 512), "frame")).toBeNull();
    expect(checkCosmeticImage(png(1024, 1024, 2), "frame")).toBe("no_alpha");
    expect(checkCosmeticImage(png(1024, 900), "frame")).toBe("aspect");
    expect(checkCosmeticImage(png(400, 400), "frame")).toBe("too_small");
    expect(checkCosmeticImage(png(2048, 2048), "frame")).toBe("too_big");
  });

  it("decalque: proporção e tamanho do ponto", () => {
    expect(checkCosmeticImage(png(2048, 1024), "decal", "fuselage")).toBeNull();
    expect(checkCosmeticImage(png(1024, 1024), "decal", "fuselage")).toBe("aspect");
    expect(checkCosmeticImage(png(1024, 1024), "decal", "tail")).toBeNull();
    expect(checkCosmeticImage(png(1024, 512), "decal", "wing_wide")).toBeNull();
    expect(checkCosmeticImage(png(800, 400), "decal", "wing_wide")).toBe("too_small");
  });
});

describe("molduras publicadas", () => {
  it("publica, entra na loja, compra, equipa e tira", async () => {
    const { eco, mem, admin, actor } = setup();
    const row = await admin.saveCosmetic(actor, FRAME, frameFiles());
    expect(row.image_url).toMatch(/^\/skin-files\/frm_ouro-v1-.+\.png$/);
    expect(row.version).toBe(1);
    expect(mem.files.size).toBe(2);
    expect(eco.publishedCosmetics()).toHaveLength(1);
    expect(eco.publishedCosmetics()[0]).toMatchObject({ kind: "frame", opening: 0.7, shape: "round", version: 1 });

    const item = eco.listShop().find((i) => i.id === FRAME.id);
    expect(item).toMatchObject({ kind: "frame", costDashiCoins: 300 });

    const p = eco.authGuest("PILOTO").playerId;
    eco.store.appendTx(p, 0, "test_fund", "f", 1000);
    eco.purchaseItem(p, FRAME.id);
    let inv = eco.equipItem(p, FRAME.id);
    expect(inv.find((i) => i.itemId === FRAME.id)!.equipped).toBe(true);
    inv = eco.unequipKind(p, "frame");
    expect(inv.find((i) => i.itemId === FRAME.id)!.equipped).toBe(false);
    expect(() => eco.unequipKind(p, "aviao")).toThrow();
  });

  it("imagem nova sobe a versão; editar só o preço mantém arquivo e versão", async () => {
    const { admin, actor } = setup();
    const v1 = await admin.saveCosmetic(actor, FRAME, frameFiles());
    const same = await admin.saveCosmetic(actor, { ...FRAME, cost_dc: 200 });
    expect(same.image_url).toBe(v1.image_url);
    expect(same.version).toBe(1);
    const v2 = await admin.saveCosmetic(actor, FRAME, frameFiles());
    expect(v2.version).toBe(2);
    expect(v2.image_url).toMatch(/frm_ouro-v2-/);
  });

  it("recusa arquivo fora da especificação e campos inválidos", async () => {
    const { admin, actor } = setup();
    await expect(admin.saveCosmetic(actor, FRAME)).rejects.toThrow();
    await expect(admin.saveCosmetic(actor, FRAME, { image: png(1024, 1024, 2), thumb: png(256, 256) })).rejects.toThrow("image_no_alpha");
    await expect(admin.saveCosmetic(actor, FRAME, { image: png(1024, 800), thumb: png(256, 256) })).rejects.toThrow("image_aspect");
    await expect(admin.saveCosmetic(actor, { ...FRAME, id: "frame_ouro" }, frameFiles())).rejects.toThrow();
    await expect(admin.saveCosmetic(actor, { ...FRAME, id: "dcl_ouro" }, frameFiles())).rejects.toThrow();
    await expect(admin.saveCosmetic(actor, { ...FRAME, meta: { opening: 0.2 } }, frameFiles())).rejects.toThrow();
    await expect(admin.saveCosmetic(actor, { ...FRAME, meta: { opening: 0.7, shape: "estrela" } }, frameFiles())).rejects.toThrow("shape");
    const sq = await admin.saveCosmetic(actor, { ...FRAME, meta: { opening: 0.7, shape: "square" } }, frameFiles());
    expect(sq.meta).toEqual({ opening: 0.7, shape: "square" });
    await expect(admin.saveCosmetic(actor, { ...FRAME, cost_dc: -1 }, frameFiles())).rejects.toThrow();
  });

  it("o tipo não muda depois de criado", async () => {
    const { admin, actor } = setup();
    await admin.saveCosmetic(actor, FRAME, frameFiles());
    await expect(admin.saveCosmetic(actor, { ...FRAME, kind: "decal" })).rejects.toThrow();
  });
});

describe("decalques", () => {
  it("publica, entra na loja, compra, equipa por aeronave, troca e tira", async () => {
    const { eco, admin, actor } = setup();
    const row = await admin.saveCosmetic(actor, { ...DECAL, active: true }, { image: png(2048, 1024), thumb: png(256, 128) });
    expect(row.active).toBe(true);
    expect(eco.publishedCosmetics()).toHaveLength(1);
    expect(eco.listShop().some((i) => i.id === DECAL.id)).toBe(true);

    const p = eco.authGuest("PILOTO").playerId;
    // Sem posse → recusa
    expect(() => eco.setDecal(p, "f22", "fuselage", DECAL.id)).toThrow("not_owned");

    eco.store.appendTx(p, 0, "test_fund", "f", 1000);
    eco.purchaseItem(p, DECAL.id);

    // Ponto errado → recusa
    expect(() => eco.setDecal(p, "f22", "tail", DECAL.id)).toThrow("wrong_slot");
    // Aeronave sem âncora para o ponto (B-2 não tem fuselagem lateral) → recusa
    expect(() => eco.setDecal(p, "b2", "fuselage", DECAL.id)).toThrow("slot_unsupported");

    // Equipa em dois aviões diferentes
    let load = eco.setDecal(p, "f22", "fuselage", DECAL.id);
    expect(load).toEqual({ f22: { fuselage: DECAL.id } });
    load = eco.setDecal(p, "f15", "fuselage", DECAL.id);
    expect(load).toEqual({ f22: { fuselage: DECAL.id }, f15: { fuselage: DECAL.id } });
    expect(eco.getSnapshot(p).decalLoadout).toEqual(load);

    // Tirar da loja não apaga de quem já comprou
    await admin.setActive(actor, "cosmetics", DECAL.id, false);
    expect(eco.publishedCosmetics()).toHaveLength(0);
    expect(eco.allPublishedCosmetics().some((c) => c.id === DECAL.id)).toBe(true);
    expect(eco.setDecal(p, "f22", "fuselage", DECAL.id)).toEqual(load);

    // Tira do F-22, mantém no F-15
    load = eco.setDecal(p, "f22", "fuselage", null);
    expect(load).toEqual({ f15: { fuselage: DECAL.id } });
  });

  it("trocar o ponto exige imagem na proporção nova", async () => {
    const { admin, actor } = setup();
    await admin.saveCosmetic(actor, DECAL, { image: png(2048, 1024), thumb: png(256, 128) });
    await expect(admin.saveCosmetic(actor, { ...DECAL, meta: { slot: "tail" } })).rejects.toThrow("image_aspect");
    await expect(
      admin.saveCosmetic(actor, { ...DECAL, meta: { slot: "tail" } }, { image: png(2048, 1024), thumb: png(256, 256) }),
    ).rejects.toThrow("image_aspect");
    const ok = await admin.saveCosmetic(actor, { ...DECAL, meta: { slot: "tail" } }, { image: png(1024, 1024), thumb: png(256, 256) });
    expect(ok.meta).toEqual({ slot: "tail", tintable: false });
  });
});

const EMBLEM = {
  id: "emb_falcao",
  kind: "emblem",
  name: "Falcão",
  rarity: "rare",
  cost_dc: 120,
  meta: { layers: [{ type: "shape", shape: "shield", x: 0, y: 0, scale: 1, rotation: 0 }] },
};

describe("emblemas (editor de camadas)", () => {
  it("publica com as camadas, entra na loja, compra, equipa e tira", async () => {
    const { eco, admin, actor } = setup();
    const row = await admin.saveCosmetic(actor, EMBLEM, frameFiles());
    expect(row).toMatchObject({ kind: "emblem", active: true, version: 1 });
    expect(row.meta).toEqual(EMBLEM.meta);
    expect(eco.publishedCosmetics()[0]).toMatchObject({ id: "emb_falcao", kind: "emblem" });
    // As camadas são do painel: o jogo não recebe.
    expect(eco.publishedCosmetics()[0]).not.toHaveProperty("layers");
    expect(eco.listShop().find((i) => i.id === EMBLEM.id)).toMatchObject({ kind: "emblem", costDashiCoins: 120 });

    const p = eco.authGuest("PILOTO").playerId;
    eco.store.appendTx(p, 0, "test_fund", "f", 1000);
    eco.purchaseItem(p, EMBLEM.id);
    let inv = eco.equipItem(p, EMBLEM.id);
    expect(inv.find((i) => i.itemId === EMBLEM.id)!.equipped).toBe(true);
    inv = eco.unequipKind(p, "emblem");
    expect(inv.find((i) => i.itemId === EMBLEM.id)!.equipped).toBe(false);
  });

  it("recusa id do catálogo, imagem fora do quadrado e camadas inválidas", async () => {
    const { admin, actor } = setup();
    await expect(admin.saveCosmetic(actor, { ...EMBLEM, id: "emb_star" }, frameFiles())).rejects.toThrow("id");
    await expect(admin.saveCosmetic(actor, { ...EMBLEM, id: "emb_pioneer" }, frameFiles())).rejects.toThrow("id");
    await expect(admin.saveCosmetic(actor, { ...EMBLEM, id: "frm_falcao" }, frameFiles())).rejects.toThrow("kind");
    await expect(admin.saveCosmetic(actor, EMBLEM, { image: png(2048, 1024), thumb: png(256, 256) })).rejects.toThrow("image_aspect");
    await expect(admin.saveCosmetic(actor, { ...EMBLEM, meta: { layers: "x" } }, frameFiles())).rejects.toThrow("layers");
    await expect(
      admin.saveCosmetic(actor, { ...EMBLEM, meta: { layers: Array.from({ length: 30 }, () => ({})) } }, frameFiles()),
    ).rejects.toThrow("layers");
    await expect(
      admin.saveCosmetic(actor, { ...EMBLEM, meta: { layers: [{ src: "x".repeat(1_000_000) }] } }, frameFiles()),
    ).rejects.toThrow("layers");
  });
});

describe("linhas do banco", () => {
  it("ignora inválidas, aceita decalques e mantém inativas marcadas", () => {
    const base = { name: "X", rarity: "common", cost_dc: 10, image_url: "/a.png", thumb_url: "/b.png", version: 1 };
    const { cosmetics, rejected } = cosmeticsFromRows([
      { ...base, id: "frm_ok", kind: "frame", meta: { opening: 0.7 } },
      { ...base, id: "frm_sem_abertura", kind: "frame", meta: {} },
      { ...base, id: "dcl_ok", kind: "decal", meta: { slot: "tail" } },
      { ...base, id: "frm_off", kind: "frame", meta: { opening: 0.7 }, active: false },
      { ...base, id: "frm_url", kind: "frame", meta: { opening: 0.7 }, image_url: "javascript:x" },
      { ...base, id: "emb_ok", kind: "emblem", meta: { layers: [] } },
      { ...base, id: "frm_tipo_errado", kind: "emblem", meta: {} },
    ]);
    expect(cosmetics.map((c) => `${c.id}:${c.active ? "on" : "off"}`)).toEqual([
      "dcl_ok:on",
      "emb_ok:on",
      "frm_ok:on",
      "frm_off:off",
    ]);
    expect(rejected).toEqual(["cosmetic:frm_sem_abertura", "cosmetic:frm_url", "cosmetic:frm_tipo_errado"]);
  });
});
