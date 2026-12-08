import {
  DroneKind,
  MapId,
  antidroneDef,
  attackDef,
  targetPracticeDef,
  type MapId as MapIdValue,
} from "@afd/game-core";
import { CHECKPOINT_ROUTES, PlayMode, checkpointBounds, checkpointDef, type CheckpointRouteId } from "@afd/shared-types";

/** Ícones do card (desenhados em BriefingCard). */
export type BriefIcon =
  | "ring"
  | "clock"
  | "star"
  | "drone"
  | "warn"
  | "target"
  | "lock"
  | "blast"
  | "trophy"
  | "respawn"
  | "shield"
  | "map"
  | "camera"
  | "exit";

export interface BriefRule {
  icon: BriefIcon;
  text: string;
}

export interface BriefKey {
  keys: string[];
  label: string;
}

/** Conteúdo do card de instruções de uma partida. */
export interface Brief {
  /** Chave do "não mostrar de novo" (por modo). */
  id: string;
  kicker: string;
  title: string;
  /** Codinome do nível (ex.: FIRST SWARM). */
  codename?: string | undefined;
  image: string;
  objective: string;
  /** Título da lista de regras (padrão "Como vencer"). */
  rulesLabel?: string | undefined;
  rules: BriefRule[];
  keys: BriefKey[];
}

const MAP_LABEL: Record<MapIdValue, string> = {
  [MapId.PACIFIC]: "Pacífico",
  [MapId.METROPOLITAN]: "Metropolitano",
  [MapId.ARENA]: "Arena",
  [MapId.SAO_PAULO]: "São Paulo",
};

const K = {
  pitch: { keys: ["W", "S"], label: "Arfagem" },
  roll: { keys: ["A", "D"], label: "Rolagem" },
  boost: { keys: ["Shift"], label: "Pós-combustor" },
  brake: { keys: ["E"], label: "Freio aerodinâmico" },
  fire: { keys: ["Clique", "V"], label: "Atirar" },
  cycle: { keys: ["R"], label: "Trocar arma" },
  flares: { keys: ["X"], label: "Flares" },
  roll360: { keys: ["F"], label: "Tonneau" },
  look: { keys: ["C"], label: "Olhar para trás" },
  map: { keys: ["Esc"], label: "Pausa e mapa tático" },
  camera: { keys: ["Espaço"], label: "Trocar câmera" },
  inspect: { keys: ["Q", "Roda"], label: "Câmera de inspeção" },
} satisfies Record<string, BriefKey>;

function secs(n: number): string {
  return `${Math.round(n)} s`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function briefFor(opts: {
  mode: PlayMode;
  level?: number | null | undefined;
  mapId?: MapIdValue | undefined;
  /** CheckPoint num percurso autoral (Pacific ou São Paulo). */
  route?: CheckpointRouteId | null | undefined;
  /** Partida online (TvT). */
  versus?: boolean;
}): Brief {
  const lv = Math.max(1, Math.floor(opts.level ?? 1));
  const map = opts.mapId ? MAP_LABEL[opts.mapId] : undefined;
  const where = (kicker: string) => (map ? `${kicker} · ${map}` : kicker);

  if (opts.versus) {
    return {
      id: "tvt",
      kicker: where("Multiplayer · Time vs Time"),
      title: "Team vs Team",
      image: "/ui/brief/tvt.jpg",
      objective: "Derrube mais inimigos que o time adversário.",
      rules: [
        { icon: "trophy", text: "Vence o primeiro time a chegar a 10 abates — ou quem tiver mais quando os 10 min acabarem." },
        { icon: "respawn", text: "Abatido? Você volta em 7 s, com 3 s de proteção ao reaparecer." },
        { icon: "shield", text: "Solte flares contra mísseis e voe perto do seu time." },
      ],
      keys: [K.fire, K.cycle, K.flares, K.roll360, K.look],
    };
  }

  switch (opts.mode) {
    case PlayMode.CHECKPOINT: {
      const metro = opts.mapId === MapId.METROPOLITAN;
      const route = !metro && opts.route ? CHECKPOINT_ROUTES[opts.route] : null;
      const def = metro || route ? null : checkpointDef(lv);
      const limit = checkpointBounds(
        metro ? { kind: "metropolitan" } : route ? { kind: "route", route: route.id } : { kind: "level", level: lv },
      ).timeLimit;
      return {
        id: "checkpoint",
        kicker: where(metro ? "Corrida · Circuito urbano" : route ? "Corrida · Percurso" : `Corrida · Nível ${lv}`),
        title: "Checkpoint",
        codename: route ? route.name : def?.name,
        image: "/ui/brief/checkpoint.png",
        objective: "Passe por todos os anéis antes do tempo zerar.",
        rules: [
          {
            icon: "ring",
            text: route
              ? `${route.line} ${route.gates} anéis, na ordem — siga a seta do HUD.`
              : def
              ? `Atravesse os ${def.rings} anéis pelo centro, na ordem. Siga a seta do HUD.`
              : "Atravesse cada anel pelo centro, na ordem. Siga a seta do HUD.",
          },
          { icon: "clock", text: `Tempo limite: ${secs(limit)}.` },
          { icon: "star", text: "Quanto mais tempo sobrar, mais estrelas." },
        ],
        keys: [K.pitch, K.roll, K.boost, K.brake, K.roll360],
      };
    }
    case PlayMode.ANTI_DRONE: {
      const def = antidroneDef(lv);
      return {
        id: "antidrone",
        kicker: where(`Defesa · Nível ${def.level}`),
        title: "Anti-Drone",
        codename: def.name,
        image: "/ui/brief/antidrone.png",
        objective: "Defenda a base: derrube os drones antes que mergulhem nela.",
        rules: [
          {
            icon: "drone",
            text: `${plural(def.total, "drone chega", "drones chegam")} em ${plural(def.waves.length, "onda", "ondas")}. A base é o feixe vermelho atrás de você.`,
          },
          {
            icon: "warn",
            text:
              def.maxLeaks <= 1
                ? "Nenhum drone pode chegar à base: um vazamento falha a missão."
                : `Se ${def.maxLeaks} drones chegarem à base, a missão falha.`,
          },
          ...(def.waves.some((w) => w.kind !== DroneKind.GERAN)
            ? [
                {
                  icon: "warn" as const,
                  text: "Orlan e Lancet travam e disparam: solte flares (X). Cada acerto conta como vazamento.",
                },
              ]
            : []),
        ],
        keys: [K.fire, K.cycle, K.boost, K.flares],
      };
    }
    case PlayMode.TARGET_PRACTICE: {
      const def = targetPracticeDef(lv);
      const lock =
        def.lockPolicy === "lock_required"
          ? "Trava obrigatória: espere o radar travar antes de disparar."
          : def.lockPolicy === "lock_forbidden"
            ? "Sem trava: mire pelo retículo e dispare."
            : "Trava livre: use o radar ou mire no retículo.";
      return {
        id: "targetpractice",
        kicker: where(`Treino · Nível ${def.level}`),
        title: "Tiro ao Alvo",
        codename: def.name,
        image: "/ui/brief/tiro_alvo.png",
        objective: "Acerte todos os alvos no céu.",
        rules: [
          { icon: "target", text: `${plural(def.targets.length, "alvo", "alvos")} neste nível.` },
          { icon: "lock", text: lock },
          {
            icon: "clock",
            text: def.timeLimit > 0 ? `Tempo limite: ${secs(def.timeLimit)}.` : "Sem tempo: treine no seu ritmo.",
          },
        ],
        keys: [K.fire, K.cycle, K.brake, K.boost],
      };
    }
    case PlayMode.ATTACK: {
      const def = attackDef(lv);
      return {
        id: "attack",
        kicker: where(`Missão · Nível ${def.level}`),
        title: "Ataque",
        codename: def.name,
        image: "/ui/brief/ataque.jpg",
        objective: "Destrua as posições inimigas: antiaéreas, navios e comboios.",
        rules: [
          { icon: "target", text: `${plural(def.targetCount, "alvo marcado", "alvos marcados")} no radar e no mapa tático.` },
          { icon: "blast", text: `Cada alvo aguenta ${def.hitsToDestroy} acertos antes de cair.` },
          { icon: "warn", text: "Antiaéreas e navios atiram em você. Mude de rumo e de altitude para escapar da flak." },
          { icon: "clock", text: `Tempo limite: ${secs(def.timeLimitSec)}.` },
        ],
        keys: [K.fire, K.cycle, K.boost, K.flares, K.map],
      };
    }
    default: {
      const sp = opts.mapId === MapId.SAO_PAULO;
      return {
        id: "freeflight",
        kicker: where("Sandbox"),
        title: "Voo Livre",
        image: "/ui/brief/voo_livre.jpg",
        objective: "Explore o mapa livremente, sem tempo nem ranking.",
        rulesLabel: "Dicas",
        rules: sp
          ? [
              { icon: "map", text: "Abra o mapa tático (Esc) para ver os bairros, os rios e os aeroportos." },
              { icon: "warn", text: "Prédios, viadutos e pilares colidem. O alerta de obstáculo avisa antes." },
              { icon: "exit", text: "Saia quando quiser pelo menu de pausa." },
            ]
          : [
              { icon: "map", text: "Abra o mapa tático (Esc) para ver bases, cidades e aeroportos." },
              { icon: "camera", text: "Teste as câmeras e as manobras da sua aeronave." },
              { icon: "exit", text: "Saia quando quiser pelo menu de pausa." },
            ],
        keys: [K.camera, K.inspect, K.boost, K.roll360],
      };
    }
  }
}

const SKIP_KEY = "afd.brief.compact.";

/** Jogador pediu para não ver as instruções completas deste modo. */
export function briefCompact(id: string): boolean {
  try {
    return localStorage.getItem(SKIP_KEY + id) === "1";
  } catch {
    return false;
  }
}

export function setBriefCompact(id: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(SKIP_KEY + id, "1");
    else localStorage.removeItem(SKIP_KEY + id);
  } catch {
    /* modo privado: ignora */
  }
}
