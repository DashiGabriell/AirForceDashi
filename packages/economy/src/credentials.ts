/**
 * Validação de credenciais — funções puras (sem node:crypto), usadas pela API
 * e pelo formulário do cliente para que as regras fiquem idênticas.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const CALLSIGN_MIN = 3;
export const CALLSIGN_MAX = 16;
const EMAIL_MAX = 254;

/** Códigos de erro de autenticação (viram `{ error: code }` na API). */
export type AuthErrorCode =
  | "invalid_email"
  | "weak_password"
  | "invalid_callsign"
  | "callsign_taken"
  | "invalid_avatar"
  | "email_taken"
  | "already_registered"
  | "invalid_credentials"
  | "rate_limited"
  | "persist_failed";

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const CALLSIGN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return email.length <= EMAIL_MAX && EMAIL_RE.test(email);
}

export function isValidPassword(password: unknown): password is string {
  return (
    typeof password === "string" &&
    password.length >= PASSWORD_MIN &&
    password.length <= PASSWORD_MAX
  );
}

export function normalizeCallsign(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

export function isValidCallsign(callsign: string): boolean {
  return (
    callsign.length >= CALLSIGN_MIN &&
    callsign.length <= CALLSIGN_MAX &&
    CALLSIGN_RE.test(callsign)
  );
}

/** Nome antigo de todo convidado. A API troca por {@link formatGuestCallsign}. */
export function isLegacyGuestCallsign(raw: string): boolean {
  return raw.trim().toLowerCase() === "dashi-1";
}

/** `P-000001`. O número cresce sem cortar depois de 999999. */
export function formatGuestCallsign(n: number): string {
  const i = Math.max(1, Math.floor(n));
  return `P-${String(i).padStart(6, "0")}`;
}

/** Retratos de piloto: ids 0..AVATAR_MAX (apps/web/public/avatars/avatar_01..06). */
export const AVATAR_MAX = 5;
