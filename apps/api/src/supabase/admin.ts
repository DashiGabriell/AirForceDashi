import {
  type RemovableTable,
  ADMIN_TABLES,
  EconomyError,
  PLAYER_LIST_CAP,
  PLAYER_LIST_SCAN,
  sortPlayers,
  type AdminOverview,
  type AdminPlayerRow,
  type AdminRows,
  type AdminStore,
  type AdminTable,
  type AuditEntry,
  type PlayerListQuery,
  type Row,
} from "@afd/economy";
import type { AfdSupabase } from "./client";

/**
 * Painel de operações em produção: lê e grava as tabelas afd_* com a chave
 * service_role (que nunca sai da API). Migration:
 * supabase/migrations/20261204190000_afd_admin.sql.
 */
export class SupabaseAdminStore implements AdminStore {
  constructor(private readonly db: AfdSupabase) {}

  async isAdmin(playerId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from("afd_admins")
      .select("player_id")
      .eq("player_id", playerId)
      .maybeSingle();
    // Sem a tabela (migration não aplicada) ninguém é admin.
    if (error) {
      if (!isMissingTable(error)) console.error("[afd-api] admin check failed", error.message);
      return false;
    }
    return !!data;
  }

  async canRecord(playerId: string): Promise<boolean> {
    return (await this.recorderIds([playerId])).has(playerId);
  }

  async setRecorder(playerId: string, allowed: boolean, grantedBy: string): Promise<void> {
    const table = this.db.from("afd_recorders");
    const { error } = allowed
      ? await table.upsert({ player_id: playerId, granted_by: grantedBy })
      : await table.delete().eq("player_id", playerId);
    if (error) throw dbError("admin_recorder", error);
  }

  /** Sem a tabela (migration não aplicada) ninguém grava. */
  private async recorderIds(ids: string[]): Promise<Set<string>> {
    const { data, error } = await this.db.from("afd_recorders").select("player_id").in("player_id", ids);
    if (error) {
      if (!isMissingTable(error)) console.error("[afd-api] recorder check failed", error.message);
      return new Set();
    }
    return new Set((data ?? []).map((r) => r.player_id as string));
  }

  async rows(): Promise<AdminRows> {
    const results = await Promise.all(
      ADMIN_TABLES.map((t) => this.db.from(`afd_${t}`).select("*").limit(2000)),
    );
    const out = {} as AdminRows;
    ADMIN_TABLES.forEach((t, i) => {
      const { data, error } = results[i]!;
      if (error && !isMissingTable(error)) throw new Error(`admin_rows_${t}: ${error.message}`);
      out[t] = (data ?? []) as Row[];
    });
    return out;
  }

  async upsert(table: AdminTable, rows: Row[]): Promise<void> {
    if (!rows.length) return;
    const { error } = await this.db.from(`afd_${table}`).upsert(rows);
    if (error) throw dbError(`admin_upsert_${table}`, error);
  }

  async remove(table: RemovableTable, match: Row): Promise<void> {
    let q = this.db.from(`afd_${table}`).delete();
    for (const [k, v] of Object.entries(match)) q = q.eq(k, v as string);
    const { error } = await q;
    if (error) throw dbError(`admin_remove_${table}`, error);
  }

  async playerExists(playerId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from("afd_player_accounts")
      .select("player_id")
      .eq("player_id", playerId)
      .maybeSingle();
    if (error) throw new Error(`admin_player_exists: ${error.message}`);
    return !!data;
  }

  async findPlayers(query: PlayerListQuery): Promise<{ players: AdminPlayerRow[]; total: number }> {
    const scan = query.sort === "level" || query.sort === "dc" ? PLAYER_LIST_SCAN : PLAYER_LIST_CAP;
    const { accounts, total } = await loadAccounts(this.db, query, scan);
    if (!accounts.length) return { players: [], total };
    const ids = accounts.map((a) => a.player_id);
    const [wallets, progression, recorders] = await Promise.all([
      rowsIn(this.db, "afd_player_wallets", "player_id, credits, dashi_coins", ids),
      rowsIn(this.db, "afd_player_progression", "player_id, level", ids),
      this.recorderIds(ids),
    ]);
    const w = new Map(wallets.map((r) => [r.player_id as string, r]));
    const prog = new Map(progression.map((r) => [r.player_id as string, r]));
    const rows = accounts.map((a) => ({
      playerId: a.player_id,
      callsign: a.callsign,
      // Só se tem login — o e-mail em si não sai da API.
      registered: !!a.email,
      createdAt: new Date(a.created_at).toISOString(),
      credits: Number(w.get(a.player_id)?.credits ?? 0),
      dashiCoins: Number(w.get(a.player_id)?.dashi_coins ?? 0),
      level: Number(prog.get(a.player_id)?.level ?? 1),
      canRecord: recorders.has(a.player_id),
    }));
    return { players: sortPlayers(rows, query.sort).slice(0, PLAYER_LIST_CAP), total };
  }

  async audit(entry: AuditEntry): Promise<void> {
    const { error } = await this.db.from("afd_admin_audit").insert({
      id: entry.id,
      admin_id: entry.adminId,
      admin_callsign: entry.adminCallsign,
      action: entry.action,
      entity: entry.entity,
      entity_id: entry.entityId,
      summary: entry.summary,
      created_at: entry.createdAt,
    });
    // A alteração já foi gravada: falha no log não desfaz, só avisa.
    if (error) console.error("[afd-api] admin audit failed", error.message);
  }

  async auditLog(limit: number): Promise<AuditEntry[]> {
    const { data, error } = await this.db
      .from("afd_admin_audit")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      if (isMissingTable(error)) return [];
      throw new Error(`admin_audit_log: ${error.message}`);
    }
    return (data ?? []).map((r) => ({
      id: r.id as string,
      adminId: r.admin_id as string,
      adminCallsign: (r.admin_callsign as string) ?? "",
      action: r.action as string,
      entity: r.entity as string,
      entityId: (r.entity_id as string) ?? "",
      summary: (r.summary as string) ?? "",
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  }

  /** Bucket público afd-skins (20261208200000_afd_skins.sql). Nomes são versionados: nunca sobrescreve. */
  async putFile(name: string, bytes: Uint8Array, contentType: string): Promise<string> {
    const bucket = this.db.storage.from("afd-skins");
    const { error } = await bucket.upload(name, bytes, { contentType, upsert: true, cacheControl: "31536000" });
    if (error) throw new Error(`skin_upload: ${error.message}`);
    return bucket.getPublicUrl(name).data.publicUrl;
  }

  async overview(days: number): Promise<AdminOverview> {
    const { data, error } = await this.db.rpc("afd_admin_overview", { p_days: days });
    if (error) throw new Error(`admin_overview: ${error.message}`);
    const o = data as AdminOverview;
    const n = (v: unknown) => Number(v ?? 0);
    // bigint/numeric chegam como número ou texto: normaliza.
    return {
      generatedAt: new Date(o.generatedAt).toISOString(),
      days: n(o.days),
      players: {
        total: n(o.players.total),
        registered: n(o.players.registered),
        new24h: n(o.players.new24h),
        new7d: n(o.players.new7d),
        active24h: n(o.players.active24h),
        active7d: n(o.players.active7d),
      },
      economy: { credits: n(o.economy.credits), dashiCoins: n(o.economy.dashiCoins) },
      series: (o.series ?? []).map((d) => ({
        day: d.day,
        newPlayers: n(d.newPlayers),
        activePlayers: n(d.activePlayers),
        creditsEarned: n(d.creditsEarned),
        creditsSpent: n(d.creditsSpent),
        dcSpent: n(d.dcSpent),
        transactions: n(d.transactions),
      })),
      reasons: (o.reasons ?? []).map((r) => ({
        reason: r.reason,
        count: n(r.count),
        creditsIn: n(r.creditsIn),
        creditsOut: n(r.creditsOut),
        dcIn: n(r.dcIn),
        dcOut: n(r.dcOut),
      })),
      topItems: (o.topItems ?? []).map((i) => ({ itemId: i.itemId, count: n(i.count) })),
    };
  }
}

interface AccountHit {
  player_id: string;
  callsign: string;
  email: string | null;
  created_at: string;
}

/** Contas que batem com a busca. `q` vazio traz a lista inteira (até `limit`). */
async function loadAccounts(
  db: AfdSupabase,
  query: PlayerListQuery,
  limit: number,
): Promise<{ accounts: AccountHit[]; total: number }> {
  let req = db
    .from("afd_player_accounts")
    .select("player_id, callsign, email, created_at", { count: "exact" });
  if (query.account === "registered") req = req.not("email", "is", null);
  else if (query.account === "guest") req = req.is("email", null);
  const text = query.q.replace(/[",()]/g, "");
  if (text) {
    const like = `%${text.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    // Uma letra só procura o indicativo. O id entra com 4+ caracteres.
    if (text.length >= 4) {
      const quoted = `"${like}"`;
      req = req.or(`callsign.ilike.${quoted},player_id.ilike.${quoted}`);
    } else {
      req = req.ilike("callsign", like);
    }
  }
  req = query.sort === "name"
    ? req.order("callsign", { ascending: true })
    : req.order("created_at", { ascending: false });
  const { data, error, count } = await req.limit(limit);
  if (error) throw new Error(`admin_find_players: ${error.message}`);
  return {
    accounts: (data ?? []) as AccountHit[],
    total: count ?? (data?.length ?? 0),
  };
}

async function rowsIn(db: AfdSupabase, table: "afd_player_wallets" | "afd_player_progression", columns: string, ids: string[]) {
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(table).select(columns).in("player_id", ids.slice(i, i + 100));
    if (error) throw new Error(`admin_find_players: ${error.message}`);
    out.push(...((data ?? []) as unknown as Record<string, unknown>[]));
  }
  return out;
}

/** Erro do banco: CHECK/FK violado vira 400 legível; o resto, 500. */
function dbError(where: string, e: { code?: string; message: string }): Error {
  if (isMissingTable(e)) return new EconomyError("migration_missing", 503);
  if (e.code === "23503") return new EconomyError("invalid:player_id", 400);
  if (e.code === "23514" || e.code === "23505" || e.code === "22P02") {
    return new EconomyError("invalid:row", 400);
  }
  return new Error(`${where}: ${e.message}`);
}

function isMissingTable(e: { code?: string } | null): boolean {
  return !!e && (e.code === "42P01" || e.code === "PGRST205");
}
