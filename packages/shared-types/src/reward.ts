/** Prévia offline da recompensa (o servidor decide quando logado). */

export interface MissionRewardDto {
  mode:
    | "checkpoint"
    | "antidrone"
    | "freeflight"
    | "attack"
    | "targetpractice";
  level: number;
  won: boolean;
  /** Sempre 0: partidas não pagam crédito. Display only. */
  creditsPreview: number;
  xpPreview: number;
  timeLeftSec: number | null;
  kills: number | null;
  callsign: string;
  aircraft: number;
  clearedAt: string;
}

export function previewReward(input: {
  mode: MissionRewardDto["mode"];
  level: number;
  won: boolean;
  timeLeftSec?: number | null;
  kills?: number | null;
  callsign: string;
  aircraft: number;
}): MissionRewardDto {
  // Economia ideal: um número de XP por partida (o mesmo de @afd/economy
  // REWARD_TABLE), sem crédito e sem bônus de tempo ou abate.
  const won: Record<MissionRewardDto["mode"], number> = {
    checkpoint: 100,
    targetpractice: 100,
    antidrone: 120,
    attack: 120,
    freeflight: 0,
  };
  return {
    mode: input.mode,
    level: input.level,
    won: input.won,
    creditsPreview: 0,
    xpPreview: input.mode === "freeflight" ? 0 : input.won ? won[input.mode] : 40,
    timeLeftSec: input.timeLeftSec ?? null,
    kills: input.kills ?? null,
    callsign: input.callsign,
    aircraft: input.aircraft,
    clearedAt: new Date().toISOString(),
  };
}
