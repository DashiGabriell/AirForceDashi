/**
 * Aceite dos termos. Os textos ficam no cliente (apps/web/src/legal); aqui só a
 * versão vigente e o registro, que a API grava como prova do aceite.
 */

/** Mude ao alterar os textos: todo jogador volta a ver o aceite. */
export const LEGAL_VERSION = "2026-12-11";
export const LEGAL_MIN_AGE = 13;
export const LEGAL_PURCHASE_AGE = 18;

export interface LegalAcceptance {
  playerId: string;
  version: string;
  acceptedAt: string;
  ip: string;
  userAgent: string;
}

export interface LegalStore {
  has(playerId: string, version: string): Promise<boolean>;
  save(row: LegalAcceptance): Promise<void>;
}

export class MemoryLegalStore implements LegalStore {
  rows = new Map<string, LegalAcceptance>();

  async has(playerId: string, version: string): Promise<boolean> {
    return this.rows.has(`${playerId}:${version}`);
  }

  async save(row: LegalAcceptance): Promise<void> {
    const key = `${row.playerId}:${row.version}`;
    // O primeiro aceite é o que vale como prova.
    if (!this.rows.has(key)) this.rows.set(key, row);
  }
}
