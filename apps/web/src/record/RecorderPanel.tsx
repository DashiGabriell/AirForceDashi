import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { fetchRecorderAllowed, loadApiToken } from "../api/economyClient";
import { gameAudio } from "../audio/GameAudio";
import { MatchRecorder, canRecordCanvas, canRecordHud, type RecordMode } from "./MatchRecorder";
import "./recorder.css";

const MODE_KEY = "afd.recordMode";
const MODES: [RecordMode, string, string][] = [
  ["clean", "Sem HUD", "Só o jogo, imagem limpa."],
  ["hud", "Com HUD", "Como você vê. O navegador pede para compartilhar a aba."],
];

function savedMode(): RecordMode {
  try {
    return localStorage.getItem(MODE_KEY) === "hud" && canRecordHud() ? "hud" : "clean";
  } catch {
    return "clean";
  }
}

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/**
 * Gravador da tela de voo. Só aparece para quem o admin liberou no Ops.
 * O painel abre com o menu (instruções ou pausa); F9 grava e para a qualquer hora.
 */
export function useMatchRecorder(canvasRef: RefObject<HTMLCanvasElement | null>) {
  const [recorder] = useState(() => new MatchRecorder(savedMode()));
  const [allowed, setAllowed] = useState(false);
  const allowedRef = useRef(false);
  allowedRef.current = allowed;

  useEffect(() => {
    const token = loadApiToken();
    if (!token || !canRecordCanvas()) return;
    let cancel = false;
    fetchRecorderAllowed(token)
      .then((ok) => {
        if (!cancel) setAllowed(ok);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);

  const toggle = useCallback(() => {
    if (recorder.active) return recorder.stop();
    const canvas = canvasRef.current;
    if (canvas) void recorder.start(canvas, () => gameAudio.openRecordingStream());
  }, [recorder, canvasRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "F9" || e.repeat || !allowedRef.current) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      recorder.stop();
    };
  }, [recorder, toggle]);

  return { recorder, allowed, toggle };
}

export function RecorderPanel({
  rec,
  menuOpen,
  online = false,
}: {
  rec: ReturnType<typeof useMatchRecorder>;
  menuOpen: boolean;
  online?: boolean;
}) {
  const { recorder, allowed, toggle } = rec;
  const state = useSyncExternalStore(recorder.subscribe, () => recorder.state);
  const [toast, setToast] = useState<string | null>(null);
  const on = state.status === "recording" || state.status === "held";

  // Offline o jogo congela no menu; online ele segue, mas o menu cobre a tela do HUD.
  const hold = menuOpen && (!online || state.mode === "hud");
  useEffect(() => {
    // Espera o menu sumir antes de voltar a gravar.
    const timer = window.setTimeout(() => recorder.setHold(hold), hold ? 0 : 200);
    return () => window.clearTimeout(timer);
  }, [recorder, hold]);

  useEffect(() => {
    if (!state.message) return;
    setToast(state.message);
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [state.message]);

  if (!allowed) return null;

  return (
    <>
      {menuOpen ? (
        <section className="rec-panel" aria-label="Gravação da partida" onPointerDown={(e) => e.stopPropagation()}>
          <header className="rec-panel__head">
            <span className={`rec-dot${on ? " is-on" : ""}`} aria-hidden />
            <h2>Gravação</h2>
            <span className="rec-panel__time">{on ? clock(state.seconds) : "F9"}</span>
          </header>
          <div className="rec-panel__modes" role="radiogroup" aria-label="O que gravar">
            {MODES.map(([mode, label, hint]) => {
              const off = mode === "hud" && !canRecordHud();
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={state.mode === mode}
                  className={`rec-mode${state.mode === mode ? " is-on" : ""}`}
                  disabled={off || state.status !== "idle"}
                  onClick={() => {
                    recorder.setMode(mode);
                    try {
                      localStorage.setItem(MODE_KEY, mode);
                    } catch {
                      /* sem armazenamento: vale só nesta partida */
                    }
                  }}
                >
                  <b>{label}</b>
                  <small>{off ? "Disponível no Chrome ou Edge." : hint}</small>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className={`rec-panel__go${on ? " is-stop" : ""}`}
            disabled={state.status === "starting"}
            onClick={(e) => {
              // Sem foco no botão: Espaço/Enter do jogo não podem reativá-lo.
              e.currentTarget.blur();
              toggle();
            }}
          >
            {on ? "Parar e salvar" : state.status === "starting" ? "Preparando…" : "Gravar"}
          </button>
          {on && hold ? <p className="rec-panel__note">Em pausa: volta a gravar quando você retomar o voo.</p> : null}
        </section>
      ) : null}
      {/* Com HUD nada nosso fica na tela, senão sairia no vídeo. */}
      {on && !menuOpen && state.mode === "clean" ? (
        <div className="rec-badge" role="status">
          <span className="rec-dot is-on" aria-hidden />
          REC {clock(state.seconds)}
        </div>
      ) : null}
      {toast && !on ? (
        <div className="rec-toast" role="status">
          {toast}
        </div>
      ) : null}
    </>
  );
}
