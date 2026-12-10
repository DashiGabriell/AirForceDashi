import { describe, expect, it } from "vitest";
import { EconomyService } from "./service";
import { medalIdFromMail, medalMailId } from "./medals";

describe("aviso de medalha conquistada", () => {
  it("manda uma carta por medalha e anuncia uma única vez", () => {
    const eco = new EconomyService();
    const { playerId } = eco.authGuest("MED-1");
    eco.store.addXp(playerId, 10_000_000); // patente máxima libera as de carreira
    const unlocked = eco.syncMedals(playerId);
    expect(unlocked.length).toBeGreaterThan(0);

    const mail = eco.listMail(playerId).mail;
    expect(mail.map((m) => medalIdFromMail(m.id)).sort()).toEqual([...unlocked].sort());
    expect(mail[0]!.title).toMatch(/^Medalha conquistada: /);
    expect(eco.listMail(playerId).unread).toBe(unlocked.length);

    expect(eco.takeMedalNews(playerId).sort()).toEqual([...unlocked].sort());
    expect(eco.takeMedalNews(playerId)).toEqual([]);
    eco.syncMedals(playerId);
    expect(eco.listMail(playerId).mail).toHaveLength(unlocked.length);
  });

  it("recupera a medalha pelo id da carta", () => {
    expect(medalIdFromMail(medalMailId("daily_30", "p_1"))).toBe("daily_30");
    expect(medalIdFromMail("m_cr2xp_p_1_1")).toBeNull();
  });
});
