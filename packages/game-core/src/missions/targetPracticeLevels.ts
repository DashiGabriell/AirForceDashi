/** Target Practice — aim trainer (static first, movers later). */

export const TP_LEVEL_COUNT = 30;
/** Níveis de aprendizado com regras escritas à mão (o layout é gerado). */
export const TP_AUTHORED_COUNT = 5;

export type LockPolicy = "free" | "lock_required" | "lock_forbidden";

export interface PracticeTargetSpawn {
  /** Metres ahead of spawn along jet heading. */
  forward: number;
  /** Metres to the right of heading. */
  right: number;
  /** Metres above spawn altitude. */
  up: number;
  /** Hit sphere radius (world units). */
  radius: number;
  /** 0 = static. Movers come after the authored block. */
  speed: number;
}

export interface TargetPracticeDef {
  level: number;
  name: string;
  lockPolicy: LockPolicy;
  /** 0 = no timer. */
  timeLimit: number;
  targets: PracticeTargetSpawn[];
}

const NAMES = [
  "BORE SIGHT",
  "LOCK DRILL",
  "CCIP ONLY",
  "MIXED RANGE",
  "TIGHT LOCK",
  "HOLD PATTERN",
  "WIDE FAN",
  "HIGH BALL",
  "LOW SLICE",
  "TEN RINGS",
  "PRESSURE",
  "SPLIT SKY",
  "NARROW GATE",
  "LONG SHOT",
  "RAPID ACQ",
  "HARD BORE",
  "CROSSWIND",
  "THIN MARGIN",
  "DEEP RANGE",
  "TWENTY",
  "ACE RING",
  "BLACK BOARD",
  "FINAL STATIC",
  "MOVE INTRO",
  "SLOW DRIFT",
  "CROSS PATH",
  "FAST CUT",
  "CHAOS BOX",
  "LAST LIGHT",
  "CHECKMATE",
];

/** Velocidade de referência para o relógio (m/s, cruzeiro com curvas). */
const CLOCK_SPEED = 140;

/** Regras de cada nível; as posições saem de `layoutTargets`. */
interface LevelRules {
  count: number;
  radius: number;
  lockPolicy: LockPolicy;
  /** false = sem relógio (níveis de aprendizado). */
  timed: boolean;
}

const AUTHORED_RULES: LevelRules[] = [
  { count: 3, radius: 20, lockPolicy: "free", timed: false },
  { count: 4, radius: 16, lockPolicy: "lock_required", timed: false },
  { count: 4, radius: 15, lockPolicy: "lock_forbidden", timed: false },
  { count: 5, radius: 14, lockPolicy: "free", timed: true },
  { count: 5, radius: 11, lockPolicy: "lock_required", timed: true },
];

function rulesFor(lv: number): LevelRules {
  if (lv <= TP_AUTHORED_COUNT) return AUTHORED_RULES[lv - 1]!;
  const tNorm = (lv - 6) / Math.max(1, TP_LEVEL_COUNT - 6);
  const policies: LockPolicy[] = ["free", "lock_required", "lock_forbidden"];
  return {
    count: Math.min(12, 5 + Math.floor(tNorm * 7)),
    radius: Math.max(8, 14 - tNorm * 5),
    lockPolicy: policies[(lv - 1) % policies.length]!,
    timed: true,
  };
}

/** Espaçamento do campo de alvos em cada nível (1 → 30). */
export interface TargetFieldSpacing {
  /** Distância do jato ao primeiro alvo (m). */
  firstDist: number;
  /** Avanço médio entre um alvo e o seguinte (m). */
  step: number;
  /** Desvio lateral máximo do eixo inicial (m). */
  lateral: number;
  /** Variação de altitude (± m). */
  alt: number;
  /** Distância mínima entre dois alvos quaisquer (m). */
  minSep: number;
}

export function targetFieldSpacing(level: number): TargetFieldSpacing {
  const lv = Math.min(TP_LEVEL_COUNT, Math.max(1, Math.floor(level)));
  const k = (lv - 1) / (TP_LEVEL_COUNT - 1);
  return {
    firstDist: lerp(1100, 1700, k),
    step: lerp(300, 620, k),
    lateral: lerp(160, 1100, k),
    alt: lerp(30, 220, k),
    minSep: lerp(220, 480, k),
  };
}

/** PRNG determinístico (mulberry32): o mesmo nível tem sempre o mesmo campo. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Campo de alvos espalhado à frente: o primeiro bem longe do jato, os demais
 * avançando em zigue-zague, cada vez mais abertos e separados com o nível.
 */
function layoutTargets(lv: number, rules: LevelRules): PracticeTargetSpawn[] {
  const sp = targetFieldSpacing(lv);
  const rand = rng(0x7a11 + lv * 7919);
  const out: PracticeTargetSpawn[] = [];
  let side = rand() < 0.5 ? -1 : 1;
  for (let i = 0; i < rules.count; i++) {
    let best: PracticeTargetSpawn | null = null;
    // Algumas tentativas até respeitar a distância mínima dos outros alvos.
    for (let tries = 0; tries < 24; tries++) {
      const forward =
        i === 0 ? sp.firstDist : sp.firstDist + i * sp.step * (0.75 + rand() * 0.5);
      // Primeiro alvo perto do eixo; os demais alternam de lado.
      const spread = i === 0 ? 0.15 : 0.35 + rand() * 0.65;
      const right = side * spread * sp.lateral;
      const up = (rand() * 2 - 1) * sp.alt;
      const cand: PracticeTargetSpawn = { forward, right, up, radius: rules.radius, speed: 0 };
      best = cand;
      const ok = out.every(
        (o) => Math.hypot(o.forward - forward, o.right - right, o.up - up) >= sp.minSep,
      );
      if (ok) break;
    }
    out.push(best!);
    side = -side;
  }
  return out;
}

/** Relógio pelo percurso: ir de alvo em alvo na ordem, com folga por alvo. */
function clockFor(targets: PracticeTargetSpawn[]): number {
  let path = 0;
  let px = 0;
  let pz = 0;
  for (const t of targets) {
    path += Math.hypot(t.forward - pz, t.right - px);
    px = t.right;
    pz = t.forward;
  }
  return Math.round((path / CLOCK_SPEED + targets.length * 6 + 25) / 5) * 5;
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function buildLevel(lv: number): TargetPracticeDef {
  const rules = rulesFor(lv);
  const targets = layoutTargets(lv, rules);
  return {
    level: lv,
    name: NAMES[lv - 1] ?? `RANGE ${lv}`,
    lockPolicy: rules.lockPolicy,
    timeLimit: rules.timed ? clockFor(targets) : 0,
    targets,
  };
}

export function targetPracticeDef(level: number): TargetPracticeDef {
  const lv = Math.min(TP_LEVEL_COUNT, Math.max(1, Math.floor(level)));
  return buildLevel(lv);
}
