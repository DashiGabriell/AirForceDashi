/**
 * Painel de operações (admin) — gerenciar o LiveOps sem abrir o Supabase.
 *
 * O painel fala o formato das LINHAS do banco (colunas snake_case de
 * supabase/migrations/*_afd_*.sql): o que o admin salva é exatamente o que vai
 * para a tabela. Toda entrada passa por um validador aqui (mesmas regras dos
 * CHECKs do banco e dos sanitizadores do jogo), e toda alteração vira uma linha
 * de auditoria (quem, o quê, quando).
 *
 * Onde as linhas moram é problema do AdminStore: em produção o Supabase
 * (apps/api/src/supabase/admin.ts); em dev/testes a memória (MemoryAdminStore).
 */
import {
  BUNDLE_ID_RE,
  BUNDLE_MAX_ITEMS,
  BUNDLE_MAX_PRICE,
  BUNDLE_MIN_ITEMS,
  BUNDLE_NAME_MAX,
  BUNDLE_NAME_MIN,
  BUNDLE_RARITIES,
  bundlesFromRows,
  checkBundleCover,
} from "./bundles";
import { AIRCRAFT_CATALOG } from "./catalog";
import {
  DEFAULT_DAILY_CONFIG,
  FIRST_WIN_CAP,
  LOGIN_CYCLE_DAYS,
  LOGIN_CYCLE_ITEM_ID,
  type DailyConfig,
} from "./daily";
import { sanitizeEvents } from "./events";
import {
  DEFAULT_LIVEOPS_CATALOG,
  sanitizeCatalog,
  type LiveOpsCatalog,
  type MissionPoolEntry,
  type SeasonDef,
} from "./liveops";
import {
  MAIL_KINDS,
  sanitizeMail,
  sanitizeMailReward,
  type MailDef,
  type MailReward,
} from "./mail";
import type { PassRewardDef } from "./monetization";
import type { ItemRarity, MatchMode, OperationMetric, WalletTransaction } from "./schemas";
import { EconomyError, type EconomyService } from "./service";
import { MAX_DISCOUNT, MIN_DISCOUNT, ROTATION_SLOTS, rotationItems, sanitizeShopOffers } from "./shop";
import {
  SKIN_AIRCRAFT_MAX,
  SKIN_ID_RE,
  SKIN_MAX_PRICE,
  SKIN_RARITIES,
  isSkinFinishId,
  isWebp,
  skinsFromRows,
} from "./skins";
import {
  COSMETIC_ID_PREFIX,
  COSMETIC_ID_RE,
  COSMETIC_MAX_PRICE,
  COSMETIC_RARITIES,
  EMBLEM_SPEC,
  FRAME_SPEC,
  checkCosmeticImage,
  checkCosmeticThumb,
  cosmeticsFromRows,
  isCosmeticKind,
  isCosmeticSellable,
  isDecalSlotId,
  isFrameOpening,
  isFrameShape,
  type CosmeticKind,
  type DecalSlotId,
} from "./cosmetics";
import { PIONEER_ITEM_ID } from "./xp";
import {
  adminShopItems,
  normalizeShopItemRow,
  shopItemDefault,
  shopItemsFromRows,
  type AdminShopItem,
} from "./shopItems";
import type { EconomyStore } from "./store";
import { bannerFromRows, validateSiteBanner } from "./banner";
import {
  FEEDBACK_LIMITS,
  feedbackFormFromRows,
  validateFeedbackForm,
  type FeedbackEntry,
  type FeedbackStore,
} from "./feedback";

// ── Tabelas e linhas ────────────────────────────────────────────────

export type AdminTable =
  | "seasons"
  | "season_rewards"
  | "mission_pool"
  | "liveops_settings"
  | "events"
  | "event_missions"
  | "mail"
  | "shop_offers"
  | "skins"
  | "cosmetics"
  | "shop_items"
  | "bundles"
  | "bundle_items"
  | "site_banner"
  | "feedback_form";

export const ADMIN_TABLES: AdminTable[] = [
  "seasons",
  "season_rewards",
  "mission_pool",
  "liveops_settings",
  "events",
  "event_missions",
  "mail",
  "shop_offers",
  "skins",
  "cosmetics",
  "shop_items",
  "bundles",
  "bundle_items",
  "site_banner",
  "feedback_form",
];

export type Row = Record<string, unknown>;
/** Tabelas em que o painel apaga linhas. */
export type RemovableTable = "season_rewards" | "event_missions" | "shop_items" | "bundles" | "bundle_items";
export type AdminRows = Record<AdminTable, Row[]>;

/** Tabelas com coluna `active` (desligar sem apagar). */
export type ToggleEntity = "mission_pool" | "events" | "mail" | "shop_offers" | "skins" | "cosmetics" | "shop_items" | "bundles";
export const TOGGLE_ENTITIES: ToggleEntity[] = ["mission_pool", "events", "mail", "shop_offers", "skins", "cosmetics", "shop_items", "bundles"];

export const ADMIN_MODES: MatchMode[] = [
  "checkpoint",
  "antidrone",
  "freeflight",
  "attack",
  "targetpractice",
  "tvt",
];
export const ADMIN_METRICS: OperationMetric[] = [
  "matches",
  "wins",
  "kills",
  "distinct_aircraft",
  "distinct_modes",
  "special_objectives",
];

export interface AuditEntry {
  id: string;
  adminId: string;
  adminCallsign: string;
  /** create | update | toggle | send */
  action: string;
  /** Tabela/área: mission_pool, seasons, events, mail, shop_offers, liveops_settings */
  entity: string;
  entityId: string;
  /** Frase curta legível ("Missão daily_kills desligada"). */
  summary: string;
  createdAt: string;
}

export interface AdminPlayerRow {
  playerId: string;
  callsign: string;
  registered: boolean;
  createdAt: string;
  credits: number;
  dashiCoins: number;
  level: number;
  /** Liberado para gravar a partida. */
  canRecord: boolean;
}

/** Quantas movimentações de carteira a ficha do piloto devolve (mais recentes). */
export const PLAYER_DETAIL_TX_CAP = 100;

/**
 * Ficha completa do piloto no painel (tudo que dá para ver sem token/senha).
 * Montada a partir do snapshot do jogo + e-mail + extrato + correio completo.
 */
export interface AdminPlayerDetail {
  account: {
    playerId: string;
    callsign: string;
    avatarId: number;
    createdAt: string;
    registered: boolean;
    email: string | null;
    isAdmin: boolean;
    canRecord: boolean;
  };
  wallet: ReturnType<EconomyService["getSnapshot"]>["wallet"];
  progression: ReturnType<EconomyService["getSnapshot"]>["progression"];
  aircraft: ReturnType<EconomyService["getSnapshot"]>["aircraft"];
  inventory: ReturnType<EconomyService["getSnapshot"]>["inventory"];
  mastery: ReturnType<EconomyService["getMastery"]>;
  medals: ReturnType<EconomyService["getSnapshot"]>["medals"];
  operations: ReturnType<EconomyService["getSnapshot"]>["operations"];
  season: ReturnType<EconomyService["getSnapshot"]>["season"];
  mail: ReturnType<EconomyService["listMail"]>;
  unlocks: ReturnType<EconomyService["getSnapshot"]>["unlocks"];
  daily: ReturnType<EconomyService["getSnapshot"]>["daily"];
  challenges: ReturnType<EconomyService["getSnapshot"]>["challenges"];
  settings: ReturnType<EconomyService["getSnapshot"]>["settings"];
  transactions: WalletTransaction[];
}

/** Monta a ficha do piloto já carregado na memória do EconomyService. */
export function buildAdminPlayerDetail(
  eco: EconomyService,
  playerId: string,
  opts: { isAdmin?: boolean; canRecord?: boolean; txLimit?: number } = {},
): AdminPlayerDetail {
  const account = eco.store.accounts.get(playerId);
  if (!account) throw new EconomyError("not_found", 404);
  const snap = eco.getSnapshot(playerId);
  const limit = Math.max(1, Math.min(PLAYER_DETAIL_TX_CAP, Math.floor(opts.txLimit ?? PLAYER_DETAIL_TX_CAP)));
  const transactions = eco.store.txs
    .filter((t) => t.playerId === playerId)
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, limit);
  return {
    account: {
      playerId,
      callsign: account.callsign,
      avatarId: account.avatarId ?? 0,
      createdAt: account.createdAt,
      registered: !!account.email,
      email: account.email ?? null,
      isAdmin: opts.isAdmin === true,
      canRecord: opts.canRecord === true,
    },
    wallet: snap.wallet,
    progression: snap.progression,
    aircraft: snap.aircraft,
    inventory: snap.inventory,
    mastery: eco.getMastery(playerId),
    medals: snap.medals,
    operations: snap.operations,
    season: snap.season,
    mail: eco.listMail(playerId),
    unlocks: snap.unlocks,
    daily: snap.daily,
    challenges: snap.challenges,
    settings: snap.settings,
    transactions,
  };
}

/** Conta no filtro da lista de pilotos. */
export type PlayerAccountFilter = "all" | "registered" | "guest";
/** Ordem da lista de pilotos. */
export type PlayerSort = "newest" | "name" | "level" | "dc";

/** Busca já normalizada: `q` vazio lista todo mundo (até o limite). */
export interface PlayerListQuery {
  q: string;
  account: PlayerAccountFilter;
  sort: PlayerSort;
}

/** Quantos pilotos a lista devolve. */
export const PLAYER_LIST_CAP = 200;
/**
 * Quando a ordem usa nível ou DC (outra tabela), quantas contas a busca
 * varre antes de ordenar e cortar em {@link PLAYER_LIST_CAP}.
 */
export const PLAYER_LIST_SCAN = 1000;

export function sortPlayers(rows: AdminPlayerRow[], sort: PlayerSort): AdminPlayerRow[] {
  const byName = (a: AdminPlayerRow, b: AdminPlayerRow) =>
    a.callsign.localeCompare(b.callsign, "pt") || a.playerId.localeCompare(b.playerId);
  return [...rows].sort((a, b) => {
    if (sort === "name") return byName(a, b);
    if (sort === "level") return b.level - a.level || byName(a, b);
    if (sort === "dc") return b.dashiCoins - a.dashiCoins || byName(a, b);
    return Date.parse(b.createdAt) - Date.parse(a.createdAt) || byName(a, b);
  });
}

function normalizePlayerQuery(
  input: string | { q?: string; account?: string | undefined; sort?: string | undefined },
): PlayerListQuery {
  const raw = typeof input === "string" ? { q: input } : input;
  const account = raw.account === "registered" || raw.account === "guest" ? raw.account : "all";
  const sort = raw.sort === "name" || raw.sort === "level" || raw.sort === "dc" ? raw.sort : "newest";
  return { q: String(raw.q ?? "").trim().slice(0, 60), account, sort };
}

export interface AdminOverviewDay {
  /** YYYY-MM-DD (UTC) */
  day: string;
  newPlayers: number;
  /** Jogadores com alguma movimentação de carteira no dia. */
  activePlayers: number;
  creditsEarned: number;
  creditsSpent: number;
  dcSpent: number;
  transactions: number;
}

export interface AdminOverviewReason {
  reason: string;
  count: number;
  creditsIn: number;
  creditsOut: number;
  dcIn: number;
  dcOut: number;
}

export interface AdminOverview {
  generatedAt: string;
  days: number;
  players: {
    total: number;
    registered: number;
    new24h: number;
    new7d: number;
    active24h: number;
    active7d: number;
  };
  economy: { credits: number; dashiCoins: number };
  series: AdminOverviewDay[];
  reasons: AdminOverviewReason[];
  topItems: { itemId: string; count: number }[];
}

/** Onde o painel lê e grava (Supabase em produção, memória em dev/testes). */
export interface AdminStore {
  isAdmin(playerId: string): Promise<boolean>;
  /** Gravação de partida liberada para este piloto? */
  canRecord(playerId: string): Promise<boolean>;
  setRecorder(playerId: string, allowed: boolean, grantedBy: string): Promise<void>;
  rows(): Promise<AdminRows>;
  /** Upsert pela chave primária da tabela. */
  upsert(table: AdminTable, rows: Row[]): Promise<void>;
  /** Apaga as linhas cujas colunas batem com `match` (filhas e item da loja restaurado ao padrão). */
  remove(table: RemovableTable, match: Row): Promise<void>;
  playerExists(playerId: string): Promise<boolean>;
  findPlayers(query: PlayerListQuery): Promise<{ players: AdminPlayerRow[]; total: number }>;
  audit(entry: AuditEntry): Promise<void>;
  auditLog(limit: number): Promise<AuditEntry[]>;
  overview(days: number, now: Date): Promise<AdminOverview>;
  /** Grava um arquivo público (textura de skin) e devolve a URL. */
  putFile(name: string, bytes: Uint8Array, contentType: string): Promise<string>;
}

// ── Validação ───────────────────────────────────────────────────────

/** Campo inválido → 400 `invalid:<campo>` (o painel destaca o campo). */
function bad(field: string): never {
  throw new EconomyError(`invalid:${field}`, 400);
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;

function slug(v: unknown, field = "id"): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!SLUG_RE.test(s)) bad(field);
  return s;
}

function text(v: unknown, field: string, min: number, max: number): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min || s.length > max) bad(field);
  return s;
}

function int(v: unknown, field: string, min: number, max: number): number {
  const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) bad(field);
  return n;
}

function num(v: unknown, field: string, min: number, max: number): number {
  const n = typeof v === "string" && v.trim() === "" ? NaN : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) bad(field);
  return Math.round(n * 100) / 100;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function iso(v: unknown, field: string): string {
  const t = typeof v === "string" || typeof v === "number" ? Date.parse(String(v)) : NaN;
  if (!Number.isFinite(t)) bad(field);
  return new Date(t).toISOString();
}

function optIso(v: unknown, field: string): string | null {
  return v == null || v === "" ? null : iso(v, field);
}

function checkWindow(startsAt: string | null, endsAt: string | null, field = "ends_at"): void {
  if (startsAt && endsAt && Date.parse(startsAt) >= Date.parse(endsAt)) bad(field);
}

function modes(v: unknown, field = "modes"): MatchMode[] | null {
  if (v == null) return null;
  if (!Array.isArray(v)) bad(field);
  const list = [...new Set(v.map(String))];
  if (list.some((m) => !ADMIN_MODES.includes(m as MatchMode))) bad(field);
  return list.length ? (list as MatchMode[]) : null;
}

function metric(v: unknown): OperationMetric {
  if (!ADMIN_METRICS.includes(v as OperationMetric)) bad("metric");
  return v as OperationMetric;
}

/**
 * Lista de recompensas (carta, prêmio final de evento, casa do login).
 * Economia ideal (Fase 4): o painel não cria mais crédito; só XP, DC e visual.
 */
function rewards(v: unknown, field: string, min: number, max: number): MailReward[] {
  if (!Array.isArray(v) || v.length < min || v.length > max) bad(field);
  const known = knownItemIds();
  return v.map((raw) => {
    const r = sanitizeMailReward(raw);
    if (!r || r.kind === "credits" || (r.kind === "cosmetic" && !known.has(r.itemId!))) bad(field);
    return r;
  });
}

let knownItems: Set<string> | null = null;
/** Cosméticos que existem no jogo (créditos + premium + o do ciclo de login). */
function knownItemIds(): Set<string> {
  knownItems ??= new Set([...rotationItems().map((i) => i.id), LOGIN_CYCLE_ITEM_ID]);
  return knownItems;
}

export function validateMission(input: Row): Row {
  const startsAt = optIso(input.starts_at, "starts_at");
  const endsAt = optIso(input.ends_at, "ends_at");
  checkWindow(startsAt, endsAt);
  const kind = input.kind === "weekly" ? "weekly" : input.kind === "daily" ? "daily" : bad("kind");
  return {
    id: slug(input.id),
    kind,
    title: text(input.title, "title", 1, 80),
    metric: metric(input.metric),
    target: int(input.target, "target", 1, 100_000),
    // Missões pagam só XP (economia ideal §7): crédito antigo vira 0 ao salvar.
    reward_credits: 0,
    reward_xp: int(input.reward_xp ?? 0, "reward_xp", 0, 100_000),
    weight: int(input.weight ?? 10, "weight", 0, 1000),
    modes: modes(input.modes),
    is_bonus: bool(input.is_bonus, false),
    starts_at: startsAt,
    ends_at: endsAt,
    active: bool(input.active, true),
  };
}

/**
 * Temporada já iniciada: níveis e XP por nível não mudam (reclassificaria
 * quem já tem XP). Datas e trilha continuam editáveis. Null se pode gravar.
 */
export function seasonCurveField(
  existing: { starts_at?: unknown; levels?: unknown; xp_per_level?: unknown } | undefined,
  next: { levels?: unknown; xp_per_level?: unknown },
  nowMs: number,
): "levels" | "xp_per_level" | null {
  if (!existing) return null;
  const start = Date.parse(String(existing.starts_at ?? ""));
  if (!Number.isFinite(start) || start > nowMs) return null;
  if (Number(existing.levels) !== Number(next.levels)) return "levels";
  if (Number(existing.xp_per_level) !== Number(next.xp_per_level)) return "xp_per_level";
  return null;
}

/**
 * Itens que o passe pode entregar: skins e cosméticos gravados no banco.
 * Catálogo de código e override de loja desses ids não entram.
 * Skin inativa continua (pode ser exclusiva do passe).
 */
export function passRewardItems(rows: { skins?: Row[]; cosmetics?: Row[] }): { id: string; name: string }[] {
  const skins = skinsFromRows((rows.skins ?? []).map((r) => (r.active === false ? { ...r, active: true } : r))).skins;
  const cosmetics = cosmeticsFromRows(rows.cosmetics ?? []).cosmetics;
  return [...skins.map((s) => ({ id: s.id, name: s.name })), ...cosmetics.map((c) => ({ id: c.id, name: c.name }))].sort((a, b) =>
    a.name.localeCompare(b.name, "pt"),
  );
}

export function validateSeason(input: Row, publishedIds: ReadonlySet<string> = new Set()): { season: Row; rewards: Row[] } {
  const startsAt = iso(input.starts_at, "starts_at");
  const endsAt = iso(input.ends_at, "ends_at");
  checkWindow(startsAt, endsAt);
  const id = slug(input.id);
  const levels = int(input.levels, "levels", 1, 100);
  const season = {
    id,
    name: text(input.name, "name", 1, 60),
    starts_at: startsAt,
    ends_at: endsAt,
    levels,
    xp_per_level: int(input.xp_per_level, "xp_per_level", 100, 100_000),
  };
  const raw = input.rewards == null ? [] : input.rewards;
  if (!Array.isArray(raw) || raw.length > levels * 2) bad("rewards");
  const seen = new Set<string>();
  const rewardRows = raw.map((r: Row) => {
    const level = int(r?.level, "rewards", 1, levels);
    const track = r?.track === "premium" ? "premium" : r?.track === "free" ? "free" : bad("rewards");
    const key = `${level}:${track}`;
    if (seen.has(key)) bad("rewards");
    seen.add(key);
    const kind = r.kind as PassRewardDef["kind"];
    // Passe novo não paga crédito: grátis = DC nos marcos, o resto é visual.
    if (kind !== "dc" && kind !== "cosmetic") bad("rewards");
    const itemId = kind === "cosmetic" ? String(r.item_id ?? "").trim() : null;
    if (kind === "cosmetic" && !publishedIds.has(itemId!)) bad("rewards");
    const amount =
      kind === "cosmetic" ? null : int(r.amount, "rewards", 1, kind === "dc" ? 5_000 : 100_000);
    return {
      season_id: id,
      level,
      track,
      kind,
      amount,
      item_id: itemId,
      label: text(r.label, "rewards", 1, 60),
    };
  });
  return { season, rewards: rewardRows };
}

export function validateBundle(
  input: Row,
  publishedIds: ReadonlySet<string> = new Set(),
): { bundle: Row; items: Row[] } {
  const id = String(input.id ?? "").trim();
  if (!BUNDLE_ID_RE.test(id)) bad("id");
  const name = text(input.name, "name", BUNDLE_NAME_MIN, BUNDLE_NAME_MAX);
  const rarity = BUNDLE_RARITIES.includes(input.rarity as ItemRarity) ? (input.rarity as ItemRarity) : bad("rarity");
  const costDc = int(input.cost_dc, "cost_dc", 1, BUNDLE_MAX_PRICE);
  const active = bool(input.active, true);
  const rawItems = input.items;
  if (!Array.isArray(rawItems) || rawItems.length < BUNDLE_MIN_ITEMS || rawItems.length > BUNDLE_MAX_ITEMS) bad("items");
  const seen = new Set<string>();
  const items: Row[] = rawItems.map((raw, position) => {
    const itemId = String(raw ?? "").trim();
    if (!itemId || seen.has(itemId) || !publishedIds.has(itemId)) bad("items");
    seen.add(itemId);
    return { bundle_id: id, item_id: itemId, position };
  });
  return {
    bundle: { id, name, rarity, cost_dc: costDc, active },
    items,
  };
}

export function validateSettings(input: Row): Row {
  const calendar = input.login_calendar;
  if (!Array.isArray(calendar) || calendar.length !== LOGIN_CYCLE_DAYS) bad("login_calendar");
  return {
    id: 1,
    daily_slots: int(input.daily_slots, "daily_slots", 1, 8),
    weekly_slots: int(input.weekly_slots, "weekly_slots", 1, 8),
    login_calendar: calendar.map((day) => rewards(day, "login_calendar", 1, 3)),
    // 1ª vitória paga só XP.
    first_win_credits: 0,
    first_win_xp: int(input.first_win_xp, "first_win_xp", 0, FIRST_WIN_CAP),
  };
}

export function validateEvent(input: Row): { event: Row; missions: Row[] } {
  const startsAt = iso(input.starts_at, "starts_at");
  const endsAt = iso(input.ends_at, "ends_at");
  checkWindow(startsAt, endsAt);
  const id = slug(input.id);
  const finalTitle =
    input.final_title == null || String(input.final_title).trim() === ""
      ? null
      : text(input.final_title, "final_title", 1, 80);
  const event = {
    id,
    name: text(input.name, "name", 1, 60),
    description: typeof input.description === "string" ? text(input.description, "description", 0, 500) : "",
    starts_at: startsAt,
    ends_at: endsAt,
    // Partidas não pagam crédito: o multiplicador de crédito fica sempre 1.
    credits_mult: 1,
    xp_mult: num(input.xp_mult ?? 1, "xp_mult", 1, 3),
    season_xp_mult: num(input.season_xp_mult ?? 1, "season_xp_mult", 1, 3),
    modes: modes(input.modes),
    final_rewards: rewards(input.final_rewards ?? [], "final_rewards", 0, 5),
    final_title: finalTitle,
    active: bool(input.active, true),
  };
  const raw = input.missions == null ? [] : input.missions;
  if (!Array.isArray(raw) || raw.length > 12) bad("missions");
  const ids = new Set<string>();
  const missions = raw.map((m: Row, i: number) => {
    const mid = slug(m?.id, "missions");
    if (ids.has(mid)) bad("missions");
    ids.add(mid);
    return {
      id: mid,
      event_id: id,
      title: text(m.title, "missions", 1, 80),
      metric: ADMIN_METRICS.includes(m.metric as OperationMetric) ? m.metric : bad("missions"),
      target: int(m.target, "missions", 1, 100_000),
      reward_credits: 0,
      reward_xp: int(m.reward_xp ?? 0, "missions", 0, 100_000),
      modes: modes(m.modes, "missions"),
      sort: i + 1,
    };
  });
  return { event, missions };
}

export function validateShopOffer(input: Row, extraIds?: ReadonlySet<string>): Row {
  const startsAt = iso(input.starts_at, "starts_at");
  const endsAt = iso(input.ends_at, "ends_at");
  checkWindow(startsAt, endsAt);
  const itemId = typeof input.item_id === "string" ? input.item_id.trim() : "";
  // Só item da loja entra na vitrine (o emblema do login não se vende).
  if (!extraIds?.has(itemId) && !rotationItems().some((i) => i.id === itemId)) bad("item_id");
  return {
    id: slug(input.id),
    item_id: itemId,
    discount_pct: int(input.discount_pct, "discount_pct", MIN_DISCOUNT, MAX_DISCOUNT),
    starts_at: startsAt,
    ends_at: endsAt,
    featured: bool(input.featured, false),
    active: bool(input.active, true),
  };
}

/** Carta nova (o id é gerado aqui; carta enviada não se edita, só se recolhe). */
export function validateMail(input: Row, now: Date, id: string): Row {
  const startsAt = input.starts_at ? iso(input.starts_at, "starts_at") : now.toISOString();
  const expiresAt = optIso(input.expires_at, "expires_at");
  checkWindow(startsAt, expiresAt, "expires_at");
  const kind = MAIL_KINDS.includes(input.kind as MailDef["kind"]) ? input.kind : bad("kind");
  const playerId =
    input.player_id == null || String(input.player_id).trim() === ""
      ? null
      : text(input.player_id, "player_id", 1, 80);
  return {
    id,
    player_id: playerId,
    kind,
    title: text(input.title, "title", 1, 80),
    body: typeof input.body === "string" ? text(input.body, "body", 0, 1000) : "",
    rewards: rewards(input.rewards ?? [], "rewards", 0, 5),
    starts_at: startsAt,
    expires_at: expiresAt,
    include_new_players: playerId ? false : bool(input.include_new_players, false),
    active: true,
  };
}

// ── Linhas → catálogo do jogo ───────────────────────────────────────

const isoOrUndef = (v: unknown) => (v ? new Date(String(v)).toISOString() : undefined);

/** Config do retorno diário vinda de afd_liveops_settings (inválida = padrão). */
export function dailyConfigFromSettings(st: Row | null | undefined): {
  daily?: DailyConfig;
  rejected: string[];
} {
  if (!st) return { rejected: [] };
  const hasCalendar = Array.isArray(st.login_calendar);
  const hasFirstWin = st.first_win_credits != null || st.first_win_xp != null;
  if (!hasCalendar && !hasFirstWin) return { rejected: [] };
  const rejected: string[] = [];
  let calendar = DEFAULT_DAILY_CONFIG.calendar;
  if (hasCalendar) {
    const days = (st.login_calendar as unknown[]).map((day) =>
      Array.isArray(day) && day.length ? day.map(sanitizeMailReward) : [null],
    );
    // Calendário antigo com crédito volta ao padrão (login paga XP e visual).
    if (days.length === LOGIN_CYCLE_DAYS && days.every((d) => d.every((r) => r !== null && r.kind !== "credits"))) {
      calendar = days as MailReward[][];
    } else {
      rejected.push("settings:login_calendar");
    }
  }
  const cap = (v: unknown, fallback: number) => {
    const n = Math.floor(Number(v));
    return v != null && Number.isFinite(n) && n >= 0 && n <= FIRST_WIN_CAP ? n : fallback;
  };
  return {
    daily: {
      calendar,
      firstWin: {
        // Linha antiga do banco com crédito na 1ª vitória não paga mais crédito.
        credits: 0,
        xp: cap(st.first_win_xp, DEFAULT_DAILY_CONFIG.firstWin.xp),
      },
    },
    rejected,
  };
}

/**
 * Linhas das tabelas → catálogo que o jogo usa. Mesmo caminho em produção
 * (persist.loadLiveOpsCatalog) e na memória, para o painel e o jogo nunca
 * discordarem. Linhas desligadas/encerradas ficam de fora.
 */
export function catalogFromRows(
  rows: Pick<
    AdminRows,
    "seasons" | "season_rewards" | "mission_pool" | "liveops_settings" | "events" | "event_missions" | "shop_offers"
  > &
    Partial<Pick<AdminRows, "skins" | "cosmetics" | "shop_items" | "bundles" | "bundle_items" | "site_banner" | "feedback_form">>,
  now = new Date(),
): { catalog: LiveOpsCatalog; rejected: string[] } {
  const t = now.getTime();
  const rewardsBySeason = new Map<string, PassRewardDef[]>();
  for (const row of rows.season_rewards) {
    const list = rewardsBySeason.get(row.season_id as string) ?? [];
    list.push({
      level: Number(row.level),
      track: row.track as PassRewardDef["track"],
      kind: row.kind as PassRewardDef["kind"],
      ...(row.amount != null ? { amount: Number(row.amount) } : {}),
      ...(row.item_id ? { itemId: row.item_id as string } : {}),
      label: row.label as string,
    });
    rewardsBySeason.set(row.season_id as string, list);
  }

  const seasons: SeasonDef[] = rows.seasons.map((row) => {
    const rewards = rewardsBySeason.get(row.id as string);
    return {
      id: row.id as string,
      name: row.name as string,
      startsAt: new Date(row.starts_at as string).toISOString(),
      endsAt: new Date(row.ends_at as string).toISOString(),
      levels: Number(row.levels),
      xpPerLevel: Number(row.xp_per_level),
      ...(rewards?.length ? { rewards: rewards.sort((a, b) => a.level - b.level) } : {}),
    };
  });

  const missionPool: MissionPoolEntry[] = rows.mission_pool
    .filter((row) => row.active !== false)
    .map((row) => {
      const startsAt = isoOrUndef(row.starts_at);
      const endsAt = isoOrUndef(row.ends_at);
      return {
        id: row.id as string,
        kind: row.kind as MissionPoolEntry["kind"],
        title: row.title as string,
        metric: row.metric as MissionPoolEntry["metric"],
        target: Number(row.target),
        rewardCredits: Number(row.reward_credits),
        rewardXp: Number(row.reward_xp),
        weight: Number(row.weight),
        ...((row.modes as string[] | null)?.length ? { modes: row.modes as MatchMode[] } : {}),
        ...(row.is_bonus ? { isBonus: true } : {}),
        ...(startsAt ? { startsAt } : {}),
        ...(endsAt ? { endsAt } : {}),
      };
    });

  // Eventos encerrados há mais de um dia saem (o resgate final ainda cabe nas últimas 24h).
  const since = t - 86_400_000;
  const events = sanitizeEvents(
    rows.events.filter((r) => r.active !== false && Date.parse(String(r.ends_at)) >= since),
    rows.event_missions,
  );
  const st = rows.liveops_settings.find((r) => Number(r.id) === 1);
  const daily = dailyConfigFromSettings(st);
  const skins = skinsFromRows(rows.skins ?? []);
  const cosmetics = cosmeticsFromRows(rows.cosmetics ?? []);
  const shopItems = shopItemsFromRows(rows.shop_items ?? []);
  const publishedIds = new Set<string>([
    ...skins.skins.map((s) => s.id),
    ...cosmetics.cosmetics.filter((c) => c.active !== false && isCosmeticSellable(c.kind)).map((c) => c.id),
  ]);
  const shop = sanitizeShopOffers(
    rows.shop_offers.filter((r) => r.active !== false && Date.parse(String(r.ends_at)) >= t),
    publishedIds,
  );

  const bundlePublished = new Set(passRewardItems({ skins: rows.skins ?? [], cosmetics: rows.cosmetics ?? [] }).map((i) => i.id));
  const bundles = bundlesFromRows(rows.bundles ?? [], rows.bundle_items ?? [], bundlePublished);

  const result = sanitizeCatalog({
    seasons,
    missionPool,
    ...(st ? { slots: { daily: Number(st.daily_slots), weekly: Number(st.weekly_slots) } } : {}),
    events: events.events,
    shopOffers: shop.offers,
    ...(daily.daily ? { daily: daily.daily } : {}),
    skins: skins.skins,
    cosmetics: cosmetics.cosmetics,
    shopItems: shopItems.overrides,
    bundles: bundles.bundles,
  });
  const banner = bannerFromRows(rows.site_banner ?? []);
  const feedback = feedbackFormFromRows(rows.feedback_form ?? []);
  return {
    catalog: {
      ...result.catalog,
      ...(banner.banner ? { banner: banner.banner } : {}),
      ...(feedback.form ? { feedbackForm: feedback.form } : {}),
    },
    rejected: [
      ...result.rejected,
      ...banner.rejected,
      ...feedback.rejected,
      ...events.rejected,
      ...shop.rejected,
      ...daily.rejected,
      ...skins.rejected,
      ...cosmetics.rejected,
      ...shopItems.rejected,
      ...bundles.rejected,
    ],
  };
}

/** Cartas ativas das linhas: broadcast (para todos) e pessoais por jogador. */
export function mailFromRows(rows: Row[]): {
  broadcasts: MailDef[];
  personal: Map<string, MailDef[]>;
  rejected: string[];
} {
  const broadcasts: MailDef[] = [];
  const personal = new Map<string, MailDef[]>();
  const rejected: string[] = [];
  for (const row of rows) {
    if (row.active === false) continue;
    const m = sanitizeMail(row as Parameters<typeof sanitizeMail>[0]);
    if (!m) {
      rejected.push(`mail:${String(row.id)}`);
      continue;
    }
    if (m.playerId) personal.set(m.playerId, [...(personal.get(m.playerId) ?? []), m]);
    else broadcasts.push(m);
  }
  return { broadcasts, personal, rejected };
}

/** Catálogo padrão do código → linhas (semente do MemoryAdminStore). */
export function rowsFromCatalog(catalog: LiveOpsCatalog = DEFAULT_LIVEOPS_CATALOG): AdminRows {
  const created = "2026-12-01T00:00:00.000Z";
  return {
    seasons: catalog.seasons.map((s) => ({
      id: s.id,
      name: s.name,
      starts_at: s.startsAt,
      ends_at: s.endsAt,
      levels: s.levels,
      xp_per_level: s.xpPerLevel,
      created_at: created,
    })),
    season_rewards: catalog.seasons.flatMap((s) =>
      (s.rewards ?? []).map((r) => ({
        season_id: s.id,
        level: r.level,
        track: r.track,
        kind: r.kind,
        amount: r.amount ?? null,
        item_id: r.itemId ?? null,
        label: r.label,
      })),
    ),
    mission_pool: catalog.missionPool.map((m) => ({
      id: m.id,
      kind: m.kind,
      title: m.title,
      metric: m.metric,
      target: m.target,
      reward_credits: m.rewardCredits,
      reward_xp: m.rewardXp,
      weight: m.weight,
      modes: m.modes ?? null,
      is_bonus: !!m.isBonus,
      starts_at: m.startsAt ?? null,
      ends_at: m.endsAt ?? null,
      active: true,
      created_at: created,
    })),
    liveops_settings: [
      {
        id: 1,
        daily_slots: catalog.slots.daily,
        weekly_slots: catalog.slots.weekly,
        login_calendar: null,
        first_win_credits: null,
        first_win_xp: null,
      },
    ],
    events: [],
    event_missions: [],
    mail: [],
    shop_offers: [],
    skins: [],
    cosmetics: [],
    shop_items: [],
    bundles: [],
    bundle_items: [],
    site_banner: [],
    feedback_form: [],
  };
}

// ── Telemetria a partir do store (memória) ──────────────────────────

const DAY_MS = 86_400_000;
const dayOf = (iso: string) => iso.slice(0, 10);

export function overviewFromStore(store: EconomyStore, days: number, now: Date): AdminOverview {
  const span = Math.max(1, Math.min(90, Math.floor(days)));
  const t = now.getTime();
  const todayStart = Date.parse(`${dayOf(now.toISOString())}T00:00:00.000Z`);
  const from = todayStart - (span - 1) * DAY_MS;
  const accounts = [...store.accounts.values()];
  const lastSeen = new Map<string, number>();
  for (const tx of store.txs) {
    const at = Date.parse(tx.createdAt);
    if (at > (lastSeen.get(tx.playerId) ?? 0)) lastSeen.set(tx.playerId, at);
  }
  const activeSince = (ms: number) => [...lastSeen.values()].filter((at) => at >= t - ms).length;

  const series: AdminOverviewDay[] = [];
  for (let i = 0; i < span; i++) {
    const day = new Date(from + i * DAY_MS).toISOString().slice(0, 10);
    const txs = store.txs.filter((x) => dayOf(x.createdAt) === day);
    series.push({
      day,
      newPlayers: accounts.filter((a) => dayOf(a.createdAt) === day).length,
      activePlayers: new Set(txs.map((x) => x.playerId)).size,
      creditsEarned: txs.reduce((s, x) => s + Math.max(0, x.deltaCredits), 0),
      creditsSpent: txs.reduce((s, x) => s + Math.max(0, -x.deltaCredits), 0),
      dcSpent: txs.reduce((s, x) => s + Math.max(0, -x.deltaDashiCoins), 0),
      transactions: txs.length,
    });
  }

  const reasons = new Map<string, AdminOverviewReason>();
  for (const x of store.txs) {
    if (Date.parse(x.createdAt) < from) continue;
    const r = reasons.get(x.reason) ?? {
      reason: x.reason,
      count: 0,
      creditsIn: 0,
      creditsOut: 0,
      dcIn: 0,
      dcOut: 0,
    };
    r.count += 1;
    r.creditsIn += Math.max(0, x.deltaCredits);
    r.creditsOut += Math.max(0, -x.deltaCredits);
    r.dcIn += Math.max(0, x.deltaDashiCoins);
    r.dcOut += Math.max(0, -x.deltaDashiCoins);
    reasons.set(x.reason, r);
  }

  const items = new Map<string, number>();
  for (const list of store.inventory.values()) {
    for (const it of list) {
      if (Date.parse(it.acquiredAt) >= from) items.set(it.itemId, (items.get(it.itemId) ?? 0) + 1);
    }
  }

  const wallets = [...store.wallets.values()];
  return {
    generatedAt: now.toISOString(),
    days: span,
    players: {
      total: accounts.length,
      registered: accounts.filter((a) => !!a.email).length,
      new24h: accounts.filter((a) => Date.parse(a.createdAt) >= t - DAY_MS).length,
      new7d: accounts.filter((a) => Date.parse(a.createdAt) >= t - 7 * DAY_MS).length,
      active24h: activeSince(DAY_MS),
      active7d: activeSince(7 * DAY_MS),
    },
    economy: {
      credits: wallets.reduce((s, w) => s + w.credits, 0),
      dashiCoins: wallets.reduce((s, w) => s + w.dashiCoins, 0),
    },
    series,
    reasons: [...reasons.values()].sort((a, b) => b.count - a.count),
    topItems: [...items.entries()]
      .map(([itemId, count]) => ({ itemId, count }))
      .sort((a, b) => b.count - a.count || a.itemId.localeCompare(b.itemId))
      .slice(0, 8),
  };
}

/** AdminStore em memória (dev local e testes). */
export class MemoryAdminStore implements AdminStore {
  readonly tables: AdminRows;
  readonly admins: Set<string>;
  readonly recorders = new Set<string>();
  private readonly log: AuditEntry[] = [];

  constructor(
    private readonly store: EconomyStore,
    adminIds: Iterable<string> = [],
    seed: AdminRows = rowsFromCatalog(),
  ) {
    this.tables = structuredClone(seed);
    this.admins = new Set(adminIds);
  }

  async isAdmin(playerId: string) {
    return this.admins.has(playerId) && this.store.accounts.has(playerId);
  }

  async canRecord(playerId: string) {
    return this.recorders.has(playerId);
  }

  async setRecorder(playerId: string, allowed: boolean) {
    if (allowed) this.recorders.add(playerId);
    else this.recorders.delete(playerId);
  }

  async rows() {
    return structuredClone(this.tables);
  }

  async upsert(table: AdminTable, rows: Row[]) {
    const list = this.tables[table];
    for (const row of rows) {
      const i = list.findIndex((r) => samePk(table, r, row));
      if (i >= 0) list[i] = { ...list[i], ...row };
      else list.push({ created_at: new Date().toISOString(), ...row });
    }
  }

  async remove(table: RemovableTable, match: Row) {
    this.tables[table] = this.tables[table].filter(
      (r) => !Object.entries(match).every(([k, v]) => r[k] === v),
    );
  }

  async playerExists(playerId: string) {
    return this.store.accounts.has(playerId);
  }

  async findPlayers(query: PlayerListQuery) {
    const q = query.q.toLowerCase();
    const rows = [...this.store.accounts.values()]
      .filter((a) => {
        if (query.account === "registered" && !a.email) return false;
        if (query.account === "guest" && a.email) return false;
        if (!q) return true;
        const name = a.callsign.toLowerCase();
        const id = a.playerId.toLowerCase();
        // Uma letra só procura o indicativo. O id entra com 4+ caracteres,
        // senão qualquer letra acerta o id aleatório de todo mundo.
        return name.includes(q) || id === q || (q.length >= 4 && id.includes(q));
      })
      .map((a) => {
        const w = this.store.getWallet(a.playerId);
        return {
          playerId: a.playerId,
          callsign: a.callsign,
          registered: !!a.email,
          createdAt: a.createdAt,
          credits: w?.credits ?? 0,
          dashiCoins: w?.dashiCoins ?? 0,
          level: this.store.progression.get(a.playerId)?.level ?? 1,
          canRecord: this.recorders.has(a.playerId),
        };
      });
    return { players: sortPlayers(rows, query.sort).slice(0, PLAYER_LIST_CAP), total: rows.length };
  }

  async audit(entry: AuditEntry) {
    this.log.unshift(entry);
  }

  async auditLog(limit: number) {
    return this.log.slice(0, limit);
  }

  async overview(days: number, now: Date) {
    return overviewFromStore(this.store, days, now);
  }

  /** Arquivos públicos em memória (dev): servidos pela API em /skin-files/<nome>. */
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();

  async putFile(name: string, bytes: Uint8Array, contentType: string) {
    this.files.set(name, { bytes, contentType });
    return `/skin-files/${encodeURIComponent(name)}`;
  }
}

const PK: Record<AdminTable, string[]> = {
  seasons: ["id"],
  season_rewards: ["season_id", "level", "track"],
  mission_pool: ["id"],
  liveops_settings: ["id"],
  events: ["id"],
  event_missions: ["id"],
  mail: ["id"],
  shop_offers: ["id"],
  skins: ["id"],
  cosmetics: ["id"],
  shop_items: ["id"],
  bundles: ["id"],
  bundle_items: ["bundle_id", "item_id"],
  site_banner: ["id"],
  feedback_form: ["id"],
};

function samePk(table: AdminTable, a: Row, b: Row): boolean {
  return PK[table].every((k) => String(a[k]) === String(b[k]));
}

// ── Serviço do painel ───────────────────────────────────────────────

export interface AdminActor {
  playerId: string;
  callsign: string;
}

/** O que o painel recebe ao abrir: todas as linhas + listas para os seletores. */
export interface AdminState {
  rows: AdminRows;
  /** Linhas que o jogo está ignorando por estarem inválidas (ex.: editadas à mão no banco). */
  rejected: string[];
  items: { id: string; name: string; currency: "cr" | "dc"; basePrice: number; rarity: string }[];
  /** Cosméticos que o painel pode dar de prêmio: os da loja + o emblema do login. */
  rewardItems: { id: string; name: string }[];
  aircraft: { id: string; name: string }[];
  modes: MatchMode[];
  metrics: OperationMetric[];
  limits: {
    rotationSlots: number;
    minDiscount: number;
    maxDiscount: number;
    loginDays: number;
    firstWinCap: number;
  };
  defaults: { daily: DailyConfig };
  /** Todos os itens de loja do código, com o que o painel mudou (página Itens da loja). */
  shopItems: AdminShopItem[];
}

export class AdminService {
  constructor(
    readonly store: AdminStore,
    /** Faz o jogo reler o catálogo depois de uma alteração. */
    private readonly reload: () => Promise<void>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async requireAdmin(playerId: string): Promise<void> {
    if (!(await this.store.isAdmin(playerId))) throw new EconomyError("forbidden", 403);
  }

  async state(): Promise<AdminState> {
    const rows = await this.store.rows();
    const { rejected } = catalogFromRows(rows, this.now());
    const mail = mailFromRows(rows.mail);
    return {
      rows,
      rejected: [...rejected, ...mail.rejected],
      items: dbOfferItems(rows),
      rewardItems: [
        ...rotationItems().map((i) => ({ id: i.id, name: i.name })),
        { id: LOGIN_CYCLE_ITEM_ID, name: "Emblema Assíduo (login)" },
      ],
      aircraft: AIRCRAFT_CATALOG.map((a) => ({ id: a.id, name: a.name })),
      modes: ADMIN_MODES,
      metrics: ADMIN_METRICS,
      limits: {
        rotationSlots: ROTATION_SLOTS,
        minDiscount: MIN_DISCOUNT,
        maxDiscount: MAX_DISCOUNT,
        loginDays: LOGIN_CYCLE_DAYS,
        firstWinCap: FIRST_WIN_CAP,
      },
      defaults: { daily: DEFAULT_DAILY_CONFIG },
      shopItems: adminShopItems(rows.shop_items ?? []),
    };
  }

  async saveMission(actor: AdminActor, input: Row): Promise<Row> {
    const row = validateMission(input);
    const rows = await this.store.rows();
    if (row.is_bonus && row.active) {
      const clash = rows.mission_pool.find(
        (m) => m.is_bonus && m.active !== false && m.kind === row.kind && m.id !== row.id,
      );
      if (clash) bad("is_bonus");
    }
    const existed = rows.mission_pool.some((m) => m.id === row.id);
    await this.store.upsert("mission_pool", [row]);
    await this.done(actor, existed ? "update" : "create", "mission_pool", String(row.id),
      `Missão ${row.kind === "daily" ? "diária" : "semanal"} "${row.title}" ${existed ? "editada" : "criada"}`);
    return row;
  }

  async saveSeason(actor: AdminActor, input: Row): Promise<Row> {
    const rows = await this.store.rows();
    const published = new Set(passRewardItems(rows).map((i) => i.id));
    const { season, rewards } = validateSeason(input, published);
    const prev = rows.seasons.find((s) => s.id === season.id);
    const locked = seasonCurveField(prev, season, this.now().getTime());
    if (locked) bad(locked);
    const existed = Boolean(prev);
    await this.store.upsert("seasons", [season]);
    // A trilha é substituída inteira (sem linhas = trilha gerada pelo código).
    await this.store.remove("season_rewards", { season_id: season.id });
    if (rewards.length) await this.store.upsert("season_rewards", rewards);
    await this.done(actor, existed ? "update" : "create", "seasons", String(season.id),
      `Temporada "${season.name}" ${existed ? "editada" : "criada"} (${rewards.length ? `${rewards.length} recompensas` : "trilha automática"})`);
    return { ...season, rewards };
  }

  async saveSettings(actor: AdminActor, input: Row): Promise<Row> {
    const row = validateSettings(input);
    await this.store.upsert("liveops_settings", [row]);
    await this.done(actor, "update", "liveops_settings", "1",
      `Retorno diário: ${row.daily_slots} diárias, ${row.weekly_slots} semanais, 1ª vitória +${row.first_win_xp} XP`);
    return row;
  }

  /** Faixa de aviso dos menus (aba Faixa de aviso). */
  async saveBanner(actor: AdminActor, input: Row): Promise<Row> {
    const config = validateSiteBanner(input);
    const row = { id: 1, config, updated_at: this.now().toISOString() };
    await this.store.upsert("site_banner", [row]);
    await this.done(actor, "update", "site_banner", "1",
      `Faixa de aviso ${config.enabled ? "ligada" : "desligada"}: "${config.text}"`);
    return row;
  }

  /** Formulário de feedback (aba Feedback). */
  async saveFeedbackForm(actor: AdminActor, input: Row): Promise<Row> {
    const config = validateFeedbackForm(input);
    const row = { id: 1, config, updated_at: this.now().toISOString() };
    await this.store.upsert("feedback_form", [row]);
    await this.done(actor, "update", "feedback_form", "1",
      `Formulário de feedback ${config.enabled ? "aberto" : "fechado"}`);
    return row;
  }

  /** Responde um feedback: a resposta chega no Correio do piloto. */
  async replyFeedback(actor: AdminActor, feedback: FeedbackStore, id: string, message: unknown): Promise<FeedbackEntry> {
    const entry = await feedback.get(id);
    if (!entry) throw new EconomyError("not_found", 404);
    if (!entry.playerId || !entry.registered) throw new EconomyError("cannot_reply", 409);
    if (entry.reply) throw new EconomyError("already_answered", 409);
    const reply = typeof message === "string" ? message.trim() : "";
    if (reply.length < 2 || reply.length > FEEDBACK_LIMITS.reply) bad("reply");
    if (!(await this.store.playerExists(entry.playerId))) throw new EconomyError("not_found", 404);

    const quote = entry.message.length > 200 ? `${entry.message.slice(0, 200)}…` : entry.message;
    // Id preso ao feedback: reenviar depois de uma falha não duplica a carta.
    const mail = validateMail(
      {
        player_id: entry.playerId,
        kind: "system",
        title: "Resposta ao seu feedback",
        body: `${reply}\n\nSua mensagem: "${quote}"`,
        rewards: [],
      },
      this.now(),
      `m_${entry.id}`,
    );
    await this.store.upsert("mail", [mail]);
    const patch = {
      status: "answered" as const,
      reply,
      repliedAt: this.now().toISOString(),
      repliedBy: actor.callsign,
    };
    await feedback.update(id, patch);
    await this.done(actor, "send", "mail", String(mail.id), `Feedback de ${entry.callsign} respondido`);
    return { ...entry, ...patch };
  }

  async saveEvent(actor: AdminActor, input: Row): Promise<Row> {
    const { event, missions } = validateEvent(input);
    const rows = await this.store.rows();
    // Id de missão é global: não pode roubar a de outro evento.
    const taken = rows.event_missions.find(
      (m) => m.event_id !== event.id && missions.some((x) => x.id === m.id),
    );
    if (taken) bad("missions");
    const existed = rows.events.some((e) => e.id === event.id);
    await this.store.upsert("events", [event]);
    await this.store.remove("event_missions", { event_id: event.id });
    if (missions.length) await this.store.upsert("event_missions", missions);
    await this.done(actor, existed ? "update" : "create", "events", String(event.id),
      `Evento "${event.name}" ${existed ? "editado" : "criado"} (${missions.length} missões)`);
    return { ...event, missions };
  }

  async saveShopOffer(actor: AdminActor, input: Row): Promise<Row> {
    const rows = await this.store.rows();
    const extraIds = new Set(dbOfferItems(rows).map((i) => i.id));
    const row = validateShopOffer(input, extraIds);
    const existed = rows.shop_offers.some((o) => o.id === row.id);
    await this.store.upsert("shop_offers", [row]);
    const label = dbOfferItems(rows).find((i) => i.id === row.item_id)?.name ?? itemName(String(row.item_id));
    await this.done(actor, existed ? "update" : "create", "shop_offers", String(row.id),
      `Oferta ${label} -${row.discount_pct}% ${existed ? "editada" : "agendada"}`);
    return row;
  }

  /**
   * Publica ou edita uma skin de textura. Arquivos (WebP) são opcionais na
   * edição; na criação, textura e miniatura são obrigatórias.
   */
  async saveSkin(
    actor: AdminActor,
    input: Row,
    files: { texture?: Uint8Array | null; thumb?: Uint8Array | null } = {},
  ): Promise<Row> {
    const rows = await this.store.rows();
    const prev = rows.skins.find((s) => s.id === input.id);
    const row = validateSkin(input, prev);
    const stamp = this.now().getTime().toString(36);
    if (files.texture) {
      if (!isWebp(files.texture)) bad("texture");
      row.texture_url = await this.store.putFile(`${row.id}-${stamp}.webp`, files.texture, "image/webp");
    }
    if (files.thumb) {
      if (!isWebp(files.thumb)) bad("thumb");
      row.thumb_url = await this.store.putFile(`${row.id}-${stamp}_thumb.webp`, files.thumb, "image/webp");
    }
    if (!row.texture_url) bad("texture");
    if (!row.thumb_url) bad("thumb");
    await this.store.upsert("skins", [row]);
    await this.done(actor, prev ? "update" : "create", "skins", String(row.id),
      `Skin "${row.name}" ${prev ? "editada" : "publicada"} (${row.cost_dc} DC, ${row.rarity})`);
    return row;
  }

  /**
   * Publica/edita uma moldura ou decalque (página Cosméticos). Imagem nova
   * sobe a versão e ganha um arquivo novo (o antigo continua no Storage).
   */
  async saveCosmetic(
    actor: AdminActor,
    input: Row,
    files: { image?: Uint8Array | null; thumb?: Uint8Array | null } = {},
  ): Promise<Row> {
    const rows = await this.store.rows();
    const prev = rows.cosmetics.find((s) => s.id === input.id);
    const row = validateCosmetic(input, prev);
    const kind = row.kind as CosmeticKind;
    const slot = (row.meta as Row).slot as DecalSlotId | undefined;
    if (files.image) {
      const why = checkCosmeticImage(files.image, kind, slot);
      if (why) bad(`image_${why}`);
    }
    if (files.thumb && checkCosmeticThumb(files.thumb)) bad("thumb");
    // Trocar o ponto do decalque exige imagem nova na proporção certa.
    if (prev && kind === "decal" && !files.image && (prev.meta as Row | null)?.slot !== slot) bad("image_aspect");
    const stamp = this.now().getTime().toString(36);
    if (files.image) {
      row.version = prev ? Number(prev.version ?? 1) + 1 : 1;
      row.image_url = await this.store.putFile(`${row.id}-v${row.version}-${stamp}.png`, files.image, "image/png");
    }
    if (files.thumb) {
      row.thumb_url = await this.store.putFile(`${row.id}-v${row.version}-${stamp}_thumb.png`, files.thumb, "image/png");
    }
    if (!row.image_url) bad("image");
    if (!row.thumb_url) bad("thumb");
    await this.store.upsert("cosmetics", [row]);
    const what = kind === "frame" ? "Moldura" : kind === "emblem" ? "Emblema" : "Decalque";
    const where = `${row.cost_dc} DC, ${row.rarity}`;
    await this.done(actor, prev ? "update" : "create", "cosmetics", String(row.id),
      `${what} "${row.name}" ${prev ? "editado" : "publicado"} v${row.version} (${where})`);
    return row;
  }

  /**
   * Edita um item da loja do código, ou cria/atualiza um pacote de DC
   * (`create: true` recusa id que já existe no código ou no banco).
   */
  async saveShopItem(actor: AdminActor, input: Row): Promise<Row> {
    const res = normalizeShopItemRow(input);
    if ("bad" in res) bad(res.bad);
    const row = res.row;
    const def = shopItemDefault(String(row.id));
    const rows = await this.store.rows();
    const existed = rows.shop_items.some((r) => r.id === row.id);
    if (input.create === true && (def || existed)) bad("id");
    await this.store.upsert("shop_items", [row]);
    const off = row.active === false ? " (fora da loja)" : "";
    const name = String(row.name ?? def?.name ?? row.id);
    const detail = def
      ? `Item "${name}" editado${off}`
      : row.kind === "pass"
        ? `Passe "${name}" ${existed ? "atualizado" : "criado"} (R$ ${row.price_brl} · ${row.cost_dc} DC)${off}`
        : `Pacote "${name}" ${existed ? "atualizado" : "criado"} (${row.dashi_coins} DC · R$ ${row.price_brl})${off}`;
    await this.done(actor, existed ? "update" : "create", "shop_items", String(row.id), detail);
    return row;
  }

  /** Volta o item aos valores do código, ou apaga um pacote criado no painel. */
  async resetShopItem(actor: AdminActor, id: unknown): Promise<void> {
    if (typeof id !== "string" || !id) bad("id");
    const rows = await this.store.rows();
    const row = rows.shop_items.find((r) => r.id === id);
    if (!row) throw new EconomyError("not_found", 404);
    const def = shopItemDefault(id);
    if (!def) {
      const product = shopItemsFromRows([row]).overrides[0];
      if (!product?.product) bad("id");
      await this.store.remove("shop_items", { id });
      const noun = product.product === "pass" ? "Passe" : "Pacote";
      await this.done(actor, "delete", "shop_items", id, `${noun} "${product.name ?? id}" apagado`);
      return;
    }
    await this.store.remove("shop_items", { id: def.id });
    await this.done(actor, "reset", "shop_items", def.id, `Item "${def.name}" restaurado ao padrão`);
  }

  /** Cria ou edita um pacote de skins e cosméticos (comprado com Dashi Coins). */
  async saveBundle(actor: AdminActor, input: Row, files: { cover?: Uint8Array | null } = {}): Promise<Row> {
    const rows = await this.store.rows();
    const published = new Set(passRewardItems(rows).map((i) => i.id));
    const { bundle: valid, items } = validateBundle(input, published);
    const prev = rows.bundles.find((b) => b.id === valid.id);
    const existed = Boolean(prev);
    // Capa: envio novo troca; `remove_cover` tira; sem nada, segue a atual.
    let coverUrl: unknown = prev?.cover_url ?? null;
    if (input.remove_cover === true) coverUrl = null;
    if (files.cover) {
      if (checkBundleCover(files.cover)) bad("cover");
      const stamp = this.now().getTime().toString(36);
      coverUrl = await this.store.putFile(`${valid.id}-${stamp}.png`, files.cover, "image/png");
    }
    const bundle: Row = { ...valid, cover_url: coverUrl };
    await this.store.upsert("bundles", [bundle]);
    await this.store.remove("bundle_items", { bundle_id: bundle.id });
    await this.store.upsert("bundle_items", items);
    await this.done(
      actor,
      existed ? "update" : "create",
      "bundles",
      String(bundle.id),
      `Pacote "${bundle.name}" ${existed ? "editado" : "criado"} (${items.length} peças · ${bundle.cost_dc} DC)`,
    );
    return { ...bundle, items: items.map((i) => i.item_id) };
  }

  /** Apaga um pacote criado no painel (quem já comprou mantém as peças). */
  async deleteBundle(actor: AdminActor, id: unknown): Promise<void> {
    if (typeof id !== "string" || !id) bad("id");
    const rows = await this.store.rows();
    const prev = rows.bundles.find((b) => b.id === id);
    if (!prev) throw new EconomyError("not_found", 404);
    await this.store.remove("bundle_items", { bundle_id: id });
    await this.store.remove("bundles", { id });
    await this.done(actor, "delete", "bundles", id, `Pacote "${String(prev.name ?? id)}" apagado`);
  }

  async sendMail(actor: AdminActor, input: Row): Promise<Row> {
    const id = `m_${randomHex(16)}`;
    const row = validateMail(input, this.now(), id);
    if (row.player_id && !(await this.store.playerExists(String(row.player_id)))) bad("player_id");
    await this.store.upsert("mail", [row]);
    const to = row.player_id ? `para ${row.player_id}` : "para todos";
    await this.done(actor, "send", "mail", id, `Carta "${row.title}" enviada ${to}`);
    return row;
  }

  async setActive(actor: AdminActor, entity: unknown, id: unknown, active: unknown): Promise<Row> {
    if (!TOGGLE_ENTITIES.includes(entity as ToggleEntity)) bad("entity");
    if (typeof active !== "boolean") bad("active");
    const table = entity as ToggleEntity;
    const rows = await this.store.rows();
    if (table === "shop_items") {
      // Item do código sem linha ainda: ligar/desligar cria a linha.
      // Pacote criado no painel precisa já existir (não há padrão no código).
      const prev = rows.shop_items.find((r) => r.id === id);
      const def = typeof id === "string" ? shopItemDefault(id) : undefined;
      if (!def && !prev) bad("id");
      const res = normalizeShopItemRow({ ...(prev ?? { id }), active });
      if ("bad" in res) bad(res.bad === "id" ? "id" : res.bad);
      await this.store.upsert("shop_items", [res.row]);
      const label = String(res.row.name ?? def?.name ?? id);
      await this.done(actor, "toggle", table, String(id),
        `Item "${label}" ${active ? "de volta à loja" : "fora da loja"}`);
      return res.row;
    }
    const row = rows[table].find((r) => r.id === id);
    if (!row) throw new EconomyError("not_found", 404);
    // Decalque ainda não é aplicado no avião: não vai para a loja.
    if (table === "cosmetics" && active && isCosmeticKind(row.kind) && !isCosmeticSellable(row.kind)) bad("not_for_sale");
    if (table === "mission_pool" && active && row.is_bonus) {
      const clash = rows.mission_pool.find(
        (m) => m.is_bonus && m.active !== false && m.kind === row.kind && m.id !== row.id,
      );
      if (clash) bad("is_bonus");
    }
    // Upsert com a linha inteira (o Supabase exige as colunas NOT NULL).
    const { created_at: _c, ...rest } = row;
    const next = { ...rest, active };
    await this.store.upsert(table, [next]);
    const label = String(row.title ?? row.name ?? (row.item_id ? itemName(String(row.item_id)) : row.id));
    await this.done(actor, "toggle", table, String(row.id),
      `${ENTITY_LABEL[table]} "${label}" ${active ? "ligada" : "desligada"}`);
    return next;
  }

  async overview(days: number): Promise<AdminOverview> {
    return this.store.overview(Number.isFinite(days) ? days : 14, this.now());
  }

  async players(
    query: string | { q?: string; account?: string | undefined; sort?: string | undefined } = "",
  ): Promise<{ players: AdminPlayerRow[]; total: number }> {
    return this.store.findPlayers(normalizePlayerQuery(query));
  }

  /** Ficha completa: o jogador precisa já estar na memória do EconomyService. */
  async playerDetail(eco: EconomyService, playerId: string): Promise<AdminPlayerDetail> {
    const id = String(playerId ?? "").trim();
    if (!id) throw new EconomyError("not_found", 404);
    if (!eco.store.accounts.has(id)) throw new EconomyError("not_found", 404);
    return buildAdminPlayerDetail(eco, id, {
      isAdmin: await this.store.isAdmin(id),
      canRecord: await this.store.canRecord(id),
    });
  }

  /** O jogo pergunta se mostra o gravador. */
  async canRecord(playerId: string): Promise<boolean> {
    return this.store.canRecord(playerId);
  }

  /** Página Jogadores: libera ou bloqueia a gravação de partida. */
  async setRecorder(actor: AdminActor, playerId: string, allowed: unknown): Promise<{ allowed: boolean }> {
    if (typeof allowed !== "boolean") bad("allowed");
    if (!playerId || !(await this.store.playerExists(playerId))) throw new EconomyError("not_found", 404);
    await this.store.setRecorder(playerId, allowed, actor.playerId);
    await this.done(actor, "toggle", "recorder", playerId,
      `Gravação de partida ${allowed ? "liberada" : "bloqueada"} para ${playerId}`);
    return { allowed };
  }

  /** Auditoria da moderação do Instagram (a gravação é feita pela API). */
  async noteInstagram(actor: AdminActor, playerId: string, action: string, handle: string): Promise<void> {
    const what = action === "block" ? "removido" : action === "unblock" ? "liberado" : "denúncias descartadas";
    await this.done(actor, "toggle", "instagram", playerId, `Instagram @${handle}: ${what}`);
  }

  async audit(limit = 50): Promise<AuditEntry[]> {
    return this.store.auditLog(Math.max(1, Math.min(200, Math.floor(limit))));
  }

  private async done(
    actor: AdminActor,
    action: string,
    entity: string,
    entityId: string,
    summary: string,
  ): Promise<void> {
    await this.reload();
    await this.store.audit({
      id: `a_${randomHex(12)}`,
      adminId: actor.playerId,
      adminCallsign: actor.callsign,
      action,
      entity,
      entityId,
      summary: summary.slice(0, 200),
      createdAt: this.now().toISOString(),
    });
  }
}

const ENTITY_LABEL: Record<ToggleEntity, string> = {
  mission_pool: "Missão",
  events: "Evento",
  mail: "Carta",
  shop_offers: "Oferta",
  skins: "Skin",
  cosmetics: "Cosmético",
  shop_items: "Item da loja",
  bundles: "Pacote",
};

/**
 * Valida o que o painel mandou. A aeronave não muda depois de publicada (a
 * textura só serve no modelo dela). As URLs vêm do upload, não do cliente.
 */
function validateSkin(input: Row, prev: Row | undefined): Row {
  const id = String(input.id ?? "");
  // Nunca reaproveita id de cosmético do código (ex.: skin_midnight premium).
  if (!SKIN_ID_RE.test(id) || rotationItems().some((i) => i.id === id)) bad("id");
  const aircraft = prev ? Number(prev.aircraft) : Number(input.aircraft);
  if (!Number.isInteger(aircraft) || aircraft < 0 || aircraft > SKIN_AIRCRAFT_MAX) bad("aircraft");
  if (prev && input.aircraft !== undefined && Number(input.aircraft) !== aircraft) bad("aircraft");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 40) bad("name");
  if (!SKIN_RARITIES.includes(input.rarity as ItemRarity)) bad("rarity");
  const cost = Number(input.cost_dc);
  if (!Number.isInteger(cost) || cost < 0 || cost > SKIN_MAX_PRICE) bad("cost_dc");
  if (input.active !== undefined && typeof input.active !== "boolean") bad("active");
  if (input.finish != null && input.finish !== "" && !isSkinFinishId(input.finish)) bad("finish");
  const finish = input.finish === undefined ? (prev?.finish ?? null) : isSkinFinishId(input.finish) ? input.finish : null;
  const project = input.project_id == null ? (prev?.project_id ?? null) : String(input.project_id).slice(0, 80);
  return {
    id,
    aircraft,
    name,
    rarity: input.rarity,
    cost_dc: cost,
    texture_url: prev?.texture_url ?? null,
    thumb_url: prev?.thumb_url ?? null,
    project_id: project,
    finish,
    active: input.active ?? prev?.active ?? true,
  };
}

/**
 * Valida molduras/decalques. O tipo não muda depois de criado (o id leva o
 * prefixo dele). URLs e versão vêm do upload, nunca do cliente.
 */
function validateCosmetic(input: Row, prev: Row | undefined): Row {
  const id = String(input.id ?? "");
  if (!COSMETIC_ID_RE.test(id) || id === PIONEER_ITEM_ID || rotationItems().some((i) => i.id === id)) bad("id");
  const kind = prev ? prev.kind : input.kind;
  if (!isCosmeticKind(kind) || !id.startsWith(COSMETIC_ID_PREFIX[kind])) bad("kind");
  if (prev && input.kind !== undefined && input.kind !== kind) bad("kind");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 40) bad("name");
  if (!COSMETIC_RARITIES.includes(input.rarity as ItemRarity)) bad("rarity");
  const cost = Number(input.cost_dc);
  if (!Number.isInteger(cost) || cost < 0 || cost > COSMETIC_MAX_PRICE) bad("cost_dc");
  if (input.active !== undefined && typeof input.active !== "boolean") bad("active");
  const raw = input.meta && typeof input.meta === "object" && !Array.isArray(input.meta) ? (input.meta as Row) : {};
  let meta: Row;
  if (kind === "frame") {
    const opening = raw.opening === undefined ? FRAME_SPEC.opening.default : raw.opening;
    if (!isFrameOpening(opening)) bad("opening");
    const shape = raw.shape === undefined ? "round" : raw.shape;
    if (!isFrameShape(shape)) bad("shape");
    meta = { opening: Math.round(opening * 1000) / 1000, shape };
  } else if (kind === "emblem") {
    // Camadas só servem para reeditar no painel (o jogo usa o PNG).
    const layers = raw.layers === undefined ? [] : raw.layers;
    if (
      !Array.isArray(layers) ||
      layers.length > EMBLEM_SPEC.maxLayers ||
      !layers.every((l) => l && typeof l === "object" && !Array.isArray(l)) ||
      JSON.stringify(layers).length > EMBLEM_SPEC.maxLayersChars
    ) {
      bad("layers");
    }
    meta = { layers };
  } else {
    if (!isDecalSlotId(raw.slot)) bad("slot");
    if (raw.tintable !== undefined && typeof raw.tintable !== "boolean") bad("tintable");
    meta = { slot: raw.slot, tintable: raw.tintable === true };
  }
  const wantActive = input.active ?? prev?.active ?? true;
  // Decalque fica guardado (rascunho) até ser aplicado no avião.
  const active = isCosmeticSellable(kind) ? wantActive : false;
  return {
    id,
    kind,
    name,
    rarity: input.rarity,
    cost_dc: cost,
    image_url: prev?.image_url ?? null,
    thumb_url: prev?.thumb_url ?? null,
    version: Number(prev?.version ?? 1),
    meta,
    active,
  };
}

function itemName(id: string): string {
  return rotationItems().find((i) => i.id === id)?.name ?? id;
}

/**
 * Itens reais existentes e ativos no banco de dados (skins publicadas,
 * cosméticos à venda e itens explicitamente gravados em afd_shop_items).
 */
function dbOfferItems(rows: AdminRows): AdminState["items"] {
  const out: AdminState["items"] = [];
  const seen = new Set<string>();
  const add = (item: AdminState["items"][number]) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  };
  for (const s of skinsFromRows(rows.skins ?? []).skins) {
    add({ id: s.id, name: s.name, currency: "dc", basePrice: s.costDashiCoins, rarity: s.rarity });
  }
  for (const c of cosmeticsFromRows(rows.cosmetics ?? []).cosmetics) {
    if (c.active === false || !isCosmeticSellable(c.kind)) continue;
    add({ id: c.id, name: c.name, currency: "dc", basePrice: c.costDashiCoins, rarity: c.rarity });
  }
  for (const o of shopItemsFromRows(rows.shop_items ?? []).overrides) {
    if (o.active === false) continue;
    const def = shopItemDefault(o.id);
    if (!def || def.kind === "pack") continue;
    const price = o.costDashiCoins ?? def.costDashiCoins;
    if (price == null) continue;
    add({
      id: def.id,
      name: o.name ?? def.name,
      currency: "dc",
      basePrice: price,
      rarity: o.rarity ?? def.rarity ?? "common",
    });
  }
  return out;
}

function randomHex(bytes: number): string {
  const a = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}
