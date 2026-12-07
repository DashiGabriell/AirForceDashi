import { describe, expect, it } from "vitest";
import {
  AIRCRAFT_CHALLENGES,
  CHALLENGE_EVENT_CAP,
  applyChallengeMatch,
  challengeGain,
  emptyChallengeState,
  sanitizeChallengeState,
  suggestedChallenge,
  type PlayerChallengeState,
} from "./challenges";
import { AIRCRAFT_CATALOG } from "./catalog";

describe("aircraft challenges", () => {
  it("every aircraft has exactly one challenge, never in free flight", () => {
    const ids = AIRCRAFT_CHALLENGES.map((c) => c.aircraftId).sort();
    expect(ids).toEqual(AIRCRAFT_CATALOG.map((a) => a.id).sort());
    for (const c of AIRCRAFT_CHALLENGES) {
      expect(c.target).toBeGreaterThan(0);
      expect(c.modes).not.toContain("freeflight");
      expect(c.modes.length).toBeGreaterThan(0);
    }
  });

  it("gain: +1 per finished match, kills capped, wrong mode zero", () => {
    const gripen = AIRCRAFT_CHALLENGES.find((c) => c.aircraftId === "gripen")!;
    const f16 = AIRCRAFT_CHALLENGES.find((c) => c.aircraftId === "f16")!;
    expect(challengeGain(gripen, { mode: "antidrone", kills: 99 })).toBe(CHALLENGE_EVENT_CAP);
    expect(challengeGain(gripen, { mode: "antidrone", kills: -3 })).toBe(0);
    expect(challengeGain(gripen, { mode: "attack", kills: 5 })).toBe(0);
    expect(challengeGain(f16, { mode: "checkpoint" })).toBe(1);
    expect(challengeGain(f16, { mode: "checkpoint", abandoned: true })).toBe(0);
  });

  it("suggests the next locked aircraft in order", () => {
    expect(suggestedChallenge(["f22"])).toBe("f15");
    expect(suggestedChallenge(["f15"])).toBe("f22");
    expect(suggestedChallenge(["f22", "f15"])).toBe("f16");
    expect(suggestedChallenge(AIRCRAFT_CATALOG.map((a) => a.id))).toBeNull();
  });

  it("unlocking moves to the next challenge and drops the counter", () => {
    let st: PlayerChallengeState = { ...emptyChallengeState(), progress: { f15: 3 } };
    const r = applyChallengeMatch(st, ["f22"], { mode: "attack" });
    st = r.state;
    expect(r.result).toMatchObject({ aircraftId: "f15", unlocked: true, next: "f16" });
    expect(st.progress.f15).toBeUndefined();
    expect(st.active).toBe("f16");
    expect(st.starterLocked).toBe(true);
  });

  it("sanitize drops unknown ids and clamps to the target", () => {
    const st = sanitizeChallengeState({
      active: "nope",
      progress: { f16: 99, gripen: 4.7, bogus: 3, a10: -1 },
      starterLocked: true,
    });
    expect(st).toEqual({ active: null, progress: { f16: 6, gripen: 4 }, starterLocked: true });
    expect(sanitizeChallengeState(null)).toBeNull();
  });
});
