/**
 * Desafios de aeronave no cliente: a mesma regra do servidor (@afd/economy)
 * aplicada ao progresso local. Logado, o servidor manda e aqui só se copia o
 * resultado; offline, a regra roda aqui.
 */
import {
  aircraftFromId,
  aircraftIdOf,
  saveProgress,
  type LocalProgress,
} from "@afd/game-core";
import {
  applyChallengeMatch,
  challengeViews,
  type AircraftId,
  type ChallengeMatchResult,
  type ChallengeView,
  type MatchMode,
  type PlayerChallengeState,
} from "@afd/economy";

function ownedIds(progress: LocalProgress): AircraftId[] {
  return progress.ownedAircraft.map((a) => aircraftIdOf(a) as AircraftId);
}

function stateOf(progress: LocalProgress): PlayerChallengeState {
  const c = progress.challenges;
  return {
    active: (c.active as AircraftId | null) ?? null,
    progress: { ...(c.progress as Partial<Record<AircraftId, number>>) },
    starterLocked: c.starterLocked,
  };
}

/** Todos os caças com desafio e progresso, para o hangar. */
export function hangarChallenges(progress: LocalProgress): {
  active: AircraftId | null;
  byId: Map<string, ChallengeView>;
} {
  const v = challengeViews(stateOf(progress), ownedIds(progress));
  return { active: v.active, byId: new Map(v.challenges.map((c) => [c.aircraftId, c])) };
}

/** Copia para o progresso local o que o servidor aplicou numa partida. */
export function withServerChallenge(
  progress: LocalProgress,
  result: ChallengeMatchResult | undefined,
): LocalProgress {
  const c = progress.challenges;
  let next: LocalProgress = c.starterLocked
    ? progress
    : { ...progress, challenges: { ...c, starterLocked: true } };
  if (!result) return next;
  const map = { ...next.challenges.progress };
  if (result.unlocked) delete map[result.aircraftId];
  else map[result.aircraftId] = result.after;
  const plane = result.unlocked ? aircraftFromId(result.aircraftId) : null;
  next = {
    ...next,
    ownedAircraft:
      plane != null && !next.ownedAircraft.includes(plane)
        ? [...next.ownedAircraft, plane]
        : next.ownedAircraft,
    challenges: {
      ...next.challenges,
      progress: map,
      active: result.unlocked ? result.next : result.aircraftId,
    },
  };
  return next;
}

/** Offline: aplica a partida ao desafio local e libera o caça se fechou. */
export function applyLocalChallenge(
  progress: LocalProgress,
  match: { mode: MatchMode; kills?: number },
): { progress: LocalProgress; result: ChallengeMatchResult | null } {
  const { state, result } = applyChallengeMatch(stateOf(progress), ownedIds(progress), match);
  let next: LocalProgress = {
    ...progress,
    challenges: {
      active: state.active,
      progress: { ...state.progress } as Record<string, number>,
      starterLocked: state.starterLocked,
    },
  };
  const plane = result?.unlocked ? aircraftFromId(result.aircraftId) : null;
  if (plane != null && !next.ownedAircraft.includes(plane)) {
    next = { ...next, ownedAircraft: [...next.ownedAircraft, plane] };
  }
  saveProgress(next);
  return { progress: next, result };
}

/** Offline: marca o desafio ativo (só caças ainda bloqueados). */
export function setLocalActiveChallenge(progress: LocalProgress, id: AircraftId): LocalProgress {
  const plane = aircraftFromId(id);
  if (plane == null || progress.ownedAircraft.includes(plane)) return progress;
  const next = { ...progress, challenges: { ...progress.challenges, active: id } };
  saveProgress(next);
  return next;
}

/** Ainda dá para trocar o caça inicial (só o F-22 ou só o F-15, sem partidas). */
export function starterSwappable(progress: LocalProgress): boolean {
  if (progress.challenges.starterLocked || progress.ownedAircraft.length !== 1) return false;
  const only = aircraftIdOf(progress.ownedAircraft[0]!);
  return (only === "f22" || only === "f15") && progress.xp === 0;
}

/** Offline: troca o caça inicial. */
export function swapLocalStarter(progress: LocalProgress, id: "f22" | "f15"): LocalProgress {
  const plane = aircraftFromId(id);
  if (plane == null || !starterSwappable(progress)) return progress;
  const next: LocalProgress = {
    ...progress,
    ownedAircraft: [plane],
    aircraft: plane,
    challenges: { ...progress.challenges, active: null },
  };
  saveProgress(next);
  return next;
}
