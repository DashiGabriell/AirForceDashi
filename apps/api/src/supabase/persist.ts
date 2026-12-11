import type {
  LiveOpsCatalog,
  AircraftId,
  AircraftMasteryRow,
  DecalLoadout,
  DecalSlotId,
  LeaderboardEntry,
  MatchMode,
  PlayerInventoryItem,
  PlayerMedal,
  PlayerOperationProgress,
  PlayerSeason,
  TelemetryCounters,
  TvtBoardStats,
  WalletTransaction,
} from "@afd/economy";
import type { MailDef, PlayerMailState } from "@afd/economy";
import {
  EconomyStore,
  catalogFromRows,
  isAircraftId,
  isDecalSlotId,
  sanitizeChallengeState,
  sanitizeDailyState,
  sanitizeMail,
  sanitizeRecord,
  sanitizeSettings,
} from "@afd/economy";
import type { AfdSupabase } from "./client";

type OpSetsBlob = {
  aircraft: string[];
  modes: string[];
  dayKey: string;
  weekKey: string;
};

export class SupabaseEconomyPersist {
  constructor(private readonly db: AfdSupabase) {}

  /**
   * Grava só a coluna settings. O upsert com colunas parciais não mexe no resto
   * do blob (e persistPlayer não envia settings, então também não a apaga).
   */
  async persistSettings(store: EconomyStore, playerId: string): Promise<void> {
    const { error } = await this.db.from("afd_player_blob").upsert({
      player_id: playerId,
      settings: store.settings.get(playerId) ?? {},
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`persist_settings: ${error.message}`);
  }

  /** Verifica no banco se o callsign já pertence a outro jogador (case-insensitive). */
  async isCallsignTaken(callsign: string, excludePlayerId?: string): Promise<boolean> {
    const wanted = callsign.trim();
    if (!wanted) return false;
    // Escapa curingas LIKE (callsign pode conter `_`).
    const escaped = wanted.replace(/[\\%_]/g, "\\$&");
    const { data, error } = await this.db
      .from("afd_player_accounts")
      .select("player_id, callsign")
      .ilike("callsign", escaped);
    if (error) throw new Error(`check_callsign: ${error.message}`);
    const lower = wanted.toLowerCase();
    return (data ?? []).some(
      (r) =>
        typeof r.callsign === "string" &&
        r.callsign.toLowerCase() === lower &&
        r.player_id !== excludePlayerId,
    );
  }

  /**
   * Grava o callsign novo na conta e em todas as entradas de ranking do jogador
   * (incluindo modos que ainda não foram carregados nesta instância).
   */
  async persistCallsign(store: EconomyStore, playerId: string): Promise<void> {
    const callsign = store.accounts.get(playerId)?.callsign;
    if (!callsign) return;
    const { error: accErr } = await this.db
      .from("afd_player_accounts")
      .update({ callsign })
      .eq("player_id", playerId);
    if (accErr) throw new Error(`persist_callsign: ${accErr.message}`);
    const { error: lbErr } = await this.db
      .from("afd_leaderboard_entries")
      .update({ callsign })
      .eq("player_id", playerId);
    if (lbErr) throw new Error(`persist_callsign_leaderboard: ${lbErr.message}`);
  }

  /** Grava só o avatar (coluna avatar_id; persistPlayer não a envia). */
  async persistAvatar(store: EconomyStore, playerId: string): Promise<void> {
    const account = store.accounts.get(playerId);
    if (!account) return;
    const { error } = await this.db
      .from("afd_player_accounts")
      .update({ avatar_id: account.avatarId ?? 0 })
      .eq("player_id", playerId);
    if (error) throw new Error(`persist_avatar: ${error.message}`);
  }

  /** Grava os decalques equipados do jogador (afd_player_decals). */
  async persistDecals(store: EconomyStore, playerId: string): Promise<void> {
    const loadout = store.decals.get(playerId) ?? {};
    const now = new Date().toISOString();
    const rows: {
      player_id: string;
      aircraft_id: string;
      slot: string;
      item_id: string;
      updated_at: string;
    }[] = [];
    for (const [aircraftId, bySlot] of Object.entries(loadout)) {
      if (!bySlot) continue;
      for (const [slot, itemId] of Object.entries(bySlot)) {
        if (!itemId) continue;
        rows.push({
          player_id: playerId,
          aircraft_id: aircraftId,
          slot,
          item_id: itemId,
          updated_at: now,
        });
      }
    }
    const { error: delErr } = await this.db
      .from("afd_player_decals")
      .delete()
      .eq("player_id", playerId);
    if (delErr) {
      if (isMissingTable(delErr)) return;
      throw new Error(`persist_decals_delete: ${delErr.message}`);
    }
    if (rows.length) {
      const { error: insErr } = await this.db
        .from("afd_player_decals")
        .upsert(rows, { onConflict: "player_id,aircraft_id,slot" });
      if (insErr) throw new Error(`persist_decals: ${insErr.message}`);
    }
  }

  async hydrateByToken(store: EconomyStore, token: string): Promise<string | null> {
    return this.hydrateAccount(store, "token", token);
  }

  /** `email` já normalizado (minúsculo). */
  async hydrateByEmail(store: EconomyStore, email: string): Promise<string | null> {
    return this.hydrateAccount(store, "email", email);
  }

  /** For the game server's match report: it knows players by id, not token. */
  async hydrateByPlayerId(store: EconomyStore, playerId: string): Promise<string | null> {
    return this.hydrateAccount(store, "player_id", playerId);
  }

  /** Saldo gravado, sem trazer o jogador inteiro para a memória. */
  async readWallet(playerId: string): Promise<{ credits: number; dashiCoins: number } | null> {
    const { data, error } = await this.db
      .from("afd_player_wallets")
      .select("credits, dashi_coins")
      .eq("player_id", playerId)
      .maybeSingle();
    if (error) throw new Error(`read_wallet: ${error.message}`);
    if (!data) return null;
    return { credits: Number(data.credits), dashiCoins: Number(data.dashi_coins) };
  }

  private async hydrateAccount(
    store: EconomyStore,
    column: "token" | "email" | "player_id",
    value: string,
  ): Promise<string | null> {
    const { data: account, error } = await this.db
      .from("afd_player_accounts")
      .select("*")
      .eq(column, value)
      .maybeSingle();
    if (error) throw new Error(`supabase_hydrate: ${error.message}`);
    if (!account) return null;

    const playerId = account.player_id as string;
    const token = account.token as string;
    const email = (account.email as string | null) ?? undefined;
    if (store.accounts.has(playerId)) {
      store.tokens.set(token, playerId);
      if (email) store.emails.set(email, playerId);
      return playerId;
    }

    const [
      walletRes,
      progRes,
      aircraftRes,
      invRes,
      blobRes,
      txRes,
      decalsRes,
    ] = await Promise.all([
      this.db.from("afd_player_wallets").select("*").eq("player_id", playerId).maybeSingle(),
      this.db.from("afd_player_progression").select("*").eq("player_id", playerId).maybeSingle(),
      this.db.from("afd_player_aircraft").select("*").eq("player_id", playerId),
      this.db.from("afd_player_inventory").select("*").eq("player_id", playerId),
      this.db.from("afd_player_blob").select("*").eq("player_id", playerId).maybeSingle(),
      this.db
        .from("afd_wallet_transactions")
        .select("*")
        .eq("player_id", playerId)
        .order("created_at", { ascending: true }),
      this.db.from("afd_player_decals").select("*").eq("player_id", playerId),
    ]);

    if (walletRes.error) throw new Error(walletRes.error.message);
    if (progRes.error) throw new Error(progRes.error.message);
    if (aircraftRes.error) throw new Error(aircraftRes.error.message);
    if (invRes.error) throw new Error(invRes.error.message);
    if (blobRes.error) throw new Error(blobRes.error.message);
    if (txRes.error) throw new Error(txRes.error.message);
    if (decalsRes.error && !isMissingTable(decalsRes.error)) {
      throw new Error(decalsRes.error.message);
    }

    const now = new Date().toISOString();
    store.accounts.set(playerId, {
      playerId,
      token: account.token as string,
      callsign: account.callsign as string,
      // Coluna da migration 20261203130000; ausente antes dela = avatar 0.
      avatarId: Number(account.avatar_id ?? 0),
      createdAt: (account.created_at as string) ?? now,
      ...(email ? { email } : {}),
      ...(account.password_hash
        ? { passwordHash: account.password_hash as string }
        : {}),
    });
    store.tokens.set(token, playerId);
    if (email) store.emails.set(email, playerId);

    const w = walletRes.data;
    store.wallets.set(playerId, {
      playerId,
      credits: Number(w?.credits ?? 0),
      dashiCoins: Number(w?.dashi_coins ?? 0),
      updatedAt: (w?.updated_at as string) ?? now,
    });

    const p = progRes.data;
    store.progression.set(playerId, {
      playerId,
      xp: Number(p?.xp ?? 0),
      level: Number(p?.level ?? 1),
      rank: (p?.rank as string) ?? "Cadete",
    });

    store.aircraft.set(
      playerId,
      (aircraftRes.data ?? []).map((row) => ({
        playerId,
        aircraftId: row.aircraft_id as AircraftId,
        unlockedAt: row.unlocked_at as string,
      })),
    );

    store.inventory.set(
      playerId,
      (invRes.data ?? []).map(
        (row): PlayerInventoryItem => ({
          playerId,
          itemId: row.item_id as string,
          equipped: Boolean(row.equipped),
          acquiredAt: row.acquired_at as string,
        }),
      ),
    );

    const decals: DecalLoadout = {};
    for (const row of decalsRes.data ?? []) {
      const ac = row.aircraft_id;
      const slot = row.slot;
      const itemId = row.item_id;
      if (isAircraftId(ac) && isDecalSlotId(slot) && typeof itemId === "string" && itemId) {
        decals[ac] = { ...(decals[ac] ?? {}), [slot as DecalSlotId]: itemId };
      }
    }
    store.decals.set(playerId, decals);

    const blob = blobRes.data;
    store.operations.set(
      playerId,
      ((blob?.operations as PlayerOperationProgress[]) ?? []).slice(),
    );
    store.mastery.set(
      playerId,
      ((blob?.mastery as AircraftMasteryRow[]) ?? []).slice(),
    );
    store.medals.set(playerId, ((blob?.medals as PlayerMedal[]) ?? []).slice());
    const season = (blob?.season as PlayerSeason | null) ?? null;
    if (season) store.seasons.set(playerId, season);

    for (const id of (blob?.grant_ids as string[] | null) ?? []) {
      store.grantIds.add(id);
    }

    const mailState = blob?.mail as Partial<PlayerMailState> | null | undefined;
    if (mailState && (mailState.read || mailState.claimed)) {
      store.mailState.set(playerId, {
        read: [...(mailState.read ?? [])],
        claimed: [...(mailState.claimed ?? [])],
      });
    }

    const cpUnlocked = Number((blob?.unlocks as { checkpoint?: unknown } | null)?.checkpoint);
    if (Number.isInteger(cpUnlocked) && cpUnlocked >= 1) {
      store.cpUnlocked.set(playerId, cpUnlocked);
    }

    const daily = sanitizeDailyState(blob?.daily);
    if (daily) store.daily.set(playerId, daily);

    const challenges = sanitizeChallengeState(blob?.challenges);
    if (challenges) store.challenges.set(playerId, challenges);

    const sortie = sanitizeRecord(blob?.sortie);
    if (sortie) store.records.set(playerId, sortie);

    const settings = sanitizeSettings(blob?.settings);
    if (settings) store.settings.set(playerId, settings);

    const opSets = blob?.op_sets as OpSetsBlob | null;
    if (opSets) {
      store.opSets.set(playerId, {
        aircraft: new Set(opSets.aircraft ?? []),
        modes: new Set(opSets.modes ?? []),
        dayKey: opSets.dayKey ?? "",
        weekKey: opSets.weekKey ?? "",
      });
    }

    for (const row of txRes.data ?? []) {
      const tx: WalletTransaction = {
        id: row.id as string,
        playerId,
        deltaCredits: Number(row.delta_credits),
        deltaDashiCoins: Number(row.delta_dashi_coins ?? 0),
        reason: row.reason as string,
        refId: row.ref_id as string,
        createdAt: row.created_at as string,
        balanceAfter: Number(row.balance_after),
      };
      if (!store.txs.some((t) => t.id === tx.id)) store.txs.push(tx);
    }

    await this.loadPlayerMail(store, playerId);
    return playerId;
  }

  /**
   * Cartas pessoais do jogador (afd_mail.player_id). Relido a cada abertura da
   * caixa, para uma carta inserida pelo painel aparecer sem reiniciar a API.
   * Sem a tabela (migration não aplicada) não faz nada.
   */
  async loadPlayerMail(store: EconomyStore, playerId: string): Promise<void> {
    const { data, error } = await this.db
      .from("afd_mail")
      .select("*")
      .eq("player_id", playerId)
      .eq("active", true);
    if (error) {
      if (isMissingTable(error)) return;
      throw new Error(`load_player_mail: ${error.message}`);
    }
    const fromDb = (data ?? [])
      .map((row) => sanitizeMail(row))
      .filter((m): m is MailDef => m !== null);
    const ids = new Set(fromDb.map((m) => m.id));
    // Mantém as criadas aqui que ainda não foram gravadas.
    const pending = (store.personalMail.get(playerId) ?? []).filter(
      (m) => store.pendingMailIds.has(m.id) && !ids.has(m.id),
    );
    store.personalMail.set(playerId, [...fromDb, ...pending]);
  }

  /** Cartas para todos (player_id null, ativas). `null` sem a tabela. */
  async loadBroadcastMail(): Promise<{ mail: MailDef[]; rejected: string[] } | null> {
    const { data, error } = await this.db
      .from("afd_mail")
      .select("*")
      .is("player_id", null)
      .eq("active", true);
    if (error) {
      if (isMissingTable(error)) return null;
      throw new Error(`load_broadcast_mail: ${error.message}`);
    }
    const mail: MailDef[] = [];
    const rejected: string[] = [];
    for (const row of data ?? []) {
      const m = sanitizeMail(row);
      if (m) mail.push(m);
      else rejected.push(`mail:${String(row.id)}`);
    }
    return { mail, rejected };
  }

  async persistPlayer(store: EconomyStore, playerId: string): Promise<void> {
    const account = store.accounts.get(playerId);
    const wallet = store.wallets.get(playerId);
    const progression = store.progression.get(playerId);
    if (!account || !wallet || !progression) return;

    const op = store.opSets.get(playerId);
    const opSets: OpSetsBlob | Record<string, never> = op
      ? {
          aircraft: [...op.aircraft],
          modes: [...op.modes],
          dayKey: op.dayKey,
          weekKey: op.weekKey,
        }
      : {};

    // Global grant set (includes abandoned matchIds without txs). Persist full snapshot.
    const playerGrantIds = [...store.grantIds];

    const { error: accErr } = await this.db.from("afd_player_accounts").upsert({
      player_id: account.playerId,
      token: account.token,
      callsign: account.callsign,
      created_at: account.createdAt,
      // Só envia as colunas de login quando existem: guests continuam
      // persistindo mesmo antes da migration de auth ser aplicada.
      ...(account.email
        ? { email: account.email, password_hash: account.passwordHash ?? null }
        : {}),
    });
    if (accErr) throw new Error(`persist_account: ${accErr.message}`);

    const { error: wErr } = await this.db.from("afd_player_wallets").upsert({
      player_id: playerId,
      credits: wallet.credits,
      dashi_coins: wallet.dashiCoins,
      updated_at: wallet.updatedAt,
    });
    if (wErr) throw new Error(`persist_wallet: ${wErr.message}`);

    const { error: pErr } = await this.db.from("afd_player_progression").upsert({
      player_id: playerId,
      xp: progression.xp,
      level: progression.level,
      rank: progression.rank,
    });
    if (pErr) throw new Error(`persist_progression: ${pErr.message}`);

    // Troca do caça inicial: apaga o que saiu do hangar antes de gravar o resto.
    const removed = [...(store.removedAircraft.get(playerId) ?? [])];
    if (removed.length) {
      const { error } = await this.db
        .from("afd_player_aircraft")
        .delete()
        .eq("player_id", playerId)
        .in("aircraft_id", removed);
      if (error) throw new Error(`persist_aircraft_remove: ${error.message}`);
      store.removedAircraft.delete(playerId);
    }

    const aircraft = store.aircraft.get(playerId) ?? [];
    if (aircraft.length) {
      const { error } = await this.db.from("afd_player_aircraft").upsert(
        aircraft.map((a) => ({
          player_id: playerId,
          aircraft_id: a.aircraftId,
          unlocked_at: a.unlockedAt,
        })),
      );
      if (error) throw new Error(`persist_aircraft: ${error.message}`);
    }

    const inventory = store.inventory.get(playerId) ?? [];
    if (inventory.length) {
      const { error } = await this.db.from("afd_player_inventory").upsert(
        inventory.map((i) => ({
          player_id: playerId,
          item_id: i.itemId,
          equipped: i.equipped,
          acquired_at: i.acquiredAt,
        })),
      );
      if (error) throw new Error(`persist_inventory: ${error.message}`);
    }

    const season = store.seasons.get(playerId) ?? null;
    const sortie = store.records.get(playerId);
    const blobRow = {
      player_id: playerId,
      operations: store.operations.get(playerId) ?? [],
      mastery: store.mastery.get(playerId) ?? [],
      medals: store.medals.get(playerId) ?? [],
      season: season ?? {},
      grant_ids: playerGrantIds,
      op_sets: opSets,
      // Só envia quando há estado: guests seguem gravando mesmo antes da
      // migration 20261204140000 (coluna mail).
      ...(store.mailState.has(playerId) ? { mail: store.mailState.get(playerId) } : {}),
      // Idem: só depois da migration 20261204150000 (coluna unlocks).
      ...(store.cpUnlocked.has(playerId)
        ? { unlocks: { checkpoint: store.cpUnlocked.get(playerId) } }
        : {}),
      // Idem: só depois da migration 20261204170000 (coluna daily).
      ...(store.daily.has(playerId) ? { daily: store.daily.get(playerId) } : {}),
      // Idem: só depois da migration 20261207120000 (coluna challenges).
      ...(store.challenges.has(playerId) ? { challenges: store.challenges.get(playerId) } : {}),
      updated_at: new Date().toISOString(),
    };
    // `sortie` só depois da migration 20261208180000. Sem a coluna, grava o resto.
    let { error: bErr } = await this.db.from("afd_player_blob").upsert({
      ...blobRow,
      ...(sortie ? { sortie } : {}),
    });
    if (bErr && sortie && /sortie/.test(bErr.message)) {
      ({ error: bErr } = await this.db.from("afd_player_blob").upsert(blobRow));
    }
    if (bErr) throw new Error(`persist_blob: ${bErr.message}`);

    const pendingMail = (store.personalMail.get(playerId) ?? []).filter((m) =>
      store.pendingMailIds.has(m.id),
    );
    if (pendingMail.length) {
      const { error } = await this.db.from("afd_mail").upsert(
        pendingMail.map((m) => ({
          id: m.id,
          player_id: playerId,
          kind: m.kind,
          title: m.title,
          body: m.body,
          rewards: m.rewards,
          starts_at: m.startsAt,
          expires_at: m.expiresAt,
          include_new_players: false,
        })),
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (error) throw new Error(`persist_mail: ${error.message}`);
      for (const m of pendingMail) store.pendingMailIds.delete(m.id);
    }

    const txs = store.txs.filter((t) => t.playerId === playerId);
    if (txs.length) {
      const { error } = await this.db.from("afd_wallet_transactions").upsert(
        txs.map((t) => ({
          id: t.id,
          player_id: t.playerId,
          delta_credits: t.deltaCredits,
          delta_dashi_coins: t.deltaDashiCoins,
          reason: t.reason,
          ref_id: t.refId,
          created_at: t.createdAt,
          balance_after: t.balanceAfter,
        })),
        { onConflict: "id" },
      );
      if (error) throw new Error(`persist_txs: ${error.message}`);
    }
  }

  async persistLeaderboard(store: EconomyStore): Promise<void> {
    const rows: {
      mode: string;
      player_id: string;
      callsign: string;
      score: number;
      match_id: string;
      updated_at: string;
      stats?: TvtBoardStats | null;
    }[] = [];
    // The `mode` column holds the board key: a mode, or a CheckPoint course
    // (`checkpoint:lv7`), so each course keeps its own row per player.
    for (const [board, entries] of store.leaderboards) {
      for (const e of entries) {
        const account = store.accounts.get(e.playerId);
        if (account && !account.email) continue;
        rows.push({
          mode: board,
          player_id: e.playerId,
          callsign: e.callsign,
          score: e.score,
          match_id: e.matchId,
          updated_at: e.updatedAt,
          ...(e.stats ? { stats: e.stats } : {}),
        });
      }
    }
    if (!rows.length) return;
    let { error } = await this.db.from("afd_leaderboard_entries").upsert(rows);
    if (error && /stats/.test(error.message)) {
      // The `stats` column (20261207140000_afd_leaderboard_stats.sql) is not
      // there yet: keep the scores, the TvT columns come back once it is.
      ({ error } = await this.db
        .from("afd_leaderboard_entries")
        .upsert(rows.map(({ stats: _stats, ...r }) => r)));
    }
    if (error) throw new Error(`persist_leaderboard: ${error.message}`);
  }

  async persistTelemetry(telemetry: TelemetryCounters): Promise<void> {
    const { error } = await this.db.from("afd_telemetry").upsert({
      id: 1,
      payload: telemetry,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`persist_telemetry: ${error.message}`);
  }

  /** Próximo indicativo de convidado, único entre instâncias (`P-000001`). */
  async nextGuestCallsign(): Promise<string> {
    const { data, error } = await this.db.rpc("afd_next_guest_callsign");
    if (error) throw new Error(`guest_callsign: ${error.message}`);
    if (typeof data !== "string" || !/^P-\d{6,}$/.test(data)) {
      throw new Error("guest_callsign: empty");
    }
    return data;
  }

  async loadLeaderboards(store: EconomyStore): Promise<void> {
    const guests = await this.guestPlayerIds();
    const { data, error } = await this.db.from("afd_leaderboard_entries").select("*");
    if (error) throw new Error(`load_leaderboard: ${error.message}`);
    for (const row of data ?? []) {
      if (guests.has(row.player_id as string)) continue;
      const board = row.mode as string;
      const entry: LeaderboardEntry = {
        playerId: row.player_id as string,
        callsign: row.callsign as string,
        // `checkpoint:lv7`, `tvt@w:2026-W49`, `checkpoint:lv7@s:<season>`.
        mode: board.split(/[:@]/)[0] as MatchMode,
        board,
        score: Number(row.score),
        matchId: (row.match_id as string) ?? "",
        updatedAt: row.updated_at as string,
        ...(isTvtStats(row.stats) ? { stats: row.stats } : {}),
      };
      const list = store.leaderboards.get(board) ?? [];
      if (!list.some((e) => e.playerId === entry.playerId)) {
        list.push(entry);
        store.leaderboards.set(board, list);
      }
    }
  }

  /** Ids de convidado (sem e-mail), para o ranking ignorá-los. */
  private async guestPlayerIds(): Promise<Set<string>> {
    const ids = new Set<string>();
    const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await this.db
        .from("afd_player_accounts")
        .select("player_id")
        .is("email", null)
        .range(from, from + page - 1);
      if (error) throw new Error(`load_guests: ${error.message}`);
      for (const row of data ?? []) ids.add(row.player_id as string);
      if (!data || data.length < page) break;
    }
    return ids;
  }

  /**
   * Catálogo LiveOps (20261204120000_afd_liveops_catalog.sql). `null` quando as
   * tabelas ainda não existem — a API segue com o catálogo padrão do código.
   */
  async loadLiveOpsCatalog(): Promise<{ catalog: LiveOpsCatalog; rejected: string[] } | null> {
    const [seasonsRes, rewardsRes, poolRes, settingsRes] = await Promise.all([
      this.db.from("afd_seasons").select("*"),
      this.db.from("afd_season_rewards").select("*"),
      this.db.from("afd_mission_pool").select("*").eq("active", true),
      this.db.from("afd_liveops_settings").select("*").eq("id", 1).maybeSingle(),
    ]);
    if (isMissingTable(seasonsRes.error) || isMissingTable(poolRes.error)) return null;
    for (const r of [seasonsRes, rewardsRes, poolRes, settingsRes]) {
      if (r.error) throw new Error(`load_liveops: ${r.error.message}`);
    }

    // Eventos (20261204160000) e vitrine (20261204180000): sem as tabelas, ficam vazios.
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const [eventsRes, eventMissionsRes, offersRes, skinsRes, itemsRes, cosmeticsRes, bundlesRes, bundleItemsRes, bannerRes, feedbackRes] = await Promise.all([
      this.db.from("afd_events").select("*").eq("active", true).gte("ends_at", since),
      this.db.from("afd_event_missions").select("*"),
      this.db.from("afd_shop_offers").select("*").eq("active", true).gte("ends_at", new Date().toISOString()),
      // Skins publicadas (20261208200000): sem a tabela, nenhuma.
      this.db.from("afd_skins").select("*").eq("active", true),
      // Itens da loja editados no painel (20261208210000): sem a tabela, tudo no padrão.
      this.db.from("afd_shop_items").select("*"),
      // Molduras/emblemas/decalques publicados (20261209120000): carrega também
      // inativos para desenhar o que o piloto já comprou (loja filtra por active).
      this.db.from("afd_cosmetics").select("*"),
      // Pacotes de skins e cosméticos (20261209190000): sem a tabela, nenhum.
      this.db.from("afd_bundles").select("*"),
      this.db.from("afd_bundle_items").select("*"),
      // Faixa de aviso dos menus (20261210200000): sem a tabela, desligada.
      this.db.from("afd_site_banner").select("*"),
      // Formulário de feedback (20261210210000): sem a tabela, fechado.
      this.db.from("afd_feedback_form").select("*"),
    ]);
    const feedbackOk = !isMissingTable(feedbackRes.error);
    if (feedbackOk && feedbackRes.error) throw new Error(`load_feedback_form: ${feedbackRes.error.message}`);
    const bannerOk = !isMissingTable(bannerRes.error);
    if (bannerOk && bannerRes.error) throw new Error(`load_banner: ${bannerRes.error.message}`);
    const eventsOk = !isMissingTable(eventsRes.error) && !isMissingTable(eventMissionsRes.error);
    if (eventsOk) {
      if (eventsRes.error) throw new Error(`load_events: ${eventsRes.error.message}`);
      if (eventMissionsRes.error) throw new Error(`load_event_missions: ${eventMissionsRes.error.message}`);
    }
    const offersOk = !isMissingTable(offersRes.error);
    if (offersOk && offersRes.error) throw new Error(`load_shop_offers: ${offersRes.error.message}`);
    const skinsOk = !isMissingTable(skinsRes.error);
    if (skinsOk && skinsRes.error) throw new Error(`load_skins: ${skinsRes.error.message}`);
    const itemsOk = !isMissingTable(itemsRes.error);
    if (itemsOk && itemsRes.error) throw new Error(`load_shop_items: ${itemsRes.error.message}`);
    const cosmeticsOk = !isMissingTable(cosmeticsRes.error);
    if (cosmeticsOk && cosmeticsRes.error) throw new Error(`load_cosmetics: ${cosmeticsRes.error.message}`);
    const bundlesOk = !isMissingTable(bundlesRes.error) && !isMissingTable(bundleItemsRes.error);
    if (bundlesOk) {
      if (bundlesRes.error) throw new Error(`load_bundles: ${bundlesRes.error.message}`);
      if (bundleItemsRes.error) throw new Error(`load_bundle_items: ${bundleItemsRes.error.message}`);
    }

    // Mesmo caminho do painel (packages/economy/src/admin.ts): banco e painel nunca discordam.
    return catalogFromRows({
      seasons: seasonsRes.data ?? [],
      season_rewards: rewardsRes.data ?? [],
      mission_pool: poolRes.data ?? [],
      liveops_settings: settingsRes.data ? [settingsRes.data] : [],
      events: eventsOk ? (eventsRes.data ?? []) : [],
      event_missions: eventsOk ? (eventMissionsRes.data ?? []) : [],
      shop_offers: offersOk ? (offersRes.data ?? []) : [],
      skins: skinsOk ? (skinsRes.data ?? []) : [],
      shop_items: itemsOk ? (itemsRes.data ?? []) : [],
      cosmetics: cosmeticsOk ? (cosmeticsRes.data ?? []) : [],
      bundles: bundlesOk ? (bundlesRes.data ?? []) : [],
      bundle_items: bundlesOk ? (bundleItemsRes.data ?? []) : [],
      site_banner: bannerOk ? (bannerRes.data ?? []) : [],
      feedback_form: feedbackOk ? (feedbackRes.data ?? []) : [],
    });
  }

  async loadTelemetry(store: EconomyStore): Promise<void> {
    const { data, error } = await this.db
      .from("afd_telemetry")
      .select("payload")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(`load_telemetry: ${error.message}`);
    const payload = data?.payload as Partial<TelemetryCounters> | null;
    if (!payload) return;
    store.telemetry = { ...store.telemetry, ...payload };
  }
}

/** 42P01 / PGRST205: tabela inexistente (migration ainda não aplicada). */
function isMissingTable(e: { code?: string } | null): boolean {
  return !!e && (e.code === "42P01" || e.code === "PGRST205");
}

function isTvtStats(v: unknown): v is TvtBoardStats {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return ["matches", "wins", "kills", "deaths"].every(
    (k) => typeof o[k] === "number" && Number.isFinite(o[k]) && (o[k] as number) >= 0,
  );
}
