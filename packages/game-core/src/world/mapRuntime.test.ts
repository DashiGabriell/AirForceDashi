import { PlayMode } from "@afd/shared-types";
import { describe, expect, it } from "vitest";
import { MapId } from "./maps";
import { mapRuntime } from "./mapRuntime";

describe("mapRuntime (B8)", () => {
  it("describes every map, so the flight scene needs no map-id branches", () => {
    for (const id of Object.values(MapId)) expect(mapRuntime(id).id).toBe(id);
  });
  it("keeps the Pacific open with ground starts, the Arena boxed, the Metropolitan circular", () => {
    expect(mapRuntime(MapId.PACIFIC).boundary.kind).toBe("open");
    expect(mapRuntime(MapId.PACIFIC).airStart).toBe(false);
    expect(mapRuntime(MapId.ARENA).boundary.kind).toBe("box");
    const m = mapRuntime(MapId.METROPOLITAN);
    expect(m.boundary.kind).toBe("circle");
    expect(m.obstacleAlert).toBe(true);
    expect(m.fixedCheckpoint).toBe(true);
    expect(m.startAlt(PlayMode.CHECKPOINT)).toBeLessThan(m.startAlt(PlayMode.FREE_FLIGHT));
  });
});
