import type {
  AircraftId,
  AircraftMasteryRow,
  LeaderboardEntry,
  PlayerAccount,
  PlayerAircraft,
  PlayerInventoryItem,
  PlayerMedal,
  PlayerOperationProgress,
  PlayerProgression,
  PlayerSeason,
  PlayerWallet,
  TelemetryCounters,
  WalletTransaction,
} from "./schemas";
import type { PlayerChallengeState } from "./challenges";
import type { PlayerRecord } from "./record";
import type { PlayerDailyState } from "./daily";
import type { MailDef, PlayerMailState } from "./mail";
import type { PlayerSettingsBlob } from "./settings";
import type { DecalSlotId } from "./cosmetics";
import { formatGuestCallsign } from "./credentials";
import { levelFromXp, rankFromLevel } from "./xp";

/** Decalques equipados por aeronave e ponto (o mesmo decalque pode ir em vários aviões). */
export type DecalLoadout = Partial<Record<AircraftId, Partial<Record<DecalSlotId, string>>>>;

/** Só a semente de contas novas; a temporada em vigor vem de EconomyService.currentSeason(). */
export const CURRENT_SEASON_ID = "s1_lake_dusk";

export class EconomyStore {
  accounts = new Map<string, PlayerAccount>();
  tokens = new Map<string, string>(); // token → playerId
  emails = new Map<string, string>(); // email (minúsculo) → playerId
  wallets = new Map<string, PlayerWallet>();
  txs: WalletTransaction[] = [];
  progression = new Map<string, PlayerProgression>();
  aircraft = new Map<string, PlayerAircraft[]>();
  inventory = new Map<string, PlayerInventoryItem[]>();
  /** playerId → decalques equipados por (aircraftId, slot). */
  decals = new Map<string, DecalLoadout>();
  /** grant refId → already applied */
  grantIds = new Set<string>();
  /** playerId → operation progress rows */
  operations = new Map<string, PlayerOperationProgress[]>();
  /** playerId → mastery rows */
  mastery = new Map<string, AircraftMasteryRow[]>();
  /** playerId → medals */
  medals = new Map<string, PlayerMedal[]>();
  /** playerId → medalhas liberadas que o jogo ainda não anunciou (só em memória). */
  medalNews = new Map<string, string[]>();
  /** playerId → season progress */
  seasons = new Map<string, PlayerSeason>();
  /** playerId → cartas só dele (afd_mail com player_id). */
  personalMail = new Map<string, MailDef[]>();
  /** playerId → maior nível de CheckPoint liberado (ver checkpointUnlocked). */
  cpUnlocked = new Map<string, number>();
  /** playerId → desafios de aeronave (challenges.ts) */
  challenges = new Map<string, PlayerChallengeState>();
  /** playerId → caças tirados do hangar ainda não apagados no banco (troca do inicial). */
  removedAircraft = new Map<string, Set<AircraftId>>();
  /** playerId → login diário, primeira vitória e trocas de missão (daily.ts) */
  daily = new Map<string, PlayerDailyState>();
  /** ids de cartas pessoais criadas nesta instância e ainda não gravadas. */
  pendingMailIds = new Set<string>();
  /** playerId → cartas lidas/resgatadas (broadcast e pessoais). */
  mailState = new Map<string, PlayerMailState>();
  /** playerId → configurações da tela Config (objeto plano, validado em settings.ts) */
  settings = new Map<string, PlayerSettingsBlob>();
  /** board key (mode, or a CheckPoint course) → leaderboard entries */
  leaderboards = new Map<string, LeaderboardEntry[]>();
  /** playerId → carreira e histórico de voo (record.ts). */
  records = new Map<string, PlayerRecord>();
  /** playerId → period sets for distinct tracking */
  opSets = new Map<
    string,
    {
      aircraft: Set<string>;
      modes: Set<string>;
      dayKey: string;
      weekKey: string;
    }
  >();
  telemetry: TelemetryCounters = {
    creditsEarned: 0,
    creditsSpent: 0,
    matchesRewarded: 0,
    purchases: 0,
    walletSum: 0,
    walletSamples: 0,
    dcPurchased: 0,
    dcSpent: 0,
    stubCheckouts: 0,
    passPurchases: 0,
    starterPackClaims: 0,
  };

  /** Próximo indicativo de convidado quando não há banco (testes e dev). */
  private guestSeq = 0;

  /** `P-000001`, `P-000002`, … nesta instância. */
  allocateGuestCallsign(): string {
    this.guestSeq += 1;
    return formatGuestCallsign(this.guestSeq);
  }

  createGuest(callsign?: string): { account: PlayerAccount; wallet: PlayerWallet } {
    const playerId = `p_${cryptoRandom()}`;
    const token = `t_${cryptoRandom()}`;
    const now = new Date().toISOString();
    const chosen = callsign?.trim() ?? "";
    const account: PlayerAccount = {
      playerId,
      token,
      callsign: (chosen || this.allocateGuestCallsign()).slice(0, 16),
      createdAt: now,
    };
    this.accounts.set(playerId, account);
    this.tokens.set(token, playerId);
    const wallet: PlayerWallet = {
      playerId,
      credits: 0, // economia ideal: sem crédito; conta nova começa zerada
      dashiCoins: 0,
      updatedAt: now,
    };
    this.wallets.set(playerId, wallet);
    this.progression.set(playerId, {
      playerId,
      xp: 0,
      level: 1,
      rank: rankFromLevel(1),
    });
    this.aircraft.set(playerId, [
      { playerId, aircraftId: "f22", unlockedAt: now },
    ]);
    this.inventory.set(playerId, []);
    this.decals.set(playerId, {});
    this.operations.set(playerId, []);
    this.mastery.set(playerId, [
      {
        playerId,
        aircraftId: "f22",
        xp: 0,
        level: 1,
        claimedLevels: [],
      },
    ]);
    this.medals.set(playerId, []);
    this.seasons.set(playerId, {
      playerId,
      seasonId: CURRENT_SEASON_ID,
      xp: 0,
      level: 1,
      hasPremium: false,
      claimedFree: [],
      claimedPremium: [],
      starterPackOwned: false,
    });
    this.sampleWallet(wallet.credits);
    return { account, wallet };
  }

  playerIdFromToken(token: string): string | null {
    return this.tokens.get(token) ?? null;
  }

  accountByEmail(email: string): PlayerAccount | null {
    const id = this.emails.get(email);
    return id ? (this.accounts.get(id) ?? null) : null;
  }

  /** Busca conta pelo callsign (sem diferenciar maiúsculas/minúsculas). */
  accountByCallsign(callsign: string, excludePlayerId?: string): PlayerAccount | null {
    const key = callsign.trim().toLowerCase();
    if (!key) return null;
    for (const a of this.accounts.values()) {
      if (excludePlayerId && a.playerId === excludePlayerId) continue;
      if (a.callsign.toLowerCase() === key) return a;
    }
    return null;
  }

  /** Liga e-mail + hash a uma conta existente (guest → conta registrada). */
  setCredentials(
    playerId: string,
    email: string,
    passwordHash: string,
    callsign?: string,
  ): PlayerAccount {
    const account = this.accounts.get(playerId);
    if (!account) throw new Error("account_missing");
    account.email = email;
    account.passwordHash = passwordHash;
    if (callsign) account.callsign = callsign.slice(0, 16);
    this.emails.set(email, playerId);
    return account;
  }

  clearCredentials(playerId: string, prev: { callsign: string }): void {
    const account = this.accounts.get(playerId);
    if (!account) return;
    if (account.email) this.emails.delete(account.email);
    delete account.email;
    delete account.passwordHash;
    account.callsign = prev.callsign;
  }

  getWallet(playerId: string): PlayerWallet | null {
    return this.wallets.get(playerId) ?? null;
  }

  appendTx(
    playerId: string,
    deltaCredits: number,
    reason: string,
    refId: string,
    deltaDashiCoins = 0,
  ): WalletTransaction {
    const wallet = this.wallets.get(playerId);
    if (!wallet) throw new Error("wallet_missing");
    wallet.credits += deltaCredits;
    wallet.dashiCoins += deltaDashiCoins;
    if (wallet.credits < 0) {
      wallet.credits -= deltaCredits;
      wallet.dashiCoins -= deltaDashiCoins;
      throw new Error("insufficient_credits");
    }
    if (wallet.dashiCoins < 0) {
      wallet.credits -= deltaCredits;
      wallet.dashiCoins -= deltaDashiCoins;
      throw new Error("insufficient_dc");
    }
    wallet.updatedAt = new Date().toISOString();
    const tx: WalletTransaction = {
      id: `tx_${cryptoRandom()}`,
      playerId,
      deltaCredits,
      deltaDashiCoins,
      reason,
      refId,
      createdAt: wallet.updatedAt,
      balanceAfter: wallet.credits,
    };
    this.txs.push(tx);
    if (deltaCredits > 0) this.telemetry.creditsEarned += deltaCredits;
    if (deltaCredits < 0) this.telemetry.creditsSpent += -deltaCredits;
    if (deltaDashiCoins > 0) this.telemetry.dcPurchased += deltaDashiCoins;
    if (deltaDashiCoins < 0) this.telemetry.dcSpent += -deltaDashiCoins;
    this.sampleWallet(wallet.credits);
    return tx;
  }

  getSeason(playerId: string): PlayerSeason | null {
    return this.seasons.get(playerId) ?? null;
  }

  addXp(playerId: string, amount: number): PlayerProgression {
    const prog = this.progression.get(playerId);
    if (!prog) throw new Error("progression_missing");
    prog.xp += Math.max(0, amount);
    prog.level = levelFromXp(prog.xp);
    prog.rank = rankFromLevel(prog.level);
    return prog;
  }

  ownsAircraft(playerId: string, aircraftId: AircraftId): boolean {
    return (this.aircraft.get(playerId) ?? []).some((a) => a.aircraftId === aircraftId);
  }

  unlockAircraft(playerId: string, aircraftId: AircraftId): PlayerAircraft {
    const list = this.aircraft.get(playerId) ?? [];
    if (list.some((a) => a.aircraftId === aircraftId)) {
      return list.find((a) => a.aircraftId === aircraftId)!;
    }
    const row: PlayerAircraft = {
      playerId,
      aircraftId,
      unlockedAt: new Date().toISOString(),
    };
    list.push(row);
    this.aircraft.set(playerId, list);
    return row;
  }

  private sampleWallet(credits: number): void {
    this.telemetry.walletSum += credits;
    this.telemetry.walletSamples += 1;
  }
}

function cryptoRandom(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
