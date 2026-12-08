import { CHECKPOINT_ROUTES, checkpointRoutesOn, type CheckpointRouteId, type SaoPauloRouteId } from "@afd/shared-types";
import { pacificRoute, routeFromPoints, type PacificRoute } from "./pacificRoutes";

/**
 * Percursos de CheckPoint em São Paulo. O relevo e os prédios só chegam com os
 * dados do mapa (carregados em voo), mas o spawn e o limite do servidor
 * precisam dos portais antes disso: as alturas ficam gravadas aqui. Foram
 * levantadas sobre os dados reais (chão nos três passos de malha, água e
 * topo dos prédios a 45 m da linha) e o teste com os dados confere que
 * nenhum trecho passa a menos de SP_ROUTE_CLEARANCE do que estiver embaixo.
 */

/** Raio da abertura dos portais de SP, metros (igual ao do Pacific). */
export const SP_ROUTE_GATE_RADIUS = 42;
/** Folga mínima de cada trecho sobre chão, água e telhados, metros. */
export const SP_ROUTE_CLEARANCE = 55;
/** Raio de busca de prédios em volta da linha do trecho, metros. */
export const SP_ROUTE_CORRIDOR = 45;

type P = readonly [x: number, y: number, z: number];

interface SpRouteData {
  /** Portais (x, y absoluto, z). */
  gates: readonly P[];
  /** Chão sob o spawn (1,6 km antes do 1º portal): o jato nasce 250 m acima. */
  spawnFloor: number;
}

const DATA: Record<SaoPauloRouteId, SpRouteData> = {
  // Pinheiros da Estaiada (sem passar pelo mastro) até o Cebolão, e o Tietê
  // para leste até o Centro. Sobe nos dois portais da curva do Cebolão,
  // onde o trecho reto corta por cima dos prédios da margem.
  "sp-marginais": {
    gates: [
      [-6535, 785, 5988],
      [-5981, 785, 3836],
      [-7141, 785, 1934],
      [-8714, 785, 492],
      [-10562, 850, -758],
      [-11826, 845, -2507],
      [-11763, 785, -2936],
      [-9943, 790, -3727],
      [-8062, 785, -4685],
      [-5828, 785, -4642],
      [-3730, 780, -3962],
      [-1501, 775, -3657],
      [741, 780, -3471],
    ],
    spawnFloor: 722,
  },
  // Moema → Ibirapuera → Paraíso, a Paulista inteira até a Consolação,
  // República, Sé, Luz, Marginal Tietê e Campo de Marte.
  "sp-paulista": {
    gates: [
      [-2900, 905, 6900],
      [-2479, 930, 4105],
      [-1183, 975, 2291],
      [-2055, 1005, 1450],
      [-2928, 1045, 610],
      [-939, 980, -818],
      [0, 990, 0],
      [-224, 880, -1786],
      [389, 785, -2897],
      [-375, 785, -4626],
    ],
    spawnFloor: 779,
  },
  // Entra pelo leste, dá uma volta a 900 m do pico (sentido anti-horário
  // visto de cima), passa sobre o cume e sai para oeste.
  "sp-jaragua": {
    gates: [
      [-10600, 980, -10266],
      [-12651, 880, -10266],
      [-12823, 955, -10795],
      [-13273, 1035, -11122],
      [-13829, 995, -11122],
      [-14279, 1045, -10795],
      [-14451, 1010, -10266],
      [-14279, 995, -9737],
      [-13829, 945, -9410],
      [-13273, 935, -9410],
      [-12823, 885, -9737],
      [-13551, 1150, -10266],
      [-15400, 990, -10266],
    ],
    spawnFloor: 889,
  },
};

const cache = new Map<SaoPauloRouteId, PacificRoute>();

export function saoPauloRoute(id: SaoPauloRouteId): PacificRoute {
  const hit = cache.get(id);
  if (hit) return hit;
  const d = DATA[id];
  const pts = d.gates.map(([x, y, z]) => ({ x, y, z }));
  const route = routeFromPoints(id, pts, SP_ROUTE_GATE_RADIUS, () => d.spawnFloor + 250);
  cache.set(id, route);
  return route;
}

function isSaoPauloRoute(id: CheckpointRouteId): id is SaoPauloRouteId {
  return id.startsWith("sp-");
}

/** Portais e spawn de qualquer percurso autoral. */
export function checkpointRoute(id: CheckpointRouteId): PacificRoute {
  return isSaoPauloRoute(id) ? saoPauloRoute(id) : pacificRoute(id);
}

/**
 * Percurso que a partida de CheckPoint usa no mapa. Um percurso de outro mapa
 * é ignorado. São Paulo só tem percursos (os níveis procedurais atravessariam
 * prédios): sem escolha, vai o primeiro. No Pacific, nulo = os 30 níveis.
 */
export function resolveCheckpointRoute(mapId: string, route: CheckpointRouteId | null | undefined): CheckpointRouteId | null {
  if (route && CHECKPOINT_ROUTES[route]?.map === mapId) return route;
  if (mapId === "sao-paulo") return checkpointRoutesOn("sao-paulo")[0] ?? null;
  return null;
}

/** Mapas onde o CheckPoint só roda em percursos autorais. */
export function checkpointRoutesOnly(mapId: string): boolean {
  return mapId === "sao-paulo";
}
