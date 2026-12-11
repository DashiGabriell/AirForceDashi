import {
  aircraftFromId,
  aircraftIdOf,
  clampAvatarId,
  DEFAULT_SETTINGS,
  normalizeLoadoutMap,
  normalizeOwnedAircraft,
  normalizeSelectedAircraft,
  normalizeSettings,
  type FleetAircraftId,
  type LocalProgress,
  type PlayerSettings,
} from "@afd/game-core";
import { Aircraft } from "@afd/shared-types";
import type { AircraftId, ChallengeMatchResult, ChallengeView, PlayerRecord } from "@afd/economy";
import { LEGAL_VERSION } from "@afd/economy";

const TOKEN_KEY = "afd_api_token_v1";
/**
 * Dev: "" → Vite proxy (`vite.config.ts`) → :8787.
 * Prod: "/api" → function Vercel (mesmo domínio), salvo override `VITE_API_URL`.
 */
const API_BASE =
  import.meta.env.VITE_API_URL ??
  (import.meta.env.PROD ? "/api" : "");

export interface ApiSnapshot {
  playerId: string;
  callsign: string;
  /** Retrato do piloto salvo na conta (0..5). */
  avatarId?: number;
  /** null = conta guest (sem login). */
  email?: string | null;
  registered?: boolean;
  /** false = falta aceitar os termos vigentes (ausente em APIs antigas). */
  legalAccepted?: boolean;
  wallet: { credits: number; dashiCoins: number };
  progression: { xp: number; level: number; rank: string };
  aircraft: Array<{ aircraftId: FleetAircraftId }>;
  inventory: Array<{ itemId: string; equipped: boolean }>;
  decalLoadout?: Record<string, Partial<Record<string, string>>>;
  mastery?: MasteryRow[];
  medals?: MedalRow[];
  operations?: OperationRow[];
  /** Níveis liberados segundo o servidor (ausente em APIs antigas). */
  unlocks?: { checkpoint: number };
  /** Resumo da caixa de correio (ausente em APIs antigas). */
  mail?: { unread: number; claimable: number };
  /** Eventos ao vivo (ausente em APIs antigas). */
  events?: LiveEventChip[];
  /** Login diário, 1ª vitória e trocas (ausente em APIs antigas). */
  daily?: DailyView;
  /** Configurações salvas no perfil ({} = nunca salvou). */
  settings?: Record<string, string | number | boolean>;
  /** Desafios de aeronave (ausente em APIs antigas). */
  challenges?: ChallengesSnapshot;
}

/** GET /hangar/challenges e o campo `challenges` do /me. */
export interface ChallengesSnapshot {
  active: AircraftId | null;
  challenges: ChallengeView[];
  starterSwappable: boolean;
}

export interface ShopItem {
  id: string;
  name: string;
  kind: string;
  rarity: string;
  /** Preço em Dashi Coins: a loja só vende em DC (economia ideal §8). */
  costDashiCoins: number;
  /** Já está no inventário do jogador (só com token). */
  owned?: boolean;
  /** Skin de textura publicada: aeronave (enum) e miniatura. */
  aircraft?: number;
  thumb?: string;
  texture?: string;
  /** Data de publicação no banco (ISO), presente apenas em itens publicados. */
  createdAt?: string;
}

export interface DcPack {
  id: string;
  name: string;
  dashiCoins: number;
  priceBrl: number;
  oneTime?: boolean;
  owned?: boolean;
  available?: boolean;
}

export interface PremiumItem {
  id: string;
  name: string;
  rarity: string;
  costDashiCoins: number;
}

export interface PassOffer {
  id: string;
  name: string;
  priceBrl: number;
  /** Mesmo passe pago em Dashi Coins. */
  priceDc: number;
}

export interface SeasonReward {
  level: number;
  track: "free" | "premium";
  kind?: "credits" | "cosmetic" | "dc";
  amount?: number;
  label: string;
  /** Marco dourado (a cada 5 níveis). */
  milestone?: boolean;
  claimable: boolean;
  claimed: boolean;
}

export interface SeasonSnapshot {
  seasonId: string;
  /** Nome da temporada em vigor (catálogo LiveOps). */
  seasonName?: string;
  startsAt?: string;
  xp: number;
  level: number;
  hasPremium: boolean;
  endsAt: string;
  maxLevel: number;
  /** XP por nível do passe (o mesmo XP da carreira). */
  xpPerLevel?: number;
  rewards: SeasonReward[];
  offers: PassOffer[];
}

export interface LobbyStub {
  code: string;
  hostCallsign: string;
  slots: Array<{
    seat: number;
    playerId: string | null;
    callsign: string | null;
    ready: boolean;
  }>;
  status: string;
  note: string;
}

export interface OperationRow {
  id: string;
  kind: "daily" | "weekly";
  title: string;
  progress: number;
  target: number;
  rewardCredits: number;
  rewardXp: number;
  complete: boolean;
  claimed: boolean;
  claimable: boolean;
  resetsAt: string;
  isBonus?: boolean;
  /** Pode ser trocada agora por outra do pool (ausente em APIs antigas). */
  swappable?: boolean;
}

export interface MasteryRow {
  aircraftId: FleetAircraftId;
  xp: number;
  level: number;
  nextReward: { level: number; label: string } | null;
  combatBuff: false;
}

export interface MedalRow {
  id: string;
  name: string;
  description: string;
  unlocked: boolean;
  unlockedAt: string | null;
  /** Ausentes em APIs anteriores às 50 medalhas. */
  category?: "missions" | "combat" | "career" | "fleet" | "routine";
  art?: string;
  tier?: "bronze" | "silver" | "gold";
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  callsign: string;
  mode: string;
  score: number;
  /** Career level and patente of the pilot (older APIs leave them out). */
  level?: number;
  rankName?: string;
  avatarId?: number;
  /** @ do Instagram, só quando o piloto escolheu mostrar. */
  instagram?: string;
  /** TvT: totals behind the score. */
  stats?: { matches: number; wins: number; kills: number; deaths: number };
}

/** Time window of a ranking. */
export type LeaderboardPeriod = "week" | "season" | "all";

export interface LeaderboardView {
  entries: LeaderboardEntry[];
  /** Pilots on the ranking (also those below the rows returned). */
  total: number;
  /** The logged-in player's row, even below the rows returned. */
  me: LeaderboardEntry | null;
}

/** Erro de API com o `code` do servidor (`unauthorized`, `email_taken`, `network`…). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status = 0,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

type MedalNewsListener = (token: string, ids: string[], total: number) => void;
const medalNews = new Set<MedalNewsListener>();

/** Avisa quando uma resposta da API traz medalhas recém-conquistadas. */
export function onMedalNews(listener: MedalNewsListener): () => void {
  medalNews.add(listener);
  return () => medalNews.delete(listener);
}

async function req<T>(
  path: string,
  init: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError("network");
  }
  const news = res.headers.get("x-afd-medals");
  if (news && token) {
    const [ids = "", total] = news.split(";");
    medalNews.forEach((l) => l(token, ids.split(",").filter(Boolean), Number(total) || 0));
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? `http_${res.status}`, res.status);
  }
  return res.json() as Promise<T>;
}

export function loadApiToken(): string | null {
  try {
    return globalThis.localStorage?.getItem(TOKEN_KEY) ?? null;
  } catch {
    return null;
  }
}

export function saveApiToken(token: string): void {
  try {
    globalThis.localStorage?.setItem(TOKEN_KEY, token);
  } catch {
    /* ignore */
  }
}

export function clearApiToken(): void {
  try {
    globalThis.localStorage?.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

export interface Session {
  token: string;
  snapshot: ApiSnapshot;
}

/**
 * Valida o token salvo. `null` = não há token OU o servidor o recusou (401) —
 * nesse caso o token é descartado. Falha de rede/5xx propaga (o chamador decide
 * se segue offline).
 */
export async function restoreSession(): Promise<Session | null> {
  const token = loadApiToken();
  if (!token) return null;
  try {
    const snapshot = await req<ApiSnapshot>("/me", {}, token);
    return { token, snapshot };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      clearApiToken();
      return null;
    }
    throw e;
  }
}

/** Conta guest nova (sem e-mail). Sem nome, ou o antigo DASHI-1, o servidor dá P-000001. */
export async function startGuestSession(callsign?: string): Promise<Session> {
  const chosen = callsign?.trim() ?? "";
  const g = await req<{ token: string }>("/auth/guest", {
    method: "POST",
    body: JSON.stringify({
      ...(chosen && chosen.toLowerCase() !== "dashi-1" ? { callsign: chosen } : {}),
      acceptedTerms: LEGAL_VERSION,
    }),
  });
  saveApiToken(g.token);
  const snapshot = await req<ApiSnapshot>("/me", {}, g.token);
  return { token: g.token, snapshot };
}

/**
 * Cadastro. Se `guestToken` for passado, a conta guest atual é promovida
 * (mantém Credits, frota e progresso).
 */
export async function registerApi(
  input: { email: string; password: string; callsign: string },
  guestToken?: string | null,
): Promise<Session> {
  const r = await req<{ token: string }>(
    "/auth/register",
    { method: "POST", body: JSON.stringify({ ...input, acceptedTerms: LEGAL_VERSION }) },
    guestToken,
  );
  saveApiToken(r.token);
  const snapshot = await req<ApiSnapshot>("/me", {}, r.token);
  return { token: r.token, snapshot };
}

export async function loginApi(input: {
  email: string;
  password: string;
}): Promise<Session> {
  const r = await req<{ token: string }>("/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  saveApiToken(r.token);
  const snapshot = await req<ApiSnapshot>("/me", {}, r.token);
  return { token: r.token, snapshot };
}

export async function acceptTermsApi(token: string): Promise<void> {
  await req("/me/legal", { method: "POST", body: JSON.stringify({ acceptedTerms: LEGAL_VERSION }) }, token);
}

/** Mensagem PT-BR para o código de erro de auth. */
export function authErrorMessage(e: unknown): string {
  const code = e instanceof ApiError ? e.code : "";
  switch (code) {
    case "invalid_email":
      return "E-mail inválido.";
    case "weak_password":
      return "A senha precisa ter de 8 a 128 caracteres.";
    case "invalid_callsign":
      return "Callsign: 3 a 16 caracteres (letras, números, _ ou -).";
    case "callsign_taken":
      return "Este nome de piloto já está em uso. Escolha outro.";
    case "email_taken":
      return "Este e-mail já tem conta. Use “Entrar”.";
    case "already_registered":
      return "Esta conta já está registrada.";
    case "invalid_credentials":
      return "E-mail ou senha incorretos.";
    case "rate_limited":
      return "Muitas tentativas. Aguarde alguns minutos.";
    case "terms_required":
      return "Os termos mudaram. Recarregue a página e aceite novamente.";
    case "persist_failed":
      return "Não foi possível salvar a conta agora. Tente novamente.";
    case "network":
      return "Sem conexão com o servidor.";
    default:
      return "Algo deu errado. Tente novamente.";
  }
}

const PROGRESS_KEY = "afd_progress_v1";

/**
 * Progresso local (desbloqueios de missão, cosméticos, loadouts) ainda não vive
 * no servidor. Ao trocar de conta no mesmo aparelho guardamos uma cópia por
 * jogador para um não herdar o progresso do outro.
 */
export function stashLocalProgress(playerId: string): void {
  try {
    const raw = globalThis.localStorage?.getItem(PROGRESS_KEY);
    if (raw) globalThis.localStorage.setItem(`${PROGRESS_KEY}:${playerId}`, raw);
  } catch {
    /* ignore */
  }
}

/** Restaura a cópia do jogador como progresso ativo. true = havia cópia. */
export function restoreLocalProgress(playerId: string): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(`${PROGRESS_KEY}:${playerId}`);
    if (!raw) return false;
    globalThis.localStorage.setItem(PROGRESS_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function snapshotToProgress(
  snap: ApiSnapshot,
  prev?: LocalProgress,
): LocalProgress {
  const owned = normalizeOwnedAircraft(
    snap.aircraft.map((a) => aircraftFromId(a.aircraftId) ?? Aircraft.F22_RAPTOR),
  );
  const aircraft = normalizeSelectedAircraft(prev?.aircraft, owned);
  return {
    callsign: snap.callsign || prev?.callsign || "DASHI-1",
    avatarId: clampAvatarId(snap.avatarId ?? prev?.avatarId ?? 0),
    skinId: prev?.skinId ?? "factory",
    emblemId: prev?.emblemId ?? "wing",
    effectId: prev?.effectId ?? "trail_off",
    loadouts: prev?.loadouts ?? normalizeLoadoutMap(null),
    aircraft,
    ownedAircraft: owned,
    // O servidor manda no CheckPoint (ranking); sem o campo, vale o aparelho.
    cpUnlocked: snap.unlocks?.checkpoint ?? prev?.cpUnlocked ?? 1,
    adUnlocked: prev?.adUnlocked ?? 1,
    atUnlocked: prev?.atUnlocked ?? 1,
    tpUnlocked: prev?.tpUnlocked ?? 1,
    credits: snap.wallet.credits,
    xp: snap.progression.xp,
    challenges: snap.challenges
      ? challengesFromSnapshot(snap.challenges)
      : (prev?.challenges ?? { active: null, progress: {}, starterLocked: false }),
    // O perfil manda; se nunca salvou no servidor, mantém as do aparelho
    // (e o App envia essas para o perfil).
    settings: hasServerSettings(snap)
      ? normalizeSettings(snap.settings as Partial<PlayerSettings>)
      : (prev?.settings ?? { ...DEFAULT_SETTINGS }),
  };
}

/** Estado local dos desafios a partir da visão do servidor. */
export function challengesFromSnapshot(view: ChallengesSnapshot): LocalProgress["challenges"] {
  const progress: Record<string, number> = {};
  for (const c of view.challenges) {
    if (!c.owned && c.progress > 0) progress[c.aircraftId] = c.progress;
  }
  return { active: view.active, progress, starterLocked: !view.starterSwappable };
}

export function hasServerSettings(snap: ApiSnapshot): boolean {
  return !!snap.settings && Object.keys(snap.settings).length > 0;
}

/** Salva as configurações no perfil do jogador (Supabase). */
export async function saveSettingsApi(
  token: string,
  settings: PlayerSettings,
): Promise<PlayerSettings> {
  const res = await req<{ settings: Record<string, unknown> }>(
    "/settings",
    { method: "PUT", body: JSON.stringify({ settings }) },
    token,
  );
  return normalizeSettings(res.settings as Partial<PlayerSettings>);
}

/** Troca o callsign da conta (e o nome no ranking). Devolve o callsign salvo. */
export async function saveCallsignApi(token: string, callsign: string): Promise<string> {
  const res = await req<{ callsign: string }>(
    "/me/callsign",
    { method: "PUT", body: JSON.stringify({ callsign }) },
    token,
  );
  return res.callsign;
}

export interface MyInstagram {
  handle: string;
  public: boolean;
  blocked: boolean;
}

export async function fetchInstagram(token: string): Promise<MyInstagram | null> {
  return (await req<{ instagram: MyInstagram | null }>("/me/instagram", {}, token)).instagram;
}

/** `handle: null` desvincula. */
export async function saveInstagram(token: string, handle: string | null, isPublic: boolean): Promise<MyInstagram | null> {
  const res = await req<{ instagram: MyInstagram | null }>(
    "/me/instagram",
    { method: "PUT", body: JSON.stringify({ handle, public: isPublic }) },
    token,
  );
  return res.instagram;
}

export async function reportInstagram(token: string, playerId: string): Promise<void> {
  await req("/leaderboard/report-instagram", { method: "POST", body: JSON.stringify({ playerId }) }, token);
}

/** Salva o retrato do piloto na conta. Devolve o id salvo. */
export async function saveAvatarApi(token: string, avatarId: number): Promise<number> {
  const res = await req<{ avatarId: number }>(
    "/me/avatar",
    { method: "PUT", body: JSON.stringify({ avatarId }) },
    token,
  );
  return res.avatarId;
}

export async function grantMatchReward(
  token: string,
  body: {
    matchId: string;
    mode:
      | "checkpoint"
      | "antidrone"
      | "freeflight"
      | "attack"
      | "targetpractice"
      | "tvt";
    won: boolean;
    abandoned?: boolean;
    kills?: number;
    timeLeftSec?: number;
    /** Mísseis disparados e segundos no ar — o perfil soma os dois. */
    missiles?: number;
    durationSec?: number;
    /** Mundo do voo, quando mapId é o circuito. */
    worldId?: string;
    aircraftId?: FleetAircraftId;
    /** Authored course (e.g. "metropolitan" or a Pacific route id like "pacific-crater"). */
    mapId?: string;
    /** Mission level played (the server checks a CheckPoint time against it). */
    level?: number;
  },
): Promise<{
  credited: number;
  xp: number;
  idempotent: boolean;
  wallet: { credits: number };
  masteryXp?: number;
  medalsUnlocked?: string[];
  /** The result entered (or kept) a ranking. */
  ranked?: boolean;
  /** Why the server left a CheckPoint result out of the ranking. */
  rankRejected?:
    | "unknown_course"
    | "invalid_time"
    | "implausible_time"
    | "locked_level"
    | "unknown_level"
    | "implausible_win";
  /** Níveis liberados segundo o servidor. */
  unlocks?: { checkpoint: number };
  /** Evento(s) que multiplicaram esta partida. */
  eventBoost?: { eventIds: string[] } & EventMultipliers;
  /** Bônus da primeira vitória do dia (já incluído em `wallet`). */
  firstWin?: { credits: number; xp: number };
  /** Desafio de aeronave que andou nesta partida. */
  challenge?: ChallengeMatchResult;
}> {
  return req("/rewards/grant", { method: "POST", body: JSON.stringify(body) }, token);
}

export async function fetchChallenges(token: string): Promise<ChallengesSnapshot> {
  return req("/hangar/challenges", {}, token);
}

/** Marca o desafio que avança nas próximas partidas. */
export async function setActiveChallengeApi(
  token: string,
  aircraftId: FleetAircraftId,
): Promise<ChallengesSnapshot> {
  return req(
    "/hangar/challenge",
    { method: "POST", body: JSON.stringify({ aircraftId }) },
    token,
  );
}

/** Troca o caça inicial (F-22 ↔ F-15) antes da primeira partida. */
export async function chooseStarterApi(
  token: string,
  aircraftId: FleetAircraftId,
): Promise<ChallengesSnapshot & { removed: FleetAircraftId | null }> {
  return req(
    "/hangar/starter",
    { method: "POST", body: JSON.stringify({ aircraftId }) },
    token,
  );
}

export async function fetchShop(token?: string | null): Promise<ShopItem[]> {
  const data = await req<{ items: ShopItem[] }>("/shop/catalog", {}, token);
  return data.items;
}

export interface ShopBundlePiece {
  id: string;
  name: string;
  kind: string;
  rarity: string;
  costDashiCoins: number;
  thumb?: string;
  aircraft?: number;
  owned: boolean;
}

export interface ShopBundle {
  id: string;
  name: string;
  rarity: string;
  costDashiCoins: number;
  totalDc: number;
  owned: boolean;
  items: ShopBundlePiece[];
  /** Capa 16:9 (caminho público da API ou do Storage). */
  coverUrl?: string;
  createdAt?: string;
}

export async function fetchShopCatalogFull(token?: string | null): Promise<{ items: ShopItem[]; bundles: ShopBundle[] }> {
  const data = await req<{ items: ShopItem[]; bundles?: ShopBundle[] }>("/shop/catalog", {}, token);
  return { items: data.items, bundles: data.bundles ?? [] };
}

export async function purchaseBundleApi(
  token: string,
  bundleId: string,
): Promise<{ ok: boolean; bundleId: string; cost: number; granted: string[]; wallet: { credits: number; dashiCoins: number } }> {
  return req(
    "/shop/bundles/purchase",
    { method: "POST", body: JSON.stringify({ bundleId }) },
    token,
  );
}

export async function purchaseItemApi(
  token: string,
  itemId: string,
): Promise<{ ok: boolean; cost: number; wallet: { credits: number; dashiCoins: number } }> {
  return req(
    "/shop/purchase",
    { method: "POST", body: JSON.stringify({ itemId }) },
    token,
  );
}

export async function fetchFlags(): Promise<{ f15CostCredits: number }> {
  return req("/flags");
}

/** Equipa um cosmético do inventário (moldura: troca a anterior). */
export async function equipItemApi(
  token: string,
  itemId: string,
): Promise<{ inventory: Array<{ itemId: string; equipped: boolean }> }> {
  return req("/inventory/equip", { method: "POST", body: JSON.stringify({ itemId }) }, token);
}

/** Tira o cosmético equipado de um tipo (ex.: "frame" = ficar sem moldura). */
export async function unequipKindApi(
  token: string,
  kind: "frame" | "emblem",
): Promise<{ inventory: Array<{ itemId: string; equipped: boolean }> }> {
  return req("/inventory/unequip", { method: "POST", body: JSON.stringify({ kind }) }, token);
}

/** Equipa ou remove (itemId = null) um decalque em (aircraftId, slot). */
export async function setDecalApi(
  token: string,
  aircraftId: string,
  slot: string,
  itemId: string | null,
): Promise<{ decalLoadout: Record<string, Partial<Record<string, string>>> }> {
  return req(
    "/inventory/decals",
    { method: "POST", body: JSON.stringify({ aircraftId, slot, itemId }) },
    token,
  );
}

/** Snapshot da conta logada (carteira, progressão…), direto do servidor. */
/** Gravação de partida liberada pelo admin (página Jogadores do Ops)? */
export async function fetchRecorderAllowed(token: string): Promise<boolean> {
  const res = await fetch(`${API_BASE}/me/recorder`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return false;
  return ((await res.json()) as { allowed?: boolean }).allowed === true;
}

export async function fetchMe(token: string): Promise<ApiSnapshot> {
  return req("/me", {}, token);
}

/** Estado de um dado vindo da API, para telas mostrarem carregando/erro/sem conta. */
export type Remote<T> =
  | { status: "signedout" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

/** Mensagem legível para um erro de leitura da API. */
export function loadErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "network") return "Sem conexão com o servidor.";
    if (e.status === 401) return "Sessão expirada. Entre de novo na sua conta.";
    if (e.status >= 500) return "Servidor indisponível no momento.";
    return `O servidor recusou o pedido (${e.code}).`;
  }
  return "Falha ao carregar os dados.";
}

export async function fetchOperations(token: string): Promise<{
  operations: OperationRow[];
  claimable: number;
}> {
  return req("/operations", {}, token);
}

export async function claimOperationApi(
  token: string,
  defId: string,
): Promise<{
  credited: number;
  xp: number;
  /** Selo da semana, quando o resgate foi o bônus das semanais. */
  itemId?: string;
  wallet: { credits: number };
  operations: OperationRow[];
}> {
  return req(
    "/operations/claim",
    { method: "POST", body: JSON.stringify({ defId }) },
    token,
  );
}

export async function fetchMastery(token: string): Promise<MasteryRow[]> {
  const data = await req<{ mastery: MasteryRow[] }>("/mastery", {}, token);
  return data.mastery;
}

export async function fetchMedals(token: string): Promise<MedalRow[]> {
  const data = await req<{ medals: MedalRow[] }>("/medals", {}, token);
  return data.medals;
}

/** Carreira e histórico de partidas da conta. */
export async function fetchRecord(token: string): Promise<PlayerRecord> {
  return req("/me/record", {}, token);
}

/** Registra um voo livre ao sair. Não paga XP. */
export async function recordFreeFlight(
  token: string,
  body: {
    matchId: string;
    durationSec: number;
    missiles?: number;
    mapId?: string;
    aircraftId?: AircraftId;
  },
): Promise<{ recorded: boolean; idempotent: boolean }> {
  return req("/me/sortie", { method: "POST", body: JSON.stringify(body), keepalive: true }, token);
}

export async function fetchLeaderboard(
  mode:
    | "checkpoint"
    | "antidrone"
    | "freeflight"
    | "attack"
    | "targetpractice"
    | "tvt",
  /** CheckPoint course: `lv7`, `metropolitan` or a Pacific route (each has its own ranking). */
  course?: string,
  period: LeaderboardPeriod = "all",
  /** Logged in: the answer also carries the player's own row. */
  token?: string | null,
): Promise<LeaderboardView> {
  const q = new URLSearchParams({ mode, period, limit: "50" });
  if (mode === "checkpoint" && course) q.set("course", course);
  const data = await req<{ entries: LeaderboardEntry[]; total?: number; me?: LeaderboardEntry | null }>(
    `/leaderboard?${q}`,
    {},
    token,
  );
  return { entries: data.entries, total: data.total ?? data.entries.length, me: data.me ?? null };
}

export async function fetchPremiumShop(token?: string | null): Promise<{
  packs: DcPack[];
  items: PremiumItem[];
  passes: PassOffer[];
}> {
  return req("/shop/premium", {}, token);
}

export async function startCheckout(
  token: string,
  body: { kind: "dc_pack"; packId: string } | { kind: "pass"; offerId: string },
): Promise<{ url: string; orderNsu: string }> {
  return req("/payments/checkout", { method: "POST", body: JSON.stringify(body) }, token);
}

export interface CheckoutReturn {
  orderNsu: string;
  slug: string;
  transactionNsu: string;
}

export function readCheckoutReturn(search = window.location.search): CheckoutReturn | null {
  const q = new URLSearchParams(search);
  const orderNsu = q.get("order_nsu");
  const slug = q.get("slug");
  const transactionNsu = q.get("transaction_nsu");
  if (!orderNsu || !slug || !transactionNsu) return null;
  return { orderNsu, slug, transactionNsu };
}

export function stripCheckoutReturn(): void {
  const url = new URL(window.location.href);
  for (const key of ["order_nsu", "slug", "transaction_nsu", "capture_method", "receipt_url"]) {
    url.searchParams.delete(key);
  }
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

export interface CheckoutConfirm {
  ok: true;
  status: "paid" | "pending";
  kind: "dc_pack" | "pass";
  productId: string;
  creditedDc: number;
  already: boolean;
  delivered: boolean;
  wallet: { credits: number; dashiCoins: number };
}

export async function confirmCheckout(token: string, body: CheckoutReturn): Promise<CheckoutConfirm> {
  return req(
    "/payments/checkout/confirm",
    {
      method: "POST",
      body: JSON.stringify({
        orderNsu: body.orderNsu,
        slug: body.slug,
        transactionNsu: body.transactionNsu,
      }),
    },
    token,
  );
}

export async function purchasePremiumApi(
  token: string,
  itemId: string,
): Promise<{ costDc: number; wallet: { credits: number; dashiCoins: number } }> {
  return req(
    "/shop/premium/purchase",
    { method: "POST", body: JSON.stringify({ itemId }) },
    token,
  );
}

export async function fetchSeason(token: string): Promise<SeasonSnapshot> {
  return req("/season", {}, token);
}

export async function buyPassWithDcApi(
  token: string,
  offerId: string,
): Promise<{ season: SeasonSnapshot; wallet: { credits: number; dashiCoins: number } }> {
  return req("/season/buy-dc", { method: "POST", body: JSON.stringify({ offerId }) }, token);
}

export async function claimSeasonReward(
  token: string,
  level: number,
  track: "free" | "premium",
): Promise<{
  wallet: { credits: number; dashiCoins: number };
  season: SeasonSnapshot;
}> {
  return req(
    "/season/claim",
    { method: "POST", body: JSON.stringify({ level, track }) },
    token,
  );
}

export async function createLobbyApi(token: string): Promise<LobbyStub> {
  return req("/lobby/create", { method: "POST", body: "{}" }, token);
}

export { aircraftIdOf };

// ── Caixa de correio ─────────────────────────────────────────────────

export interface MailRewardRow {
  kind: "credits" | "dc" | "xp" | "season_xp" | "cosmetic";
  amount?: number;
  itemId?: string;
  label: string;
}

export interface MailRow {
  id: string;
  kind: "system" | "compensation" | "event" | "gift";
  title: string;
  body: string;
  rewards: MailRewardRow[];
  startsAt: string;
  expiresAt: string | null;
  read: boolean;
  claimed: boolean;
  claimable: boolean;
}

export interface MailBox {
  mail: MailRow[];
  unread: number;
  claimable: number;
}

export interface MailClaimResult extends MailBox {
  wallet: { credits: number; dashiCoins: number };
}

export async function fetchMail(token: string): Promise<MailBox> {
  return req("/mail", {}, token);
}

export async function readMailApi(token: string, mailId: string): Promise<MailBox> {
  return req("/mail/read", { method: "POST", body: JSON.stringify({ mailId }) }, token);
}

export async function claimMailApi(
  token: string,
  mailId: string,
): Promise<MailClaimResult & { granted: string[] }> {
  return req("/mail/claim", { method: "POST", body: JSON.stringify({ mailId }) }, token);
}

export async function claimAllMailApi(
  token: string,
): Promise<MailClaimResult & { granted: { mailId: string; rewards: string[] }[] }> {
  return req("/mail/claim-all", { method: "POST" }, token);
}

// ── Eventos ───────────────────────────────────────────────────────

export interface EventMultipliers {
  credits: number;
  xp: number;
  seasonXp: number;
}

/** Resumo do evento que vem no /me (chip do menu). */
export interface LiveEventChip {
  id: string;
  name: string;
  endsAt: string;
  multipliers: EventMultipliers;
}

export interface EventMissionRow {
  id: string;
  title: string;
  metric: string;
  target: number;
  rewardCredits: number;
  rewardXp: number;
  progress: number;
  complete: boolean;
  claimed: boolean;
  claimable: boolean;
}

export interface EventRow {
  id: string;
  name: string;
  description: string;
  startsAt: string;
  endsAt: string;
  live: boolean;
  multipliers: EventMultipliers;
  modes?: string[];
  missions: EventMissionRow[];
  finalRewards: MailRewardRow[];
  finalSent: boolean;
}

export interface EventsView {
  live: EventRow[];
  upcoming: EventRow[];
}

export async function fetchEvents(token: string): Promise<EventsView> {
  return req("/events", {}, token);
}

export async function claimEventMissionApi(
  token: string,
  eventId: string,
  missionId: string,
): Promise<{
  ok: true;
  credited: number;
  xp: number;
  finalMail: string | null;
  wallet: { credits: number; dashiCoins: number };
  events: EventsView;
}> {
  return req(
    "/events/claim",
    { method: "POST", body: JSON.stringify({ eventId, missionId }) },
    token,
  );
}

// ── Retorno diário ────────────────────────────────────────────────

export interface DailyView {
  login: {
    /** 0..6: casa de hoje no ciclo de 7 dias. */
    day: number;
    claimable: boolean;
    claimedToday: boolean;
    calendar: MailRewardRow[][];
  };
  firstWin: { available: boolean; credits: number; xp: number };
  swapsLeft: number;
  resetsAt: string;
}

export async function fetchDaily(token: string): Promise<DailyView> {
  return req("/daily", {}, token);
}

export async function claimDailyLoginApi(token: string): Promise<{
  ok: true;
  day: number;
  granted: string[];
  wallet: { credits: number; dashiCoins: number };
  daily: DailyView;
}> {
  return req("/daily/login", { method: "POST" }, token);
}

export async function swapOperationApi(
  token: string,
  defId: string,
): Promise<{ ok: true; from: string; to: string; operations: OperationRow[]; daily: DailyView }> {
  return req("/operations/swap", { method: "POST", body: JSON.stringify({ defId }) }, token);
}

// ── Vitrine do dia (loja rotativa) ────────────────────────────────

export interface RotationOfferRow {
  offerId: string;
  itemId: string;
  name: string;
  kind: string;
  rarity: string;
  currency: "cr" | "dc";
  basePrice: number;
  price: number;
  discountPct: number;
  featured: boolean;
  endsAt: string;
  owned: boolean;
}

export interface ShopRotation {
  offers: RotationOfferRow[];
  refreshesAt: string;
}

export async function fetchShopRotation(token?: string | null): Promise<ShopRotation> {
  return req("/shop/rotation", {}, token);
}

export async function purchaseRotationApi(
  token: string,
  offerId: string,
): Promise<
  ShopRotation & {
    ok: true;
    itemId: string;
    currency: "cr" | "dc";
    price: number;
    wallet: { credits: number; dashiCoins: number };
  }
> {
  return req("/shop/rotation/purchase", { method: "POST", body: JSON.stringify({ offerId }) }, token);
}
