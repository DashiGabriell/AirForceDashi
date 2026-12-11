import {
  EconomyError,
  type FeedbackEntry,
  type FeedbackPage,
  type FeedbackQuery,
  type FeedbackStatus,
  type FeedbackStore,
} from "@afd/economy";
import type { AfdSupabase } from "./client";

type Row = Record<string, unknown>;

function fail(where: string, e: { code?: string; message: string }): never {
  if (e.code === "42P01" || e.code === "PGRST205") throw new EconomyError("migration_missing", 503);
  throw new Error(`${where}: ${e.message}`);
}

const entryOf = (r: Row): FeedbackEntry => ({
  id: String(r.id),
  playerId: r.player_id == null ? null : String(r.player_id),
  callsign: String(r.callsign ?? ""),
  registered: r.registered === true,
  category: String(r.category),
  message: String(r.message),
  rating: r.rating == null ? null : Number(r.rating),
  answers: Array.isArray(r.answers) ? (r.answers as FeedbackEntry["answers"]) : [],
  context: (r.context ?? {}) as FeedbackEntry["context"],
  status: r.status as FeedbackStatus,
  reply: r.reply == null ? null : String(r.reply),
  repliedAt: r.replied_at == null ? null : String(r.replied_at),
  repliedBy: r.replied_by == null ? null : String(r.replied_by),
  createdAt: String(r.created_at),
});

export class SupabaseFeedbackStore implements FeedbackStore {
  constructor(private readonly db: AfdSupabase) {}

  async insert(e: FeedbackEntry): Promise<void> {
    const { error } = await this.db.from("afd_feedback").insert({
      id: e.id,
      player_id: e.playerId,
      callsign: e.callsign,
      registered: e.registered,
      category: e.category,
      message: e.message,
      rating: e.rating,
      answers: e.answers,
      context: e.context,
      status: e.status,
      created_at: e.createdAt,
    });
    if (error) fail("insert_feedback", error);
  }

  async get(id: string): Promise<FeedbackEntry | null> {
    const { data, error } = await this.db.from("afd_feedback").select("*").eq("id", id).maybeSingle();
    if (error) fail("get_feedback", error);
    return data ? entryOf(data as Row) : null;
  }

  async list(query: FeedbackQuery): Promise<FeedbackPage> {
    let select = this.db.from("afd_feedback").select("*", { count: "exact" });
    if (query.status) select = select.eq("status", query.status);
    const { data, error, count } = await select
      .order("created_at", { ascending: false })
      .range(query.offset, query.offset + query.limit - 1);
    if (error) fail("list_feedback", error);
    const countOf = async (status: FeedbackStatus) => {
      const res = await this.db.from("afd_feedback").select("id", { count: "exact", head: true }).eq("status", status);
      if (res.error) fail("count_feedback", res.error);
      return res.count ?? 0;
    };
    const [fresh, answered, archived] = await Promise.all([countOf("new"), countOf("answered"), countOf("archived")]);
    return {
      entries: (data ?? []).map((r) => entryOf(r as Row)),
      total: count ?? 0,
      counts: { new: fresh, answered, archived },
    };
  }

  async update(id: string, patch: Parameters<FeedbackStore["update"]>[1]): Promise<void> {
    const { error } = await this.db
      .from("afd_feedback")
      .update({
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.reply !== undefined ? { reply: patch.reply } : {}),
        ...(patch.repliedAt !== undefined ? { replied_at: patch.repliedAt } : {}),
        ...(patch.repliedBy !== undefined ? { replied_by: patch.repliedBy } : {}),
      })
      .eq("id", id);
    if (error) fail("update_feedback", error);
  }

  async countSince(playerId: string | null, since: string): Promise<number> {
    const base = this.db.from("afd_feedback").select("id", { count: "exact", head: true }).gte("created_at", since);
    const { count, error } = await (playerId === null ? base.is("player_id", null) : base.eq("player_id", playerId));
    if (error) fail("count_feedback", error);
    return count ?? 0;
  }
}
