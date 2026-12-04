import { useEffect, useRef, useState } from "react";
import { briefCompact, setBriefCompact, type Brief, type BriefIcon } from "./briefing";

const ICON_PATH: Record<BriefIcon, string> = {
  ring: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 3.5V12l3 2",
  star: "m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z",
  drone: "M5 6h4M15 6h4M7 6v3m10-3v3M8 10h8l-1.5 5h-5L8 10Zm4 5v3",
  warn: "M12 3.5 2.8 19.5h18.4L12 3.5Zm0 6v4.5m0 2.6v.01",
  target: "M12 3v4m0 10v4M3 12h4m10 0h4M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 4.5v1",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5.5 11h13v9h-13v-9Zm6.5 3.5v2",
  blast: "m12 2.5 1.8 5 5-2.2-2.2 5 5 1.8-5 1.8 2.2 5-5-2.2-1.8 5-1.8-5-5 2.2 2.2-5-5-1.8 5-1.8-2.2-5 5 2.2 1.8-5Z",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H4.5a3 3 0 0 0 3.5 4M16 6h3.5a3 3 0 0 1-3.5 4M12 13v3.5M8.5 20h7l-1-3.5h-5l-1 3.5Z",
  respawn: "M19 12a7 7 0 1 1-2.05-4.95M19 4.5v3.5h-3.5",
  shield: "M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6l-7-2.5Z",
  map: "M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2v-13ZM9 4.5v13m6-11v13",
  camera: "M4 8h3l1.5-2.5h7L17 8h3v11H4V8Zm8 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z",
  exit: "M14 4h5.5v16H14M10 8l-4 4 4 4m-4-4h10",
};

function Ico({ name }: { name: BriefIcon }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path
        d={ICON_PATH[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface Props {
  brief: Brief;
  /** Cena pronta (terminou de carregar). */
  ready: boolean;
  /** 0..1 do carregamento. */
  progress: number;
  onStart: () => void;
  /**
   * Online: o card não segura a partida. Enquanto o servidor não libera,
   * mostra a espera; o pai fecha o card quando a partida começa.
   */
  versus?: boolean;
}

/** Card de instruções do modo: abre com a partida e cobre o carregamento. */
export function BriefingCard({ brief, ready, progress, onStart, versus = false }: Props) {
  // Compacto vale a partir da próxima partida; o checkbox só grava a escolha.
  const [compact] = useState(() => briefCompact(brief.id));
  const [remember, setRemember] = useState(compact);
  const [expanded, setExpanded] = useState(false);
  const startRef = useRef<HTMLButtonElement>(null);
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const startCb = useRef(onStart);
  startCb.current = onStart;

  // Captura: Enter/Espaço/Esc não chegam ao voo (câmera, pausa) com o card aberto.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Enter" && e.code !== "NumpadEnter" && e.code !== "Space" && e.code !== "Escape") {
        return;
      }
      e.preventDefault();
      // Imediata: o voo também escuta em window (mesmo alvo).
      e.stopImmediatePropagation();
      if (e.code !== "Escape" && !e.repeat && readyRef.current) startCb.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (ready) startRef.current?.focus({ preventScroll: true });
  }, [ready]);

  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  const showDetail = !compact || expanded;
  const status = !ready
    ? `Preparando aeronave · ${pct}%`
    : versus
      ? "Aguardando o início da partida"
      : "Aeronave pronta";

  return (
    <div className="brf" role="dialog" aria-modal="true" aria-labelledby="brf-title">
      <div className={`brf__card${showDetail ? "" : " brf__card--compact"}`}>
        <header className="brf__hero">
          <img className="brf__img" src={brief.image} alt="" draggable={false} />
          <div className="brf__hero-text">
            <span className="brf__kicker">{brief.kicker}</span>
            <h2 className="brf__title" id="brf-title">
              {brief.title}
            </h2>
            {brief.codename ? <span className="brf__code">Operação “{brief.codename}”</span> : null}
          </div>
        </header>

        <div className="brf__body">
          <section className="brf__obj">
            <span className="brf__label">Objetivo</span>
            <p className="brf__objective">{brief.objective}</p>
          </section>

          {showDetail ? (
            <div className="brf__cols">
              <section>
                <span className="brf__label">{brief.rulesLabel ?? "Como vencer"}</span>
                <ul className="brf__rules">
                  {brief.rules.map((r) => (
                    <li key={r.text}>
                      <span className="brf__ico">
                        <Ico name={r.icon} />
                      </span>
                      <span>{r.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <span className="brf__label">Controles</span>
                <ul className="brf__keys">
                  {brief.keys.map((k) => (
                    <li key={k.label}>
                      <span className="brf__kbds">
                        {k.keys.map((key) => (
                          <kbd key={key} className="pz-kbd">
                            {key}
                          </kbd>
                        ))}
                      </span>
                      <span>{k.label}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          ) : (
            <button type="button" className="brf__more" onClick={() => setExpanded(true)}>
              Ver instruções completas
            </button>
          )}
        </div>

        <footer className="brf__foot">
          <div className="brf__load">
            <span className={`brf__status${ready ? " brf__status--ok" : ""}`}>{status}</span>
            <span className="brf__track" aria-hidden>
              <i style={{ width: `${ready ? 100 : pct}%` }} />
            </span>
            <label className="brf__skip">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => {
                  setRemember(e.target.checked);
                  setBriefCompact(brief.id, e.target.checked);
                }}
              />
              <span>Não mostrar as instruções completas de novo</span>
            </label>
          </div>
          <button
            ref={startRef}
            type="button"
            className="brf__go"
            data-sfx="select"
            disabled={!ready}
            onClick={onStart}
          >
            {ready ? (versus ? "Fechar" : "Decolar") : "Carregando…"}
            {ready ? <kbd className="pz-kbd pz-kbd--light">Enter</kbd> : null}
          </button>
        </footer>
      </div>
    </div>
  );
}
