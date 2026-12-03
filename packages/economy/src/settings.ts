/**
 * Configurações do jogador guardadas no perfil (Supabase: afd_player_blob.settings).
 *
 * O servidor não conhece o significado de cada opção (isso é do cliente, em
 * game-core/progress/settings.ts); aqui só garantimos um objeto plano pequeno,
 * com chaves de nome simples e valores primitivos, para ninguém gravar lixo
 * ou um JSON enorme no perfil.
 */
export type PlayerSettingValue = string | number | boolean;
export type PlayerSettingsBlob = Record<string, PlayerSettingValue>;

export const SETTINGS_MAX_KEYS = 48;
export const SETTINGS_MAX_STRING = 32;
const KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/;

/** null = formato inválido. */
export function sanitizeSettings(raw: unknown): PlayerSettingsBlob | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > SETTINGS_MAX_KEYS) return null;
  const out: PlayerSettingsBlob = {};
  for (const [key, value] of entries) {
    if (!KEY_RE.test(key)) return null;
    if (typeof value === "boolean") out[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "string" && value.length <= SETTINGS_MAX_STRING) out[key] = value;
    else return null;
  }
  return out;
}
