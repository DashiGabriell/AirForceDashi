/**
 * Cliente das rotas /admin/* (painel de operações). Usa o mesmo token do jogo
 * (localStorage afd_api_token_v1): quem abre o painel precisa estar logado no
 * jogo com uma conta de admin.
 */
import type {
  AdminOverview,
  AdminPlayerDetail,
  AdminPlayerRow,
  AdminState,
  AuditEntry,
  FeedbackEntry,
  FeedbackPage,
  InstagramAction,
  InstagramAdminRow,
  Row,
  ToggleEntity,
} from "@afd/economy";
import { ApiError, loadApiToken } from "../api/economyClient";

export type { AdminOverview, AdminPlayerDetail, AdminPlayerRow, AdminState, AuditEntry, Row, ToggleEntity };

const API_BASE = import.meta.env.VITE_API_URL ?? (import.meta.env.PROD ? "/api" : "");

/** URL de algo servido pela API (arquivo de skin em dev: /skin-files/...). Absolutas passam direto. */
export const apiUrl = (path: string) => (/^https?:\/\//.test(path) ? path : `${API_BASE}${path}`);

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = loadApiToken();
  if (!token) throw new ApiError("unauthorized", 401);
  const res = await fetch(`${API_BASE}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? `http_${res.status}`, res.status);
  }
  return res.json() as Promise<T>;
}

export interface SavedResult {
  ok: true;
  row: Row;
  state: AdminState;
}

export const opsApi = {
  me: () => call<{ admin: true; playerId: string; callsign: string }>("/admin/me"),
  state: () => call<AdminState>("/admin/state"),
  overview: (days: number) => call<AdminOverview>(`/admin/overview?days=${days}`),
  players: (q: { q?: string; account?: string; sort?: string } = {}) => {
    const params = new URLSearchParams();
    if (q.q) params.set("q", q.q);
    if (q.account && q.account !== "all") params.set("account", q.account);
    if (q.sort && q.sort !== "newest") params.set("sort", q.sort);
    const qs = params.toString();
    return call<{ players: AdminPlayerRow[]; total: number }>(`/admin/players${qs ? `?${qs}` : ""}`);
  },
  player: (playerId: string) => call<AdminPlayerDetail>(`/admin/players/${encodeURIComponent(playerId)}`),
  /** Libera ou bloqueia a gravação de partida deste piloto. */
  setRecorder: (playerId: string, allowed: boolean) =>
    call<{ allowed: boolean }>(`/admin/players/${encodeURIComponent(playerId)}/recorder`, {
      method: "PUT",
      body: { allowed },
    }),
  audit: (limit = 100) => call<{ entries: AuditEntry[] }>(`/admin/audit?limit=${limit}`),
  saveMission: (row: Row) => call<SavedResult>("/admin/missions", { method: "PUT", body: row }),
  saveSeason: (row: Row) => call<SavedResult>("/admin/seasons", { method: "PUT", body: row }),
  saveSettings: (row: Row) => call<SavedResult>("/admin/settings", { method: "PUT", body: row }),
  saveEvent: (row: Row) => call<SavedResult>("/admin/events", { method: "PUT", body: row }),
  saveFeedbackForm: (row: Row) => call<SavedResult>("/admin/feedback-form", { method: "PUT", body: row }),
  feedback: (status: string, offset = 0) => call<FeedbackPage>(`/admin/feedback?status=${status}&offset=${offset}`),
  replyFeedback: (id: string, message: string) =>
    call<{ entry: FeedbackEntry }>(`/admin/feedback/${encodeURIComponent(id)}/reply`, { method: "POST", body: { message } }),
  archiveFeedback: (id: string, archived: boolean) =>
    call<{ entry: FeedbackEntry }>(`/admin/feedback/${encodeURIComponent(id)}/status`, { method: "PUT", body: { archived } }),
  instagram: () => call<{ rows: InstagramAdminRow[] }>("/admin/instagram"),
  moderateInstagram: (playerId: string, action: InstagramAction) =>
    call<{ ok: true }>(`/admin/instagram/${encodeURIComponent(playerId)}`, { method: "PUT", body: { action } }),
  saveBanner: (row: Row) => call<SavedResult>("/admin/banner", { method: "PUT", body: row }),
  saveShopOffer: (row: Row) => call<SavedResult>("/admin/shop-offers", { method: "PUT", body: row }),
  sendMail: (row: Row) => call<SavedResult>("/admin/mail", { method: "POST", body: row }),
  /** Skin de textura: arquivos (WebP em data URL) só na criação ou ao trocar a pintura. */
  saveSkin: (row: Row, files: { texture?: string; thumb?: string } = {}) =>
    call<SavedResult>("/admin/skins", { method: "POST", body: { row, ...files } }),
  /** Moldura/decalque: arquivos (PNG em data URL) só na criação ou ao trocar a arte. */
  saveCosmetic: (row: Row, files: { image?: string; thumb?: string } = {}) =>
    call<SavedResult>("/admin/cosmetics", { method: "POST", body: { row, ...files } }),
  /** Item da loja do código: só o que mudou é gravado (afd_shop_items). */
  saveShopItem: (row: Row) => call<SavedResult>("/admin/shop-items", { method: "PUT", body: row }),
  resetShopItem: (id: string) =>
    call<{ ok: true; state: AdminState }>(`/admin/shop-items/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** Pacote de skins/cosméticos: capa (PNG em data URL) só quando trocada. */
  saveBundle: (row: Row, files: { cover?: string } = {}) =>
    call<SavedResult>("/admin/bundles", { method: "PUT", body: { ...row, ...files } }),
  deleteBundle: (id: string) =>
    call<{ ok: true; state: AdminState }>(`/admin/bundles/${encodeURIComponent(id)}`, { method: "DELETE" }),
  toggle: (entity: ToggleEntity, id: string, active: boolean) =>
    call<SavedResult>("/admin/toggle", { method: "POST", body: { entity, id, active } }),
};

/** Nome legível do campo que o servidor recusou (`invalid:<campo>`). */
const FIELD_LABEL: Record<string, string> = {
  id: "Identificador",
  kind: "Tipo",
  title: "Título",
  name: "Nome",
  metric: "Métrica",
  target: "Meta",
  reward_credits: "Créditos",
  reward_xp: "XP",
  weight: "Peso",
  modes: "Modos",
  is_bonus: "Bônus (já existe um bônus ativo deste tipo)",
  starts_at: "Início",
  ends_at: "Fim",
  expires_at: "Expira em",
  levels: "Níveis",
  xp_per_level: "XP por nível",
  rewards: "Recompensas",
  daily_slots: "Diárias sorteadas",
  weekly_slots: "Semanais sorteadas",
  login_calendar: "Calendário de login",
  first_win_credits: "Créditos da 1ª vitória",
  first_win_xp: "XP da 1ª vitória",
  description: "Descrição",
  credits_mult: "Multiplicador de créditos",
  xp_mult: "Multiplicador de XP",
  season_xp_mult: "Multiplicador de XP de temporada",
  final_rewards: "Prêmio final",
  final_title: "Título do prêmio final",
  missions: "Missões do evento",
  item_id: "Item",
  discount_pct: "Desconto",
  player_id: "Jogador (id não encontrado)",
  body: "Mensagem",
  row: "Dados (o banco recusou a linha)",
  aircraft: "Aeronave",
  rarity: "Raridade",
  cost_dc: "Preço (DC)",
  cover: "Capa do pacote (PNG 16:9)",
  items: "Peças do pacote",
  texture: "Textura (WebP)",
  thumb: "Miniatura (WebP)",
  finish: "Acabamento",
  dashi_coins: "Dashi Coin entregues",
  price_brl: "Preço (R$, até 2 casas)",
  one_time: "Uma vez por conta",
  active: "Na loja",
  image: "Imagem",
  image_not_png: "Imagem (precisa ser PNG)",
  image_no_alpha: "Imagem (sem fundo transparente)",
  image_aspect: "Imagem (proporção errada para o tipo/ponto)",
  image_too_small: "Imagem (pequena demais)",
  image_too_big: "Imagem (maior que o tamanho ideal)",
  opening: "Abertura do retrato",
  shape: "Formato do furo",
  slot: "Ponto de aplicação",
  tintable: "Recolorir",
  layers: "Camadas (demais, ou imagens próprias pesadas demais)",
  not_for_sale: "Decalques ainda não vão para a loja",
  tag: "Selo",
  text: "Texto",
  bgColor: "Cor da faixa",
  textColor: "Cor do texto",
  fontSize: "Tamanho da fonte",
  effect: "Efeito",
  buttonLabel: "Texto do botão",
  buttonUrl: "Link (precisa começar com https:// ou mailto:)",
  buttonColor: "Cor do botão",
  buttonAction: "Ação do botão",
  intro: "Texto de abertura",
  categories: "Categorias (1 a 6, sem repetir, até 24 letras)",
  messageLabel: "Pergunta principal",
  questions: "Perguntas extras",
  ratingLabel: "Pergunta da nota",
  thanks: "Mensagem de agradecimento",
  guestNote: "Aviso para convidados",
  reply: "Resposta",
};

/** Campo inválido (para destacar no formulário) ou null. */
export function invalidField(e: unknown): string | null {
  return e instanceof ApiError && e.code.startsWith("invalid:") ? e.code.slice(8) : null;
}

export function opsErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    const field = invalidField(e);
    if (field) return `Confira o campo: ${FIELD_LABEL[field] ?? field}.`;
    if (e.status === 401) return "Sessão expirada. Entre de novo no jogo.";
    if (e.status === 403) return "Esta conta não tem acesso ao painel.";
    if (e.code === "not_found") return "Item não encontrado (talvez já tenha sido removido).";
    if (e.code === "invalid_body") return "Dados inválidos.";
    if (e.code === "cannot_reply") return "Esse piloto não tem conta vinculada: não dá para responder.";
    if (e.code === "already_answered") return "Esse feedback já foi respondido.";
    if (e.code === "migration_missing") return "O banco ainda não tem essa tabela: falta aplicar a migration no Supabase.";
  }
  if (e instanceof TypeError) return "Sem conexão com o servidor.";
  return "Algo deu errado. Tente de novo.";
}

export { FIELD_LABEL };
