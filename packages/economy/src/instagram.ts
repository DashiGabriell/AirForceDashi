/**
 * @ do Instagram do piloto: opcional, oculto por padrão e sem verificação de
 * posse. Fica fora da conta em memória para a remoção pelo painel valer na hora
 * em todas as instâncias da API.
 */

export interface InstagramLink {
  playerId: string;
  /** Sem o @, minúsculo. */
  handle: string;
  /** O piloto escolheu mostrar no ranking. */
  public: boolean;
  /** Removido pelo painel: não aparece e o piloto não consegue trocar. */
  blocked: boolean;
  updatedAt: string;
}

/** Linha da página Instagram do painel. */
export interface InstagramAdminRow extends InstagramLink {
  callsign: string;
  reports: number;
}

export type InstagramAction = "block" | "unblock" | "dismiss";
export const INSTAGRAM_ACTIONS: readonly InstagramAction[] = ["block", "unblock", "dismiss"];

export interface InstagramStore {
  get(playerId: string): Promise<InstagramLink | null>;
  save(link: InstagramLink): Promise<void>;
  remove(playerId: string): Promise<void>;
  /** Só os visíveis (públicos e não bloqueados), por id de jogador. */
  publicHandles(playerIds: string[]): Promise<Map<string, string>>;
  /** Uma denúncia por par denunciante/denunciado; repetir não soma. */
  report(playerId: string, reporterId: string, createdAt: string): Promise<void>;
  clearReports(playerId: string): Promise<void>;
  /** Denunciados primeiro, depois os mais recentes. */
  list(limit: number): Promise<InstagramAdminRow[]>;
}

/**
 * Aceita "usuario", "@usuario" ou o link do perfil. `null` = não é um @ válido
 * (1 a 30 letras, números, ponto ou _, sem ponto nas pontas nem repetido).
 */
export function normalizeInstagram(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const handle = raw
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@/, "")
    .toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(handle)) return null;
  if (handle.startsWith(".") || handle.endsWith(".") || handle.includes("..")) return null;
  return handle;
}

export function instagramUrl(handle: string): string {
  return `https://www.instagram.com/${encodeURIComponent(handle)}/`;
}

export function sortInstagramRows(rows: InstagramAdminRow[]): InstagramAdminRow[] {
  return rows.sort((a, b) => b.reports - a.reports || b.updatedAt.localeCompare(a.updatedAt));
}

export class MemoryInstagramStore implements InstagramStore {
  private readonly links = new Map<string, InstagramLink>();
  private readonly reports = new Map<string, Set<string>>();

  constructor(private readonly callsignOf: (playerId: string) => string = (id) => id) {}

  async get(playerId: string) {
    const link = this.links.get(playerId);
    return link ? { ...link } : null;
  }

  async save(link: InstagramLink) {
    this.links.set(link.playerId, { ...link });
  }

  async remove(playerId: string) {
    this.links.delete(playerId);
    this.reports.delete(playerId);
  }

  async publicHandles(playerIds: string[]) {
    const out = new Map<string, string>();
    for (const id of playerIds) {
      const link = this.links.get(id);
      if (link?.public && !link.blocked) out.set(id, link.handle);
    }
    return out;
  }

  async report(playerId: string, reporterId: string) {
    const set = this.reports.get(playerId) ?? new Set<string>();
    set.add(reporterId);
    this.reports.set(playerId, set);
  }

  async clearReports(playerId: string) {
    this.reports.delete(playerId);
  }

  async list(limit: number) {
    const rows = [...this.links.values()].map((link) => ({
      ...link,
      callsign: this.callsignOf(link.playerId),
      reports: this.reports.get(link.playerId)?.size ?? 0,
    }));
    return sortInstagramRows(rows).slice(0, limit);
  }
}
