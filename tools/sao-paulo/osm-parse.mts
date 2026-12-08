// Leitura de tags do OSM (§6.3 e §6.5). Sem Math.random.
import {
  SP_BUILDING_HEIGHT_CAP,
  SP_DEFAULT_LANES,
  SP_LANE_WIDTH,
  SP_LEVEL_HEIGHT,
  SP_SHOULDER,
} from "../../packages/game-core/src/world/saoPaulo.ts";

/** Primeiro número da string; `ft` ou `'` no fim converte de pés. */
export function firstNumber(s: string | undefined): number | null {
  if (!s) return null;
  const m = /-?\d+(?:[.,]\d+)?/.exec(s);
  if (!m) return null;
  let v = Number(m[0].replace(",", "."));
  if (!Number.isFinite(v)) return null;
  if (/(ft|')\s*$/i.test(s.trim())) v *= 0.3048;
  return v;
}

/** Altura do topo acima do chão, ou null (sem tag, ou nível > 60). */
export function parseHeight(tags: Record<string, string>): number | null {
  const h = firstNumber(tags.height);
  if (h !== null && h > 0) return h;
  const lv = firstNumber(tags["building:levels"]);
  if (lv !== null && lv > 0 && lv <= 60) return lv * SP_LEVEL_HEIGHT;
  return null;
}

export function parseMinHeight(tags: Record<string, string>): number {
  const mh = firstNumber(tags.min_height);
  if (mh !== null && mh >= 0) return mh;
  const ml = firstNumber(tags["building:min_level"]);
  if (ml !== null && ml >= 0 && ml <= 60) return ml * SP_LEVEL_HEIGHT;
  return 0;
}

export function isTagError(h: number): boolean {
  return h > SP_BUILDING_HEIGHT_CAP;
}

/** Largura final da via (faixas + acostamento), §6.5 passo 2. */
export function roadWidth(tags: Record<string, string>): { width: number; lanes: number } {
  const kind = tags.highway ?? "primary";
  const oneway = isOneway(tags);
  const link = kind.endsWith("_link");
  let lanes = firstNumber(tags.lanes);
  if (lanes === null || lanes < 1 || lanes > 12) {
    lanes =
      link
        ? SP_DEFAULT_LANES.link
        : kind === "motorway" || kind === "trunk"
          ? SP_DEFAULT_LANES.motorway
          : oneway
            ? SP_DEFAULT_LANES.primary_oneway
            : SP_DEFAULT_LANES.primary_twoway;
  }
  lanes = Math.round(lanes);
  const w = firstNumber(tags.width);
  if (w !== null && w >= 4 && w <= 40) return { width: w, lanes };
  // Pistas muito largas (12 faixas na Castelo Branco) ficam no teto de 40 m do contrato.
  return { width: Math.min(40, lanes * SP_LANE_WIDTH + 2 * SP_SHOULDER), lanes };
}

export function isOneway(tags: Record<string, string>): boolean {
  const o = tags.oneway;
  if (o === "yes" || o === "1" || o === "true" || o === "-1") return true;
  if (o === "no") return false;
  const k = tags.highway ?? "";
  return k === "motorway" || k.endsWith("_link") || tags.junction === "roundabout";
}
