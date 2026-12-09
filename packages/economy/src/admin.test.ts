import { describe, expect, it } from "vitest";
import {
  AdminService,
  MemoryAdminStore,
  catalogFromRows,
  mailFromRows,
  rowsFromCatalog,
  validateEvent,
  validateMission,
  passRewardItems,
  seasonCurveField,
  validateSeason,
  validateSettings,
  validateShopOffer,
} from "./admin";
import { DEFAULT_DAILY_CONFIG } from "./daily";
import { DEFAULT_LIVEOPS_CATALOG } from "./liveops";
import { EconomyService } from "./service";

const NOW = new Date("2026-12-05T12:00:00Z");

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

const mission = {
  id: "daily_test",
  kind: "daily",
  title: "Teste",
  metric: "kills",
  target: 5,
  reward_credits: 100,
  reward_xp: 50,
  weight: 10,
};

describe("validators", () => {
  it("never saves credit rewards: missions and events pay XP and visuals", () => {
    expect(validateMission(mission)).toMatchObject({ reward_credits: 0, reward_xp: 50 });
    const { event, missions } = validateEvent({
      id: "evt_cr",
      name: "Antigo",
      starts_at: "2026-12-05T00:00:00Z",
      ends_at: "2026-12-07T00:00:00Z",
      credits_mult: 3,
      xp_mult: 2,
      missions: [{ id: "evt_cr_1", title: "t", metric: "kills", target: 5, reward_credits: 900, reward_xp: 100 }],
    });
    expect(event).toMatchObject({ credits_mult: 1, xp_mult: 2 });
    expect(missions[0]).toMatchObject({ reward_credits: 0, reward_xp: 100 });
    expect(() =>
      validateEvent({
        id: "evt_cr2",
        name: "x",
        starts_at: "2026-12-05T00:00:00Z",
        ends_at: "2026-12-07T00:00:00Z",
        final_rewards: [{ kind: "credits", amount: 100 }],
      }),
    ).toThrow("invalid:final_rewards");
  });

  it("accepts a clean mission and rejects each bad field by name", () => {
    expect(validateMission(mission)).toMatchObject({ id: "daily_test", modes: null, active: true });
    expect(() => validateMission({ ...mission, id: "Bad Id" })).toThrow("invalid:id");
    expect(() => validateMission({ ...mission, metric: "nope" })).toThrow("invalid:metric");
    expect(() => validateMission({ ...mission, target: 0 })).toThrow("invalid:target");
    expect(() => validateMission({ ...mission, modes: ["moon"] })).toThrow("invalid:modes");
    expect(() =>
      validateMission({ ...mission, starts_at: "2026-12-06", ends_at: "2026-12-05" }),
    ).toThrow("invalid:ends_at");
  });

  it("validates season rewards against the level count and known items", () => {
    const base = {
      id: "s2_test",
      name: "Temporada 2",
      starts_at: "2027-01-26T00:00:00Z",
      ends_at: "2027-03-23T00:00:00Z",
      levels: 10,
      xp_per_level: 1000,
    };
    const ok = validateSeason(
      {
        ...base,
        rewards: [
          { level: 1, track: "free", kind: "dc", amount: 50, label: "50 DC" },
          { level: 10, track: "premium", kind: "cosmetic", item_id: "frm_ouro", label: "Ouro" },
        ],
      },
      new Set(["frm_ouro"]),
    );
    expect(ok.rewards).toHaveLength(2);
    expect(() =>
      validateSeason({ ...base, rewards: [{ level: 2, track: "free", kind: "cosmetic", item_id: "skin_aurora", label: "x" }] }),
    ).toThrow("invalid:rewards");
    expect(() =>
      validateSeason({ ...base, rewards: [{ level: 11, track: "free", kind: "dc", amount: 1, label: "x" }] }),
    ).toThrow("invalid:rewards");
    // O passe não paga mais crédito.
    expect(() =>
      validateSeason({ ...base, rewards: [{ level: 1, track: "free", kind: "credits", amount: 200, label: "x" }] }),
    ).toThrow("invalid:rewards");
    expect(() =>
      validateSeason({ ...base, rewards: [{ level: 2, track: "free", kind: "cosmetic", item_id: "nope", label: "x" }] }),
    ).toThrow("invalid:rewards");
    const now = Date.parse("2026-12-09T12:00:00Z");
    const live = { starts_at: "2026-12-01T00:00:00Z", levels: 40, xp_per_level: 700 };
    expect(seasonCurveField(undefined, { levels: 30, xp_per_level: 400 }, now)).toBeNull();
    expect(seasonCurveField({ ...live, starts_at: "2026-12-20T00:00:00Z" }, { levels: 30, xp_per_level: 400 }, now)).toBeNull();
    expect(seasonCurveField(live, { levels: 40, xp_per_level: 700 }, now)).toBeNull();
    expect(seasonCurveField(live, { levels: 30, xp_per_level: 700 }, now)).toBe("levels");
    expect(seasonCurveField(live, { levels: 40, xp_per_level: 400 }, now)).toBe("xp_per_level");
  });

  it("requires a 7-day login calendar with valid rewards", () => {
    const calendar = DEFAULT_DAILY_CONFIG.calendar;
    const ok = validateSettings({
      daily_slots: 3,
      weekly_slots: 3,
      login_calendar: calendar,
      first_win_credits: 200,
      first_win_xp: 100,
    });
    expect(ok.login_calendar).toHaveLength(7);
    expect(() => validateSettings({ ...ok, login_calendar: calendar.slice(0, 6) })).toThrow(
      "invalid:login_calendar",
    );
    expect(() =>
      validateSettings({ ...ok, login_calendar: [...calendar.slice(0, 6), [{ kind: "dc", amount: 99_999 }]] }),
    ).toThrow("invalid:login_calendar");
    expect(() => validateSettings({ ...ok, daily_slots: 9 })).toThrow("invalid:daily_slots");
  });

  it("validates events with their missions and shop offers", () => {
    const ev = validateEvent({
      id: "evt_1",
      name: "Fim de semana",
      starts_at: "2026-12-11T00:00:00Z",
      ends_at: "2026-12-14T00:00:00Z",
      xp_mult: 2,
      missions: [{ id: "evt_1_kills", title: "Destrua 30", metric: "kills", target: 30 }],
    });
    expect(ev.event.xp_mult).toBe(2);
    expect(ev.missions[0]).toMatchObject({ event_id: "evt_1", sort: 1 });
    expect(() => validateEvent({ ...ev.event, xp_mult: 4 })).toThrow("invalid:xp_mult");

    const offer = { id: "o1", item_id: "skin_midnight", discount_pct: 50, starts_at: "2026-12-05", ends_at: "2026-12-07" };
    expect(validateShopOffer(offer)).toMatchObject({ featured: false, active: true });
    expect(() => validateShopOffer({ ...offer, discount_pct: 90 })).toThrow("invalid:discount_pct");
    expect(() => validateShopOffer({ ...offer, item_id: "ghost" })).toThrow("invalid:item_id");
    // O emblema do login é prêmio, não item de loja.
    expect(() => validateShopOffer({ ...offer, item_id: "emb_login_cycle" })).toThrow("invalid:item_id");
  });
});

describe("catalogFromRows", () => {
  it("round-trips the default catalog", () => {
    const { catalog, rejected } = catalogFromRows(rowsFromCatalog(DEFAULT_LIVEOPS_CATALOG), NOW);
    expect(rejected).toEqual([]);
    expect(catalog.missionPool.map((m) => m.id)).toEqual(DEFAULT_LIVEOPS_CATALOG.missionPool.map((m) => m.id));
    expect(catalog.seasons).toEqual(DEFAULT_LIVEOPS_CATALOG.seasons);
    expect(catalog.slots).toEqual(DEFAULT_LIVEOPS_CATALOG.slots);
    expect(catalog.daily).toBeUndefined();
  });

  it("falls back to the default calendar when the stored one is broken", () => {
    const rows = rowsFromCatalog();
    rows.liveops_settings[0] = { ...rows.liveops_settings[0], login_calendar: [[{ kind: "dc" }]], first_win_credits: 300 };
    const { catalog, rejected } = catalogFromRows(rows, NOW);
    expect(rejected).toContain("settings:login_calendar");
    expect(catalog.daily!.calendar).toEqual(DEFAULT_DAILY_CONFIG.calendar);
    // Crédito guardado na 1ª vitória não paga mais crédito.
    expect(catalog.daily!.firstWin).toEqual({ credits: 0, xp: DEFAULT_DAILY_CONFIG.firstWin.xp });
  });

  it("drops a stored login calendar that still pays credits", () => {
    const rows = rowsFromCatalog();
    const old = DEFAULT_DAILY_CONFIG.calendar.map(() => [{ kind: "credits", amount: 100 }]);
    rows.liveops_settings[0] = { ...rows.liveops_settings[0], login_calendar: old };
    const { catalog, rejected } = catalogFromRows(rows, NOW);
    expect(rejected).toContain("settings:login_calendar");
    expect(catalog.daily!.calendar).toEqual(DEFAULT_DAILY_CONFIG.calendar);
  });
});

describe("AdminService", () => {
  it("lists the login emblem among reward items but not among shop items", async () => {
    const { admin } = setup();
    const st = await admin.state();
    expect(st.rewardItems.some((i) => i.id === "emb_login_cycle")).toBe(true);
    expect(st.items.some((i) => i.id === "emb_login_cycle")).toBe(false);
    // Cada cosmético do calendário padrão existe na lista do seletor.
    const ids = new Set(st.rewardItems.map((i) => i.id));
    for (const day of st.defaults.daily.calendar) {
      for (const r of day) if (r.kind === "cosmetic") expect(ids.has(r.itemId!)).toBe(true);
    }
  });

  it("keeps the curve of a live season and still saves a new end date", async () => {
    const { admin, actor } = setup();
    const base = {
      id: "s_live",
      name: "Ao vivo",
      starts_at: "2026-12-01T00:00:00Z",
      ends_at: "2027-01-26T00:00:00Z",
      levels: 40,
      xp_per_level: 700,
    };
    await admin.saveSeason(actor, base);
    await admin.saveSeason(actor, { ...base, ends_at: "2026-12-14T03:00:00Z" });
    const saved = (await admin.state()).rows.seasons.find((s) => s.id === "s_live");
    expect(saved).toMatchObject({ ends_at: "2026-12-14T03:00:00.000Z", levels: 40, xp_per_level: 700 });
    await expect(admin.saveSeason(actor, { ...base, levels: 30 })).rejects.toThrow("invalid:levels");
    await expect(admin.saveSeason(actor, { ...base, xp_per_level: 400 })).rejects.toThrow("invalid:xp_per_level");
    expect((await admin.state()).rows.seasons.find((s) => s.id === "s_live")!.ends_at).toBe("2026-12-14T03:00:00.000Z");
  });

  it("lists only published skins and cosmetics as pass items", () => {
    const items = passRewardItems({
      skins: [
        {
          id: "skin_real01",
          aircraft: 1,
          name: "Pintura Real",
          rarity: "rare",
          cost_dc: 200,
          texture_url: "/s/t.webp",
          thumb_url: "/s/th.webp",
          active: false,
        },
        { id: "skin_aurora", name: "Aurora" },
      ],
      cosmetics: [
        {
          id: "emb_realx",
          kind: "emblem",
          name: "Emblema Real",
          rarity: "rare",
          cost_dc: 100,
          image_url: "/c/emb.png",
          thumb_url: "/c/emb-t.png",
          version: 1,
          active: true,
          meta: {},
        },
        { id: "emb_star", name: "Emblema Estrela", kind: "emblem" },
      ],
    });
    expect(items.map((i) => i.id).sort()).toEqual(["emb_realx", "skin_real01"]);
  });

  it("saves a pass cosmetic only when that item is published", async () => {
    const { admin, actor, mem } = setup();
    const base = {
      id: "s_pub",
      name: "Publicada",
      starts_at: "2027-02-01T00:00:00Z",
      ends_at: "2027-03-29T00:00:00Z",
      levels: 40,
      xp_per_level: 700,
    };
    const mock = { level: 1, track: "free", kind: "cosmetic", item_id: "emb_star", label: "Estrela" };
    await expect(admin.saveSeason(actor, { ...base, rewards: [mock] })).rejects.toThrow("invalid:rewards");
    await mem.upsert("cosmetics", [
      {
        id: "emb_realx",
        kind: "emblem",
        name: "Emblema Real",
        rarity: "rare",
        cost_dc: 100,
        image_url: "/c/emb.png",
        thumb_url: "/c/emb-t.png",
        version: 1,
        active: true,
        meta: {},
      },
    ]);
    await admin.saveSeason(actor, {
      ...base,
      rewards: [{ level: 1, track: "free", kind: "cosmetic", item_id: "emb_realx", label: "Emblema Real" }],
    });
    const saved = (await admin.state()).rows.season_rewards.find((r) => r.season_id === "s_pub");
    expect(saved).toMatchObject({ item_id: "emb_realx" });
  });

  it("refuses non-admins", async () => {
    const { eco, admin } = setup();
    const other = eco.authGuest("PILOT");
    await expect(admin.requireAdmin(other.playerId)).rejects.toThrow("forbidden");
  });

  it("saves a mission, applies it to the game and records who did it", async () => {
    const { eco, admin, actor } = setup();
    await admin.saveMission(actor, { ...mission, weight: 1000 });
    expect(eco.liveOps.missionPool.some((m) => m.id === "daily_test")).toBe(true);
    const log = await admin.audit();
    expect(log[0]).toMatchObject({ adminId: actor.playerId, action: "create", entity: "mission_pool", entityId: "daily_test" });

    await admin.setActive(actor, "mission_pool", "daily_test", false);
    expect(eco.liveOps.missionPool.some((m) => m.id === "daily_test")).toBe(false);
    expect((await admin.audit())[0]!.summary).toContain("desligada");
  });

  it("keeps a single active bonus per kind", async () => {
    const { admin, actor } = setup();
    const weekly = { ...mission, kind: "weekly" };
    await expect(
      admin.saveMission(actor, { ...weekly, id: "weekly_bonus_2", is_bonus: true }),
    ).rejects.toThrow("invalid:is_bonus");
    await admin.setActive(actor, "mission_pool", "weekly_bonus", false);
    await admin.saveMission(actor, { ...weekly, id: "weekly_bonus_2", is_bonus: true });
    await expect(admin.setActive(actor, "mission_pool", "weekly_bonus", true)).rejects.toThrow("invalid:is_bonus");
  });

  it("changes the login calendar and first-win bonus the players get", async () => {
    const { eco, admin, actor } = setup();
    // O painel não cria mais crédito no login.
    await expect(
      admin.saveSettings(actor, {
        daily_slots: 2,
        weekly_slots: 3,
        login_calendar: DEFAULT_DAILY_CONFIG.calendar.map(() => [{ kind: "credits", amount: 777 }]),
        first_win_xp: 0,
      }),
    ).rejects.toThrow("invalid:login_calendar");

    const calendar = DEFAULT_DAILY_CONFIG.calendar.map(() => [{ kind: "xp", amount: 777 }]);
    await admin.saveSettings(actor, {
      daily_slots: 2,
      weekly_slots: 3,
      login_calendar: calendar,
      first_win_credits: 500, // campo antigo: ignorado, vira 0
      first_win_xp: 250,
    });
    const player = eco.authGuest("P2");
    const daily = eco.getDaily(player.playerId);
    expect(daily.login.calendar[0]![0]).toMatchObject({ kind: "xp", amount: 777 });
    expect(daily.firstWin).toMatchObject({ credits: 0, xp: 250 });
    const before = eco.store.getWallet(player.playerId)!.credits;
    const xpBefore = eco.store.progression.get(player.playerId)?.xp ?? 0;
    eco.claimDailyLogin(player.playerId);
    expect(eco.store.getWallet(player.playerId)!.credits).toBe(before);
    expect(eco.store.progression.get(player.playerId)!.xp).toBe(xpBefore + 777);
    expect(eco.liveOps.slots.daily).toBe(2);
  });

  it("schedules a shop offer that shows up in the showcase", async () => {
    const { eco, admin, actor } = setup();
    await admin.saveShopOffer(actor, {
      id: "wknd_midnight",
      item_id: "skin_midnight",
      discount_pct: 50,
      starts_at: "2026-12-05T00:00:00Z",
      ends_at: "2026-12-08T00:00:00Z",
      featured: true,
    });
    const first = eco.listShopRotation().offers[0]!;
    expect(first).toMatchObject({ offerId: "wknd_midnight", featured: true, discountPct: 50 });
    await admin.setActive(actor, "shop_offers", "wknd_midnight", false);
    expect(eco.listShopRotation().offers.some((o) => o.offerId === "wknd_midnight")).toBe(false);
  });

  it("sends mail to everyone or one player and can recall it", async () => {
    const { eco, admin, actor } = setup();
    const p = eco.authGuest("P3");
    const sent = await admin.sendMail(actor, {
      kind: "compensation",
      title: "Desculpe",
      body: "Obrigado pela paciência",
      rewards: [{ kind: "dc", amount: 50 }, { kind: "xp", amount: 500 }],
      include_new_players: true,
    });
    // Carta nova não leva crédito.
    await expect(
      admin.sendMail(actor, { kind: "gift", title: "Oi", rewards: [{ kind: "credits", amount: 500 }] }),
    ).rejects.toThrow("invalid:rewards");
    expect(String(sent.id)).toMatch(/^m_[0-9a-f]{32}$/);
    expect(eco.listMail(p.playerId).mail.some((m) => m.id === sent.id)).toBe(true);
    await admin.setActive(actor, "mail", sent.id, false);
    expect(eco.listMail(p.playerId).mail.some((m) => m.id === sent.id)).toBe(false);
    await expect(admin.sendMail(actor, { kind: "gift", title: "Oi", player_id: "ghost" })).rejects.toThrow(
      "invalid:player_id",
    );
  });

  it("saves an event with its missions and keeps mission ids unique across events", async () => {
    const { eco, admin, actor } = setup();
    const event = {
      id: "evt_a",
      name: "Caça-Drone",
      starts_at: "2026-12-05T00:00:00Z",
      ends_at: "2026-12-07T00:00:00Z",
      xp_mult: 2,
      modes: ["antidrone"],
      missions: [{ id: "evt_a_kills", title: "Destrua 30", metric: "kills", target: 30 }],
    };
    await admin.saveEvent(actor, event);
    expect(eco.liveOps.events[0]).toMatchObject({ id: "evt_a", multipliers: { xp: 2 } });
    expect(eco.liveOps.events[0]!.missions).toHaveLength(1);
    await expect(admin.saveEvent(actor, { ...event, id: "evt_b" })).rejects.toThrow("invalid:missions");
    // Reeditar substitui as missões do evento.
    await admin.saveEvent(actor, { ...event, missions: [] });
    expect(eco.liveOps.events[0]!.missions).toHaveLength(0);
  });

  it("summarises players and the economy for the overview", async () => {
    const { eco, admin } = setup();
    const p = eco.authGuest("P4");
    eco.store.appendTx(p.playerId, 300, "test_in", "r1");
    eco.store.appendTx(p.playerId, -100, "test_out", "r2");
    const o = await admin.overview(7);
    expect(o.days).toBe(7);
    expect(o.series).toHaveLength(7);
    expect(o.players.total).toBe(2);
    expect(o.reasons.map((r) => r.reason)).toEqual(expect.arrayContaining(["test_in", "test_out"]));
    expect(o.economy.credits).toBeGreaterThan(0);
    expect((await admin.players("p4")).players).toHaveLength(1);
    expect((await admin.players("x")).players).toEqual([]);
    expect((await admin.players("")).total).toBe(2);
  });

  it("lists pilots by name without a minimum and filters the account", async () => {
    const { eco, admin } = setup();
    const alfa = eco.authGuest("ALFA");
    eco.store.setCredentials(alfa.playerId, "alfa@example.com", "hash");
    eco.store.progression.set(alfa.playerId, { playerId: alfa.playerId, xp: 0, level: 8, rank: "Tenente" });
    eco.authGuest("ZEBRA");

    const all = await admin.players("");
    expect(all.total).toBe(3);
    expect(all.players.map((p) => p.callsign).sort()).toEqual(["ADMIN-1", "ALFA", "ZEBRA"]);

    expect((await admin.players("z")).players.map((p) => p.callsign)).toEqual(["ZEBRA"]);
    expect((await admin.players({ account: "registered" })).players.map((p) => p.callsign)).toEqual(["ALFA"]);
    expect((await admin.players({ account: "guest", sort: "name" })).players.map((p) => p.callsign)).toEqual([
      "ADMIN-1",
      "ZEBRA",
    ]);
    expect((await admin.players({ sort: "level" })).players[0]!.callsign).toBe("ALFA");
  });

  it("builds the full pilot dossier for the ops panel", async () => {
    const { eco, admin, actor } = setup();
    const p = eco.authGuest("BRAVO");
    eco.store.setCredentials(p.playerId, "bravo@example.com", "hash");
    eco.store.appendTx(p.playerId, 50, "test_bonus", "tx1");

    const detail = await admin.playerDetail(eco, p.playerId);
    expect(detail.account.callsign).toBe("BRAVO");
    expect(detail.account.email).toBe("bravo@example.com");
    expect(detail.account.registered).toBe(true);
    expect(detail.account.isAdmin).toBe(false);
    expect(detail.wallet.credits).toBeGreaterThanOrEqual(50);
    expect(detail.transactions.some((t) => t.refId === "tx1")).toBe(true);
    expect(detail.progression.level).toBeGreaterThanOrEqual(1);
    expect(detail.aircraft.length).toBeGreaterThan(0);
    expect(detail.challenges.challenges.length).toBeGreaterThan(0);

    const self = await admin.playerDetail(eco, actor.playerId);
    expect(self.account.isAdmin).toBe(true);

    await expect(admin.playerDetail(eco, "p_missing")).rejects.toThrow("not_found");
  });
});
