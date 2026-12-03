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
  feed: { killer: string; victim: string; mine: boolean; ageSec: number }[];
}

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
const FEED_SEC = 6;

/**
 * Client side of server combat: keeps server missiles in stable render slots
 * (so MissileFx trails do not jump between missiles), reports launches and
 * detonations, and spots remote flare dumps.
 */
export class NetCombatTracker {
  readonly slots: NetMissileSlot[];
  private readonly slotOf = new Map<number, number>();
  private readonly flaring = new Set<string>();
  private readonly feed: {
    killer: string;
    victim: string;
    mine: boolean;
    at: number;
  }[] = [];
  private killedBy: string | null = null;

  constructor(
    capacity: number,
    private readonly selfId: string,
    private readonly callsign: (id: string) => string,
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
    const killer = k.killerId ? this.callsign(k.killerId) : "—";
    const victim = this.callsign(k.victimId);
    this.feed.unshift({
      killer,
      victim,
      mine: k.killerId === this.selfId,
      at: nowMs,
    });
    this.feed.length = Math.min(this.feed.length, 5);
    if (k.victimId === this.selfId) this.killedBy = killer;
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
    while (
      this.feed.length &&
      nowMs - this.feed[this.feed.length - 1]!.at > FEED_SEC * 1000
    ) {
      this.feed.pop();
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
      feed: this.feed.map((f) => ({
        killer: f.killer,
        victim: f.victim,
        mine: f.mine,
        ageSec: (nowMs - f.at) / 1000,
      })),
    };
  }
}
