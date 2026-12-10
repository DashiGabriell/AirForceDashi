/**
 * Gravador de partida. Dois modos:
 *  - "clean": só o canvas do jogo (sem HUD, sem pedir permissão);
 *  - "hud": a aba do jogo como o jogador vê (o navegador pede para compartilhar).
 * O som vem sempre do próprio jogo, então o chat de voz nunca entra.
 * Ao parar, baixa o vídeo e um .json com os momentos da partida.
 */
export type RecordMode = "clean" | "hud";
export type RecordStatus = "idle" | "starting" | "recording" | "held";

export interface RecordState {
  status: RecordStatus;
  mode: RecordMode;
  /** Segundos gravados (sem contar as pausas). */
  seconds: number;
  /** Aviso curto para o jogador (salvo, erro). */
  message: string | null;
}

export interface Moment {
  /** Segundo do vídeo. */
  t: number;
  tipo: string;
  [extra: string]: unknown;
}

/** O que o gravador lê de cada quadro do jogo. */
export interface RecordFrame {
  sfx: ReadonlyArray<string | { id: string }>;
  view?: string | number;
  /** Placar do modo offline (drones, alvos): quando sobe, vira momento. */
  score?: number;
  /** Partida online. */
  feed?: ReadonlyArray<{
    id: number;
    killer: string | null;
    victim: string;
    weapon: string;
    mine: boolean;
    died: boolean;
    ageSec: number;
  }>;
  killcam?: boolean;
}

export interface AudioTap {
  stream: MediaStream;
  close: () => void;
}

export const MAX_SECONDS = 15 * 60;

/** Sons que marcam um momento (o resto é ruído para a edição). */
const MOMENT_SFX: Record<string, string> = {
  missile: "missil",
  boom: "explosao",
  boom_water: "explosao_agua",
  flare: "flare",
  checkpoint_ok: "checkpoint",
  level_clear: "missao_cumprida",
};

const MIME_TYPES = [
  "video/mp4;codecs=avc1.64002A,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

type CaptureTrack = MediaStreamTrack & { cropTo?: (target: unknown) => Promise<void> };
type CropTargetApi = { fromElement: (el: Element) => Promise<unknown> };

const cropTargetApi = () => (globalThis as { CropTarget?: CropTargetApi }).CropTarget;

export const canRecordCanvas = () =>
  typeof MediaRecorder !== "undefined" && "captureStream" in HTMLCanvasElement.prototype;

/** Com HUD exige recortar a própria aba (Chrome e Edge no computador). */
export const canRecordHud = () =>
  typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia && !!cropTargetApi();

export class MatchRecorder {
  state: RecordState;
  private listeners = new Set<() => void>();
  private recorder: MediaRecorder | null = null;
  private tracks: MediaStreamTrack[] = [];
  private audio: AudioTap | null = null;
  private chunks: Blob[] = [];
  private moments: Moment[] = [];
  private elapsedMs = 0;
  private since = 0;
  private timer = 0;
  private hold = false;
  private seenKills = new Set<number>();
  private lastScore: number | null = null;
  private lastView: string | number | null = null;
  private lastKillcam = false;
  private disposed = false;

  constructor(mode: RecordMode) {
    this.state = { status: "idle", mode, seconds: 0, message: null };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  private set(patch: Partial<RecordState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  get active(): boolean {
    return this.state.status !== "idle";
  }

  setMode(mode: RecordMode): void {
    if (!this.active) this.set({ mode, message: null });
  }

  /** Com HUD precisa vir de um clique ou tecla (regra do navegador). */
  async start(canvas: HTMLCanvasElement, openAudio: () => Promise<AudioTap>): Promise<void> {
    if (this.active || this.disposed) return;
    const mode = this.state.mode;
    this.set({ status: "starting", seconds: 0, message: null });
    try {
      const video = mode === "hud" ? await this.captureTab() : canvas.captureStream(60).getVideoTracks()[0];
      if (!video) throw new Error("no_video");
      this.tracks = [video];
      this.audio = await openAudio();
      if (this.disposed) return this.release();
      const stream = new MediaStream([video, ...this.audio.stream.getAudioTracks()]);
      const mimeType = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 12_000_000,
        audioBitsPerSecond: 160_000,
      });
      this.chunks = [];
      this.moments = [];
      this.elapsedMs = 0;
      this.seenKills.clear();
      this.lastScore = null;
      this.lastView = null;
      this.lastKillcam = false;
      recorder.ondataavailable = (e) => {
        if (e.data.size) this.chunks.push(e.data);
      };
      recorder.onstop = () => this.save(recorder.mimeType || mimeType || "video/webm", mode);
      recorder.onerror = () => this.stop();
      // O jogador parou o compartilhamento pela barra do navegador.
      video.addEventListener("ended", () => this.stop());
      recorder.start(1000);
      this.recorder = recorder;
      this.since = performance.now();
      this.set({ status: "recording" });
      if (this.hold) this.applyHold();
      this.timer = window.setInterval(() => {
        const seconds = Math.floor(this.time());
        if (seconds !== this.state.seconds) this.set({ seconds });
        if (seconds >= MAX_SECONDS) this.stop();
      }, 250);
    } catch (e) {
      this.release();
      const denied = e instanceof DOMException && e.name === "NotAllowedError";
      const wrongTab = e instanceof Error && e.message === "not_this_tab";
      this.set({
        status: "idle",
        message: denied
          ? "Gravação cancelada."
          : wrongTab
            ? "Escolha a aba do próprio jogo para gravar com HUD."
            : "Este navegador não conseguiu iniciar a gravação.",
      });
    }
  }

  /** A aba do jogo, recortada na página: outra aba, janela ou tela é recusada. */
  private async captureTab(): Promise<MediaStreamTrack> {
    const api = cropTargetApi();
    if (!api) throw new Error("unsupported");
    const target = await api.fromElement(document.documentElement);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 60 },
      audio: false,
      // Opções do Chrome/Edge: oferece esta aba direto.
      preferCurrentTab: true,
      selfBrowserSurface: "include",
    } as DisplayMediaStreamOptions);
    const track = stream.getVideoTracks()[0] as CaptureTrack | undefined;
    try {
      if (!track?.cropTo) throw new Error("not_this_tab");
      await track.cropTo(target);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error("not_this_tab");
    }
    return track;
  }

  /** Menu aberto: segura a gravação para o menu não ir para o vídeo. */
  setHold(hold: boolean): void {
    if (this.hold === hold) return;
    this.hold = hold;
    this.applyHold();
  }

  private applyHold(): void {
    const r = this.recorder;
    if (!r) return;
    if (this.hold && r.state === "recording") {
      r.pause();
      this.elapsedMs += performance.now() - this.since;
      this.set({ status: "held" });
    } else if (!this.hold && r.state === "paused") {
      r.resume();
      this.since = performance.now();
      this.set({ status: "recording" });
    }
  }

  private time(): number {
    const running = this.recorder?.state === "recording" ? performance.now() - this.since : 0;
    return (this.elapsedMs + running) / 1000;
  }

  /** Chamado a cada quadro do jogo; fora da gravação não faz nada. */
  note(frame: RecordFrame): void {
    if (this.recorder?.state !== "recording") return;
    const t = Math.round(this.time() * 100) / 100;
    const add = (tipo: string, extra: Record<string, unknown> = {}) => this.moments.push({ t, tipo, ...extra });

    for (const s of frame.sfx) {
      const tipo = MOMENT_SFX[typeof s === "string" ? s : s.id];
      if (tipo) add(tipo);
    }
    if (frame.view !== undefined && frame.view !== this.lastView) {
      this.lastView = frame.view;
      add("camera", { camera: frame.view });
    }
    if (frame.score !== undefined) {
      if (this.lastScore !== null && frame.score > this.lastScore) add("alvo_destruido", { total: frame.score });
      this.lastScore = frame.score;
    }
    for (const k of frame.feed ?? []) {
      if (this.seenKills.has(k.id)) continue;
      this.seenKills.add(k.id);
      // Abate anterior à gravação que ainda está na tela não conta.
      if (k.ageSec > t + 0.5) continue;
      add("abate", { quem: k.killer, vitima: k.victim, arma: k.weapon, meu: k.mine, morri: k.died });
    }
    if (frame.killcam !== undefined && frame.killcam !== this.lastKillcam) {
      this.lastKillcam = frame.killcam;
      add(frame.killcam ? "killcam_inicio" : "killcam_fim");
    }
  }

  stop(): void {
    const r = this.recorder;
    if (!r || r.state === "inactive") return;
    this.elapsedMs = this.time() * 1000;
    window.clearInterval(this.timer);
    this.recorder = null;
    r.stop();
    this.set({ status: "idle", seconds: Math.floor(this.elapsedMs / 1000) });
  }

  /** Saiu da partida: salva o que estiver gravando. */
  dispose(): void {
    this.disposed = true;
    this.stop();
  }

  private release(): void {
    window.clearInterval(this.timer);
    this.tracks.forEach((t) => t.stop());
    this.tracks = [];
    this.audio?.close();
    this.audio = null;
  }

  private save(mimeType: string, mode: RecordMode): void {
    this.release();
    if (!this.chunks.length) return;
    const ext = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
    const name = `afd-${fileStamp(new Date())}-${mode === "hud" ? "com-hud" : "sem-hud"}`;
    const video = new Blob(this.chunks, { type: mimeType });
    this.chunks = [];
    download(video, `${name}.${ext}`);
    const info = {
      video: `${name}.${ext}`,
      modo: mode,
      duracaoSeg: Math.round(this.elapsedMs / 100) / 10,
      momentos: this.moments,
    };
    download(new Blob([JSON.stringify(info, null, 1)], { type: "application/json" }), `${name}.json`);
    this.set({ message: `Salvo em Downloads: ${name}.${ext}` });
  }
}

function fileStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
