// Edição vertical de uma partida real: trechos e velocidades em edicao.json (o clipe é gerado por
// scripts/preparar_partida.mjs), eventos (checkpoint, míssil, explosão...) em momentos.json, que o jogo exporta
// junto com a gravação.
import { Audio, Video } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Cabecalho, Chip, Corte, Final, FINAL_S, Fundo, Som, svg, Titulo } from "../componentes";
import { COR, DISPLAY, FPS, UI, useEntrada, useQuadro } from "../tema";
import edicao from "./edicao.json";
import momentos from "./momentos.json";

// ── linha do tempo ──────────────────────────────────────────────────────────
let acc = 0;
const SEGMENTOS = edicao.segmentos.map((s) => {
  const dur = (s.ate - s.de) / s.vel;
  const seg = { ...s, ini: Math.round(acc * FPS), fim: Math.round((acc + dur) * FPS) };
  acc += dur;
  return seg;
});
export const QUADROS_JOGO = SEGMENTOS[SEGMENTOS.length - 1]!.fim;
export const QUADROS_PARTIDA = QUADROS_JOGO + Math.round(FINAL_S * FPS);

/** Segundo da gravação → quadro do vídeo editado. */
const quadroDe = (t: number) => {
  const s = SEGMENTOS.find((m) => t >= m.de && t < m.ate) ?? SEGMENTOS[SEGMENTOS.length - 1]!;
  return Math.min(QUADROS_JOGO - 1, Math.round(s.ini + ((t - s.de) / s.vel) * FPS));
};

const EVENTOS = momentos.momentos.map((m) => ({ tipo: m.tipo, f: quadroDe(m.t) }));
const ANEIS = EVENTOS.filter((e) => e.tipo === "checkpoint");
const quando = (tipo: string) => EVENTOS.find((e) => e.tipo === tipo)?.f;

type Painel = { topo: number; alto: number };
const VERTICAL: Painel = { topo: 545, alto: 806 };
const DEITADO: Painel = { topo: 150, alto: 818 };

const Aceleracao = ({ vel, PAINEL }: { vel: number; PAINEL: Painel }) => {
  const frame = useCurrentFrame();
  const { u, width } = useQuadro();
  return (
    <>
      <AbsoluteFill style={{ top: PAINEL.topo * u, height: PAINEL.alto * u, overflow: "hidden", opacity: 0.38, mixBlendMode: "screen" }}>
        <Img src={svg("fundos/linhas-de-velocidade")} style={{ position: "absolute", width, height: PAINEL.alto * u * 2, objectFit: "cover", translate: `0 ${-((frame * 70 * u) % (PAINEL.alto * u))}px` }} />
        <Img src={svg("fundos/linhas-de-velocidade")} style={{ position: "absolute", width, height: PAINEL.alto * u * 2, objectFit: "cover", translate: `0 ${PAINEL.alto * u - ((frame * 70 * u) % (PAINEL.alto * u))}px` }} />
      </AbsoluteFill>
      <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto - 100) * u, left: 30 * u }}>
        <Chip cheio>{`×${vel} · TEMPO ACELERADO`}</Chip>
      </div>
    </>
  );
};

const Faixa = ({ texto, PAINEL, cor = COR.vermelho, grande = false }: { texto: string; PAINEL: Painel; cor?: string; grande?: boolean }) => {
  const e = useEntrada(0, 10);
  const { u, width } = useQuadro();
  return (
    <div style={{ position: "absolute", left: 0, width, top: (PAINEL.topo + PAINEL.alto - (grande ? 190 : 150)) * u, display: "flex", justifyContent: "center", opacity: e, scale: String(0.8 + 0.2 * e) }}>
      <div style={{ padding: `${(grande ? 18 : 12) * u}px ${(grande ? 64 : 44) * u}px`, background: cor, fontFamily: DISPLAY, fontSize: (grande ? 110 : 64) * u, letterSpacing: "0.07em", color: COR.branco, clipPath: `polygon(0 0, calc(100% - ${20 * u}px) 0, 100% ${20 * u}px, 100% 100%, ${20 * u}px 100%, 0 calc(100% - ${20 * u}px))` }}>
        {texto}
      </div>
    </div>
  );
};

export const Partida = ({ largo = false }: { largo?: boolean }) => {
  const PAINEL = largo ? DEITADO : VERTICAL;
  const clipe = largo ? "clips/partida-sp-16x9.mp4" : "clips/partida-sp.mp4";
  const frame = useCurrentFrame();
  const { u, width, lado } = useQuadro();
  const total = ANEIS.length;
  const n = ANEIS.filter((e) => e.f <= frame).length;
  const ultimo = ANEIS.filter((e) => e.f <= frame).at(-1)?.f ?? -99;
  const brilho = Math.max(0, 1 - (frame - ultimo) / 12);
  const entrada = useEntrada(0, 20);
  const missil = quando("missil");
  const explosao = quando("explosao");
  const missao = quando("missao_cumprida");
  const flashExplosao = explosao === undefined ? 0 : Math.max(0, 1 - Math.abs(frame - explosao - 2) / 8);
  const larguraBarra = width - lado * 2;
  const celula = (larguraBarra - (total - 1) * 8 * u) / total;

  return (
    <AbsoluteFill style={{ background: COR.preto }}>
      <Audio
        src={staticFile("audio/music/afd-combate.mp3")}
        trimBefore={12 * FPS}
        volume={(f) => 0.5 * interpolate(f, [0, 8, QUADROS_PARTIDA - 30, QUADROS_PARTIDA - 1], [0, 1, 1, 0], { extrapolateRight: "clamp" })}
      />
      <Fundo />

      <Sequence from={0} durationInFrames={QUADROS_JOGO}>
        {/* painel de jogo */}
        <div style={{ position: "absolute", top: PAINEL.topo * u, left: 0, width, height: PAINEL.alto * u, opacity: entrada, translate: `0 ${(1 - entrada) * 60 * u}px` }}>
          <Video src={staticFile(clipe)} muted objectFit="cover" style={{ width: "100%", height: "100%" }} />
          <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(14,14,16,0.35), transparent 14%, transparent 86%, rgba(14,14,16,0.35))" }} />
          <AbsoluteFill style={{ boxShadow: `inset 0 0 0 ${6 * u * brilho}px rgba(125,255,160,${brilho * 0.9}), inset 0 0 ${110 * u}px rgba(125,255,160,${brilho * 0.4})` }} />
          <AbsoluteFill style={{ background: `rgba(255,255,255,${flashExplosao * 0.5})` }} />
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 5 * u, background: COR.vermelho }} />
          <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 5 * u, background: COR.vermelho }} />
        </div>

        {SEGMENTOS.filter((s) => s.vel > 1).map((s) => (
          <Sequence key={s.ini} from={s.ini} durationInFrames={s.fim - s.ini}>
            <Aceleracao vel={s.vel} PAINEL={PAINEL} />
            <Som src="sfx/transitions/whoosh-medio.wav" vol={0.5} />
          </Sequence>
        ))}

        {missil !== undefined ? (
          <Sequence from={missil} durationInFrames={45}>
            <Faixa texto="MÍSSIL NO AR" PAINEL={PAINEL} />
            <Som src="sfx/jet/missil.wav" vol={0.8} />
          </Sequence>
        ) : null}
        {explosao !== undefined ? (
          <Sequence from={explosao} durationInFrames={45}>
            <Faixa texto="EXPLOSÃO" PAINEL={PAINEL} cor={COR.quente} />
            <Som src="sfx/jet/explosao-ar.wav" vol={0.9} />
          </Sequence>
        ) : null}
        {missao !== undefined ? (
          <Sequence from={missao} durationInFrames={QUADROS_JOGO - missao}>
            <Faixa texto="MISSÃO CUMPRIDA" PAINEL={PAINEL} grande />
            <Som src="sfx/jet/nivel-concluido.wav" vol={0.8} />
          </Sequence>
        ) : null}

        {ANEIS.map((a, i) => (
          <Som key={a.f + "-" + i} src="sfx/jet/checkpoint.wav" em={a.f} vol={0.55} />
        ))}

        {/* contador */}
        {largo ? (
          <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto + 22) * u, left: 60, right: 60, display: "flex", alignItems: "center", gap: 36, opacity: entrada }}>
            <span style={{ fontFamily: DISPLAY, fontSize: 84 * u, lineHeight: 0.85, color: COR.branco, scale: String(1 + 0.12 * brilho), transformOrigin: "left center", minWidth: 250 }}>
              {String(n).padStart(2, "0")}
              <span style={{ color: COR.cinza }}>{` / ${total}`}</span>
            </span>
            <span style={{ fontFamily: UI, fontWeight: 700, fontSize: 26, letterSpacing: "0.22em", color: COR.cinza }}>CHECKPOINTS</span>
            <div style={{ flex: 1, display: "flex", gap: 8 }}>
              {ANEIS.map((a, i) => (
                <div key={i} style={{ flex: 1, height: 16, background: a.f <= frame ? COR.ok : COR.painel, boxShadow: a.f <= frame ? "0 0 14px rgba(125,255,160,0.55)" : "none", clipPath: "polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)" }} />
              ))}
            </div>
          </div>
        ) : (
          <>
            <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto + 26) * u, left: lado, right: lado, display: "flex", justifyContent: "space-between", alignItems: "flex-end", opacity: entrada }}>
              <span style={{ fontFamily: UI, fontWeight: 700, fontSize: 30 * u, letterSpacing: "0.22em", color: COR.cinza }}>CHECKPOINTS</span>
              <span style={{ fontFamily: DISPLAY, fontSize: 84 * u, lineHeight: 0.8, color: COR.branco, scale: String(1 + 0.12 * brilho), transformOrigin: "right bottom" }}>
                {String(n).padStart(2, "0")}
                <span style={{ color: COR.cinza }}>{` / ${total}`}</span>
              </span>
            </div>
            <div style={{ position: "absolute", top: (PAINEL.topo + PAINEL.alto + 128) * u, left: lado, display: "flex", gap: 8 * u, opacity: entrada }}>
              {ANEIS.map((a, i) => (
                <div key={i} style={{ width: celula, height: 16 * u, background: a.f <= frame ? COR.ok : COR.painel, boxShadow: a.f <= frame ? "0 0 14px rgba(125,255,160,0.55)" : "none", clipPath: `polygon(0 0, 100% 0, calc(100% - ${6 * u}px) 100%, 0 100%)` }} />
              ))}
            </div>
          </>
        )}

        {/* título */}
        {largo ? (
          <>
            <div style={{ position: "absolute", top: 28, left: 60 }}>
              <Titulo linhas={["13 ANÉIS, UM VOO RASANTE"]} tam={84} vermelha={-1} em={4} />
            </div>
            <div style={{ position: "absolute", top: 44, right: 60, display: "flex", alignItems: "center", gap: 14 }}>
              <Img src={staticFile("brand/emblema.png")} style={{ width: 64, height: 64 }} />
              <span style={{ fontFamily: DISPLAY, fontSize: 38, letterSpacing: "0.2em", color: COR.branco }}>AIR FORCE DASHI</span>
            </div>
          </>
        ) : (
          <>
            <div style={{ position: "absolute", top: 292 * u, left: lado }}>
              <Titulo linhas={["13 ANÉIS,", "UM VOO RASANTE"]} tam={106} vermelha={1} em={4} />
            </div>
            <Cabecalho />
          </>
        )}
      </Sequence>

      <Sequence from={QUADROS_JOGO}>
        <Final />
      </Sequence>
      <Sequence from={QUADROS_JOGO - 7} durationInFrames={14}>
        <Corte />
        <Som src="sfx/transitions/whoosh-rapido.wav" vol={0.55} />
      </Sequence>
      <Som src="sfx/transitions/impacto.wav" vol={0.6} />
    </AbsoluteFill>
  );
};
