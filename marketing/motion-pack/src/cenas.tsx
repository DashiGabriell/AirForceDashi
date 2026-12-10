// Cenas reutilizáveis: cada vídeo é só uma sequência delas (videos.tsx).
import { Video } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Bloco, Cena, CenaOuClipe, Chip, Fundo, Kicker, Som, svg, Tela, temClipe, Texto, Titulo } from "./componentes";
import { AERONAVES, MEDALHAS, MODOS, PATENTES } from "./dados";
import { corte, COR, DISPLAY, UI, useEntrada, useQuadro } from "./tema";

/** Abertura com impacto: arte, chapéu e título grande. */
export const Gancho = ({ arte, kicker, linhas, texto, vermelha }: { arte?: string; kicker: string; linhas: string[]; texto?: string; vermelha?: number }) => (
  <AbsoluteFill>
    {arte ? <Cena src={arte} /> : <Fundo />}
    <Bloco onde={arte ? "baixo" : "meio"}>
      <Kicker em={4}>{kicker}</Kicker>
      <Titulo linhas={linhas} em={6} tam={168} vermelha={vermelha ?? linhas.length - 1} />
      {texto ? <Texto em={18}>{texto}</Texto> : null}
    </Bloco>
    <Som src="sfx/transitions/impacto.wav" em={4} />
  </AbsoluteFill>
);

/** Tela real do jogo no meio, título embaixo e selos. */
export const Destaque = ({ tela, kicker, linhas, texto, chips = [] }: { tela: string; kicker: string; linhas: string[]; texto?: string; chips?: string[] }) => {
  const { deitado } = useQuadro();
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" gap={34}>
        <div style={{ display: "flex", flexDirection: deitado ? "row" : "column", alignItems: deitado ? "center" : "flex-start", gap: 34 }}>
          <Tela src={tela} />
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <Kicker em={8}>{kicker}</Kicker>
            <Titulo linhas={linhas} em={10} tam={deitado ? 92 : 128} vermelha={linhas.length - 1} />
            {texto ? <Texto em={18} tam={deitado ? 30 : 38}>{texto}</Texto> : null}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              {chips.map((c, i) => (
                <Chip key={c} em={24 + i * 6}>{c}</Chip>
              ))}
            </div>
          </div>
        </div>
      </Bloco>
      {chips.map((c, i) => (
        <Som key={c} src="sfx/ui/select-001.wav" em={24 + i * 6} vol={0.6} />
      ))}
    </AbsoluteFill>
  );
};

/** Um modo de jogo: arte, número, ícone, nome e regra. */
export const Modo = ({ i }: { i: number }) => {
  const m = MODOS[i]!;
  const { u, deitado } = useQuadro();
  const e = useEntrada(2, 14);
  return (
    <AbsoluteFill>
      <CenaOuClipe clipe={`modo-${m.icone}`} src={m.arte} escuro={0.3} />
      <Bloco>
        <Img src={svg(`icones/modo-${m.icone}`)} style={{ width: (deitado ? 100 : 160) * u, opacity: e, scale: String(1.6 - 0.6 * e) }} />
        <Kicker em={5}>{`Modo ${i + 1} de ${MODOS.length}`}</Kicker>
        <Titulo linhas={[m.nome]} em={7} tam={150} />
        <Texto em={13} tam={42}>{m.frase}</Texto>
        <Chip em={20} cheio>{m.selo.toUpperCase()}</Chip>
      </Bloco>
      <Som src="sfx/ui/confirmation-001.wav" em={20} vol={0.5} />
    </AbsoluteFill>
  );
};

export const Jato = ({ id, estilo }: { id: string; estilo?: React.CSSProperties }) => (
  <Img src={staticFile(`jets/${id}.png`)} style={{ objectFit: "contain", ...estilo }} />
);

/** Três caças cruzando o quadro em formação. */
export const Esquadrilha = ({ ids, kicker, linhas }: { ids: string[]; kicker: string; linhas: string[] }) => {
  const frame = useCurrentFrame();
  const { u, width, height, deitado } = useQuadro();
  return (
    <AbsoluteFill>
      <Fundo />
      {ids.map((id, i) => {
        const p = interpolate(frame - i * 5, [0, 26], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const e = 1 - (1 - p) ** 3;
        return (
          <Jato
            key={id}
            id={id}
            estilo={{
              position: "absolute",
              width: width * (deitado ? 0.42 : 0.78),
              left: width * (deitado ? [0.36, 0.55, 0.42] : [0.02, 0.22, 0.06])[i]!,
              top: height * (deitado ? [0.04, 0.3, 0.54] : [0.12, 0.24, 0.37])[i]!,
              translate: `${(1 - e) * -width + frame * 0.9 * u}px ${(1 - e) * 220 * u}px`,
              filter: "drop-shadow(0 30px 40px rgba(0,0,0,0.65))",
            }}
          />
        );
      })}
      <Bloco>
        <Kicker em={14}>{kicker}</Kicker>
        <Titulo linhas={linhas} em={16} tam={160} vermelha={linhas.length - 1} />
      </Bloco>
      <Som src="sfx/transitions/flyby.wav" vol={0.9} />
      <Som src="sfx/jet/pos-combustor-liga.wav" em={6} vol={0.5} />
    </AbsoluteFill>
  );
};

/** Desfile: um caça por vez, no ritmo da trilha. `quadros` por aeronave. */
export const Desfile = ({ quadros = 24 }: { quadros?: number }) => {
  const frame = useCurrentFrame();
  const { u, width, deitado } = useQuadro();
  const i = Math.min(AERONAVES.length - 1, Math.floor(frame / quadros));
  const [id, nome, geracao] = AERONAVES[i]!;
  const f = frame - i * quadros;
  const e = interpolate(f, [0, 7], [0, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" centro gap={20}>
        <div style={{ fontFamily: DISPLAY, fontSize: 90 * u, color: COR.cinza, letterSpacing: "0.1em" }}>
          <span style={{ color: COR.quente }}>{String(i + 1).padStart(2, "0")}</span> / {AERONAVES.length}
        </div>
        <Jato id={id} estilo={{ width: width * (deitado ? 0.5 : 1.02), scale: String(0.9 + 0.1 * e + f * 0.002), opacity: e, filter: "drop-shadow(0 40px 50px rgba(0,0,0,0.7))" }} />
        <div style={{ fontFamily: DISPLAY, fontSize: (nome.length > 16 ? 96 : 130) * u, color: COR.branco, textAlign: "center", lineHeight: 1 }}>{nome}</div>
        <div style={{ padding: `${8 * u}px ${24 * u}px`, background: COR.vermelho, clipPath: corte(12 * u), fontFamily: UI, fontWeight: 700, fontSize: 30 * u, letterSpacing: "0.2em", color: COR.branco, textTransform: "uppercase" }}>
          {geracao}
        </div>
      </Bloco>
      {AERONAVES.map(([k], n) => (
        <Som key={k} src="sfx/ui/switch-002.wav" em={n * quadros} vol={0.5} />
      ))}
    </AbsoluteFill>
  );
};

export const Hangar = () => {
  const { u, deitado } = useQuadro();
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" centro gap={40}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${deitado ? 7 : 3}, 1fr)`, gap: 10 * u, width: "100%" }}>
          {AERONAVES.map(([id], n) => (
            <div key={id} style={{ background: COR.painel, clipPath: corte(14 * u), padding: 4 * u, overflow: "hidden", opacity: interpolate(frame - n * 1.3, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
              <Jato id={id} estilo={{ width: "100%", height: (deitado ? 130 : 92) * u, scale: "1.55" }} />
            </div>
          ))}
        </div>
        <Titulo linhas={["NÃO SE COMPRA.", "SE CONQUISTA."]} em={24} tam={110} centro vermelha={1} />
        <Texto em={34} centro>Cada caça tem o próprio desafio de desbloqueio</Texto>
      </Bloco>
      <Som src="sfx/transitions/riser-1s.wav" em={0} vol={0.5} />
      <Som src="sfx/transitions/hit-curto.wav" em={26} />
    </AbsoluteFill>
  );
};

/** Moldura de mira que persegue o alvo, trava e dispara. */
export const Trava = () => {
  const frame = useCurrentFrame();
  const { u, width, height } = useQuadro();
  const travou = frame >= 40;
  const p = interpolate(frame, [0, 40], [0, 1], { extrapolateRight: "clamp" });
  const x = width * 0.5 + Math.sin(p * 9) * (1 - p) * 260 * u;
  const y = height * 0.38 + Math.cos(p * 7) * (1 - p) * 200 * u;
  const tam = interpolate(frame, [0, 40], [620, 420], { extrapolateRight: "clamp" }) * u;
  return (
    <AbsoluteFill>
      <Cena src="art/titulo.jpg" escuro={0.55} />
      <Jato id="su57" estilo={{ position: "absolute", width: 420 * u, left: width * 0.5 - 210 * u + frame * 0.6 * u, top: height * 0.38 - 140 * u }} />
      <Img src={svg(`hud/${travou ? "trava-travado" : "trava-buscando"}`)} style={{ position: "absolute", width: tam, height: tam, left: x - tam / 2, top: y - tam / 2, opacity: travou && frame % 8 < 3 ? 0.45 : 1 }} />
      <Bloco>
        <Kicker em={40}>Alvo na mira</Kicker>
        <Titulo linhas={["TRAVOU.", "DISPAROU."]} em={42} tam={170} vermelha={1} />
      </Bloco>
      <Som src="sfx/transitions/lock-busca.wav" vol={0.6} />
      <Som src="sfx/transitions/lock-travado.wav" em={40} vol={0.6} />
      <Som src="sfx/jet/missil.wav" em={56} vol={0.8} />
    </AbsoluteFill>
  );
};

/** Clipe do protótipo tools/video (abate em quatro câmeras). */
export const Abate = () => (
  <AbsoluteFill style={{ background: COR.preto }}>
    {temClipe("abate") ? (
      <>
        <Video src={staticFile("clips/abate.mp4")} muted objectFit="contain" style={{ width: "100%", height: "100%" }} />
        <Som src="sfx/jet/missil.wav" em={74} vol={0.9} />
        <Som src="sfx/jet/flare.wav" em={78} />
        <Som src="sfx/jet/flare.wav" em={151} />
        <Som src="sfx/jet/explosao-ar.wav" em={280} vol={1} />
      </>
    ) : (
      <>
        <Cena src="art/tvt.jpg" />
        <Bloco>
          <Titulo linhas={["ABATIDO"]} tam={190} vermelha={0} />
        </Bloco>
        <Som src="sfx/jet/explosao-ar.wav" />
      </>
    )}
  </AbsoluteFill>
);

const Tecla = ({ nome, em, alt = 130 }: { nome: string; em: number; alt?: number }) => {
  const e = useEntrada(em, 8);
  const { u } = useQuadro();
  return <Img src={svg(`teclas/${nome}`)} style={{ height: alt * u, opacity: e, translate: `0 ${(1 - e) * 40 * u}px` }} />;
};

export const Controles = ({ kicker, titulo, linhas }: { kicker: string; titulo: string; linhas: Array<[teclas: string[], acao: string]> }) => {
  const { u, deitado } = useQuadro();
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" gap={deitado ? 22 : 46}>
        <Kicker>{kicker}</Kicker>
        <Titulo linhas={[titulo]} em={2} tam={130} />
        {linhas.map(([teclas, acao], i) => (
          <div key={acao} style={{ display: "flex", alignItems: "center", gap: 20 * u }}>
            {teclas.map((t) => (
              <Tecla key={t} nome={t} em={14 + i * 14} alt={deitado ? 90 : 130} />
            ))}
            <Texto em={18 + i * 14} tam={44}>{acao}</Texto>
          </div>
        ))}
      </Bloco>
      {linhas.map(([, acao], i) => (
        <Som key={acao} src="sfx/ui/click-001.wav" em={14 + i * 14} vol={0.8} />
      ))}
    </AbsoluteFill>
  );
};

export const Patentes = () => {
  const frame = useCurrentFrame();
  const { u, deitado } = useQuadro();
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" centro gap={44}>
        <Kicker>Sua carreira</Kicker>
        <Titulo linhas={["DE RECRUTA", "A BRIGADEIRO"]} em={2} tam={132} centro vermelha={1} />
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${deitado ? 10 : 5}, 1fr)`, gap: 16 * u, width: "100%" }}>
          {PATENTES.map((p, i) => {
            const e = interpolate(frame - 14 - i * 5, [0, 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return <Img key={p} src={staticFile(`ranks/${p}.png`)} style={{ width: "100%", height: 190 * u, objectFit: "contain", opacity: e, scale: String(1.6 - 0.6 * e) }} />;
          })}
        </div>
      </Bloco>
      {PATENTES.map((p, i) => (
        <Som key={p} src="sfx/ui/tick-002.wav" em={14 + i * 5} vol={0.9} />
      ))}
    </AbsoluteFill>
  );
};

export const Medalhas = () => {
  const frame = useCurrentFrame();
  const { u, deitado } = useQuadro();
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" centro gap={36}>
        <Titulo linhas={["50 MEDALHAS"]} tam={160} centro />
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${deitado ? 8 : 4}, 1fr)`, gap: 22 * u, width: "100%", maxWidth: deitado ? undefined : 800 * u }}>
          {MEDALHAS.map((m, i) => {
            const e = interpolate(frame - 8 - i * 3, [0, 9], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
            return <Img key={m} src={staticFile(`medals/${m}.png`)} style={{ width: "100%", opacity: e, scale: String(0.3 + 0.7 * e), rotate: `${(1 - e) * -25}deg` }} />;
          })}
        </div>
        <Texto em={30} centro>Abates, missões, frota, patentes e horas de voo</Texto>
      </Bloco>
      <Som src="sfx/jet/nivel-concluido.wav" em={8} vol={0.7} />
    </AbsoluteFill>
  );
};

/** Lista de promessas com ícone. */
export const Selos = ({ kicker, linhas, itens }: { kicker: string; linhas: string[]; itens: Array<[icone: string, texto: string]> }) => {
  const { u } = useQuadro();
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" gap={36}>
        <Kicker>{kicker}</Kicker>
        <Titulo linhas={linhas} em={2} tam={150} vermelha={linhas.length - 1} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 20 * u }}>
          {itens.map(([icone, texto], i) => (
            <Chip key={texto} icone={icone} em={20 + i * 10}>{texto}</Chip>
          ))}
        </div>
      </Bloco>
      {itens.map(([, texto], i) => (
        <Som key={texto} src="sfx/ui/confirmation-002.wav" em={20 + i * 10} vol={0.45} />
      ))}
    </AbsoluteFill>
  );
};

/** Mapa de São Paulo (dados OpenStreetMap/Copernicus, atribuição obrigatória). */
export const SaoPaulo = ({ kicker, linhas, texto }: { kicker: string; linhas: string[]; texto: string }) => {
  const { u, lado, base } = useQuadro();
  return (
    <AbsoluteFill>
      <CenaOuClipe clipe="sao-paulo" src="maps/sao-paulo.jpg" foco="center 34%" escuro={0.2} />
      <Bloco>
        <Kicker em={4}>{kicker}</Kicker>
        <Titulo linhas={linhas} em={6} tam={150} vermelha={linhas.length - 1} />
        <Texto em={16}>{texto}</Texto>
      </Bloco>
      <div style={{ position: "absolute", left: lado, bottom: base - 60 * u, fontFamily: UI, fontWeight: 500, fontSize: 22 * u, color: "#b9b9c0" }}>
        Mapa © OpenStreetMap contributors · relevo Copernicus DEM
      </div>
    </AbsoluteFill>
  );
};

export const HudExplicada = () => {
  const frame = useCurrentFrame();
  const { u, width, deitado } = useQuadro();
  const w = deitado ? width * 0.7 : width - 60 * u;
  const h = (w * 9) / 16;
  // Posições em fração da captura shots/hud.jpg (1600×900).
  const pontos: Array<[number, number, number, number, string]> = [
    [0.085, 0.34, 0.12, 0.22, "VELOCIDADE E MACH"],
    [0.795, 0.34, 0.12, 0.22, "ALTITUDE"],
    [0.88, 0.0, 0.12, 0.25, "RADAR"],
    [0.37, 0.0, 0.27, 0.11, "MISSÃO E TEMPO"],
    [0.45, 0.42, 0.13, 0.17, "PRÓXIMO ANEL"],
  ];
  const passo = 36;
  const i = Math.min(pontos.length - 1, Math.floor(Math.max(0, frame - 18) / passo));
  const [x, y, pw, ph, nome] = pontos[i]!;
  return (
    <AbsoluteFill>
      <Fundo />
      <Bloco onde="meio" centro gap={38}>
        <Kicker>HUD tático</Kicker>
        <div style={{ position: "relative", width: w, height: h, overflow: "hidden" }}>
          <Img src={staticFile("shots/hud.jpg")} style={{ width: w, height: h }} />
          <div style={{ position: "absolute", left: x * w, top: y * h, width: pw * w, height: ph * h, border: `${5 * u}px solid ${COR.quente}`, boxShadow: "0 0 0 2000px rgba(14,14,16,0.55)" }} />
        </div>
        <div style={{ fontFamily: DISPLAY, fontSize: 100 * u, color: COR.branco, letterSpacing: "0.04em" }}>{nome}</div>
      </Bloco>
      {pontos.map((p, n) => (
        <Som key={p[4]} src="sfx/transitions/bip.wav" em={18 + n * passo} vol={0.6} />
      ))}
    </AbsoluteFill>
  );
};

export const Contagem = () => {
  const frame = useCurrentFrame();
  const { u } = useQuadro();
  const n = Math.min(3, Math.floor(frame / 30));
  const f = frame - n * 30;
  return (
    <AbsoluteFill>
      <Cena src="art/titulo.jpg" escuro={0.6} />
      <Sequence layout="none">
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", display: "flex" }}>
          <div style={{ fontFamily: DISPLAY, fontSize: (n === 3 ? 230 : 520) * u, color: n === 3 ? COR.quente : COR.branco, scale: String(interpolate(f, [0, 9], [1.8, 1], { extrapolateRight: "clamp" })) }}>
            {["3", "2", "1", "DECOLE"][n]}
          </div>
        </AbsoluteFill>
      </Sequence>
      <Som src="sfx/transitions/contagem-3-2-1.wav" />
    </AbsoluteFill>
  );
};
