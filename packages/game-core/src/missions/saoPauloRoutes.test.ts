import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  CHECKPOINT_ROUTES,
  checkpointBoardKey,
  checkpointBounds,
  checkpointRoutesOn,
  gateSlackPath,
  parseCheckpointBoardKey,
  type SaoPauloRouteId,
} from "@afd/shared-types";
import {
  SP_GRID_N,
  SP_HALF,
  SP_MARGIN,
  SP_PLACES,
  decodeSpHeights,
  sampleSpSurface,
  sampleSpWater,
  type SpBuilding,
} from "../world/saoPaulo";
import { SP_ESTAIADA_HEIGHT } from "../world/saoPauloEstaiada";
import { spBuildingBase } from "../world/saoPauloGeometry";
import { CheckpointCourse } from "./CheckpointCourse";
import { routeRun } from "./pacificRoutes";
import { SP_ROUTE_CLEARANCE, SP_ROUTE_CORRIDOR, SP_ROUTE_GATE_RADIUS, checkpointRoute, saoPauloRoute } from "./saoPauloRoutes";

const IDS = checkpointRoutesOn("sao-paulo") as SaoPauloRouteId[];

describe("São Paulo: percursos de CheckPoint", () => {
  it("o mapa tem os três percursos", () => {
    expect(IDS).toEqual(["sp-marginais", "sp-paulista", "sp-jaragua"]);
  });

  for (const id of IDS) {
    describe(id, () => {
      const route = saoPauloRoute(id);
      const def = CHECKPOINT_ROUTES[id];

      it("o despachante entrega o mesmo percurso", () => {
        expect(checkpointRoute(id)).toBe(route);
      });

      it("tem o número de portais que o servidor conhece", () => {
        expect(route.gates.length).toBe(def.gates);
      });

      it("minPathM abaixo do percurso real menos a folga, por menos de 5 %", () => {
        const shortest = routeRun(route.gates) - gateSlackPath(route.gates.length, SP_ROUTE_GATE_RADIUS);
        expect(def.minPathM).toBeLessThanOrEqual(shortest);
        expect(def.minPathM).toBeGreaterThan(shortest * 0.95);
      });

      it("o limite deixa folga sobre um voo em cruzeiro", () => {
        const fastCruise = (routeRun(route.gates) + 1600) / 320;
        expect(def.timeLimit).toBeGreaterThan(fastCruise * 1.5);
        expect(checkpointBounds({ kind: "route", route: id }).maxTimeLeft).toBeGreaterThan(0);
      });

      it("portais e spawn dentro da área de voo", () => {
        const lim = SP_HALF - SP_MARGIN;
        for (const p of [route.spawn, ...route.gates]) {
          expect(Math.abs(p.x)).toBeLessThan(lim);
          expect(Math.abs(p.z)).toBeLessThan(lim);
        }
      });

      it("cada portal está de frente para o caminho", () => {
        for (let i = 1; i < route.gates.length; i++) {
          const a = route.gates[i - 1]!;
          const b = route.gates[i]!;
          expect((b.x - a.x) * a.nx + (b.y - a.y) * a.ny + (b.z - a.z) * a.nz).toBeGreaterThan(0);
        }
      });

      it("ranking próprio", () => {
        const key = checkpointBoardKey({ kind: "route", route: id });
        expect(key).toBe(`checkpoint:${id}`);
        expect(parseCheckpointBoardKey(key)).toEqual({ kind: "route", route: id });
      });

      it("vence passando pelos portais em ordem", () => {
        const c = new CheckpointCourse();
        c.startFixed(route.gates, def.timeLimit);
        for (const g of route.gates) c.tick(0.5, g);
        expect(c.state.status).toBe("WIN");
      });
    });
  }
});

// Folga sobre o mapa real: precisa dos dados gerados (clone sem o pipeline pula).
const DIR = fileURLToPath(new URL("../../../../assets/maps/sao-paulo/", import.meta.url));
const HAS_DATA = ["heightmap_2049.u16.gz", "waterlevel_2049.u16.gz", "buildings.json"].every((f) => existsSync(DIR + f));

describe.skipIf(!HAS_DATA)("São Paulo: percursos livres de relevo e prédios", () => {
  const gz = (n: string) => new Uint8Array(gunzipSync(readFileSync(DIR + n)));
  const t = HAS_DATA
    ? { n: SP_GRID_N, heights: decodeSpHeights(gz("heightmap_2049.u16.gz")), water: decodeSpHeights(gz("waterlevel_2049.u16.gz")) }
    : { n: 2, heights: new Float32Array(4), water: new Float32Array(4) };
  const buildings: SpBuilding[] = HAS_DATA ? JSON.parse(readFileSync(DIR + "buildings.json", "utf8")) : [];
  // Chão nos três passos de malha do jogo (low = 4, demais = 2) e na grade fina.
  const floor = (x: number, z: number) =>
    Math.max(sampleSpSurface(t, x, z, 1), sampleSpSurface(t, x, z, 2), sampleSpSurface(t, x, z, 4), sampleSpWater(t, x, z));
  const CELL = 500;
  const cells = new Map<string, Array<{ x: number; z: number; r: number; top: number }>>();
  for (const b of buildings) {
    const top = spBuildingBase(b, (x, z) => sampleSpSurface(t, x, z, 1)) - b.minH + b.h;
    const k = `${Math.floor(b.x / CELL)},${Math.floor(b.z / CELL)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push({ x: b.x, z: b.z, r: Math.hypot(b.w, b.d) / 2, top });
  }
  const mast = SP_PLACES.find((p) => p.name === "Ponte Estaiada")!;
  const mastTop = HAS_DATA ? floor(mast.x, mast.z) + 20 + SP_ESTAIADA_HEIGHT : 0;
  const top = (x: number, z: number) => {
    let h = floor(x, z);
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const b of cells.get(`${i + di},${j + dj}`) ?? [])
          if (Math.hypot(b.x - x, b.z - z) < SP_ROUTE_CORRIDOR + b.r) h = Math.max(h, b.top);
    if (Math.hypot(x - mast.x, z - mast.z) < 80) h = Math.max(h, mastTop);
    return h;
  };
  const legClear = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
    let worst = Infinity;
    const n = Math.max(8, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 15));
    for (let k = 0; k <= n; k++) {
      const s = k / n;
      worst = Math.min(worst, a.y + (b.y - a.y) * s - top(a.x + (b.x - a.x) * s, a.z + (b.z - a.z) * s));
    }
    return worst;
  };

  for (const id of IDS) {
    it(`${id}: nenhum trecho a menos de ${SP_ROUTE_CLEARANCE - 5} m do chão, da água ou de um telhado`, () => {
      const r = saoPauloRoute(id);
      for (let i = 1; i < r.gates.length; i++) {
        const a = r.gates[i - 1]!;
        const b = r.gates[i]!;
        expect(legClear(a, b), `${id} portal ${i} → ${i + 1}`).toBeGreaterThan(SP_ROUTE_CLEARANCE - 5);
      }
      // Da largada ao 1º portal basta não bater.
      expect(legClear(r.spawn, r.gates[0]!)).toBeGreaterThan(20);
    });
  }
});
