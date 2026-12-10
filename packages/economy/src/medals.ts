import type { CareerRecord } from "./record";
import type { MatchMode, MedalCategory, MedalDef, MedalTier } from "./schemas";

/**
 * As 50 medalhas e as regras que as liberam. `art` aponta para um PNG
 * emprestado enquanto a medalha não tem desenho próprio: para trocar, grave
 * `icons/medals/{id}.png` no web e apague o `art` (e o `tier`).
 */

function medal(
  category: MedalCategory,
  id: string,
  name: string,
  description: string,
  art?: string,
  tier?: MedalTier,
): MedalDef {
  return { id, name, description, category, ...(art ? { art } : {}), ...(tier ? { tier } : {}) };
}

export const MEDAL_CATALOG: MedalDef[] = [
  // Missões
  medal("missions", "checkpoint_clear", "Anel Limpo", "Vença um nível de CheckPoint"),
  medal("missions", "cp_10", "Piloto de Anéis", "Vença a fase 10 de CheckPoint", "checkpoint_clear", "bronze"),
  medal("missions", "cp_20", "Mestre do Traçado", "Vença a fase 20 de CheckPoint", "checkpoint_clear", "silver"),
  medal("missions", "cp_30", "Linha Perfeita", "Vença a fase 30 de CheckPoint", "checkpoint_clear", "gold"),
  medal("missions", "antidrone_ace", "Caça-Drone", "Vença uma partida Anti-Drone"),
  medal("missions", "ad_10", "Sentinela", "Vença a fase 10 de Anti-Drone", "antidrone_ace", "bronze"),
  medal("missions", "ad_20", "Guardião do Céu", "Vença a fase 20 de Anti-Drone", "antidrone_ace", "silver"),
  medal("missions", "ad_30", "Muralha Aérea", "Vença a fase 30 de Anti-Drone", "antidrone_ace", "gold"),
  medal("missions", "tp_1", "Mira Calibrada", "Vença uma fase de Tiro ao Alvo", "ten_kills"),
  medal("missions", "tp_10", "Atirador", "Vença a fase 10 de Tiro ao Alvo", "ten_kills", "bronze"),
  medal("missions", "tp_20", "Franco-Atirador", "Vença a fase 20 de Tiro ao Alvo", "ten_kills", "silver"),
  medal("missions", "tp_30", "Olho de Águia", "Vença a fase 30 de Tiro ao Alvo", "ten_kills", "gold"),
  medal("missions", "at_1", "Primeiro Impacto", "Vença uma fase de Ataque", "first_flight", "bronze"),
  medal("missions", "at_5", "Ataque Cirúrgico", "Vença a fase 5 de Ataque", "first_flight", "silver"),
  medal("missions", "at_10", "Terra Arrasada", "Vença a fase 10 de Ataque", "first_flight", "gold"),

  // Combate
  medal("combat", "ten_kills", "Dez Alvos", "Acumule 10 abates em uma partida"),
  medal("combat", "tvt_debut", "Batismo de Fogo", "Conclua uma partida TvT", "second_jet", "bronze"),
  medal("combat", "tvt_win_1", "Primeira Vitória", "Vença uma partida TvT", "mastery_5", "bronze"),
  medal("combat", "tvt_win_10", "Líder de Esquadrão", "Vença 10 partidas TvT", "mastery_5", "silver"),
  medal("combat", "tvt_win_50", "Domínio Aéreo", "Vença 50 partidas TvT", "mastery_5", "gold"),
  medal("combat", "tvt_ace", "Ás", "Abata 5 pilotos em uma partida TvT", "ten_kills", "gold"),
  medal("combat", "tvt_flawless", "Intocável", "Vença uma partida TvT sem ser abatido", "checkpoint_clear", "gold"),
  medal("combat", "tvt_kills_100", "Predador", "Some 100 abates em TvT", "antidrone_ace", "gold"),
  medal("combat", "kills_100", "Caçador", "Some 100 abates na carreira", "ten_kills", "bronze"),
  medal("combat", "kills_500", "Exterminador", "Some 500 abates na carreira", "ten_kills", "silver"),
  medal("combat", "kills_2000", "Lenda dos Céus", "Some 2.000 abates na carreira", "ten_kills", "gold"),
  medal("combat", "missiles_100", "Salva Cerrada", "Dispare 100 mísseis", "antidrone_ace", "bronze"),
  medal("combat", "missiles_1000", "Arsenal Vazio", "Dispare 1.000 mísseis", "antidrone_ace", "silver"),

  // Carreira
  medal("career", "first_flight", "Primeiro Voo", "Complete sua primeira partida recompensada"),
  medal("career", "matches_50", "Veterano", "Faça 50 partidas (voo livre não conta)", "first_flight", "silver"),
  medal("career", "matches_250", "Incansável", "Faça 250 partidas (voo livre não conta)", "first_flight", "gold"),
  medal("career", "flight_5h", "Asas Firmes", "Some 5 horas de voo", "second_jet", "silver"),
  medal("career", "flight_25h", "Mil Nuvens", "Some 25 horas de voo", "second_jet", "gold"),
  medal("career", "wins_100", "Vencedor Nato", "Alcance 100 vitórias", "mastery_5", "gold"),
  medal("career", "rank_16", "Oficial", "Chegue a Segundo-Tenente (nível 16)", "daily_complete", "bronze"),
  medal("career", "rank_26", "Comandante", "Chegue a Capitão (nível 26)", "daily_complete", "silver"),
  medal("career", "rank_46", "Estrela de Brigadeiro", "Chegue a Brigadeiro (nível 46)", "daily_complete", "gold"),
  medal("career", "pioneer", "Pioneiro", "Voou antes da nova economia: seus créditos viraram XP"),

  // Frota
  medal("fleet", "second_jet", "Frota Dupla", "Desbloqueie a segunda aeronave"),
  medal("fleet", "fleet_5", "Esquadrilha", "Tenha 5 aeronaves", "second_jet", "bronze"),
  medal("fleet", "fleet_10", "Esquadrão", "Tenha 10 aeronaves", "second_jet", "silver"),
  medal("fleet", "fleet_all", "Força Aérea Dashi", "Tenha todas as aeronaves", "second_jet", "gold"),
  medal("fleet", "flown_10", "Piloto de Testes", "Voe com 10 aeronaves diferentes", "first_flight", "silver"),
  medal("fleet", "mastery_5", "Especialista", "Alcance maestria 5 em qualquer aeronave"),
  medal("fleet", "mastery_10", "Mestre de Voo", "Alcance maestria 10 em uma aeronave", "mastery_5", "gold"),
  medal("fleet", "mastery_5x5", "Versátil", "Alcance maestria 5 em 5 aeronaves", "mastery_5", "silver"),

  // Rotina
  medal("routine", "daily_complete", "Operador Diário", "Feche as missões diárias"),
  medal("routine", "weekly_done", "Semana Cumprida", "Feche todas as missões semanais", "daily_complete", "bronze"),
  medal("routine", "daily_7", "Disciplina", "Feche as diárias em 7 dias diferentes", "daily_complete", "silver"),
  medal("routine", "daily_30", "Compromisso", "Feche as diárias em 30 dias diferentes", "daily_complete", "gold"),
];

type Goal = [goal: number, id: string];

function reached(value: number, goals: Goal[]): string[] {
  return goals.filter(([goal]) => value >= goal).map(([, id]) => id);
}

const LEVEL_GOALS: Partial<Record<MatchMode, Goal[]>> = {
  checkpoint: [[10, "cp_10"], [20, "cp_20"], [30, "cp_30"]],
  antidrone: [[10, "ad_10"], [20, "ad_20"], [30, "ad_30"]],
  targetpractice: [[10, "tp_10"], [20, "tp_20"], [30, "tp_30"]],
  attack: [[5, "at_5"], [10, "at_10"]],
};

export interface MedalMatch {
  mode: MatchMode;
  won: boolean;
  /** Abates que contam na recompensa (bot em TvT não conta). */
  kills: number;
  deaths?: number | undefined;
  /** Fase vencida, já conferida por quem chama; null = não vale para as de fase. */
  level: number | null;
}

/** Medalhas que uma partida (não abandonada) decide sozinha. */
export function medalsFromMatch(m: MedalMatch): string[] {
  const ids = ["first_flight"];
  if (m.kills >= 10) ids.push("ten_kills");
  if (m.mode === "tvt") {
    ids.push("tvt_debut");
    if (m.kills >= 5) ids.push("tvt_ace");
    if (m.won && m.deaths === 0) ids.push("tvt_flawless");
  }
  if (!m.won) return ids;
  if (m.mode === "checkpoint") ids.push("checkpoint_clear");
  if (m.mode === "antidrone") ids.push("antidrone_ace");
  if (m.level != null) ids.push(...reached(m.level, LEVEL_GOALS[m.mode] ?? []));
  return ids;
}

export interface MedalState {
  career: CareerRecord;
  aircraftOwned: number;
  /** Tamanho da frota do jogo. */
  fleetSize: number;
  aircraftFlown: number;
  masteryLevels: number[];
  careerLevel: number;
  /** Maior fase de CheckPoint vencida e conferida pelo servidor (0 = nenhuma). */
  checkpointCleared: number;
  weeklySeals: number;
}

/**
 * Medalhas que saem do que a conta já acumulou. É o que entrega o retroativo:
 * quem já jogou recebe na próxima vez que aparecer.
 */
export function medalsFromState(s: MedalState): string[] {
  const mode = (id: MatchMode) => s.career.modes.find((m) => m.mode === id);
  const free = mode("freeflight")?.matches ?? 0;
  const tvt = mode("tvt");
  const specialists = s.masteryLevels.filter((l) => l >= 5).length;
  return [
    ...reached(s.career.kills, [[100, "kills_100"], [500, "kills_500"], [2000, "kills_2000"]]),
    ...reached(s.career.missiles, [[100, "missiles_100"], [1000, "missiles_1000"]]),
    ...reached(s.career.matches - free, [[50, "matches_50"], [250, "matches_250"]]),
    ...reached(s.career.flightSec, [[5 * 3600, "flight_5h"], [25 * 3600, "flight_25h"]]),
    ...reached(s.career.wins, [[100, "wins_100"]]),
    ...reached(tvt?.wins ?? 0, [[1, "tvt_win_1"], [10, "tvt_win_10"], [50, "tvt_win_50"]]),
    ...reached(tvt?.kills ?? 0, [[100, "tvt_kills_100"]]),
    ...reached(mode("targetpractice")?.wins ?? 0, [[1, "tp_1"]]),
    ...reached(mode("attack")?.wins ?? 0, [[1, "at_1"]]),
    ...reached(s.checkpointCleared, [[1, "checkpoint_clear"], ...LEVEL_GOALS.checkpoint!]),
    ...reached(s.aircraftOwned, [[2, "second_jet"], [5, "fleet_5"], [10, "fleet_10"], [s.fleetSize, "fleet_all"]]),
    ...reached(s.aircraftFlown, [[10, "flown_10"]]),
    ...reached(specialists, [[1, "mastery_5"], [5, "mastery_5x5"]]),
    ...reached(Math.max(0, ...s.masteryLevels), [[10, "mastery_10"]]),
    ...reached(s.careerLevel, [[16, "rank_16"], [26, "rank_26"], [46, "rank_46"]]),
    ...reached(s.weeklySeals, [[1, "weekly_done"]]),
  ];
}

/** Dias distintos com as diárias fechadas. */
export function medalsFromDailyDays(days: number): string[] {
  return ["daily_complete", ...reached(days, [[7, "daily_7"], [30, "daily_30"]])];
}
