import type { KillcamHud } from "./KillcamPlayer";
import {
  JetFlag,
  type JetSnapshot,
  type KillEvent,
  type MissileSnapshot,
} from "@afd/net-protocol";

/** Newest combat picture from the server (FlightNetLink.combat). */
export interface NetCombatView {
  /** Latest server state of the local jet. */
  self: JetSnapshot | null;
  /** Every jet in the latest snapshot (self included). */
  jets: readonly JetSnapshot[];
  missiles: readonly MissileSnapshot[];
  /** performance.now() when that snapshot arrived. */
  atMs: number;
  score: [number, number];
  timeLeft: number;
}

/** What the HUD shows in a TvT match. */
export interface NetCombatHud {
  health: number;
  dead: boolean;
  /** Seconds to respawn while dead. */
  respawn: number;
  protectedNow: boolean;
  kills: number;
  deaths: number;
  myTeam: number;
  score: [number, number];
  timeLeft: number;
  /** Who shot us down (callsign), while dead. */
  killedBy: string | null;
  /** Recent kills, newest first (callsigns), for a short feed. */
  feed: NetKillFeedEntry[];
  /** Replay of our death while it plays (null otherwise). */
  killcam: KillcamHud | null;
}

/** How a jet went down: missile, cannon, or a crash nobody is credited for. */
export type KillWeapon = "missile" | "gun" | "crash";

export interface NetKillFeedEntry {
  /** Stable id (React key), so a new kill does not replay older rows' animation. */
  id: number;
  /** Killer callsign; null for a crash. */
  killer: string | null;
  victim: string;
  /** Team 0 (blue) / 1 (red); null when unknown. */
  killerTeam: number | null;
  victimTeam: number | null;
  weapon: KillWeapon;
  /** We shot this one down. */
  mine: boolean;
  /** We were the one shot down. */
  died: boolean;
  /** Pushed out by newer kills: play the exit animation now. */
  leaving: boolean;
  ageSec: number;
}

/** Missile, cannon (`gun:<id>`) or crash (no killer) from a server kill event. */
export function killWeapon(k: Pick<KillEvent, "killerId" | "weaponId">): KillWeapon {
  if (!k.killerId) return "crash";
  return k.weaponId.startsWith("gun:") ? "gun" : "missile";
}

/** Callsign and team for a player id (team null when unknown). */
export type NetWho = (id: string) => { callsign: string; team: number | null };

export interface NetMissileSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** How far ahead of the last snapshot a missile is drawn, at most (s). */
const MAX_AHEAD = 0.15;
/** Kill-feed row lifetime: 5 s on screen plus the 0.5 s exit animation. */
export const FEED_SEC = 5.5;
const FEED_MAX = 5;
/** How long a row pushed out of the feed lingers for its exit animation (ms). */
const FEED_LEAVE_MS = 500;

/**
 * Client side of server combat: keeps server missiles in stable render slots
 * (so MissileFx trails do not jump between missiles), reports launches and
 * detonations, and spots remote flare dumps.
 */
export class NetCombatTracker {
  readonly slots: NetMissileSlot[];
  private readonly slotOf = new Map<number, number>();
  private readonly flaring = new Set<string>();
  private readonly feed: (Omit<NetKillFeedEntry, "ageSec" | "leaving"> & {
    at: number;
    leftAt: number | null;
  })[] = [];
  private nextFeedId = 1;
  private killedBy: string | null = null;

  constructor(
    capacity: number,
    private readonly selfId: string,
    private readonly who: NetWho,
  ) {
    this.slots = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    }));
  }

  /**
   * Places server missiles, extrapolated to `nowMs`. Calls `launched` for new
   * ids and `gone` (with the last drawn position) for ids that vanished.
   */
  syncMissiles(
    view: NetCombatView,
    nowMs: number,
    launched: (m: MissileSnapshot) => void,
    gone: (x: number, y: number, z: number) => void,
  ): void {
    const ahead = Math.min(MAX_AHEAD, Math.max(0, (nowMs - view.atMs) / 1000));
    const live = new Set<number>();
    for (const m of view.missiles) live.add(m.id);
    for (const [id, slot] of this.slotOf) {
      if (live.has(id)) continue;
      const s = this.slots[slot]!;
      gone(s.x, s.y, s.z);
      s.active = false;
      this.slotOf.delete(id);
    }
    for (const m of view.missiles) {
      let slot = this.slotOf.get(m.id);
      if (slot === undefined) {
        slot = this.slots.findIndex((s) => !s.active);
        if (slot < 0) continue; // pool full: skip drawing this one
        this.slotOf.set(m.id, slot);
        launched(m);
      }
      const s = this.slots[slot]!;
      s.active = true;
      s.x = m.px + m.vx * ahead;
      s.y = m.py + m.vy * ahead;
      s.z = m.pz + m.vz * ahead;
      s.vx = m.vx;
      s.vy = m.vy;
      s.vz = m.vz;
    }
  }

  /** Remote jets whose flare window just opened (draw a dump on them). */
  flareDumps(view: NetCombatView): JetSnapshot[] {
    const out: JetSnapshot[] = [];
    for (const j of view.jets) {
      const on = (j.flags & JetFlag.FLARES) !== 0;
      if (on && !this.flaring.has(j.id) && j.id !== this.selfId) out.push(j);
      if (on) this.flaring.add(j.id);
      else this.flaring.delete(j.id);
    }
    return out;
  }

  onKill(k: KillEvent, nowMs: number): void {
    const killer = k.killerId ? this.who(k.killerId) : null;
    const victim = this.who(k.victimId);
    this.feed.unshift({
      id: this.nextFeedId++,
      killer: killer?.callsign ?? null,
      victim: victim.callsign,
      killerTeam: killer?.team ?? null,
      victimTeam: victim.team,
      weapon: killWeapon(k),
      mine: k.killerId !== null && k.killerId === this.selfId,
      died: k.victimId === this.selfId,
      at: nowMs,
      leftAt: null,
    });
    // Rows past FEED_MAX play their exit animation before going away.
    for (let i = FEED_MAX; i < this.feed.length; i++) this.feed[i]!.leftAt ??= nowMs;
    this.feed.length = Math.min(this.feed.length, FEED_MAX + 2);
    if (k.victimId === this.selfId) this.killedBy = killer?.callsign ?? "—";
  }

  /** RWR inputs: an enemy seeker on us, or an enemy radar on us. */
  threats(view: NetCombatView): { missileThreat: boolean; painted: boolean } {
    const missileThreat = view.missiles.some((m) => m.target === this.selfId);
    const painted = view.jets.some(
      (j) => j.id !== this.selfId && j.lockId === this.selfId,
    );
    return { missileThreat, painted };
  }

  hud(view: NetCombatView, myTeam: number, nowMs: number): NetCombatHud {
    const me = view.self;
    const dead = !!me && (me.flags & JetFlag.DEAD) !== 0;
    if (!dead) this.killedBy = null;
    for (let i = this.feed.length - 1; i >= 0; i--) {
      const f = this.feed[i]!;
      const expired = nowMs - f.at > FEED_SEC * 1000;
      const left = f.leftAt !== null && nowMs - f.leftAt > FEED_LEAVE_MS;
      if (expired || left) this.feed.splice(i, 1);
    }
    return {
      health: me?.health ?? 1,
      dead,
      respawn: me?.respawn ?? 0,
      protectedNow: !!me && (me.flags & JetFlag.PROTECTED) !== 0,
      kills: me?.kills ?? 0,
      deaths: me?.deaths ?? 0,
      myTeam,
      score: view.score,
      timeLeft: view.timeLeft,
      killedBy: dead ? this.killedBy : null,
      killcam: null,
      feed: this.feed.map(({ at, leftAt, ...f }) => ({
        ...f,
        leaving: leftAt !== null,
        ageSec: (nowMs - at) / 1000,
      })),
    };
  }
}
