import type { Aircraft } from "@afd/shared-types";
import {
  JetFlag,
  type BotSkill,
  type InputFrame,
  type JetPose,
  type JetSnapshot,
  type KillEvent,
  type KillcamClip,
} from "@afd/net-protocol";
import { Group, Matrix4, Quaternion, Vector3, type Scene } from "three";
import { ExhaustFx } from "../jet/ExhaustFx";
import type { JetDecalLook } from "../jet/JetDecals";
import { setJetAfterburner } from "../jet/JetMesh";
import { attachFlightJet, type FlightJetHandle } from "../jet/JetModel";
import type { NetCombatView } from "./NetCombat";

/** What FlightScene needs from the multiplayer client. No socket details. */
export interface FlightNetLink {
  selfId: string;
  /** Spawn the server assigned to the local jet. */
  spawn: { x: number; y: number; z: number; heading: number };
  /** True once the match is running (server simulating); the jet holds before that. */
  live: () => boolean;
  sendInputs: (frames: InputFrame[]) => void;
  /** Newest server state of the local jet not yet consumed, with its input ack. */
  takeSelfState: () => { ack: number; jet: JetSnapshot } | null;
  /** Other jets, interpolated for local time `nowMs`. */
  sampleRemotes: (nowMs: number) => JetPose[];
  playerInfo: (id: string) =>
    | {
        aircraft: number;
        skinId: string;
        callsign: string;
        team: number;
        avatarId?: number;
        frameId?: string;
        decals?: readonly JetDecalLook[];
        level?: number;
        bot?: BotSkill;
      }
    | undefined;
  /** Newest combat picture from the server (null before the first snapshot). */
  combat: () => NetCombatView | null;
  /** Kill events received since the last call. */
  takeKills: () => KillEvent[];
  /** Killcam clip of the local player's last death, once complete (taken once). */
  takeKillcam?: () => KillcamClip | null;
  /** Server-confirmed gun hits by the local player since the last call (hit marker). */
  takeHits?: () => { target: string; dmg: number }[];
}

interface Remote {
  root: Group;
  airframe: Group;
  jet: FlightJetHandle;
  exhaust: ExhaustFx;
  seen: number;
}

const tmpM = new Matrix4();
const tmpQ = new Quaternion();
const tmpP = new Vector3();
const ONE = new Vector3(1, 1, 1);

/** Draws other players' jets from interpolated network poses. */
export class RemoteJets {
  readonly group = new Group();
  private readonly jets = new Map<string, Remote>();
  private frame = 0;

  constructor(private readonly link: FlightNetLink) {
    this.group.name = "RemoteJets";
  }

  addTo(scene: Scene): void {
    scene.add(this.group);
  }

  /**
   * Draws `poses` (the killcam's replay) or, by default, the live remotes.
   * Returns the drawn poses (for radar).
   */
  update(dt: number, nowMs: number, replay?: readonly JetPose[]): JetPose[] {
    this.frame++;
    const poses = replay ? [...replay] : this.link.sampleRemotes(nowMs);
    for (const p of poses) {
      let r = this.jets.get(p.id);
      if (!r) {
        const info = this.link.playerInfo(p.id);
        const aircraft = (info?.aircraft ?? 0) as Aircraft;
        const root = new Group();
        root.name = `Remote:${p.id}`;
        root.matrixAutoUpdate = false;
        // attachFlightJet empties its root when the glb arrives, so the airframe
        // gets its own child group and the exhaust stays a sibling.
        const airframe = new Group();
        root.add(airframe);
        const exhaust = new ExhaustFx(aircraft);
        root.add(exhaust.group);
        r = {
          root,
          airframe,
          jet: attachFlightJet(
            airframe,
            aircraft,
            info?.skinId ?? "factory",
            undefined,
            info?.decals ?? [],
          ),
          exhaust,
          seen: this.frame,
        };
        this.group.add(root);
        this.jets.set(p.id, r);
      }
      r.seen = this.frame;
      tmpQ.set(p.qx, p.qy, p.qz, p.qw);
      tmpP.set(p.px, p.py, p.pz);
      tmpM.compose(tmpP, tmpQ, ONE);
      r.root.matrix.copy(tmpM);
      r.root.matrixWorldNeedsUpdate = true;
      const ab = (p.flags & JetFlag.AFTERBURNER) !== 0;
      const speedNorm = Math.min(1, Math.hypot(p.vx, p.vy, p.vz) / 420);
      r.exhaust.setDrive(ab, speedNorm);
      r.exhaust.update(dt);
      setJetAfterburner(r.airframe, r.exhaust.intensity);
      r.root.visible = (p.flags & JetFlag.DEAD) === 0;
    }
    for (const [id, r] of this.jets) {
      if (r.seen === this.frame) continue;
      this.remove(id, r);
    }
    return poses;
  }

  private remove(id: string, r: Remote): void {
    r.jet.dispose();
    r.exhaust.dispose();
    this.group.remove(r.root);
    this.jets.delete(id);
  }

  dispose(): void {
    for (const [id, r] of this.jets) this.remove(id, r);
    this.group.removeFromParent();
  }
}
