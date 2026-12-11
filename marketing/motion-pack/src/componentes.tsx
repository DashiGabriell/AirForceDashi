import { Audio, Video } from "@remotion/media";
import type { CSSProperties, ReactNode } from "react";
import {
  AbsoluteFill,
  getStaticFiles,
  Img,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { MARCA } from "./dados";
import { corte, COR, DISPLAY, UI, useEntrada, useQuadro } from "./tema";

export const svg = (nome: string) => staticFile(`svg/${nome}.svg`);

export const Som = ({ src, em = 0, vol = 0.7 }: { src: string; em?: number; vol?: number }) => (
  <Sequence from={em} layout="none">
    <Audio src={staticFile(`audio/${src}`)} volume={vol} />
  </Sequence>
);

export const Fundo = () => {
  const frame = useCurrentFrame();
  const { u, width, height } = useQuadro();
  return (
    <AbsoluteFill style={{ background: COR.preto, overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse 90% 55% at 15% 0%, rgba(209,30,36,0.28), transparent 62%),
            radial-gradient(ellipse 80% 45% at 95% 100%, rgba(209,30,36,0.14), transparent 60%)`,
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)`,
          backgroundSize: `${72 * u}px ${72 * u}px`,
          backgroundPosition: `0 ${(frame * 1.6 * u) % (72 * u)}px`,
        }}
      />
      <Img
        src={svg("fundos/linhas-de-velocidade")}
        style={{ position: "absolute", width, height, objectFit: "cover", translate: `0 ${((frame * 38 * u) % height)}px` }}
      />
      <Img
        src={svg("fundos/linhas-de-velocidade")}
        style={{ position: "absolute", width, height, objectFit: "cover", translate: `0 ${((frame * 38 * u) % height) - height}px` }}
      />
    </AbsoluteFill>
  );
};

/** Arte de fundo em tela cheia com aproximação lenta e escurecimento embaixo. */
export const Cena = ({ src, foco = "center", escuro = 0.35 }: { src: string; foco?: string; escuro?: number }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: COR.preto }}>
      <Img
        src={staticFile(src)}
        style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: foco, scale: String(1.04 + frame * 0.0009) }}
      />
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, rgba(14,14,16,${escuro + 0.25}) 0%, rgba(14,14,16,${escuro * 0.4}) 35%,
            rgba(14,14,16,${escuro}) 60%, rgba(14,14,16,0.95) 100%)`,
        }}
      />
    </AbsoluteFill>
  );
};

/** Usa public/clips/<clipe>.mp4 quando existir; senão, a imagem. */
export const temClipe = (clipe: string) => getStaticFiles().some((f) => f.name === `clips/${clipe}.mp4`);

export const CenaOuClipe = ({ clipe, ...resto }: { clipe: string; src: string; foco?: string; escuro?: number }) =>
  temClipe(clipe) ? (
    <AbsoluteFill style={{ background: COR.preto }}>
      <Video src={staticFile(`clips/${clipe}.mp4`)} muted objectFit="cover" style={{ width: "100%", height: "100%" }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(14,14,16,0.5), transparent 30%, transparent 55%, rgba(14,14,16,0.9))" }} />
    </AbsoluteFill>
  ) : (
    <Cena {...resto} />
  );

/** Tela do jogo inteira dentro de uma moldura cortada (não perde a HUD no vertical). */
export const Tela = ({ src, em = 0, estilo }: { src: string; em?: number; estilo?: CSSProperties }) => {
  const e = useEntrada(em, 16);
  const frame = useCurrentFrame();
  const { u, width, deitado } = useQuadro();
  const w = deitado ? width * 0.6 : width - 160 * u;
  return (
    <div
      style={{
        width: w,
        aspectRatio: "16 / 9",
        clipPath: corte(30 * u),
        background: COR.vermelho,
        padding: 3 * u,
        opacity: e,
        translate: `0 ${(1 - e) * 70 * u}px`,
        ...estilo,
      }}
    >
      <div style={{ width: "100%", height: "100%", overflow: "hidden", clipPath: corte(29 * u) }}>
        <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", scale: String(1 + frame * 0.0007) }} />
      </div>
    </div>
  );
};

export const Kicker = ({ children, em = 0 }: { children: ReactNode; em?: number }) => {
  const e = useEntrada(em);
  const { u } = useQuadro();
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 * u, opacity: e, translate: `${(e - 1) * 60 * u}px 0` }}>
      <div style={{ width: 46 * u * e, height: 8 * u, background: COR.quente }} />
      <span style={{ fontFamily: UI, fontWeight: 700, fontSize: 30 * u, letterSpacing: "0.22em", textTransform: "uppercase", color: COR.branco }}>
        {children}
      </span>
    </div>
  );
};

/** Título que sobe linha a linha por trás de uma máscara. */
export const Titulo = ({
  linhas,
  em = 0,
  tam = 150,
  centro = false,
  vermelha = -1,
}: {
  linhas: string[];
  em?: number;
  tam?: number;
  centro?: boolean;
  vermelha?: number;
}) => {
  const frame = useCurrentFrame();
  const { u } = useQuadro();
  return (
    <div style={{ textAlign: centro ? "center" : "left" }}>
      {linhas.map((l, i) => {
        const p = interpolate(frame, [em + i * 4, em + i * 4 + 13], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const e = 1 - (1 - p) ** 4;
        return (
          <div key={l} style={{ overflow: "hidden", paddingTop: tam * 0.06 * u, marginTop: -tam * 0.06 * u }}>
            <div
              style={{
                fontFamily: DISPLAY,
                fontSize: tam * u,
                lineHeight: 0.98,
                letterSpacing: "0.025em",
                color: i === vermelha ? COR.quente : COR.branco,
                textShadow: "0 6px 30px rgba(0,0,0,0.55)",
                translate: `0 ${(1 - e) * 105}%`,
              }}
            >
              {l}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const Texto = ({ children, em = 0, tam = 38, centro = false }: { children: ReactNode; em?: number; tam?: number; centro?: boolean }) => {
  const e = useEntrada(em);
  const { u } = useQuadro();
  return (
    <div
      style={{
        fontFamily: UI,
        fontWeight: 500,
        fontSize: tam * u,
        lineHeight: 1.3,
        color: "#d9d9de",
        textAlign: centro ? "center" : "left",
        maxWidth: 900 * u,
        textShadow: "0 3px 16px rgba(0,0,0,0.7)",
        opacity: e,
        translate: `0 ${(1 - e) * 24 * u}px`,
      }}
    >
      {children}
    </div>
  );
};

export const Chip = ({ children, em = 0, cheio = false, icone }: { children: ReactNode; em?: number; cheio?: boolean; icone?: string }) => {
  const e = useEntrada(em, 12);
  const { u } = useQuadro();
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 14 * u,
        padding: `${14 * u}px ${28 * u}px`,
        background: cheio ? COR.vermelho : "rgba(26,26,30,0.94)",
        clipPath: corte(14 * u),
        fontFamily: DISPLAY,
        fontSize: 48 * u,
        letterSpacing: "0.07em",
        color: COR.branco,
        opacity: e,
        scale: String(0.7 + 0.3 * e),
      }}
    >
      {icone ? <Img src={svg(`icones/${icone}`)} style={{ width: 46 * u, height: 46 * u }} /> : null}
      {children}
    </div>
  );
};

/** Bloco de conteúdo dentro da área segura. */
export const Bloco = ({
  children,
  onde = "baixo",
  centro = false,
  gap = 22,
}: {
  children: ReactNode;
  onde?: "cima" | "meio" | "baixo";
  centro?: boolean;
  gap?: number;
}) => {
  const q = useQuadro();
  return (
    <AbsoluteFill
      style={{
        padding: `${q.topo + 70 * q.u}px ${q.lado}px ${q.base}px`,
        display: "flex",
        flexDirection: "column",
        justifyContent: onde === "cima" ? "flex-start" : onde === "meio" ? "center" : "flex-end",
        alignItems: centro ? "center" : "flex-start",
        gap: gap * q.u,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

/** Varredura vermelha na troca de cena (metade antes do corte, metade depois). */
export const Corte = () => {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  const x = interpolate(frame, [0, 7, 14], [-1.7, 0, 1.7]);
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <div style={{ position: "absolute", top: -50, bottom: -50, left: -width * 0.3, width: width * 1.6, background: COR.vermelho, translate: `${x * width}px 0`, rotate: "0deg", transform: "skewX(-14deg)" }} />
      <div style={{ position: "absolute", top: -50, bottom: -50, left: 0, width: width * 0.2, background: COR.preto, translate: `${x * width * 1.5}px 0`, transform: "skewX(-14deg)" }} />
    </AbsoluteFill>
  );
};

export const Cabecalho = () => {
  const { u, topo, lado } = useQuadro();
  return (
    <div style={{ position: "absolute", top: topo - 20 * u, left: lado, right: lado, display: "flex", alignItems: "center", gap: 16 * u }}>
      <Img src={staticFile("brand/emblema.png")} style={{ width: 76 * u, height: 76 * u }} />
      <span style={{ fontFamily: DISPLAY, fontSize: 40 * u, letterSpacing: "0.2em", color: COR.branco, textShadow: "0 2px 12px rgba(0,0,0,0.8)" }}>
        AIR FORCE DASHI
      </span>
    </div>
  );
};

/** Cartela final de todos os vídeos. */
export const Final = ({ chamada = "JOGUE AGORA", fundo }: { chamada?: string; fundo?: ReactNode }) => {
  const { u, deitado } = useQuadro();
  const e = useEntrada(0, 20);
  const b = useEntrada(22, 14);
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      {fundo ?? <Fundo />}
      <AbsoluteFill style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 28 * u, paddingBottom: deitado ? 0 : 90 * u }}>
        <Img src={staticFile("brand/emblema.png")} style={{ width: (deitado ? 340 : 520) * u, opacity: e, scale: String(1.5 - 0.5 * e) }} />
        <Img src={svg("marca/wordmark-linha")} style={{ width: 860 * u, opacity: e }} />
        <div
          style={{
            marginTop: 20 * u,
            padding: `${18 * u}px ${70 * u}px`,
            background: COR.vermelho,
            clipPath: corte(28 * u),
            fontFamily: DISPLAY,
            fontSize: 92 * u,
            letterSpacing: "0.08em",
            color: COR.branco,
            opacity: b,
            scale: String((0.8 + 0.2 * b) * (1 + 0.018 * Math.sin(frame / 5))),
          }}
        >
          {chamada}
        </div>
        <Texto em={30} tam={44} centro>
          {MARCA.link}
        </Texto>
        <div style={{ fontFamily: UI, fontWeight: 700, fontSize: 26 * u, letterSpacing: "0.24em", color: COR.cinza, opacity: b }}>
          DIRETO NO NAVEGADOR · SEM DOWNLOAD
        </div>
        {MARCA.arroba ? (
          <div style={{ fontFamily: DISPLAY, fontSize: 56 * u, letterSpacing: "0.08em", color: COR.quente, opacity: b }}>
            {MARCA.arroba}
          </div>
        ) : null}
      </AbsoluteFill>
      <Som src="sfx/transitions/impacto-pesado.wav" vol={0.8} />
      <Som src="sfx/jet/ui-click.wav" em={24} />
    </AbsoluteFill>
  );
};

export type Passo = {
  /** Duração em segundos. */
  s: number;
  el: ReactNode;
  /** Sem marca no topo (ex.: clipe que já tem a própria). */
  limpa?: boolean;
};

export type Roteiro = {
  musica: string;
  /** Segundo da trilha onde o vídeo começa. */
  inicioMusica?: number;
  volume?: number;
  passos: Passo[];
};

export const FINAL_S = 3.5;
export const duracao = (r: Roteiro, fps: number) =>
  r.passos.reduce((n, p) => n + Math.round(p.s * fps), 0) + Math.round(FINAL_S * fps);

/** Encadeia as cenas com corte, whoosh, trilha e cartela final. */
export const Reel = ({ musica, inicioMusica = 0, volume = 0.55, passos }: Roteiro) => {
  const { fps, durationInFrames } = useVideoConfig();
  let de = 0;
  const cenas = passos.map((p, i) => {
    const dur = Math.round(p.s * fps);
    const inicio = de;
    de += dur;
    return { ...p, i, inicio, dur };
  });
  return (
    <AbsoluteFill style={{ background: COR.preto }}>
      <Audio
        src={staticFile(`audio/music/${musica}.mp3`)}
        trimBefore={inicioMusica * fps}
        volume={(f) => volume * interpolate(f, [0, 8, durationInFrames - 30, durationInFrames - 1], [0, 1, 1, 0], { extrapolateRight: "clamp" })}
      />
      {cenas.map((c) => (
        <Sequence key={c.i} from={c.inicio} durationInFrames={c.dur}>
          {c.el}
          {c.limpa ? null : <Cabecalho />}
        </Sequence>
      ))}
      <Sequence from={de}>
        <Final />
      </Sequence>
      {[...cenas.slice(1).map((c) => c.inicio), de].map((f) => (
        <Sequence key={f} from={f - 7} durationInFrames={14}>
          <Corte />
          <Audio src={staticFile("audio/sfx/transitions/whoosh-rapido.wav")} volume={0.55} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
