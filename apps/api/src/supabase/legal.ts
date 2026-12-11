import type { LegalAcceptance, LegalStore } from "@afd/economy";
import type { AfdSupabase } from "./client";

export class SupabaseLegalStore implements LegalStore {
  constructor(private readonly db: AfdSupabase) {}

  async has(playerId: string, version: string): Promise<boolean> {
    const { data, error } = await this.db
      .from("afd_legal_acceptances")
      .select("player_id")
      .eq("player_id", playerId)
      .eq("version", version)
      .maybeSingle();
    if (error) throw new Error(`get_legal: ${error.message}`);
    return Boolean(data);
  }

  async save(row: LegalAcceptance): Promise<void> {
    const { error } = await this.db.from("afd_legal_acceptances").upsert(
      {
        player_id: row.playerId,
        version: row.version,
        accepted_at: row.acceptedAt,
        ip: row.ip,
        user_agent: row.userAgent,
      },
      { onConflict: "player_id,version", ignoreDuplicates: true },
    );
    if (error) throw new Error(`save_legal: ${error.message}`);
  }
}
