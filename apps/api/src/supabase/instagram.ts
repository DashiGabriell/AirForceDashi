import { EconomyError, sortInstagramRows, type InstagramAdminRow, type InstagramLink, type InstagramStore } from "@afd/economy";
import type { AfdSupabase } from "./client";

type Row = Record<string, unknown>;

function fail(where: string, e: { code?: string; message: string }): never {
  if (e.code === "42P01" || e.code === "PGRST205") throw new EconomyError("migration_missing", 503);
  throw new Error(`${where}: ${e.message}`);
}

const linkOf = (r: Row): InstagramLink => ({
  playerId: String(r.player_id),
  handle: String(r.handle),
  public: r.is_public === true,
  blocked: r.blocked === true,
  updatedAt: String(r.updated_at),
});

export class SupabaseInstagramStore implements InstagramStore {
  constructor(private readonly db: AfdSupabase) {}

  async get(playerId: string): Promise<InstagramLink | null> {
    const { data, error } = await this.db.from("afd_player_instagram").select("*").eq("player_id", playerId).maybeSingle();
    if (error) fail("get_instagram", error);
    return data ? linkOf(data as Row) : null;
  }

  async save(link: InstagramLink): Promise<void> {
    const { error } = await this.db.from("afd_player_instagram").upsert({
      player_id: link.playerId,
      handle: link.handle,
      is_public: link.public,
      blocked: link.blocked,
      updated_at: link.updatedAt,
    });
    if (error) fail("save_instagram", error);
  }

  async remove(playerId: string): Promise<void> {
    await this.clearReports(playerId);
    const { error } = await this.db.from("afd_player_instagram").delete().eq("player_id", playerId);
    if (error) fail("remove_instagram", error);
  }

  async publicHandles(playerIds: string[]): Promise<Map<string, string>> {
    if (!playerIds.length) return new Map();
    const { data, error } = await this.db
      .from("afd_player_instagram")
      .select("player_id, handle")
      .in("player_id", playerIds)
      .eq("is_public", true)
      .eq("blocked", false);
    if (error) fail("public_instagram", error);
    return new Map((data ?? []).map((r) => [String(r.player_id), String(r.handle)]));
  }

  async report(playerId: string, reporterId: string, createdAt: string): Promise<void> {
    const { error } = await this.db
      .from("afd_instagram_reports")
      .upsert({ player_id: playerId, reporter_id: reporterId, created_at: createdAt }, { onConflict: "player_id,reporter_id" });
    if (error) fail("report_instagram", error);
  }

  async clearReports(playerId: string): Promise<void> {
    const { error } = await this.db.from("afd_instagram_reports").delete().eq("player_id", playerId);
    if (error) fail("clear_instagram_reports", error);
  }

  async list(limit: number): Promise<InstagramAdminRow[]> {
    const reportsRes = await this.db.from("afd_instagram_reports").select("player_id").limit(1000);
    if (reportsRes.error) fail("list_instagram_reports", reportsRes.error);
    const counts = new Map<string, number>();
    for (const r of reportsRes.data ?? []) {
      const id = String(r.player_id);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }

    const recent = await this.db.from("afd_player_instagram").select("*").order("updated_at", { ascending: false }).limit(limit);
    if (recent.error) fail("list_instagram", recent.error);
    const links = new Map((recent.data ?? []).map((r) => [String(r.player_id), linkOf(r as Row)]));
    const older = [...counts.keys()].filter((id) => !links.has(id));
    if (older.length) {
      const res = await this.db.from("afd_player_instagram").select("*").in("player_id", older);
      if (res.error) fail("list_instagram_reported", res.error);
      for (const r of res.data ?? []) links.set(String(r.player_id), linkOf(r as Row));
    }

    const callsigns = new Map<string, string>();
    if (links.size) {
      const res = await this.db.from("afd_player_accounts").select("player_id, callsign").in("player_id", [...links.keys()]);
      if (res.error) fail("list_instagram_callsigns", res.error);
      for (const r of res.data ?? []) callsigns.set(String(r.player_id), String(r.callsign));
    }

    const rows = [...links.values()].map((link) => ({
      ...link,
      callsign: callsigns.get(link.playerId) ?? link.playerId,
      reports: counts.get(link.playerId) ?? 0,
    }));
    return sortInstagramRows(rows).slice(0, limit);
  }
}
