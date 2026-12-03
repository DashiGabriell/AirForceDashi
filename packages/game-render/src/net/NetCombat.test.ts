import { describe, expect, it } from "vitest";
import { FEED_SEC, NetCombatTracker, killWeapon } from "./NetCombat";
import type { NetCombatView } from "./NetCombat";

const TEAMS: Record<string, { callsign: string; team: number }> = {
  me: { callsign: "DASHI", team: 0 },
  foe: { callsign: "VIPER", team: 1 },
  ally: { callsign: "GOOSE", team: 0 },
};

function tracker() {
  return new NetCombatTracker(4, "me", (id) => TEAMS[id] ?? { callsign: id, team: null });
}

const VIEW: NetCombatView = {
  self: null,
  jets: [],
  missiles: [],
  atMs: 0,
  score: [0, 0],
  timeLeft: 600,
};

describe("killWeapon", () => {
  it("separa míssil, canhão e queda", () => {
    expect(killWeapon({ killerId: "foe", weaponId: "aim120" })).toBe("missile");
    expect(killWeapon({ killerId: "foe", weaponId: "gun:m61a2" })).toBe("gun");
    expect(killWeapon({ killerId: null, weaponId: "" })).toBe("crash");
  });
});

describe("kill feed", () => {
  it("guarda arma, times e quem está envolvido", () => {
    const t = tracker();
    t.onKill({ killerId: "me", victimId: "foe", weaponId: "gun:gau8", time: 10 }, 0);
    t.onKill({ killerId: "foe", victimId: "me", weaponId: "aim9x", time: 11 }, 100);
    t.onKill({ killerId: null, victimId: "ally", weaponId: "", time: 12 }, 200);
    const [crash, died, kill] = t.hud(VIEW, 0, 300).feed;
    expect(kill).toMatchObject({
      killer: "DASHI",
      victim: "VIPER",
      killerTeam: 0,
      victimTeam: 1,
      weapon: "gun",
      mine: true,
      died: false,
    });
    expect(died).toMatchObject({ weapon: "missile", mine: false, died: true });
    expect(crash).toMatchObject({ killer: null, killerTeam: null, weapon: "crash" });
  });

  it("dá id único e estável a cada linha", () => {
    const t = tracker();
    t.onKill({ killerId: "me", victimId: "foe", weaponId: "aim120", time: 1 }, 0);
    const first = t.hud(VIEW, 0, 0).feed[0]!.id;
    t.onKill({ killerId: "foe", victimId: "ally", weaponId: "aim120", time: 2 }, 10);
    const feed = t.hud(VIEW, 0, 10).feed;
    expect(feed[1]!.id).toBe(first);
    expect(feed[0]!.id).not.toBe(first);
  });

  it("mantém no máximo 5 linhas (as empurradas saem animadas) e tira cada uma após FEED_SEC", () => {
    const t = tracker();
    for (let i = 0; i < 7; i++) {
      t.onKill({ killerId: "me", victimId: "foe", weaponId: "aim120", time: i }, i);
    }
    const now = t.hud(VIEW, 0, 10).feed;
    expect(now.filter((f) => !f.leaving)).toHaveLength(5);
    // the two pushed out stay briefly for their exit animation, then go
    expect(now.filter((f) => f.leaving)).toHaveLength(2);
    expect(t.hud(VIEW, 0, 600).feed).toHaveLength(5);
    expect(t.hud(VIEW, 0, 6 + FEED_SEC * 1000).feed).toHaveLength(1);
    expect(t.hud(VIEW, 0, 6 + FEED_SEC * 1000 + 1).feed).toHaveLength(0);
  });
});
