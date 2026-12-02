import { describe, expect, it } from "vitest";
import { gatherBuildings } from "./chunk";

describe("gatherBuildings (B9)", () => {
  it("walks cells from the nearest out, so a cap only ever drops the far ring", () => {
    for (const [x, z] of [[-2200, -1800], [0, 0], [3000, -4000], [-5000, 2500]] as const) {
      const sx = Math.round(x / 140) * 140;
      const sz = Math.round(z / 140) * 140;
      const list = gatherBuildings(x, z).filter((b) => b.id.startsWith("b_"));
      const dist = list.map((b) => Math.hypot(b.x - sx, b.z - sz));
      for (let k = 1; k < dist.length; k++) expect(dist[k]! + 1e-6).toBeGreaterThanOrEqual(dist[k - 1]!);
    }
  });
});
