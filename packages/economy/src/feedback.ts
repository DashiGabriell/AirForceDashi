/**
 * Feedback dos jogadores: um formulário curto (modal no jogo), configurado e
 * respondido no painel Ops. A resposta chega no Correio de quem tem conta.
 * Banco: afd_feedback_form (linha 1) e afd_feedback.
 */
import { EconomyError } from "./service";

export interface FeedbackForm {
  enabled: boolean;
  title: string;
  intro: string;
  categories: string[];
  messageLabel: string;
  /** Perguntas extras, de resposta curta e opcional. */
  questions: string[];
  ratingEnabled: boolean;
  ratingLabel: string;
  thanks: string;
  /** Aviso para quem não tem conta vinculada (não recebe resposta). */
  guestNote: string;
}

export const FEEDBACK_LIMITS = {
  title: 60,
  intro: 200,
  categories: 6,
  category: 24,
  questions: 3,
  question: 80,
  messageLabel: 80,
  ratingLabel: 60,
  thanks: 200,
  guestNote: 160,
  messageMin: 5,
  message: 1000,
  answer: 300,
  reply: 700,
  /** Envios por hora de um mesmo piloto. */
  perPlayerHour: 5,
  /** Envios por hora de quem não entrou em conta nenhuma (somando todos). */
  anonymousHour: 60,
} as const;

export const DEFAULT_FEEDBACK_FORM: FeedbackForm = {
  enabled: false,
  title: "Fale com a gente",
  intro: "O jogo está em beta. Conte o que funcionou, o que quebrou ou o que faltou.",
  categories: ["Bug", "Sugestão", "Elogio"],
  messageLabel: "Sua mensagem",
  questions: [],
  ratingEnabled: true,
  ratingLabel: "Que nota você dá para o jogo?",
  thanks: "Recebemos seu feedback. Obrigado por voar com a gente!",
  guestNote: "Só pilotos com conta vinculada recebem resposta no Correio.",
};

export type FeedbackStatus = "new" | "answered" | "archived";
export const FEEDBACK_STATUSES: FeedbackStatus[] = ["new", "answered", "archived"];

export interface FeedbackContext {
  screen: string;
  version: string;
  userAgent: string;
  viewport: string;
}

export interface FeedbackEntry {
  id: string;
  /** null = enviado sem sessão. */
  playerId: string | null;
  callsign: string;
  /** Tinha conta vinculada (e-mail) ao enviar: só esses recebem resposta. */
  registered: boolean;
  category: string;
  message: string;
  rating: number | null;
  answers: { question: string; answer: string }[];
  context: FeedbackContext;
  status: FeedbackStatus;
  reply: string | null;
  repliedAt: string | null;
  repliedBy: string | null;
  createdAt: string;
}

export type FeedbackDraft = Pick<FeedbackEntry, "category" | "message" | "rating" | "answers" | "context">;

const bad = (field: string): never => {
  throw new EconomyError(`invalid:${field}`, 400);
};

function str(v: unknown, field: string, min: number, max: number): string {
  if (typeof v !== "string") return bad(field);
  const s = v.trim();
  return s.length < min || s.length > max ? bad(field) : s;
}

function list(v: unknown, field: string, minItems: number, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return bad(field);
  const out = v.map((x) => (typeof x === "string" ? x.trim() : bad(field))).filter(Boolean);
  if (out.length < minItems || out.length > maxItems) bad(field);
  if (out.some((x) => x.length > maxLen) || new Set(out).size !== out.length) bad(field);
  return out;
}

/** Confere o que o painel (ou o banco) mandou; campo ausente = padrão. */
export function validateFeedbackForm(input: unknown): FeedbackForm {
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("row");
  const raw = { ...DEFAULT_FEEDBACK_FORM, ...(input as Partial<FeedbackForm>) };
  const flag = (v: unknown, field: string) => (typeof v === "boolean" ? v : bad(field));
  const L = FEEDBACK_LIMITS;
  return {
    enabled: flag(raw.enabled, "enabled"),
    title: str(raw.title, "title", 2, L.title),
    intro: str(raw.intro, "intro", 0, L.intro),
    categories: list(raw.categories, "categories", 1, L.categories, L.category),
    messageLabel: str(raw.messageLabel, "messageLabel", 2, L.messageLabel),
    questions: list(raw.questions, "questions", 0, L.questions, L.question),
    ratingEnabled: flag(raw.ratingEnabled, "ratingEnabled"),
    ratingLabel: str(raw.ratingLabel, "ratingLabel", 2, L.ratingLabel),
    thanks: str(raw.thanks, "thanks", 2, L.thanks),
    guestNote: str(raw.guestNote, "guestNote", 0, L.guestNote),
  };
}

/** Linhas de afd_feedback_form → formulário (null = sem linha ou inválida). */
export function feedbackFormFromRows(rows: Record<string, unknown>[]): {
  form: FeedbackForm | null;
  rejected: string[];
} {
  const row = rows.find((r) => Number(r.id) === 1);
  if (!row) return { form: null, rejected: [] };
  try {
    return { form: validateFeedbackForm(row.config), rejected: [] };
  } catch {
    return { form: null, rejected: ["feedback_form:1"] };
  }
}

/** O que o jogador mandou, conferido contra o formulário publicado. */
export function validateFeedbackDraft(form: FeedbackForm, input: unknown): FeedbackDraft {
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("row");
  const raw = input as Record<string, unknown>;
  const category = str(raw.category, "category", 1, FEEDBACK_LIMITS.category);
  if (!form.categories.includes(category)) bad("category");

  let rating: number | null = null;
  if (form.ratingEnabled && raw.rating != null) {
    const n = raw.rating;
    rating = typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 5 ? n : bad("rating");
  }

  const given = Array.isArray(raw.answers) ? raw.answers : [];
  const answers = form.questions
    .map((question, i) => ({
      question,
      answer: given[i] == null ? "" : str(given[i], "answers", 0, FEEDBACK_LIMITS.answer),
    }))
    .filter((a) => a.answer);

  // Contexto é só ajuda para diagnóstico: corta em vez de recusar.
  const ctx = (raw.context ?? {}) as Record<string, unknown>;
  const cut = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  return {
    category,
    message: str(raw.message, "message", FEEDBACK_LIMITS.messageMin, FEEDBACK_LIMITS.message),
    rating,
    answers,
    context: {
      screen: cut(ctx.screen, 40),
      version: cut(ctx.version, 40),
      userAgent: cut(ctx.userAgent, 300),
      viewport: cut(ctx.viewport, 20),
    },
  };
}

export interface FeedbackQuery {
  status?: FeedbackStatus;
  limit: number;
  offset: number;
}

export interface FeedbackPage {
  entries: FeedbackEntry[];
  total: number;
  counts: Record<FeedbackStatus, number>;
}

export interface FeedbackStore {
  insert(entry: FeedbackEntry): Promise<void>;
  get(id: string): Promise<FeedbackEntry | null>;
  list(query: FeedbackQuery): Promise<FeedbackPage>;
  update(
    id: string,
    patch: Partial<Pick<FeedbackEntry, "status" | "reply" | "repliedAt" | "repliedBy">>,
  ): Promise<void>;
  /** Envios desde `since` (playerId null = os sem sessão). */
  countSince(playerId: string | null, since: string): Promise<number>;
}

export class MemoryFeedbackStore implements FeedbackStore {
  private readonly entries: FeedbackEntry[] = [];

  async insert(entry: FeedbackEntry): Promise<void> {
    this.entries.unshift({ ...entry });
  }

  async get(id: string): Promise<FeedbackEntry | null> {
    const e = this.entries.find((x) => x.id === id);
    return e ? { ...e } : null;
  }

  async list(query: FeedbackQuery): Promise<FeedbackPage> {
    const all = this.entries.filter((e) => !query.status || e.status === query.status);
    const count = (s: FeedbackStatus) => this.entries.filter((e) => e.status === s).length;
    return {
      entries: all.slice(query.offset, query.offset + query.limit).map((e) => ({ ...e })),
      total: all.length,
      counts: { new: count("new"), answered: count("answered"), archived: count("archived") },
    };
  }

  async update(id: string, patch: Parameters<FeedbackStore["update"]>[1]): Promise<void> {
    const e = this.entries.find((x) => x.id === id);
    if (e) Object.assign(e, patch);
  }

  async countSince(playerId: string | null, since: string): Promise<number> {
    return this.entries.filter((e) => e.playerId === playerId && e.createdAt >= since).length;
  }
}
