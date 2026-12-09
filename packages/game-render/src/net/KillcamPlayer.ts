import {
  JetFlag,
  sampleClip,
  type BotSkill,
  type JetPose,
  type KillcamClip,
  type ReplayFrame,
  type Snapshot,
} from "@afd/net-protocol";
import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import { killWeapon, NetCombatTracker, type KillWeapon, type NetCombatView, type NetWho } from "./NetCombat";
import {
  planTimeline,
  speedAt,
  tickAt,
  timelineLength,
  type KillcamTimeline,
} from "./killcamTimeline";

/** Who shot us down, as the room knew them when the killcam started. */
export interface KillcamKiller {
  /** `Aircraft` enum value; null when unknown (left the room). */
  aircraft: number | null;
  avatarId: number;
  /** Portrait frame ("frm_…"; "" = none). */
  frameId: string;
  /** Pilot level; 0 = unknown. */
  level: number;
  /** AI pilot: its difficulty. */
  bot: BotSkill | null;
}

/** What the HUD shows during the killcam. */
export interface KillcamHud {
  /** Who shot us down. */
  killer: string;
  killerTeam: number | null;
  weapon: KillWeapon;
  /** Killer's weapon id from the kill event (missile id or `gun:<id>`). */
  weaponId: string;
  /** Killer to victim at the kill, metres. */
  distance: number;
  /** 0..1 through the replay. */
  progress: number;
  /** Slow motion is playing now. */
  slowmo: boolean;
  /** The replay is past the kill (flash, explosion). */
  impact: boolean;
  /** Killer's jet, portrait and level (or bot skill). */
  pilot: KillcamKiller;
}

/** Chase offset behind and above the killer, metres. */
const CAM_BACK = 32;
const CAM_UP = 5;
/** How far ahead of the killer the camera looks when the victim is not in play, metres. */
const LOOK_AHEAD = 60;
/** Victim farther than this is not pulled into frame (it would be a dot). */
const FRAME_VICTIM_MAX = 2500;
/** Camera smoothing rate (1/s). */
const CAM_RATE = 5;
/** Field of view: chase, and zoomed in on the impact. */
const FOV_CHASE = 60;
const FOV_IMPACT = 44;
/** How fast the field of view follows its target (1/s). */
const FOV_RATE = 6;
/** Impact shake: peak offset (m) and decay time (s). */
const SHAKE_M = 1.4;
const SHAKE_TAU = 0.45;
/** Zoom stays in this long after the impact (real seconds), then eases out. */
const ZOOM_HOLD_SEC = 1.1;

const WORLD_UP = new Vector3(0, 1, 0);
const _fwd = new Vector3();
const _up = new Vector3();
const _q = new Quaternion();
const _want = new Vector3();
const _look = new Vector3();
const _victim = new Vector3();
const _killer = new Vector3();

/**
 * Plays a killcam clip: the last seconds before our death, seen from behind
 * the killer. Draws nothing itself: FlightScene feeds its poses to RemoteJets,
 * its missile slots to MissileFx, and lets it drive the camera.
 */
export class KillcamPlayer {
  /** Replay missiles in stable render slots (MissileFx.sync). */
  readonly missiles: NetCombatTracker;
  /** Real-time plan: slow motion around the kill, cut to fit the respawn. */
  readonly timeline: KillcamTimeline;
  /** Seconds into the replay (wall clock, so slow frames do not stretch it). */
  private elapsed = 0;
  private startMs: number | null = null;
  /** Server tick on screen now. */
  private nowTick: number;
  /** performance.now() when the replay passed the kill (null before). */
  private impactMs: number | null = null;
  private fov = FOV_CHASE;
  private readonly wasDead = new Set<string>();
  private camReady = false;
  private camAtMs = 0;
  /** Camera and look point, as offsets from the killer. */
  private readonly camPos = new Vector3();
  private readonly camLook = new Vector3();
  private readonly camUp = new Vector3(0, 1, 0);
  private readonly distance: number;
  private frame: ReplayFrame;

  /**
   * @param budgetSec real seconds available (until the respawn): the replay is
   *   cut from the start to fit, keeping the kill in slow motion when it can.
   */
  constructor(
    readonly clip: KillcamClip,
    private readonly who: NetWho,
    private readonly pilot: KillcamKiller,
    budgetSec: number,
  ) {
    this.missiles = new NetCombatTracker(12, "", who);
    this.timeline = planTimeline(clip, budgetSec);
    this.nowTick = this.timeline.startTick;
    const at = sampleClip(clip, clip.killTick);
    const k = at.jets.find((j) => j.id === clip.kill.killerId);
    const v = at.jets.find((j) => j.id === clip.kill.victimId);
    this.distance = k && v ? Math.hypot(k.px - v.px, k.py - v.py, k.pz - v.pz) : 0;
    this.frame = sampleClip(clip, this.nowTick);
    // Jets already down when the clip starts do not blow up again.
    for (const j of this.frame.jets) if (j.flags & JetFlag.DEAD) this.wasDead.add(j.id);
  }

  get done(): boolean {
    return this.startMs !== null && this.elapsed >= timelineLength(this.timeline);
  }

  get tick(): number {
    return this.nowTick;
  }

  /** Playback speed now (1, or the slow-motion speed): scale effect time by it. */
  get timeScale(): number {
    return speedAt(this.timeline, this.nowTick);
  }

  get jets(): readonly JetPose[] {
    return this.frame.jets;
  }

  /**
   * Moves the replay to wall-clock time `nowMs` (real time, even when frames
   * are slow and the scene's dt is capped). Returns the jets that went down in
   * this step (blow them up where they are).
   */
  advance(nowMs: number): JetPose[] {
    this.startMs ??= nowMs;
    this.elapsed = (nowMs - this.startMs) / 1000;
    this.nowTick = tickAt(this.timeline, this.elapsed);
    this.frame = sampleClip(this.clip, this.nowTick);
    if (this.impactMs === null && this.nowTick >= this.clip.killTick) this.impactMs = nowMs;
    const downed: JetPose[] = [];
    for (const j of this.frame.jets) {
      const dead = (j.flags & JetFlag.DEAD) !== 0;
      if (dead && !this.wasDead.has(j.id)) downed.push(j);
      if (dead) this.wasDead.add(j.id);
      else this.wasDead.delete(j.id);
    }
    return downed;
  }

  /** The replay as a combat picture (missiles, flare dumps), stamped `nowMs`. */
  view(nowMs: number): NetCombatView {
    const near = this.nearestSnap();
    return {
      self: null,
      jets: near.jets,
      missiles: this.frame.missiles,
      atMs: nowMs,
      score: near.score,
      timeLeft: near.timeLeft,
    };
  }

  /**
   * Chase camera behind the killer, turning towards the victim when it is
   * close. Smoothing runs on wall-clock time `nowMs`, like the replay.
   */
  aim(camera: PerspectiveCamera, nowMs: number): void {
    const dt = this.camReady ? Math.min(0.25, Math.max(0, (nowMs - this.camAtMs) / 1000)) : 0;
    this.camAtMs = nowMs;
    const { killerId, victimId } = this.clip.kill;
    const k = this.frame.jets.find((j) => j.id === killerId);
    if (!k) return; // killer gone from the snapshots: hold the last shot
    _q.set(k.qx, k.qy, k.qz, k.qw);
    _fwd.set(0, 0, -1).applyQuaternion(_q);
    _up.set(0, 1, 0).applyQuaternion(_q).lerp(WORLD_UP, 0.7).normalize();
    _want.set(k.px, k.py, k.pz).addScaledVector(_fwd, -CAM_BACK).addScaledVector(_up, CAM_UP);
    _look.set(k.px, k.py, k.pz).addScaledVector(_fwd, LOOK_AHEAD);

    const v = this.frame.jets.find((j) => j.id === victimId);
    if (v) {
      _victim.set(v.px, v.py, v.pz);
      const dist = _victim.distanceTo(_look);
      if (dist < FRAME_VICTIM_MAX) {
        // After the kill, the explosion takes the frame.
        const pull = this.tick >= this.clip.killTick ? 0.7 : 0.3;
        _look.lerp(_victim, pull * (1 - dist / FRAME_VICTIM_MAX));
      }
    }

    // Smooth the offsets from the killer, not world positions: a jet at 300 m/s
    // would otherwise outrun the camera by tens of metres.
    _want.sub(_killer.set(k.px, k.py, k.pz));
    _look.sub(_killer);
    if (!this.camReady) {
      this.camPos.copy(_want);
      this.camLook.copy(_look);
      this.camUp.copy(_up);
      this.camReady = true;
    } else {
      const a = 1 - Math.exp(-CAM_RATE * dt);
      this.camPos.lerp(_want, a);
      this.camLook.lerp(_look, a);
      this.camUp.lerp(_up, a).normalize();
    }
    camera.position.copy(_killer).add(this.camPos);
    camera.up.copy(this.camUp);
    camera.lookAt(_look.copy(_killer).add(this.camLook));

    // Impact: a shake that dies out, and a zoom on the explosion that eases back.
    const since = this.impactMs === null ? -1 : (nowMs - this.impactMs) / 1000;
    if (since >= 0) {
      const amp = SHAKE_M * Math.exp(-since / SHAKE_TAU);
      if (amp > 0.01) {
        const p = since * 38;
        camera.position.x += Math.sin(p * 1.3) * amp;
        camera.position.y += Math.sin(p * 1.7 + 1.1) * amp * 0.8;
        camera.position.z += Math.sin(p * 1.1 + 2.3) * amp;
      }
    }
    const fovWant = since >= 0 && since < ZOOM_HOLD_SEC ? FOV_IMPACT : FOV_CHASE;
    this.fov += (fovWant - this.fov) * (1 - Math.exp(-FOV_RATE * dt));
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
  }

  hud(): KillcamHud {
    const { kill } = this.clip;
    const killer = kill.killerId ? this.who(kill.killerId) : null;
    return {
      killer: killer?.callsign ?? "—",
      killerTeam: killer?.team ?? null,
      weapon: killWeapon(kill),
      weaponId: kill.weaponId,
      distance: this.distance,
      progress: Math.min(
        1,
        Math.max(0, this.elapsed / Math.max(1e-3, timelineLength(this.timeline))),
      ),
      slowmo: this.timeScale < 1,
      impact: this.impactMs !== null,
      pilot: this.pilot,
    };
  }

  private nearestSnap(): Snapshot {
    const s = this.clip.snaps;
    let best = s[0]!;
    for (const snap of s) {
      if (Math.abs(snap.tick - this.tick) < Math.abs(best.tick - this.tick)) best = snap;
    }
    return best;
  }
}
