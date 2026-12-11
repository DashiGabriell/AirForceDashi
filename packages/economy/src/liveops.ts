/**
 * LiveOps — conteúdo com data (temporadas + pool de missões).
 *
 * O código é dono da LÓGICA (métricas, sorteio, níveis); o catálogo é dono do
 * CONTEÚDO e do CALENDÁRIO. Em produção o catálogo vem do Supabase
 * (afd_seasons, afd_season_rewards, afd_mission_pool — ver
 * supabase/migrations/20261204120000_afd_liveops_catalog.sql). Sem banco, usa
 * DEFAULT_LIVEOPS_CATALOG abaixo, que espelha o seed da migration.
 */
import type { DailyConfig } from "./daily";
import type { EventDef } from "./events";
import type { PassRewardDef } from "./monetization";
import type { PublishedSkinDef } from "./skins";
import type { PublishedBundleDef } from "./bundles";
import type { PublishedCosmeticDef } from "./cosmetics";
import type { ShopItemOverride } from "./shopItems";
import type { SiteBanner } from "./banner";
import type { FeedbackForm } from "./feedback";
import type { ShopOfferDef } from "./shop";
import type { MatchMode, OperationDef, OperationKind, OperationMetric } from "./schemas";

export interface SeasonDef {
  id: string;
  name: string;
  /** ISO, inclusivo. */
  startsAt: string;
  /** ISO, exclusivo. */
  endsAt: string;
  levels: number;
  xpPerLevel: number;
  /** Vazio/ausente = trilha gerada por buildSeasonRewards(id, levels). */
  rewards?: PassRewardDef[];
}

/** Uma missão candidata ao sorteio do período. */
export interface MissionPoolEntry {
  id: string;
  kind: OperationKind;
  title: string;
  metric: OperationMetric;
  target: number;
  rewardCredits: number;
  rewardXp: number;
  /** Chance relativa no sorteio (0 = nunca sorteada). */
  weight: number;
  /** Só conta partidas destes modos (ausente = qualquer modo). */
  modes?: MatchMode[];
  /** Bônus "complete as outras do período": não é sorteado, entra sempre. */
  isBonus?: boolean;
  /** Janela opcional em que a missão pode ser sorteada. */
  startsAt?: string;
  endsAt?: string;
}

export interface LiveOpsCatalog {
  seasons: SeasonDef[];
  missionPool: MissionPoolEntry[];
  /** Quantas missões normais sortear por período. */
  slots: Record<OperationKind, number>;
  /** Eventos (janelas com multiplicadores e missões próprias). */
  events: EventDef[];
  /** Ofertas agendadas da vitrine (o resto é sorteado por dia). */
  shopOffers: ShopOfferDef[];
  /** Skins de textura publicadas no painel (ausente = nenhuma). */
  skins?: PublishedSkinDef[];
  /** Molduras/decalques publicados no painel (ausente = nenhum). */
  cosmetics?: PublishedCosmeticDef[];
  /** Itens da loja editados no painel (nome, raridade, preço, à venda). */
  shopItems?: ShopItemOverride[];
  /** Pacotes de skins e cosméticos publicados no painel (ausente = nenhum). */
  bundles?: PublishedBundleDef[];
  /** Faixa de aviso dos menus, editada no painel (ausente = desligada). */
  banner?: SiteBanner;
  /** Formulário de feedback editado no painel (ausente = fechado). */
  feedbackForm?: FeedbackForm;
  /** Calendário de login e 1ª vitória editados no painel (ausente = padrão do código). */
  daily?: DailyConfig;
}

/** Missão sorteada para um período (o que listOperations expõe). */
export interface RolledOperation extends OperationDef {
  modes?: MatchMode[];
}

/**
 * Padrão da economia ideal (docs/economia-ideal.html §7): uma diária só
 * ("conclua 2 partidas", +200 XP), três semanais de 400 XP com troca grátis
 * por dia e o selo da semana ao fechar as três. Missões não pagam crédito.
 * As diárias antigas continuam no pool com peso 0 (o painel pode religar).
 */
export const DEFAULT_LIVEOPS_CATALOG: LiveOpsCatalog = {
  seasons: [
    {
      id: "s1_lake_dusk",
      name: "Temporada 1 — Crepúsculo do Lago",
      startsAt: "2026-12-01T00:00:00.000Z",
      endsAt: "2027-01-26T00:00:00.000Z",
      levels: 40,
      xpPerLevel: 700,
    },
  ],
  slots: { daily: 1, weekly: 3 },
  events: [],
  shopOffers: [],
  missionPool: [
    // ── Diária ──
    { id: "daily_matches", kind: "daily", title: "Conclua 2 partidas", metric: "matches", target: 2, rewardCredits: 0, rewardXp: 200, weight: 10 },
    // ── Semanais ──
    { id: "weekly_matches", kind: "weekly", title: "Conclua 15 partidas", metric: "matches", target: 15, rewardCredits: 0, rewardXp: 400, weight: 10 },
    { id: "weekly_modes", kind: "weekly", title: "Jogue 3 missões diferentes", metric: "distinct_modes", target: 3, rewardCredits: 0, rewardXp: 400, weight: 10 },
    { id: "weekly_special", kind: "weekly", title: "10 objetivos especiais", metric: "special_objectives", target: 10, rewardCredits: 0, rewardXp: 400, weight: 10 },
    { id: "weekly_kills", kind: "weekly", title: "Destrua 80 alvos", metric: "kills", target: 80, rewardCredits: 0, rewardXp: 400, weight: 8 },
    { id: "weekly_aircraft", kind: "weekly", title: "Voe com 4 aeronaves diferentes", metric: "distinct_aircraft", target: 4, rewardCredits: 0, rewardXp: 400, weight: 6 },
    { id: "weekly_tvt_wins", kind: "weekly", title: "Vença 5 partidas TvT", metric: "wins", target: 5, rewardCredits: 0, rewardXp: 400, weight: 5, modes: ["tvt"] },
    { id: "weekly_bonus", kind: "weekly", title: "Selo da semana: feche as 3 semanais", metric: "matches", target: 1, rewardCredits: 0, rewardXp: 0, weight: 0, isBonus: true },
  ],
};

const inWindow = (startsAt: string | undefined, endsAt: string | undefined, t: number) =>
  (!startsAt || Date.parse(startsAt) <= t) && (!endsAt || t < Date.parse(endsAt));

export interface SeasonScheduleNote {
  kind: "gap" | "overlap";
  earlierId: string;
  laterId: string;
}

/**
 * Buraco ou cruzamento entre janelas, em ordem de início. Fim é exclusivo:
 * a próxima pode começar no instante em que a anterior termina.
 * Janela inválida fica de fora.
 */
export function seasonScheduleNotes(
  seasons: { id: string; startsAt: string; endsAt: string }[],
): SeasonScheduleNote[] {
  const sorted = seasons
    .map((s) => ({ ...s, start: Date.parse(s.startsAt), end: Date.parse(s.endsAt) }))
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.start < s.end)
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  const notes: SeasonScheduleNote[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const next = sorted[i]!;
    if (next.start < prev.end) notes.push({ kind: "overlap", earlierId: prev.id, laterId: next.id });
    else if (next.start > prev.end) notes.push({ kind: "gap", earlierId: prev.id, laterId: next.id });
  }
  return notes;
}

/**
 * Temporada em vigor em `now`. Entre temporadas (ou depois da última) segue a
 * mais recente já iniciada, para o passe nunca "sumir"; antes da primeira, a
 * primeira.
 */
export function activeSeason(catalog: LiveOpsCatalog, now = new Date()): SeasonDef {
  const t = now.getTime();
  const sorted = [...catalog.seasons].sort(
    (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
  );
  if (!sorted.length) return DEFAULT_LIVEOPS_CATALOG.seasons[0]!;
  const live = sorted.find((s) => inWindow(s.startsAt, s.endsAt, t));
  if (live) return live;
  const started = sorted.filter((s) => Date.parse(s.startsAt) <= t);
  return started[started.length - 1] ?? sorted[0]!;
}

/**
 * Missões do período: `slots[kind]` normais sorteadas por peso (sem repetir) +
 * o bônus do tipo, que exige todas as sorteadas. O sorteio é determinístico por
 * (kind, periodKey): todo jogador e toda instância da API veem as mesmas
 * missões, sem precisar guardar o sorteio.
 */
export function rollOperations(
  catalog: LiveOpsCatalog,
  kind: OperationKind,
  periodKey: string,
  now = new Date(),
): RolledOperation[] {
  const t = now.getTime();
  const candidates = catalog.missionPool.filter(
    (m) => m.kind === kind && !m.isBonus && m.weight > 0 && inWindow(m.startsAt, m.endsAt, t),
  );
  const rand = seededRandom(`${kind}:${periodKey}`);
  const picked: MissionPoolEntry[] = [];
  const pool = [...candidates].sort((a, b) => a.id.localeCompare(b.id));
  const slots = Math.max(0, catalog.slots[kind] ?? 0);
  while (picked.length < slots && pool.length) {
    const total = pool.reduce((s, m) => s + m.weight, 0);
    let r = rand() * total;
    let idx = pool.findIndex((m) => (r -= m.weight) < 0);
    if (idx < 0) idx = pool.length - 1;
    picked.push(pool.splice(idx, 1)[0]!);
  }

  const out: RolledOperation[] = picked.map(toOperation);
  const bonus = catalog.missionPool.find((m) => m.kind === kind && m.isBonus);
  if (bonus && out.length) {
    out.push({ ...toOperation(bonus), isBonus: true, requires: out.map((o) => o.id) });
  }
  return out;
}

/**
 * Substituta para uma missão trocada: sorteada por peso entre as candidatas do
 * mesmo tipo que não estão em `exclude` (determinística pela `seed`). Null se
 * o pool não tiver alternativa.
 */
export function pickSwapOperation(
  catalog: LiveOpsCatalog,
  kind: OperationKind,
  exclude: readonly string[],
  seed: string,
  now = new Date(),
): RolledOperation | null {
  const t = now.getTime();
  const pool = catalog.missionPool
    .filter(
      (m) =>
        m.kind === kind &&
        !m.isBonus &&
        m.weight > 0 &&
        !exclude.includes(m.id) &&
        inWindow(m.startsAt, m.endsAt, t),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!pool.length) return null;
  const total = pool.reduce((s, m) => s + m.weight, 0);
  let r = seededRandom(seed)() * total;
  const hit = pool.find((m) => (r -= m.weight) < 0) ?? pool[pool.length - 1]!;
  return toOperation(hit);
}

/** A definição de uma missão do pool pelo id (ou null). */
export function poolOperation(catalog: LiveOpsCatalog, id: string): RolledOperation | null {
  const m = catalog.missionPool.find((x) => x.id === id && !x.isBonus);
  return m ? toOperation(m) : null;
}

function toOperation(m: MissionPoolEntry): RolledOperation {
  return {
    id: m.id,
    kind: m.kind,
    title: m.title,
    metric: m.metric,
    target: m.target,
    rewardCredits: m.rewardCredits,
    rewardXp: m.rewardXp,
    ...(m.modes?.length ? { modes: m.modes } : {}),
  };
}

/** FNV-1a → mulberry32: PRNG estável a partir de uma string. */
function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const KINDS: OperationKind[] = ["daily", "weekly"];
const METRICS: OperationMetric[] = [
  "matches",
  "wins",
  "kills",
  "distinct_aircraft",
  "distinct_modes",
  "special_objectives",
];

/**
 * Valida um catálogo vindo do banco. Entradas inválidas são descartadas (com
 * motivo em `rejected`) em vez de derrubar a API; sem nenhuma temporada ou
 * missão válida, cai no padrão.
 */
export function sanitizeCatalog(raw: {
  seasons: SeasonDef[];
  missionPool: MissionPoolEntry[];
  slots?: Partial<Record<OperationKind, number>>;
  events?: EventDef[];
  shopOffers?: ShopOfferDef[];
  daily?: DailyConfig;
  skins?: PublishedSkinDef[];
  cosmetics?: PublishedCosmeticDef[];
  shopItems?: ShopItemOverride[];
  bundles?: PublishedBundleDef[];
}): { catalog: LiveOpsCatalog; rejected: string[] } {
  const rejected: string[] = [];
  const seasons = raw.seasons.filter((s) => {
    const ok =
      !!s.id &&
      Number.isFinite(Date.parse(s.startsAt)) &&
      Number.isFinite(Date.parse(s.endsAt)) &&
      Date.parse(s.startsAt) < Date.parse(s.endsAt) &&
      Number.isInteger(s.levels) &&
      s.levels > 0 &&
      s.xpPerLevel > 0;
    if (!ok) rejected.push(`season:${s.id}`);
    return ok;
  });
  const missionPool = raw.missionPool.filter((m) => {
    const ok =
      !!m.id &&
      KINDS.includes(m.kind) &&
      METRICS.includes(m.metric) &&
      m.target > 0 &&
      m.rewardCredits >= 0 &&
      m.rewardXp >= 0 &&
      m.weight >= 0;
    if (!ok) rejected.push(`mission:${m.id}`);
    return ok;
  });
  const d = DEFAULT_LIVEOPS_CATALOG;
  return {
    catalog: {
      seasons: seasons.length ? seasons : d.seasons,
      missionPool: missionPool.some((m) => !m.isBonus) ? missionPool : d.missionPool,
      slots: { ...d.slots, ...(raw.slots ?? {}) },
      events: raw.events ?? [],
      shopOffers: raw.shopOffers ?? [],
      ...(raw.daily ? { daily: raw.daily } : {}),
      ...(raw.skins?.length ? { skins: raw.skins } : {}),
      ...(raw.cosmetics?.length ? { cosmetics: raw.cosmetics } : {}),
      ...(raw.shopItems?.length ? { shopItems: raw.shopItems } : {}),
      ...(raw.bundles?.length ? { bundles: raw.bundles } : {}),
    },
    rejected,
  };
}
