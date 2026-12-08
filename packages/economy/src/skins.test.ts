import { describe, expect, it } from "vitest";
import { AdminService, MemoryAdminStore, catalogFromRows, mailFromRows } from "./admin";
import { EconomyService } from "./service";
import { isWebp, skinsFromRows } from "./skins";

const NOW = new Date("2026-12-08T12:00:00Z");

/** WebP mínimo válido no cabeçalho (RIFF....WEBP). */
function webp(extra = 32): Uint8Array {
  const b = new Uint8Array(12 + extra);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50], 8);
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

const SKIN = { id: "skin_f22_selva", aircraft: 0, name: "Selva", rarity: "epic", cost_dc: 450, active: true };

describe("skins publicadas", () => {
  it("publica com arquivos, entra na loja e pode ser comprada", async () => {
    const { eco, mem, admin, actor } = setup();
    const row = await admin.saveSkin(actor, SKIN, { texture: webp(), thumb: webp() });
    expect(row.texture_url).toMatch(/^\/skin-files\/skin_f22_selva-.+\.webp$/);
    expect(mem.files.size).toBe(2);

    const item = eco.listShop().find((i) => i.id === SKIN.id);
    expect(item).toMatchObject({ kind: "skin", costDashiCoins: 450, aircraft: 0 });

    const p = eco.authGuest("PILOTO").playerId;
    eco.store.appendTx(p, 0, "test_fund", "f", 1000);
    eco.purchaseItem(p, SKIN.id);
    expect(eco.listShop(p).find((i) => i.id === SKIN.id)!.owned).toBe(true);
    expect(() => eco.purchaseItem(p, SKIN.id)).toThrow();
  });

  it("criar sem textura é recusado; editar mantém os arquivos", async () => {
    const { admin, actor } = setup();
    await expect(admin.saveSkin(actor, SKIN)).rejects.toThrow();
    const first = await admin.saveSkin(actor, SKIN, { texture: webp(), thumb: webp() });
    const edited = await admin.saveSkin(actor, { ...SKIN, name: "Selva II", cost_dc: 300 });
    expect(edited.texture_url).toBe(first.texture_url);
    expect(edited.name).toBe("Selva II");
  });

  it("arquivo que não é WebP é recusado", async () => {
    const { admin, actor } = setup();
    await expect(
      admin.saveSkin(actor, SKIN, { texture: new Uint8Array(64), thumb: webp() }),
    ).rejects.toThrow();
  });

  it("aeronave não muda depois de publicada", async () => {
    const { admin, actor } = setup();
    await admin.saveSkin(actor, SKIN, { texture: webp(), thumb: webp() });
    await expect(admin.saveSkin(actor, { ...SKIN, aircraft: 3 })).rejects.toThrow();
  });

  it("valida id, preço e raridade", async () => {
    const { admin, actor } = setup();
    const files = { texture: webp(), thumb: webp() };
    await expect(admin.saveSkin(actor, { ...SKIN, id: "selva" }, files)).rejects.toThrow();
    await expect(admin.saveSkin(actor, { ...SKIN, id: "skin_midnight" }, files)).rejects.toThrow();
    await expect(admin.saveSkin(actor, { ...SKIN, cost_dc: -1 }, files)).rejects.toThrow();
    await expect(admin.saveSkin(actor, { ...SKIN, rarity: "mitica" }, files)).rejects.toThrow();
  });

  it("desativada sai da loja", async () => {
    const { eco, admin, actor } = setup();
    await admin.saveSkin(actor, SKIN, { texture: webp(), thumb: webp() });
    await admin.setActive(actor, "skins", SKIN.id, false);
    expect(eco.listShop().some((i) => i.id === SKIN.id)).toBe(false);
  });

  it("skinsFromRows descarta linha inválida e URL estranha", () => {
    const ok = { ...SKIN, texture_url: "/skin-files/a.webp", thumb_url: "https://x.supabase.co/a.webp" };
    const { skins, rejected } = skinsFromRows([
      ok,
      { ...ok, id: "skin_b1", texture_url: "javascript:alert(1)" },
      { ...ok, id: "skin_c1", active: false },
    ]);
    expect(skins.map((s) => s.id)).toEqual([SKIN.id]);
    expect(rejected).toEqual(["skin:skin_b1"]);
  });

  it("isWebp confere o cabeçalho", () => {
    expect(isWebp(webp())).toBe(true);
    expect(isWebp(new Uint8Array(40))).toBe(false);
  });
});
