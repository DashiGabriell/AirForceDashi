/**
 * Patente (economia ideal, docs/economia-ideal.html §3): uma barra de XP só.
 * O nível de carreira é vitalício (nunca zera) e a patente é o nome da faixa
 * de níveis. O mesmo XP enche o passe da temporada (monetization.ts).
 *
 * Curva: o nível N→N+1 custa 300 + 40·N XP (teto no nível 50). Com ~100 XP
 * por partida, a 1ª patente sai em poucas partidas e o topo leva meses.
 */

export const CAREER_MAX_LEVEL = 50;

/** Uma patente a cada 5 níveis (1–5, 6–10, …, 46–50). */
export const LEVELS_PER_RANK = 5;

export const RANKS = [
  "Recruta",
  "Cadete",
  "Aspirante",
  "Segundo-Tenente",
  "Primeiro-Tenente",
  "Capitão",
  "Major",
  "Tenente-Coronel",
  "Coronel",
  "Brigadeiro",
] as const;

/** XP para sair do nível `level` e chegar ao próximo. */
export function xpForLevel(level: number): number {
  return 300 + 40 * Math.max(1, Math.floor(level));
}

/** XP total acumulado para chegar ao nível `level`. */
export function xpToReachLevel(level: number): number {
  let total = 0;
  const top = Math.min(CAREER_MAX_LEVEL, Math.max(1, Math.floor(level)));
  for (let l = 1; l < top; l++) total += xpForLevel(l);
  return total;
}

export function levelFromXp(xp: number): number {
  return xpProgress(xp).level;
}

export function rankFromLevel(level: number): string {
  const idx = Math.min(
    RANKS.length - 1,
    Math.max(0, Math.floor((Math.floor(level) - 1) / LEVELS_PER_RANK)),
  );
  return RANKS[idx]!;
}

/** Primeiro nível de cada patente, na ordem (para a escada da carreira). */
export function rankLadder(): { index: number; level: number; name: string }[] {
  return RANKS.map((name, index) => ({ index, level: 1 + index * LEVELS_PER_RANK, name }));
}

export function xpProgress(xp: number): { level: number; rank: string; into: number; need: number } {
  let level = 1;
  let rem = Math.max(0, Math.floor(Number(xp) || 0));
  let need = xpForLevel(level);
  while (rem >= need && level < CAREER_MAX_LEVEL) {
    rem -= need;
    level += 1;
    need = xpForLevel(level);
  }
  return { level, rank: rankFromLevel(level), into: rem, need };
}

/**
 * Fim dos créditos (economia ideal, Fase 5): o saldo antigo vira XP de
 * carreira na taxa 1 crédito = 1 XP, uma vez por jogador, e quem tinha saldo
 * ganha o emblema e a medalha "Pioneiro". O XP convertido vai só para a
 * carreira (não enche o passe da temporada).
 */
export const CREDITS_TO_XP_RATE = 1;
export const PIONEER_ITEM_ID = "emb_pioneer";
export const PIONEER_MEDAL_ID = "pioneer";
