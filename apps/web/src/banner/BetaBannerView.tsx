import type { CSSProperties, Ref } from "react";
import type { SiteBanner } from "@afd/economy";
import { openFeedback } from "../feedback/openFeedback";
import "./banner.css";

/** O desenho da faixa: o mesmo no jogo e na prévia do painel. */
export function BetaBannerView({ banner, innerRef }: { banner: SiteBanner; innerRef?: Ref<HTMLDivElement> }) {
  const style = {
    "--bnr-bg": banner.bgColor,
    "--bnr-fg": banner.textColor,
    "--bnr-btn": banner.buttonColor,
    "--bnr-size": `${banner.fontSize}px`,
  } as CSSProperties;
  const external = !/^mailto:/i.test(banner.buttonUrl);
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
          {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {banner.buttonLabel}
        </a>
      ) : null}
    </div>
  );
}
