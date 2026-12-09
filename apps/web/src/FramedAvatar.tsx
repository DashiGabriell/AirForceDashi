/**
 * Retrato do piloto com a moldura equipada por cima. A moldura é um PNG
 * quadrado com o miolo transparente. Ela ocupa exatamente o lugar do retrato
 * (nada vaza nem é cortado por contêineres com clip/overflow) e o retrato
 * encolhe para caber na abertura central (`opening`), recortado no formato do
 * furo (`shape`) — nada estica.
 * Sem moldura, é só o <img> de sempre.
 */
import type { CSSProperties } from "react";
import type { FrameLook } from "./api/publishedCosmetics";
import "./frames.css";

export function FramedAvatar({
  src,
  frame,
  className,
  alt = "",
  style,
}: {
  src: string;
  frame: FrameLook | null | undefined;
  className?: string;
  alt?: string;
  style?: CSSProperties;
}) {
  if (!frame) return <img className={className} src={src} alt={alt} decoding="async" draggable={false} style={style} />;
  return (
    <span className="fav">
      <img
        className={className}
        src={src}
        alt={alt}
        decoding="async"
        draggable={false}
        style={{
          ...style,
          transform: `scale(${frame.opening})`,
          // Furo redondo: recorta o retrato em círculo (nenhum canto passa do aro).
          ...(frame.shape === "round" ? { clipPath: "circle(50%)", borderRadius: "50%" } : {}),
        }}
      />
      <img className="fav__frame" src={frame.image} alt="" aria-hidden decoding="async" draggable={false} />
    </span>
  );
}
