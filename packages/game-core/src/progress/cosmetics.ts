/** Cosméticos do Hangar · Equipar. Só visual — sem buff. */

export const JET_EMBLEMS = [
  { id: "wing", label: "Wing" },
  { id: "signal", label: "Signal" },
] as const;

export const JET_EFFECTS = [
  { id: "trail_off", label: "Trail off" },
  { id: "ember", label: "Ember" },
] as const;

export type JetEmblemId = (typeof JET_EMBLEMS)[number]["id"];
export type JetEffectId = (typeof JET_EFFECTS)[number]["id"];

export function jetEmblemById(id: string | undefined | null): (typeof JET_EMBLEMS)[number] {
  return JET_EMBLEMS.find((e) => e.id === id) ?? JET_EMBLEMS[0];
}

/** Emblema publicado no painel (loja): id emb_<…>, desenhado a partir do PNG. */
export const PUBLISHED_EMBLEM_RE = /^emb_[a-z0-9][a-z0-9_-]{1,47}$/;

/**
 * Emblema escolhido no Hangar: um dos do código (`JET_EMBLEMS`) ou um
 * publicado no painel (emb_…). Qualquer outra coisa volta ao padrão.
 */
export function normalizeEmblemId(id: string | undefined | null): string {
  if (typeof id === "string" && JET_EMBLEMS.some((e) => e.id === id)) return id;
  if (typeof id === "string" && PUBLISHED_EMBLEM_RE.test(id)) return id;
  return JET_EMBLEMS[0].id;
}

export function jetEffectById(id: string | undefined | null): (typeof JET_EFFECTS)[number] {
  return JET_EFFECTS.find((e) => e.id === id) ?? JET_EFFECTS[0];
}
