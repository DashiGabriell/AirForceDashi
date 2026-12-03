import { useSyncExternalStore } from "react";
import {
  VOICE_PROX_CLOSE_M,
  type JetSnapshot,
  type PlayerId,
  type RtcKind,
  type VoiceChannel,
  type VoiceLink,
} from "@afd/net-protocol";
import type { NetClient } from "./NetClient";

/**
 * Voice chat over WebRTC, peer to peer. The game server only relays the
 * signaling and decides who may talk to whom (VoiceLink list); this class
 * keeps one RTCPeerConnection per allowed link.
 *
 * Team radio: push-to-talk on T, played through a radio filter with a squelch
 * click. Proximity: push-to-talk on G, heard from where the enemy jet is
 * (HRTF panner) and fading out with distance. One microphone, one cloned track
 * per channel, so the team key never reaches enemies and the other way round.
 */

/** Hold to talk on the team radio. (V is the trigger.) */
export const PTT_TEAM_CODE = "KeyT";
export const PTT_TEAM_LABEL = "T";
/** Hold to talk to enemies nearby. */
export const PTT_PROX_CODE = "KeyG";
export const PTT_PROX_LABEL = "G";

const PREF_TEAM = "afd.voice.team";
const PREF_PROX = "afd.voice.prox";
/** Full volume up to here (metres), then a straight fade to silence at the link's edge. */
const PROX_REF_M = 150;
/** Panner moves glide this fast (s) between 30 Hz snapshots. */
const PAN_GLIDE_S = 0.06;
const PREF_VOLUME = "afd.voice.volume";

/** Remote voice louder than this (RMS) counts as talking. */
const TALK_RMS = 0.015;
/** Talking ends after this long below the threshold. */
const TALK_HOLD_MS = 350;
const TALK_POLL_MS = 80;

function fallbackIceServers(): RTCIceServer[] {
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (raw) {
    try {
      const list = JSON.parse(raw) as RTCIceServer[];
      if (Array.isArray(list) && list.length) return list;
    } catch {
      // Bad env value: fall back to public STUN.
    }
  }
  return [{ urls: "stun:stun.l.google.com:19302" }];
}

function readPref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

export interface VoiceState {
  /** Team radio switched on (mic granted). */
  teamOn: boolean;
  /** Proximity voice switched on (mic granted). */
  proxOn: boolean;
  /** Push-to-talk held: our team radio is live. */
  transmitting: boolean;
  /** Push-to-talk held: enemies nearby hear us. */
  transmittingProx: boolean;
  /** Players heard right now (both channels). */
  talking: readonly PlayerId[];
  /** The ones of {@link talking} heard on the proximity channel. */
  proxTalking: readonly PlayerId[];
  /** Players with an audio connection up. */
  connected: readonly PlayerId[];
  /** Why the mic could not be used, in Portuguese for the UI. */
  micError: string | null;
  /** 0..1 */
  volume: number;
}

interface Conn {
  id: PlayerId;
  ch: VoiceChannel;
  gen: number;
  initiator: boolean;
  pc: RTCPeerConnection;
  /** Candidates that came before the remote description. */
  pendingIce: RTCIceCandidateInit[];
  /** Signaling steps run one at a time per connection. */
  chain: Promise<void>;
  el: HTMLAudioElement | null;
  nodes: AudioNode[];
  analyser: AnalyserNode | null;
  /** Proximity only: places the voice where the enemy jet is. */
  panner: PannerNode | null;
  talking: boolean;
  loudAt: number;
  up: boolean;
}

const isEditable = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");

const chains = new WeakMap<NetClient, VoiceChat>();

export class VoiceChat {
  /** One voice chat per server connection (survives trips to the hangar). */
  static for(client: NetClient): VoiceChat {
    let v = chains.get(client);
    if (!v) {
      v = new VoiceChat(client);
      chains.set(client, v);
    }
    return v;
  }

  private state: VoiceState;
  private readonly listeners = new Set<() => void>();
  private readonly conns = new Map<PlayerId, Conn>();
  private readonly offs: (() => void)[] = [];
  private mic: MediaStream | null = null;
  private teamTrack: MediaStreamTrack | null = null;
  private proxTrack: MediaStreamTrack | null = null;
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private readonly fallbackIce = fallbackIceServers();

  private constructor(private readonly client: NetClient) {
    this.state = {
      teamOn: false,
      proxOn: false,
      transmitting: false,
      transmittingProx: false,
      talking: [],
      proxTalking: [],
      connected: [],
      micError: null,
      volume: Math.min(1, Math.max(0, Number(readPref(PREF_VOLUME, "0.9")) || 0)),
    };
    this.offs.push(
      client.on("voiceLinks", (links) => this.onLinks(links)),
      client.on("rtc", (from, kind, data) => this.onRtc(from, kind, data)),
      client.on("close", () => this.dispose()),
    );
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    // Remembered choice: works without a prompt when the mic was granted before.
    const team = readPref(PREF_TEAM, "0") === "1";
    const prox = readPref(PREF_PROX, "0") === "1";
    if (team || prox) void this.enable(team, prox);
  }

  // ── public ─────────────────────────────────────────────────────────────

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): VoiceState => this.state;

  /** Turns the team radio on (asks for the mic) or off. */
  setTeamEnabled(on: boolean): Promise<void> {
    return this.enable(on, this.state.proxOn);
  }

  /** Turns proximity voice with enemies on (asks for the mic) or off. */
  setProxEnabled(on: boolean): Promise<void> {
    return this.enable(this.state.teamOn, on);
  }

  private async enable(team: boolean, prox: boolean): Promise<void> {
    if (this.disposed) return;
    if (team || prox) {
      this.ensureAudio();
      const err = await this.ensureMic();
      if (this.disposed) return;
      if (err) {
        team = false;
        prox = false;
        this.patch({ micError: err });
      } else {
        this.patch({ micError: null });
      }
    }
    writePref(PREF_TEAM, team ? "1" : "0");
    writePref(PREF_PROX, prox ? "1" : "0");
    if (!team) this.setPtt("team", false);
    if (!prox) this.setPtt("prox", false);
    this.patch({ teamOn: team, proxOn: prox });
    // Links of a channel switched off: the server confirms, but hang up now.
    for (const c of [...this.conns.values()]) {
      if ((c.ch === "team" && !team) || (c.ch === "prox" && !prox)) this.drop(c);
    }
    this.client.setVoice(team, prox);
    if (!team && !prox) this.stopMic();
  }

  setVolume(v: number): void {
    const volume = Math.min(1, Math.max(0, v));
    writePref(PREF_VOLUME, String(volume));
    if (this.out) this.out.gain.value = volume;
    this.patch({ volume });
  }

  /** Push-to-talk (keyboard: T team, G proximity; touch buttons call this too). */
  setPtt(ch: VoiceChannel, down: boolean): void {
    const team = ch === "team";
    const track = team ? this.teamTrack : this.proxTrack;
    if (!(team ? this.state.teamOn : this.state.proxOn) || !track) down = false;
    if (down === (team ? this.state.transmitting : this.state.transmittingProx)) return;
    if (track) track.enabled = down;
    // The key press is a user gesture: wake the audio context if the browser held it.
    if (down) void this.ctx?.resume();
    if (team) {
      this.squelch(down ? 0.09 : 0.12);
      this.patch({ transmitting: down });
    } else {
      this.patch({ transmittingProx: down });
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.offs) off();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    for (const c of [...this.conns.values()]) this.drop(c);
    this.stopMic();
    if (this.pollTimer) clearInterval(this.pollTimer);
    void this.ctx?.close();
    this.ctx = null;
    chains.delete(this.client);
    this.patch({
      teamOn: false,
      proxOn: false,
      transmitting: false,
      transmittingProx: false,
      talking: [],
      proxTalking: [],
      connected: [],
    });
  }

  // ── input ──────────────────────────────────────────────────────────────

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || isEditable(e.target)) return;
    if (e.code === PTT_TEAM_CODE) this.setPtt("team", true);
    else if (e.code === PTT_PROX_CODE) this.setPtt("prox", true);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === PTT_TEAM_CODE) this.setPtt("team", false);
    else if (e.code === PTT_PROX_CODE) this.setPtt("prox", false);
  };

  private onBlur = () => {
    this.setPtt("team", false);
    this.setPtt("prox", false);
  };

  // ── links ──────────────────────────────────────────────────────────────

  private onLinks(links: VoiceLink[]): void {
    if (this.disposed) return;
    const want = new Map(links.map((l) => [l.id, l]));
    for (const c of [...this.conns.values()]) {
      const l = want.get(c.id);
      if (!l || l.gen !== c.gen || l.ch !== c.ch) this.drop(c);
    }
    for (const l of links) {
      if (this.conns.has(l.id)) continue;
      const c = this.open(l);
      if (c && c.initiator) this.run(c, () => this.offer(c));
    }
    this.publishConns();
  }

  private trackFor(ch: VoiceChannel): MediaStreamTrack | null {
    return ch === "team" ? this.teamTrack : this.proxTrack;
  }

  private open(l: VoiceLink): Conn | null {
    const track = this.trackFor(l.ch);
    // Channel switched off (the server has not caught up yet) or no mic: stay out.
    const on = l.ch === "team" ? this.state.teamOn : this.state.proxOn;
    if (!track || !on) return null;
    const pc = new RTCPeerConnection(this.rtcConfig(l.ch));
    const c: Conn = {
      id: l.id,
      ch: l.ch,
      gen: l.gen,
      initiator: l.initiator,
      pc,
      pendingIce: [],
      chain: Promise.resolve(),
      el: null,
      nodes: [],
      analyser: null,
      panner: null,
      talking: false,
      loudAt: 0,
      up: false,
    };
    pc.addTrack(track, new MediaStream([track]));
    pc.onicecandidate = (e) => {
      if (e.candidate) this.client.sendRtc(c.id, "ice", JSON.stringify(e.candidate.toJSON()));
    };
    pc.ontrack = (e) => this.hear(c, e.streams[0] ?? new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (this.conns.get(c.id) !== c) return;
      const st = pc.connectionState;
      c.up = st === "connected";
      // A dead path: the offering side starts over on the same link.
      if (st === "failed" && c.initiator) {
        const link = { id: c.id, ch: c.ch, gen: c.gen, initiator: c.initiator };
        this.drop(c);
        const again = this.open(link);
        if (again) this.run(again, () => this.offer(again));
      }
      this.publishConns();
    };
    this.conns.set(c.id, c);
    return c;
  }

  /**
   * The server's STUN/TURN (fresh credentials) when it sent them. With a TURN
   * server, proximity voice goes only through the relay: an enemy never gets
   * our IP address, only the relay's.
   */
  private rtcConfig(ch: VoiceChannel): RTCConfiguration {
    const fromServer = this.client.iceServers;
    const iceServers: RTCIceServer[] = fromServer?.length ? fromServer : this.fallbackIce;
    const hasTurn = iceServers.some((s) =>
      (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => /^turns?:/.test(u)),
    );
    return {
      iceServers,
      iceTransportPolicy: ch === "prox" && hasTurn ? "relay" : "all",
    };
  }

  private drop(c: Conn): void {
    if (this.conns.get(c.id) === c) this.conns.delete(c.id);
    c.pc.onicecandidate = null;
    c.pc.ontrack = null;
    c.pc.onconnectionstatechange = null;
    c.pc.close();
    for (const n of c.nodes) n.disconnect();
    c.nodes = [];
    c.analyser = null;
    c.panner = null;
    if (c.el) {
      c.el.srcObject = null;
      c.el = null;
    }
    this.publishConns();
  }

  /** Runs a signaling step after the previous one on this connection. */
  private run(c: Conn, step: () => Promise<void>): void {
    c.chain = c.chain.then(step).catch((err: unknown) => {
      console.warn("[voice]", c.id, err);
    });
  }

  private async offer(c: Conn): Promise<void> {
    await c.pc.setLocalDescription();
    const d = c.pc.localDescription;
    if (d && this.conns.get(c.id) === c) this.client.sendRtc(c.id, "offer", JSON.stringify(d));
  }

  private onRtc(from: PlayerId, kind: RtcKind, data: string): void {
    let c = this.conns.get(from);
    if (!c || this.disposed) return;
    let body: unknown;
    try {
      body = JSON.parse(data);
    } catch {
      return;
    }
    if (kind === "offer") {
      // A fresh offer on a link already negotiated: the other side restarted.
      if (c.pc.remoteDescription) {
        const link = { id: c.id, ch: c.ch, gen: c.gen, initiator: c.initiator };
        this.drop(c);
        const again = this.open(link);
        if (!again) return;
        c = again;
      }
      const conn = c;
      this.run(conn, async () => {
        await conn.pc.setRemoteDescription(body as RTCSessionDescriptionInit);
        await this.flushIce(conn);
        await conn.pc.setLocalDescription();
        const d = conn.pc.localDescription;
        if (d && this.conns.get(conn.id) === conn) {
          this.client.sendRtc(conn.id, "answer", JSON.stringify(d));
        }
      });
      return;
    }
    const conn = c;
    if (kind === "answer") {
      this.run(conn, async () => {
        if (conn.pc.signalingState !== "have-local-offer") return;
        await conn.pc.setRemoteDescription(body as RTCSessionDescriptionInit);
        await this.flushIce(conn);
      });
      return;
    }
    this.run(conn, async () => {
      const cand = body as RTCIceCandidateInit;
      if (conn.pc.remoteDescription) await conn.pc.addIceCandidate(cand);
      else conn.pendingIce.push(cand);
    });
  }

  private async flushIce(c: Conn): Promise<void> {
    const list = c.pendingIce;
    c.pendingIce = [];
    for (const cand of list) await c.pc.addIceCandidate(cand);
  }

  // ── audio ──────────────────────────────────────────────────────────────

  private ensureAudio(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.state.volume;
    this.out.connect(ctx.destination);
    // Short white noise for the squelch click.
    const len = Math.floor(ctx.sampleRate * 0.08);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    this.pollTimer = setInterval(() => this.pollTalking(), TALK_POLL_MS);
  }

  private async ensureMic(): Promise<string | null> {
    if (this.mic && this.teamTrack && this.proxTrack) return null;
    if (!navigator.mediaDevices?.getUserMedia) {
      return "Este navegador não dá acesso ao microfone (é preciso HTTPS).";
    }
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const src = mic.getAudioTracks()[0];
      if (!src) return "Nenhum microfone encontrado.";
      this.mic = mic;
      this.teamTrack = src.clone();
      this.teamTrack.enabled = false;
      this.proxTrack = src.clone();
      this.proxTrack.enabled = false;
      return null;
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      if (name === "NotAllowedError") return "Acesso ao microfone negado.";
      if (name === "NotFoundError") return "Nenhum microfone encontrado.";
      return "Não foi possível abrir o microfone.";
    }
  }

  private stopMic(): void {
    for (const c of [...this.conns.values()]) this.drop(c);
    this.teamTrack?.stop();
    this.teamTrack = null;
    this.proxTrack?.stop();
    this.proxTrack = null;
    for (const t of this.mic?.getTracks() ?? []) t.stop();
    this.mic = null;
  }

  /** Remote voice in: radio filter on the team channel, then the voice volume. */
  private hear(c: Conn, stream: MediaStream): void {
    const ctx = this.ctx;
    const out = this.out;
    if (!ctx || !out || c.analyser) return;
    // Chrome only feeds a remote WebRTC stream into Web Audio while a media
    // element is also playing it (muted here: the sound goes through the graph).
    const el = new Audio();
    el.srcObject = stream;
    el.muted = true;
    void el.play().catch(() => {});
    c.el = el;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const nodes: AudioNode[] = [src, analyser];
    if (c.ch === "team") {
      const chain = this.radioChain(ctx);
      src.connect(chain[0]!);
      chain[chain.length - 1]!.connect(out);
      nodes.push(...chain);
    } else {
      // Open air: no radio, heard from where the jet is, fading with distance.
      const panner = new PannerNode(ctx, {
        panningModel: "HRTF",
        distanceModel: "linear",
        refDistance: PROX_REF_M,
        maxDistance: VOICE_PROX_CLOSE_M,
        rolloffFactor: 1,
      });
      src.connect(panner);
      panner.connect(out);
      nodes.push(panner);
      c.panner = panner;
      this.placeVoices();
    }
    c.nodes = nodes;
    c.analyser = analyser;
  }

  /**
   * Listener on our jet (its nose and canopy give the orientation), each
   * proximity voice on its enemy's jet, from the latest snapshot.
   */
  private placeVoices(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const view = this.client.combat();
    const me = view?.self;
    if (!view || !me) return;
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, PAN_GLIDE_S);
    const fwd = rotate(me, 0, 0, -1);
    const up = rotate(me, 0, 1, 0);
    const l = ctx.listener;
    if (l.positionX) {
      set(l.positionX, me.px);
      set(l.positionY, me.py);
      set(l.positionZ, me.pz);
      set(l.forwardX, fwd[0]);
      set(l.forwardY, fwd[1]);
      set(l.forwardZ, fwd[2]);
      set(l.upX, up[0]);
      set(l.upY, up[1]);
      set(l.upZ, up[2]);
    } else {
      // Firefox: no AudioParams on the listener.
      l.setPosition(me.px, me.py, me.pz);
      l.setOrientation(fwd[0], fwd[1], fwd[2], up[0], up[1], up[2]);
    }
    for (const c of this.conns.values()) {
      if (!c.panner) continue;
      const j = view.jets.find((x) => x.id === c.id);
      if (!j) continue;
      set(c.panner.positionX, j.px);
      set(c.panner.positionY, j.py);
      set(c.panner.positionZ, j.pz);
    }
  }

  /** Band-limited, slightly overdriven: sounds like a cockpit radio. */
  private radioChain(ctx: AudioContext): AudioNode[] {
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 380;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    const peak = ctx.createBiquadFilter();
    peak.type = "peaking";
    peak.frequency.value = 1800;
    peak.gain.value = 5;
    const drive = ctx.createWaveShaper();
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2);
    }
    drive.curve = curve;
    const gain = ctx.createGain();
    gain.gain.value = 1.3;
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(drive);
    drive.connect(gain);
    return [hp, lp, peak, drive, gain];
  }

  /** Radio squelch: a short burst of filtered noise. */
  private squelch(gainPeak: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.noise || !this.state.teamOn) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(gainPeak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.out);
    src.start(t);
    src.stop(t + 0.08);
  }

  private readonly buf = new Float32Array(512);

  private pollTalking(): void {
    this.placeVoices();
    const now = performance.now();
    let changed = false;
    for (const c of this.conns.values()) {
      if (!c.analyser) continue;
      c.analyser.getFloatTimeDomainData(this.buf);
      let sum = 0;
      for (let i = 0; i < this.buf.length; i++) sum += this.buf[i]! * this.buf[i]!;
      const loud = Math.sqrt(sum / this.buf.length) > TALK_RMS;
      if (loud) c.loudAt = now;
      const talking = loud || now - c.loudAt < TALK_HOLD_MS;
      if (talking !== c.talking) {
        c.talking = talking;
        changed = true;
        // Hear the other end key and unkey the radio.
        if (c.ch === "team") this.squelch(talking ? 0.06 : 0.1);
      }
    }
    if (changed) this.publishTalking();
  }

  private publishTalking(): void {
    const on = [...this.conns.values()].filter((c) => c.talking);
    this.patch({
      talking: on.map((c) => c.id),
      proxTalking: on.filter((c) => c.ch === "prox").map((c) => c.id),
    });
  }

  // ── state ──────────────────────────────────────────────────────────────

  private publishConns(): void {
    const connected = [...this.conns.values()].filter((c) => c.up).map((c) => c.id);
    const talking = this.state.talking.filter((id) => this.conns.get(id)?.talking);
    const same = (a: readonly string[], b: readonly string[]) =>
      a.length === b.length && a.every((x, i) => x === b[i]);
    if (!same(connected, this.state.connected)) this.patch({ connected });
    if (!same(talking, this.state.talking)) this.publishTalking();
  }

  private patch(p: Partial<VoiceState>): void {
    this.state = { ...this.state, ...p };
    for (const fn of this.listeners) fn();
  }
}

/** Local vector (x, y, z) turned by the jet's orientation quaternion. */
function rotate(j: JetSnapshot, x: number, y: number, z: number): [number, number, number] {
  const { qx, qy, qz, qw } = j;
  // v' = v + 2w(q×v) + 2q×(q×v)
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return [
    x + qw * tx + (qy * tz - qz * ty),
    y + qw * ty + (qz * tx - qx * tz),
    z + qw * tz + (qx * ty - qy * tx),
  ];
}

const OFF: VoiceState = {
  teamOn: false,
  proxOn: false,
  transmitting: false,
  transmittingProx: false,
  talking: [],
  proxTalking: [],
  connected: [],
  micError: null,
  volume: 0,
};
const noop = () => () => {};

/** Voice state for React (null client = everything off). */
export function useVoice(voice: VoiceChat | null): VoiceState {
  return useSyncExternalStore(
    voice ? voice.subscribe : noop,
    voice ? voice.getState : () => OFF,
  );
}
