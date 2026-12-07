/**
 * Aeronaves por desafio (economia ideal, docs/economia-ideal.html §5).
 *
 * Cada caça bloqueado tem um objetivo, num modo que já existe. Só o desafio
 * marcado como ativo avança. Dinheiro, Dashi Coin e loja nunca completam
 * desafio. Regras puras: o servidor (EconomyService) e o modo offline do
 * cliente usam as mesmas funções.
 */
import type { AircraftId, MatchMode } from "./schemas";

/** matches: partidas concluídas (+1) · kills: abates/acertos/alvos (até o teto). */
export type ChallengeMetric = "matches" | "kills";

export interface AircraftChallenge {
  aircraftId: AircraftId;
  /** Frase curta do objetivo ("Derrube drones"). */
  title: string;
  metric: ChallengeMetric;
  target: number;
  /** Modos em que a partida conta. Voo livre nunca conta. */
  modes: readonly MatchMode[];
  /** Unidade no contador ("drones", "partidas"). */
  unit: string;
}

/** Abates, acertos ou alvos que uma partida pode somar no máximo. */
export const CHALLENGE_EVENT_CAP = 10;

/** Caças oferecidos na primeira sessão (o outro vira desafio curto). */
export const STARTER_CHOICES: readonly AircraftId[] = ["f22", "f15"];

const SOLO: readonly MatchMode[] = ["checkpoint", "antidrone", "targetpractice", "attack"];

function ch(
  aircraftId: AircraftId,
  title: string,
  metric: ChallengeMetric,
  target: number,
  modes: readonly MatchMode[],
  unit: string,
): AircraftChallenge {
  return { aircraftId, title, metric, target, modes, unit };
}

/**
 * Um desafio por aeronave, na ordem sugerida de progressão (curtos primeiro).
 * Os de "alvos aéreos" também contam abates de pilotos no Team vs Team.
 */
export const AIRCRAFT_CHALLENGES: readonly AircraftChallenge[] = [
  ch("f15", "Conclua partidas solo", "matches", 4, SOLO, "partidas"),
  ch("f22", "Conclua partidas solo", "matches", 4, SOLO, "partidas"),
  ch("f16", "Conclua checkpoints", "matches", 6, ["checkpoint"], "checkpoints"),
  ch("f4", "Conclua sessões de tiro", "matches", 5, ["targetpractice"], "sessões"),
  ch("gripen", "Derrube drones", "kills", 20, ["antidrone"], "drones"),
  ch("mirage2000", "Acerte alvos", "kills", 20, ["targetpractice"], "alvos"),
  ch("f14", "Acerte alvos", "kills", 25, ["targetpractice"], "alvos"),
  ch("fa18", "Destrua alvos no solo", "kills", 25, ["attack"], "alvos"),
  ch("typhoon", "Conclua checkpoints", "matches", 8, ["checkpoint"], "checkpoints"),
  ch("mig29", "Conclua partidas anti-drone", "matches", 8, ["antidrone"], "partidas"),
  ch("f2", "Conclua ataques", "matches", 8, ["attack"], "ataques"),
  ch("rafale", "Derrube alvos aéreos", "kills", 30, ["antidrone", "tvt"], "abates"),
  ch("su35", "Destrua alvos no solo", "kills", 30, ["attack"], "alvos"),
  ch("f35", "Acerte alvos", "kills", 40, ["targetpractice"], "alvos"),
  ch("mig35", "Derrube alvos aéreos", "kills", 35, ["antidrone", "tvt"], "abates"),
  ch("su34", "Destrua alvos no solo", "kills", 30, ["attack"], "alvos"),
  ch("a10", "Destrua alvos no solo", "kills", 40, ["attack"], "alvos"),
  ch("u2", "Conclua checkpoints", "matches", 10, ["checkpoint"], "checkpoints"),
  ch("su57", "Conclua partidas anti-drone", "matches", 10, ["antidrone"], "partidas"),
  ch("yf23", "Acerte alvos", "kills", 40, ["targetpractice"], "alvos"),
  ch("b2", "Conclua ataques", "matches", 12, ["attack"], "ataques"),
];

const BY_ID = new Map(AIRCRAFT_CHALLENGES.map((c) => [c.aircraftId, c]));

export function challengeFor(aircraftId: AircraftId): AircraftChallenge | null {
  return BY_ID.get(aircraftId) ?? null;
}

/** Item de inventário que marca a conquista de um caça (não é vendido na loja). */
export function challengeBadgeId(aircraftId: AircraftId): string {
  return `ach_${aircraftId}`;
}

export interface PlayerChallengeState {
  /** Desafio marcado; null = o próximo da ordem é escolhido sozinho. */
  active: AircraftId | null;
  /** Progresso por aeronave (mantido ao trocar o alvo). */
  progress: Partial<Record<AircraftId, number>>;
  /** Depois da primeira partida, o caça inicial não pode mais ser trocado. */
  starterLocked: boolean;
}

export function emptyChallengeState(): PlayerChallengeState {
  return { active: null, progress: {}, starterLocked: false };
}

export function sanitizeChallengeState(raw: unknown): PlayerChallengeState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const active =
    typeof r.active === "string" && BY_ID.has(r.active as AircraftId)
      ? (r.active as AircraftId)
      : null;
  const progress: Partial<Record<AircraftId, number>> = {};
  if (r.progress && typeof r.progress === "object") {
    for (const [id, v] of Object.entries(r.progress as Record<string, unknown>)) {
      const def = BY_ID.get(id as AircraftId);
      const n = Number(v);
      if (!def || !Number.isFinite(n) || n <= 0) continue;
      progress[def.aircraftId] = Math.min(def.target, Math.floor(n));
    }
  }
  return { active, progress, starterLocked: r.starterLocked === true };
}

/** Próximo desafio da ordem que o jogador ainda não tem. */
export function suggestedChallenge(owned: Iterable<AircraftId>): AircraftId | null {
  const have = new Set(owned);
  return AIRCRAFT_CHALLENGES.find((c) => !have.has(c.aircraftId))?.aircraftId ?? null;
}

/** Desafio em vigor: o marcado (se ainda bloqueado) ou o sugerido. */
export function activeChallenge(
  state: PlayerChallengeState,
  owned: Iterable<AircraftId>,
): AircraftId | null {
  const have = new Set(owned);
  if (state.active && !have.has(state.active)) return state.active;
  return suggestedChallenge(have);
}

/** Quanto uma partida soma no desafio (0 se não conta). */
export function challengeGain(
  def: AircraftChallenge,
  match: { mode: MatchMode; kills?: number; abandoned?: boolean },
): number {
  if (match.abandoned || match.mode === "freeflight") return 0;
  if (!def.modes.includes(match.mode)) return 0;
  if (def.metric === "matches") return 1;
  const kills = Math.floor(Number(match.kills ?? 0));
  return Number.isFinite(kills) ? Math.max(0, Math.min(CHALLENGE_EVENT_CAP, kills)) : 0;
}

export interface ChallengeMatchResult {
  aircraftId: AircraftId;
  before: number;
  after: number;
  target: number;
  unit: string;
  /** Esta partida fechou o desafio: o caça foi liberado. */
  unlocked: boolean;
  /** Próximo desafio em vigor depois desta partida. */
  next: AircraftId | null;
}

/**
 * Aplica uma partida concluída ao desafio em vigor. Devolve o estado novo e o
 * que mudou (null quando nada andou). Quem chama libera o caça se `unlocked`.
 */
export function applyChallengeMatch(
  state: PlayerChallengeState,
  owned: Iterable<AircraftId>,
  match: { mode: MatchMode; kills?: number; abandoned?: boolean },
): { state: PlayerChallengeState; result: ChallengeMatchResult | null } {
  if (match.abandoned) return { state, result: null };
  const have = new Set(owned);
  // A partida concluída fecha a escolha do caça inicial.
  let next: PlayerChallengeState = state.starterLocked ? state : { ...state, starterLocked: true };
  const id = activeChallenge(next, have);
  const def = id ? challengeFor(id) : null;
  if (!def) return { state: next, result: null };
  const gain = challengeGain(def, match);
  if (gain <= 0) return { state: next, result: null };
  const before = next.progress[def.aircraftId] ?? 0;
  const after = Math.min(def.target, before + gain);
  const unlocked = after >= def.target;
  const progress = { ...next.progress };
  if (unlocked) delete progress[def.aircraftId];
  else progress[def.aircraftId] = after;
  if (unlocked) have.add(def.aircraftId);
  const following = unlocked ? suggestedChallenge(have) : def.aircraftId;
  next = { ...next, progress, active: unlocked ? following : def.aircraftId };
  return {
    state: next,
    result: {
      aircraftId: def.aircraftId,
      before,
      after,
      target: def.target,
      unit: def.unit,
      unlocked,
      next: following,
    },
  };
}

/** Linha do hangar: cada caça com o desafio e o progresso do jogador. */
export interface ChallengeView extends AircraftChallenge {
  progress: number;
  owned: boolean;
  active: boolean;
}

export function challengeViews(
  state: PlayerChallengeState,
  owned: Iterable<AircraftId>,
): { active: AircraftId | null; challenges: ChallengeView[] } {
  const have = new Set(owned);
  const active = activeChallenge(state, have);
  return {
    active,
    challenges: AIRCRAFT_CHALLENGES.map((c) => ({
      ...c,
      progress: have.has(c.aircraftId) ? c.target : (state.progress[c.aircraftId] ?? 0),
      owned: have.has(c.aircraftId),
      active: c.aircraftId === active,
    })),
  };
}
