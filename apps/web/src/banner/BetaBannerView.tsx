import type { CSSProperties, Ref } from "react";
import type { SiteBanner } from "@afd/economy";
import { FEEDBACK_HASH, openFeedback } from "../feedback/openFeedback";
import "./banner.css";

/** Link do próprio jogo abre na mesma janela; só site de fora abre em outra aba. */
function linkInfo(url: string) {
  try {
    const u = new URL(url, location.href);
    if (u.protocol === "mailto:") return { external: false, feedback: false };
    const same = u.origin === location.origin;
    // Link do formulário (#feedback) abre o modal daqui mesmo, qualquer que seja o domínio
    // salvo no painel (ex.: um http://localhost:5173/#feedback esquecido da fase de testes).
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.hash === FEEDBACK_HASH && (same || local)) return { external: false, feedback: true };
    return { external: !same, feedback: false };
  } catch {
    return { external: true, feedback: false };
  }
}

/** O desenho da faixa: o mesmo no jogo e na prévia do painel. */
export function BetaBannerView({ banner, innerRef }: { banner: SiteBanner; innerRef?: Ref<HTMLDivElement> }) {
  const style = {
    "--bnr-bg": banner.bgColor,
    "--bnr-fg": banner.textColor,
    "--bnr-btn": banner.buttonColor,
    "--bnr-size": `${banner.fontSize}px`,
  } as CSSProperties;
  const { external, feedback } = linkInfo(banner.buttonUrl);
  return (
    <div ref={innerRef} className={`bnr bnr--${banner.effect}`} style={style} role="region" aria-label="Aviso">
      <span className="bnr__fx" aria-hidden="true" />
      {banner.tag ? <span className="bnr__tag">{banner.tag}</span> : null}
      <p className="bnr__text">{banner.text}</p>
      {banner.buttonEnabled && banner.buttonAction === "feedback" ? (
        <button type="button" className="bnr__btn" data-sfx="select" onClick={openFeedback}>
          {banner.buttonLabel}
        </button>
      ) : banner.buttonEnabled && banner.buttonUrl ? (
        <a
          className="bnr__btn"
          href={banner.buttonUrl}
          data-sfx="select"
          onClick={
            feedback
              ? (e) => {
                  e.preventDefault();
                  openFeedback();
                }
              : undefined
          }
          {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {banner.buttonLabel}
        </a>
      ) : null}
    </div>
  );
}
