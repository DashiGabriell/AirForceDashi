import { describe, expect, it } from "vitest";
import {
  CHECKPOINT_ROUTES,
  checkpointRoutesOn,
  type PacificRouteId,
  checkpointBoardKey,
  checkpointBounds,
  gateSlackPath,
  parseCheckpointBoardKey,
} from "@afd/shared-types";
import { WATER_LEVEL } from "../constants";
import { sampleHeight } from "../world/heightfield";
import { PACIFIC_MAP } from "../world/pacificMap";
import { CheckpointCourse } from "./CheckpointCourse";
import { PACIFIC_ROUTE_GATE_RADIUS, legClearance, pacificRoute, routeRun } from "./pacificRoutes";

describe("Pacific CheckPoint routes", () => {
  for (const id of checkpointRoutesOn("pacific") as PacificRouteId[]) {
    describe(id, () => {
      const route = pacificRoute(id);
      const def = CHECKPOINT_ROUTES[id];

      it("has the gate count the server knows", () => {
        expect(route.gates.length).toBe(def.gates);
      });

      it("keeps minPathM below the real gate run less its slack, within 5 %", () => {
        const shortest = routeRun(route.gates) - gateSlackPath(route.gates.length, PACIFIC_ROUTE_GATE_RADIUS);
        expect(def.minPathM).toBeLessThanOrEqual(shortest);
        expect(def.minPathM).toBeGreaterThan(shortest * 0.95);
      });

      it("leaves room to fly: the limit is well above a clear at cruise", () => {
        const fastCruise = (routeRun(route.gates) + 1600) / 320;
        expect(def.timeLimit).toBeGreaterThan(fastCruise * 1.5);
        expect(checkpointBounds({ kind: "route", route: id }).maxTimeLeft).toBeGreaterThan(0);
      });

      it("never runs a leg through the ground", () => {
        let prev: { x: number; y: number; z: number } = route.spawn;
        for (const g of route.gates) {
          expect(legClearance(prev, g), `${id} to (${g.x.toFixed(0)},${g.z.toFixed(0)})`).toBeGreaterThan(40);
          prev = g;
        }
      });

      it("faces every gate along the path", () => {
        for (let i = 1; i < route.gates.length; i++) {
          const a = route.gates[i - 1]!;
          const b = route.gates[i]!;
          const dot = (b.x - a.x) * a.nx + (b.y - a.y) * a.ny + (b.z - a.z) * a.nz;
          expect(dot).toBeGreaterThan(0);
        }
      });

      it("ranks apart from the procedural levels", () => {
        const key = checkpointBoardKey({ kind: "route", route: id });
        expect(key).toBe(`checkpoint:${id}`);
        expect(parseCheckpointBoardKey(key)).toEqual({ kind: "route", route: id });
      });

      it("can be won by flying the gates in order", () => {
        const c = new CheckpointCourse();
        c.startFixed(route.gates, def.timeLimit);
        for (const g of route.gates) c.tick(0.5, g);
        expect(c.state.status).toBe("WIN");
      });
    });
  }

  it("keeps Entre Ilhas over open water", () => {
    const r = pacificRoute("pacific-islands");
    for (let i = 1; i < r.gates.length; i++) {
      const a = r.gates[i - 1]!;
      const b = r.gates[i]!;
      for (let k = 0; k <= 50; k++) {
        const t = k / 50;
        const h = sampleHeight(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, PACIFIC_MAP);
        expect(h).toBeLessThan(WATER_LEVEL + 25);
      }
    }
  });
});
