/**
 * Caixa de correio — comunicados, compensações, presentes e recompensas de
 * evento. Fonte: afd_mail (supabase/migrations/20261204140000_afd_mail.sql).
 * player_id null = broadcast; o estado por jogador fica no blob (`mail`).
 */

export type MailKind = "system" | "compensation" | "event" | "gift";
export type MailRewardKind = "credits" | "dc" | "xp" | "season_xp" | "cosmetic";

export interface MailReward {
  kind: MailRewardKind;
  /** credits / dc / xp / season_xp */
  amount?: number;
  /** cosmetic */
  itemId?: string;
  /** Texto exibido; ausente = gerado (mailRewardLabel). */
  label?: string;
}

export interface MailDef {
  id: string;
  /** null = todos os jogadores. */
  playerId: string | null;
  kind: MailKind;
  title: string;
  body: string;
  rewards: MailReward[];
  startsAt: string;
  /** null = não expira. */
  expiresAt: string | null;
  /** Broadcast: vale também para contas criadas depois de startsAt. */
  includeNewPlayers: boolean;
}

export interface PlayerMailState {
  read: string[];
  claimed: string[];
}

export const MAIL_KINDS: MailKind[] = ["system", "compensation", "event", "gift"];
const REWARD_KINDS: MailRewardKind[] = ["credits", "dc", "xp", "season_xp", "cosmetic"];

/** Teto por recompensa: um erro de digitação no painel não vira 1 bilhão de DC. */
export const MAIL_REWARD_CAP: Record<Exclude<MailRewardKind, "cosmetic">, number> = {
  credits: 100_000,
  dc: 5_000,
  xp: 100_000,
  season_xp: 50_000,
};

export function mailRewardLabel(r: MailReward): string {
  if (r.label) return r.label;
  const n = (r.amount ?? 0).toLocaleString("pt-BR");
  switch (r.kind) {
    case "credits":
      return `${n} Credits`;
    case "dc":
      return `${n} Dashi Coins`;
    case "xp":
      return `${n} XP`;
    case "season_xp":
      return `${n} XP de Temporada`;
    case "cosmetic":
      return r.itemId ?? "Item";
  }
}

/** Uma recompensa vinda do banco/JSON → válida ou null. */
export function sanitizeMailReward(raw: unknown): MailReward | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind as MailRewardKind;
  if (!REWARD_KINDS.includes(kind)) return null;
  const label = typeof r.label === "string" && r.label.trim() ? r.label.trim().slice(0, 60) : undefined;
  if (kind === "cosmetic") {
    const itemId = typeof r.itemId === "string" ? r.itemId.trim() : "";
    if (!itemId) return null;
    return { kind, itemId, ...(label ? { label } : {}) };
  }
  const amount = Math.floor(Number(r.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAIL_REWARD_CAP[kind]) return null;
  return { kind, amount, ...(label ? { label } : {}) };
}

/**
 * Uma linha de afd_mail → MailDef, ou null se inválida. Recompensa inválida
 * invalida a carta inteira: melhor não entregar do que entregar pela metade.
 */
export function sanitizeMail(raw: {
  id: unknown;
  player_id?: unknown;
  kind?: unknown;
  title?: unknown;
  body?: unknown;
  rewards?: unknown;
  starts_at?: unknown;
  expires_at?: unknown;
  include_new_players?: unknown;
}): MailDef | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const kind = (raw.kind ?? "system") as MailKind;
  const startsAt = Date.parse(String(raw.starts_at ?? ""));
  const expiresAt = raw.expires_at == null ? null : Date.parse(String(raw.expires_at));
  if (!id || !title || !MAIL_KINDS.includes(kind) || !Number.isFinite(startsAt)) return null;
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= startsAt)) return null;
  const rawRewards = Array.isArray(raw.rewards) ? raw.rewards : [];
  const rewards = rawRewards.map(sanitizeMailReward);
  if (rewards.some((r) => r === null)) return null;
  return {
    id,
    playerId: typeof raw.player_id === "string" ? raw.player_id : null,
    kind,
    title: title.slice(0, 80),
    body: typeof raw.body === "string" ? raw.body.slice(0, 1000) : "",
    rewards: rewards as MailReward[],
    startsAt: new Date(startsAt).toISOString(),
    expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
    includeNewPlayers: raw.include_new_players === true,
  };
}

/** A carta aparece para este jogador agora? */
export function mailVisibleTo(
  mail: MailDef,
  player: { playerId: string; createdAt: string },
  now: Date,
): boolean {
  const t = now.getTime();
  if (Date.parse(mail.startsAt) > t) return false;
  if (mail.expiresAt && Date.parse(mail.expiresAt) <= t) return false;
  if (mail.playerId !== null) return mail.playerId === player.playerId;
  if (mail.includeNewPlayers) return true;
  // Compensação/comunicado antigo: só quem já tinha conta quando foi enviado.
  return Date.parse(player.createdAt) <= Date.parse(mail.startsAt);
}
