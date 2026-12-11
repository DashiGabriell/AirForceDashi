// Versão "pro" da partida: gancho, cortes na batida, som real do jogo, câmera dinâmica e legendas.
// Linha do tempo gerada por scripts/preparar_partida_pro.mjs (edicao-pro.json → linha-pro.json).
import { Audio, Video } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Cabecalho, Chip, Corte, Final, FINAL_S, Fundo, Som, svg, Titulo } from "../componentes";
import { COR, DISPLAY, FPS, UI, useEntrada, useQuadro } from "../tema";
import linha from "./linha-pro.json";
import momentos from "./momentos.json";

const SEGS = linha.segmentos as Array<{ de: number; ate: number; vel: number; ini: number; fim: number; gancho?: boolean }>;
const GANCHO = SEGS[0]!;
const PRINCIPAL = SEGS.slice(1);
export const QUADROS_JOGO_PRO = SEGS[SEGS.length - 1]!.fim;
export const QUADROS_PRO = QUADROS_JOGO_PRO + Math.round(FINAL_S * FPS);
const BATIDA = (FPS * 60) / linha.bpm;
const INICIO_PRINCIPAL = GANCHO.fim;

const quadroDe = (t: number, segs: typeof SEGS) => {
  const s = segs.find((m) => t >= m.de && t < m.ate);
  return s ? Math.round(s.ini + ((t - s.de) / s.vel) * FPS) : undefined;
};
// míssil e explosão aparecem no gancho e de novo na história; anéis e missão só contam na história
const EV = momentos.momentos.flatMap((m) => {
  const principal = { tipo: m.tipo, f: quadroDe(m.t, PRINCIPAL) ?? 0, gancho: false };
  const noGancho = quadroDe(m.t, [GANCHO]);
  return (m.tipo === "missil" || m.tipo === "explosao") && noGancho !== undefined ? [{ tipo: m.tipo, f: noGancho, gancho: true }, principal] : [principal];
});
const ANEIS = EV.filter((e) => e.tipo === "checkpoint" && !e.gancho);
const evento = (tipo: string, gancho: boolean) => EV.find((e) => e.tipo === tipo && e.gancho === gancho)?.f;
const normal = (v: number) => v >= 0.8 && v <= 1.15;
const arred = (v: number) => (v >= 4 ? Math.round(v) : Math.round(v * 2) / 2);

// Música: baixa quando o som real do jogo está tocando, alta nos trechos acelerados.
const ALVO = Array.from({ length: QUADROS_PRO + 1 }, (_, f) => {
  const s = SEGS.find((m) => f >= m.ini && f < m.fim);
  return !s ? 0.5 : normal(s.vel) ? 0.2 : 0.5;
});
const VOL_MUSICA = ALVO.map((_, f) => {
  let t = 0, n = 0;
  for (let k = -9; k <= 9; k++) { t += ALVO[Math.min(Math.max(f + k, 0), ALVO.length - 1)]!; n++; }
  return t / n;
});

const LEGENDAS: Array<[de: number, dur: number, texto: string]> = [
  [INICIO_PRINCIPAL + 4, 78, "VOO RASANTE SOBRE O RIO"],
  [SEGS[2]!.ini, SEGS[2]!.fim - SEGS[2]!.ini, "ANEL APÓS ANEL"],
  [SEGS[3]!.ini, SEGS[3]!.fim - SEGS[3]!.ini, "PISA FUNDO"],
  [SEGS[6]!.ini, SEGS[6]!.fim - SEGS[6]!.ini, "RETA FINAL"],
  [SEGS[7]!.ini + 3, (evento("missil", false) ?? SEGS[7]!.ini + 50) - SEGS[7]!.ini - 6, "AGORA, O MÍSSIL"],
];

const PAINEL = { topo: 545, alto: 806 };

const Faixa = ({ texto, grande = false, cor = COR.vermelho }: { texto: string; grande?: boolean; cor?: string }) => {
  const e = useEntrada(0, 8);
  const { u, width } = useQuadro();
  return (
    <div style={{ position: "absolute", left: 0, width, top: (PAINEL.topo + PAINEL.alto - (grande ? 190 : 150)) * u, display: "flex", justifyContent: "center", opacity: e, scale: String(0.8 + 0.2 * e) }}>
      <div style={{ padding: `${(grande ? 18 : 12) * u}px ${(grande ? 64 : 44) * u}px`, background: cor, fontFamily: DISPLAY, fontSize: (grande ? 110 : 64) * u, letterSpacing: "0.07em", color: COR.branco, clipPath: `polygon(0 0, calc(100% - ${20 * u}px) 0, 100% ${20 * u}px, 100% 100%, ${20 * u}px 100%, 0 calc(100% - ${20 * u}px))` }}>
        {texto}
      </div>
    </div>
  );
};

const Legenda = ({ texto }: { texto: string }) => {
  const e = useEntrada(0, 10);
  const { u, width } = useQuadro();
  return (
    <div style={{ position: "absolute", left: 0, width, top: 432 * u, display: "flex", justifyContent: "center", alignItems: "center", gap: 18 * u, opacity: e, translate: `0 ${(1 - e) * 18 * u}px` }}>
      <div style={{ width: 36 * u * e, height: 8 * u, background: COR.quente }} />
      <span style={{ fontFamily: UI, fontWeight: 700, fontSize: 40 * u, letterSpacing: "0.2em", color: COR.branco, textShadow: "0 3px 16px rgba(0,0,0,0.8)" }}>{texto}</span>
      <div style={{ width: 36 * u * e, height: 8 * u, background: COR.quente }} />
    </div>
  );
};

const Flash = ({ forca = 0.6 }: { forca?: number }) => {
  const frame = useCurrentFrame();
  return <AbsoluteFill style={{ background: "#fff", opacity: interpolate(frame, [0, 5], [forca, 0], { extrapolateRight: "clamp" }), pointerEvents: "none" }} />;
};

const FundoFinal = () => (
  <AbsoluteFill style={{ background: COR.preto, overflow: "hidden" }}>
    <Img src={staticFile("shots/partida-explosao.jpg")} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(16px) brightness(0.42) saturate(1.2)", scale: "1.25" }} />
    <AbsoluteFill style={{ background: "radial-gradient(ellipse 90% 55% at 15% 0%, rgba(209,30,36,0.35), transparent 62%), linear-gradient(180deg, rgba(14,14,16,0.55), rgba(14,14,16,0.2) 40%, rgba(14,14,16,0.7))" }} />
  </AbsoluteFill>
);

export const PartidaPro = () => {
  const frame = useCurrentFrame();
  const { u, width, lado } = useQuadro();
  const total = ANEIS.length;
  const noGancho = frame < INICIO_PRINCIPAL;
  const n = ANEIS.filter((e) => e.f <= frame).length;
  const ultimo = ANEIS.filter((e) => e.f <= frame).at(-1)?.f ?? -99;
  const brilho = Math.max(0, 1 - (frame - ultimo) / 12);
  const entrada = useEntrada(0, 14);
  const mG = evento("missil", true), xG = evento("explosao", true);
  const mP = evento("missil", false), xP = evento("explosao", false), missao = evento("missao_cumprida", false);
  const explosoes = [xG, xP].filter((v): v is number => v !== undefined);
  const dEx = Math.min(...explosoes.map((f) => Math.abs(frame - f - 2)), 99);
  const flashEx = Math.max(0, 1 - dEx / 8);
  const sacode = Math.max(0, 1 - Math.min(...explosoes.map((f) => (frame >= f ? frame - f : 99))) / 14);
  const pulso = Math.exp(-(((frame / BATIDA) % 1) * 4));
  const seg = SEGS.find((m) => frame >= m.ini && frame < m.fim);
  const rapido = seg !== undefined && !normal(seg.vel);

  // câmera: empurrão lento + soco a cada checkpoint + tremor na explosão
  const progresso = seg ? (frame - seg.ini) / (seg.fim - seg.ini) : 0;
  const zoom = 1.02 + (seg?.gancho ? 0.1 * progresso : 0.025 * progresso) + 0.05 * brilho * brilho + 0.04 * sacode;
  const tx = Math.sin(frame * 2.3) * 14 * u * sacode;
  const ty = Math.cos(frame * 3.1) * 12 * u * sacode;

  const larguraCel = (width - lado * 2 - (total - 1) * 8 * u) / total;
  const fim = QUADROS_JOGO_PRO;
  return (
    <AbsoluteFill style={{ background: COR.preto }}>
      <Audio
        src={staticFile("audio/music/cc0-high-energy.mp3")}
        trimBefore={Math.round(linha.inicioMusica * FPS)}
        volume={(f) => (VOL_MUSICA[f] ?? 0.4) * interpolate(f, [0, 6, QUADROS_PRO - 30, QUADROS_PRO - 1], [0, 1, 1, 0], { extrapolateRight: "clamp" })}
      />
      <Fundo />
      <Sequence from={0} durationInFrames={fim}>
        <Audio src={staticFile("clips/partida-pro.wav")} volume={0.8} />

        <div style={{ position: "absolute", top: PAINEL.topo * u, left: 0, width, height: PAINEL.alto * u, opacity: entrada }}>
          <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
            <Video src={staticFile("clips/partida-pro.mp4")} muted objectFit="cover" style={{ width: "100%", height: "100%", scale: String(zoom), translate: `${tx}px ${ty}px` }} />
          </div>
          <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(14,14,16,0.35), transparent 14%, transparent 86%, rgba(14,14,16,0.35))" }} />
          <AbsoluteFill style={{ boxShadow: `inset 0 0 0 ${6 * u * brilho}px rgba(125,255,160,${brilho * 0.9}), inset 0 0 ${110 * u}px rgba(125,255,160,${brilho * 0.4})` }} />
          <AbsoluteFill style={{ background: `rgba(255,255,255,${flashEx * 0.55})` }} />
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: (5 + 5 * pulso) * u, background: COR.vermelho }} />
          <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: (5 + 5 * pulso) * u, background: COR.vermelho }} />
          {rapido ? (
            <AbsoluteFill style={{ overflow: "hidden", opacity: 0.35, mixBlendMode: "screen" }}>
              {[0, 1].map((k) => (
                <Img key={k} src={svg("fundos/linhas-de-velocidade")} style={{ position: "absolute", width, height: PAINEL.alto * u * 2, objectFit: "cover", translate: `0 ${k * PAINEL.alto * u - ((frame * 70 * u) % (PAINEL.alto * u))}px` }} />
              ))}
            </AbsoluteFill>
          ) : null}
        </div>

        {/* tarja de velocidade, flash e whoosh em cada corte */}
        {SEGS.slice(1).map((s) => (
          <Sequence key={s.ini} from={s.ini - 1} durationInFrames={8}>
            <Flash forca={s.ini === INICIO_PRINCIPAL ? 0 : 0.35} />
          </Sequence>
        ))}
        {SEGS.slice(1).map((s) => (
          <Som key={"w" + s.ini} src="sfx/transitions/whoosh-rapido.wav" em={s.ini - 6} vol={s.ini === INICIO_PRINCIPAL ? 0 : 0.4} />
        ))}
        {SEGS.filter((s) => !normal(s.vel)).map((s) => (
          <Sequence key={"c" + s.ini} from={s.ini} durationInFrames={s.fim - s.ini}>
            <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto - 100) * u, left: 30 * u }}>
              <Chip cheio>{`×${arred(s.vel)} · TEMPO ACELERADO`}</Chip>
            </div>
          </Sequence>
        ))}

        {/* gancho */}
        <Sequence from={0} durationInFrames={INICIO_PRINCIPAL}>
          <div style={{ position: "absolute", top: 292 * u, left: lado }}>
            <Titulo linhas={["TUDO ISSO EM", "80 SEGUNDOS"]} tam={106} vermelha={1} em={2} />
          </div>
          {mG !== undefined ? (
            <Sequence from={mG} durationInFrames={30}>
              <Faixa texto="MÍSSIL NO AR" />
            </Sequence>
          ) : null}
          {xG !== undefined ? (
            <Sequence from={xG} durationInFrames={INICIO_PRINCIPAL - xG}>
              <Faixa texto="EXPLOSÃO" cor={COR.quente} />
            </Sequence>
          ) : null}
          <Som src="sfx/transitions/riser-1s.wav" em={INICIO_PRINCIPAL - 30} vol={0.5} />
        </Sequence>

        {/* história */}
        <Sequence from={INICIO_PRINCIPAL} durationInFrames={fim - INICIO_PRINCIPAL}>
          <div style={{ position: "absolute", top: 296 * u, left: 0, width, display: "flex", justifyContent: "center" }}>
            <Titulo linhas={["13 ANÉIS, UM VOO RASANTE"]} tam={92} vermelha={-1} centro em={2} />
          </div>
          <Som src="sfx/transitions/impacto.wav" vol={0.7} />
        </Sequence>
        {LEGENDAS.map(([de, dur, texto]) => (
          <Sequence key={texto} from={de} durationInFrames={Math.max(12, dur)}>
            <Legenda texto={texto} />
          </Sequence>
        ))}
        {mP !== undefined ? (
          <Sequence from={mP} durationInFrames={45}>
            <Faixa texto="MÍSSIL NO AR" />
          </Sequence>
        ) : null}
        {xP !== undefined ? (
          <Sequence from={xP} durationInFrames={45}>
            <Faixa texto="EXPLOSÃO" cor={COR.quente} />
          </Sequence>
        ) : null}
        {missao !== undefined ? (
          <Sequence from={missao} durationInFrames={fim - missao}>
            <Faixa texto="MISSÃO CUMPRIDA" grande />
            <Som src="sfx/jet/nivel-concluido.wav" vol={0.5} />
          </Sequence>
        ) : null}

        {/* sons dos anéis só onde o som real do jogo está mudo (trechos acelerados) */}
        {ANEIS.filter((a) => {
          const s = SEGS.find((m) => a.f >= m.ini && a.f < m.fim);
          return s !== undefined && !normal(s.vel);
        }).map((a, i) => (
          <Som key={"k" + i} src="sfx/jet/checkpoint.wav" em={a.f} vol={0.55} />
        ))}

        {/* contador (só depois do gancho) */}
        {!noGancho ? (
          <>
            <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto + 26) * u, left: lado, right: lado, display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
              <span style={{ fontFamily: UI, fontWeight: 700, fontSize: 30 * u, letterSpacing: "0.22em", color: COR.cinza }}>CHECKPOINTS</span>
              <span style={{ fontFamily: DISPLAY, fontSize: 84 * u, lineHeight: 0.8, color: COR.branco, scale: String(1 + 0.12 * brilho), transformOrigin: "right bottom" }}>
                {String(n).padStart(2, "0")}
                <span style={{ color: COR.cinza }}>{` / ${total}`}</span>
              </span>
            </div>
            <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto + 128) * u, left: lado, display: "flex", gap: 8 * u }}>
              {ANEIS.map((a, i) => (
                <div key={i} style={{ width: larguraCel, height: 16 * u, background: a.f <= frame ? COR.ok : COR.painel, boxShadow: a.f <= frame ? "0 0 14px rgba(125,255,160,0.55)" : "none", clipPath: `polygon(0 0, 100% 0, calc(100% - ${6 * u}px) 100%, 0 100%)` }} />
              ))}
            </div>
          </>
        ) : null}
        <Cabecalho />
      </Sequence>

      <Sequence from={INICIO_PRINCIPAL - 6} durationInFrames={14}>
        <Corte />
        <Som src="sfx/transitions/whoosh-grave.wav" vol={0.6} />
      </Sequence>
      <Sequence from={fim}>
        <Final fundo={<FundoFinal />} />
      </Sequence>
      <Sequence from={fim - 7} durationInFrames={14}>
        <Corte />
        <Som src="sfx/transitions/whoosh-rapido.wav" vol={0.55} />
      </Sequence>
    </AbsoluteFill>
  );
};
