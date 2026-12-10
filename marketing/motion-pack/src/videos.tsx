// Os 8 vídeos do pack. Reordene, corte ou troque cenas aqui.
import type { Roteiro } from "./componentes";
import { Abate, Contagem, Controles, Desfile, Destaque, Esquadrilha, Gancho, Hangar, HudExplicada, Medalhas, Modo, Patentes, SaoPaulo, Selos, Trava } from "./cenas";
import { AERONAVES, MODOS } from "./dados";

const frota = `${AERONAVES.length} AERONAVES`;

export const VIDEOS: Array<{ id: string; titulo: string; capa: [kicker: string, linhas: string[], arte: string]; roteiro: Roteiro }> = [
  {
    id: "V01-Trailer",
    titulo: "O que é o Air Force Dashi",
    capa: ["O jogo", ["PILOTE UM", "CAÇA NO", "NAVEGADOR"], "art/titulo.jpg"],
    roteiro: {
      musica: "afd-combate",
      inicioMusica: 20,
      passos: [
        { s: 2.6, el: <Gancho arte="art/titulo.jpg" kicker="Sem download" linhas={["PILOTE UM", "CAÇA NO", "NAVEGADOR"]} /> },
        { s: 3.2, el: <Esquadrilha ids={["f22", "su57", "rafale"]} kicker="Escolha o seu" linhas={[frota]} /> },
        { s: 3.2, el: <Destaque tela="shots/hud.jpg" kicker="Voo de verdade" linhas={["HUD", "TÁTICO"]} texto="Radar, trava, flares e três câmeras" /> },
        { s: 3, el: <Destaque tela="shots/cockpit.jpg" kicker="Primeira pessoa" linhas={["ENTRE NA", "CABINE"]} texto="Glass cockpit com 3 telas" /> },
        { s: 3, el: <SaoPaulo kicker="Cenário real" linhas={["SÃO PAULO", "EM 1:1"]} texto="Voe sobre a cidade" /> },
        { s: 3, el: <Gancho arte="art/tvt.jpg" kicker="Multiplayer" linhas={["4 VS 4", "ONLINE"]} texto="Times, abates e placar ao vivo" /> },
        { s: 3, el: <Selos kicker="Do seu jeito" linhas={["SEM PAY", "TO WIN"]} itens={[["sem-pay-to-win", "A LOJA SÓ VENDE VISUAL"], ["frota", "CAÇAS SE CONQUISTAM"], ["navegador", "ABRIU, JOGOU"]]} /> },
      ],
    },
  },
  {
    id: "V02-Modos",
    titulo: "Os 6 modos de jogo",
    capa: ["Modos de jogo", ["6 FORMAS", "DE VOAR"], "art/ataque.jpg"],
    roteiro: {
      musica: "cc0-high-energy",
      passos: [
        { s: 2.4, el: <Gancho arte="art/checkpoint.png" kicker="Qual é o seu?" linhas={["6 FORMAS", "DE VOAR"]} /> },
        ...MODOS.map((m, i) => ({ s: 3.2, el: <Modo key={m.nome} i={i} /> })),
      ],
    },
  },
  {
    id: "V03-Frota",
    titulo: "A frota",
    capa: ["Hangar", ["QUAL CAÇA", "É O SEU?"], "jets/su57.png"],
    roteiro: {
      musica: "cc0-campo-de-batalha",
      inicioMusica: 17,
      volume: 0.45,
      passos: [
        { s: 2.4, el: <Esquadrilha ids={["f22", "f14", "gripen"]} kicker="Comenta o seu favorito" linhas={["QUAL CAÇA", "É O SEU?"]} /> },
        { s: (AERONAVES.length * 20) / 30, el: <Desfile quadros={20} /> },
        { s: 4, el: <Hangar /> },
      ],
    },
  },
  {
    id: "V04-SaoPaulo",
    titulo: "Voe sobre São Paulo",
    capa: ["Mapa real", ["VOE SOBRE", "SÃO PAULO"], "maps/sao-paulo.jpg"],
    roteiro: {
      musica: "afd-menu",
      inicioMusica: 18,
      passos: [
        { s: 2.8, el: <SaoPaulo kicker="Olha de cima" linhas={["RECONHECE", "ESSA CIDADE?"]} texto="Acha um ponto que você conhece?" /> },
        { s: 3.4, el: <SaoPaulo kicker="Escala 1:1" linhas={["SÃO PAULO", "DE VERDADE"]} texto="Relevo, rios, ruas e prédios gerados de dados reais" /> },
        { s: 3.2, el: <Esquadrilha ids={["gripen", "f16", "typhoon"]} kicker="No seu caça" linhas={["RASANTE", "NA CIDADE"]} /> },
        { s: 3.6, el: <Selos kicker="Em São Paulo" linhas={["TRÊS", "JEITOS"]} itens={[["modo-voo-livre", "VOO LIVRE"], ["modo-checkpoint", "CHECKPOINT"], ["modo-ataque", "ATAQUE"]]} /> },
      ],
    },
  },
  {
    id: "V05-Combate",
    titulo: "Combate aéreo",
    capa: ["Combate", ["TRAVOU.", "DISPAROU."], "art/tvt.jpg"],
    roteiro: {
      musica: "afd-combate",
      inicioMusica: 40,
      volume: 0.4,
      passos: [
        { s: 2.8, el: <Trava /> },
        // 11 s: para antes da cartela que o próprio clipe tem no fim.
        { s: 11, el: <Abate />, limpa: true },
        { s: 3.6, el: <Controles kicker="Pra não virar o próximo" titulo="DEFENDA-SE" linhas={[[["x"], "Solta flares"], [["f"], "Tonneau"], [["shift"], "Pós-combustor"]]} /> },
        { s: 3, el: <Gancho arte="art/tvt.jpg" kicker="Chama o esquadrão" linhas={["TIME VS", "TIME"]} texto="4 contra 4, online" /> },
      ],
    },
  },
  {
    id: "V06-Carreira",
    titulo: "Patentes, medalhas e missões",
    capa: ["Progressão", ["DE RECRUTA", "A BRIGADEIRO"], "art/antidrone.png"],
    roteiro: {
      musica: "cc0-high-energy",
      inicioMusica: 30,
      passos: [
        { s: 4, el: <Patentes /> },
        { s: 3.6, el: <Medalhas /> },
        { s: 3.4, el: <Destaque tela="shots/carreira.jpg" kicker="Todo dia tem missão" linhas={["OPERAÇÕES", "DIÁRIAS"]} texto="E semanais, com ranking e temporada" /> },
        { s: 3.4, el: <Destaque tela="shots/hangar.jpg" kicker="Hangar" linhas={["DEIXE COM", "A SUA CARA"]} chips={["SKINS", "EMBLEMAS", "DECALQUES"]} /> },
        { s: 3.2, el: <Selos kicker="Jogo justo" linhas={["SEM PAY", "TO WIN"]} itens={[["sem-pay-to-win", "A LOJA SÓ VENDE VISUAL"], ["medalha", "CRÉDITOS SE GANHAM JOGANDO"]]} /> },
      ],
    },
  },
  {
    id: "V07-HUD",
    titulo: "Como ler a HUD",
    capa: ["Tutorial", ["ENTENDA", "A SUA HUD"], "art/checkpoint.png"],
    roteiro: {
      musica: "cc0-invasao",
      volume: 0.35,
      passos: [
        { s: 2.4, el: <Gancho arte="art/checkpoint.png" kicker="Tutorial rápido" linhas={["ENTENDA", "A SUA HUD"]} texto="Salva pra consultar depois" /> },
        { s: 6.8, el: <HudExplicada /> },
        { s: 3.2, el: <Destaque tela="shots/cockpit.jpg" kicker="Tecla espaço" linhas={["TRÊS", "CÂMERAS"]} texto="Perseguição, traseira e cabine" /> },
        { s: 3.2, el: <Destaque tela="shots/pausa.jpg" kicker="Tecla Esc" linhas={["MAPA", "TÁTICO"]} texto="Pause e planeje o próximo passe" /> },
      ],
    },
  },
  {
    id: "V08-Controles",
    titulo: "Aprenda a voar em 20 segundos",
    capa: ["Primeiro voo", ["APRENDA", "A VOAR"], "art/voo_livre.jpg"],
    roteiro: {
      musica: "cc0-luta-rapida",
      volume: 0.4,
      passos: [
        { s: 2.4, el: <Gancho arte="art/voo_livre.jpg" kicker="Primeiro voo" linhas={["APRENDA", "A VOAR EM", "20 SEGUNDOS"]} /> },
        { s: 4.4, el: <Controles kicker="Passo 1" titulo="PILOTAR" linhas={[[["w", "s"], "Subir e descer"], [["a", "d"], "Rolar e curvar"], [["shift"], "Acelerar"], [["e"], "Frear"]]} /> },
        { s: 4.4, el: <Controles kicker="Passo 2" titulo="COMBATER" linhas={[[["mouse"], "Atirar"], [["r"], "Trocar arma"], [["x"], "Flares"], [["f"], "Tonneau"]]} /> },
        { s: 3.2, el: <Controles kicker="Passo 3" titulo="ENXERGAR" linhas={[[["espaco"], "Trocar câmera"], [["c"], "Olhar pra trás"], [["esc"], "Mapa tático"]]} /> },
        { s: 3.4, el: <Contagem /> },
      ],
    },
  },
];
