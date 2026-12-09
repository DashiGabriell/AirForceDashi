import { PlayMode } from "@afd/shared-types";
import { describe, expect, it } from "vitest";
import { MapId, mapAllows, resolveMap } from "./maps";

describe("map catalog", () => {
  it("hosts attack on every map", () => {
    for (const id of Object.values(MapId)) {
      expect(mapAllows(id, PlayMode.ATTACK)).toBe(true);
      expect(resolveMap(id, PlayMode.ATTACK)).toBe(id);
    }
  });

  it("lets free flight and air sorties use the arena", () => {
    expect(mapAllows(MapId.ARENA, PlayMode.FREE_FLIGHT)).toBe(true);
    expect(mapAllows(MapId.ARENA, PlayMode.CHECKPOINT)).toBe(true);
    expect(mapAllows(MapId.ARENA, PlayMode.ANTI_DRONE)).toBe(true);
    expect(mapAllows(MapId.ARENA, PlayMode.TARGET_PRACTICE)).toBe(true);
    expect(resolveMap(MapId.ARENA, PlayMode.FREE_FLIGHT)).toBe(MapId.ARENA);
  });

  it("lets free flight and CheckPoint use the Metropolitan", () => {
    expect(mapAllows(MapId.METROPOLITAN, PlayMode.FREE_FLIGHT)).toBe(true);
    expect(mapAllows(MapId.METROPOLITAN, PlayMode.CHECKPOINT)).toBe(true);
    expect(resolveMap(MapId.METROPOLITAN, PlayMode.CHECKPOINT)).toBe(
      MapId.METROPOLITAN,
    );
  });

  it("defaults an unknown id to the Pacific", () => {
    expect(resolveMap(undefined, PlayMode.FREE_FLIGHT)).toBe(MapId.PACIFIC);
  });
});
