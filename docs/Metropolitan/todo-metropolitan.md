# To-do do Metropolitan (Mapa 02)

**Atualizado em:** 2026-12-03 (B8: funções de terreno recebem o mapa; B16 nova: ruas e rodovias; B2 a B14 implementados, falta voo)
**Plano de referência:** [`mapa-02-metropolitan-v1.md`](mapa-02-metropolitan-v1.md) (decisões Q1 a Q27, ordem de trabalho no §6)
**Mapa em escala real:** [`mapa-metropolitan.svg`](mapa-metropolitan.svg)

Este arquivo lista o que já foi feito e o que falta, tarefa por tarefa. Cada tarefa diz o que fazer, onde mexer, como testar e quando está pronta. Marque `[x]` ao concluir e registre no §9 (Histórico) do plano.

---

## Como rodar e testar (vale para todas as tarefas)

| Para quê | Comando |
| --- | --- |
| Jogo no navegador | `npm run dev` (Vite em `http://127.0.0.1:5173`) |
| API de economia (evita os erros 500 em `/me` e `/auth/guest`) | `npm run api` (porta 8787), em outro terminal |
| Typecheck de todo o monorepo | `npm run typecheck` |
| Testes do núcleo (vitest) | `npm run test -w @afd/game-core` |
| Build de produção da web | `npm run build -w @afd/web` |
| Regenerar terreno e zoneamento | `node tools/metropolitan/build-terrain.mjs`, depois copiar `heightmap_2049.u16.gz`, `zoning_2049.u8.gz` e `zoning_preview.png` de `assets/maps/metropolitan/` para `apps/web/public/maps/metropolitan/` |
| Regenerar o mapa SVG | `npx tsx tools/metropolitan/export-map-svg.mts` |

**Teste em voo:** no menu, escolha **Metropolitan (em construção)** e o modo **Voo livre**. A partida é em cruzeiro a 2.200 m, 4 km antes da pista oeste do aeroporto, com o nariz para o sul (Downtown). Quando o terreno mudar, recarregue com **Ctrl+Shift+R**, para o navegador não usar o terreno antigo do cache.

**Eixos:** +x é leste, +z é sul. As coordenadas abaixo estão em metros.

### Coordenadas de referência

| Ponto | x | z |
| --- | --- | --- |
| Partida (2.200 m) | -1.659 | -18.766 |
| Centro do aeroporto | -859 | -13.266 |
| Cruzamento central da Downtown | -400 | -5.000 |
| Ponte oeste (pênsil) | -5.040 | -5.000 |
| Ponte leste (arco) | 4.390 | -5.000 |
| Ponte do porto (estaiada) | 14.001 | 1.048 |
| Cais do porto | 19.990 | -7.200 a 200 |
| Estádio | 2.000 | 13.900 |

---

## Parte A: o que já foi feito

### [x] A1. Contrato de mapa (`MapDefinition`), passo 1

- **O que foi feito:** os dados do Pacific saíram das constantes e foram para `packages/game-core/src/world/pacificMap.ts`, com o tipo em `world/mapDefinition.ts`. Nenhum valor do Pacific mudou.
- **Como testar:** `npm run test -w @afd/game-core` (inclui `pacificMap.test.ts`). Em voo, o Pacific continua igual ao de antes.
- **Ficou pendente:** os campos de aeroporto, máscara, slots e pontes no contrato (tarefa B8).

### [x] A2. Terreno 2049² e zoneamento, passo 2

- **O que foi feito:**
  - `tools/metropolitan/build-terrain.mjs` gera o heightmap (uint16, 0 a 200 m) e o zoneamento (códigos 0 a 8) a partir de `assets/maps/metropolitan/zoning_polygons.json`.
  - O mundo é um círculo de 29 km de raio, com o layout no quadrado de 40 × 40 km.
  - Cada região tem um platô plano, e as margens descem até o terreno natural numa faixa de 200 m.
  - O carregamento no navegador está em `MetropolitanTerrainLoader.ts`, já corrigido para o gzip que o Vite entrega (commit `f56e328`).
- **Como testar:**
  - `metroGrid.test.ts` e `metropolitanTerrain.test.ts`.
  - Abrir `assets/maps/metropolitan/zoning_preview.png`.
  - Em voo, o terreno carrega sem "Failed to fetch" no console.

### [x] A3. Protótipo de voo entre torres, passo 3

- **O que foi feito:** teste 0 (chão plano) e teste 1 (terreno real) em `MetropolitanTestWorld`. Você aprovou o voo entre torres de 200 e 450 m (critério Q18).
- **Como testar:** voar baixo entre os ícones da Downtown, sem aviso de altitude indevido e sem colisão inesperada.

### [x] A4. Downtown em blockout, passo 4 (segunda passada)

- **O que foi feito:** `world/metroDowntown.ts` gera 400 volumes num raio de 2,8 km a partir de (-400, -5000):
  - 5 ícones de 260 a 450 m;
  - 50 torres de 80 a 199 m;
  - 200 prédios médios e 145 baixos;
  - ruas de 70 m e avenidas principais de 150 m.
- **Como testar:** `metroDowntown.test.ts` (10 testes). Em voo, passar pela avenida z = -5000.
- **Ficou pendente:** validar a silhueta a 3,6 km (tarefa B1).

### [x] A5. Aeroporto em blockout, passo 5

- **O que foi feito:** `world/metroAirport.ts`, com:
  - 2 pistas de 3.000 × 60 m, separadas 1,6 km, com taxiways e ligações;
  - pátio de 1.040 × 1.800 m e terminal de 1.000 m;
  - torre de controle de 82 m;
  - 3 hangares e 2 galpões de manutenção;
  - marcações de eixo e de cabeceira.

  A partida fica alinhada com a pista oeste (Q15).
- **Como testar:** `metroAirport.test.ts` (8 testes). Em voo, a pista oeste aparece logo à frente na partida.

### [x] A6. Porto (Harbor) em blockout, passo 6, validado em voo

- **O que foi feito:** `world/metroHarbor.ts`, com:
  - cais de 200 m e pátio de 1 km;
  - 4 píeres de 650 m, com 16 guindastes e 4 navios;
  - 108 pilhas de contêineres e 7 armazéns.

  A foto de referência está em `referencias/harbor.jpg`.
- **Como testar:** `metroHarbor.test.ts` (8 testes). Em voo, seguir para leste até a costa reta em x ≈ 20 km.

### [x] A7. Coastal com estádio, passo 7

- **O que foi feito:** `world/metroCoastal.ts`.
  - **Estádio** em (2000, 13900): oval de 28 segmentos girados com 42 m de altura, cobertura, campo de 105 × 68 m, praça e 4 torres de luz de 70 m.
  - **Orla** de 14 km seguindo a costa real: areia de 80 m, avenida de 30 m e 87 resorts de 30 a 90 m.
  - O render e a colisão passaram a aceitar volumes girados (`yaw`).
- **Como testar:** `metroCoastal.test.ts` (6 testes). Em voo, seguir para o sul passando pela Downtown até o mar.

### [x] A8. Canais, 3 pontes e percurso de 12 portais, passo 8 (primeira passada)

- **O que foi feito:**
  - **Canais:** o gerador de terreno corta canais de 400 m nas divisas Residential ↔ Downtown, Downtown ↔ Financial e Harbor ↔ Coastal. O canal do porto sai no mar a leste.
  - **Pontes:** `world/metroBridges.ts` monta a pênsil (oeste), a em arco (leste) e a estaiada (porto), com tabuleiro de 36 m, rampas de ~7%, pilares e colisão suave (Q10). São 204 peças.
  - **Percurso:** `buildMetroCheckpoint` gera 12 portais de raio 45 m, entre 160 e 400 m, da pista oeste até o pátio do porto. São 44,6 km, com no máximo 80° de curva entre portais.
  - **No teste 0:** os portais aparecem em voo livre e acendem em sequência (`isThroughGate`, extraído do `CheckpointCourse`).
- **Como testar:**
  - `metroBridges.test.ts` (10 testes): pontes sobre a água certa, rampas no chão, canal ligado ao mar, nada encostando nos outros blockouts, portais livres de qualquer volume e curvas de no máximo 100°.
  - Em voo: seguir a rota pelo SVG e passar pelos 12 portais.

### [x] A9. Mapa de referência em SVG

- **O que foi feito:** `tools/metropolitan/export-map-svg.mts` gera `mapa-metropolitan.svg` em escala real (1 unidade = 1 m), direto dos dados do jogo. Mostra:
  - as regiões e os canais;
  - as curvas de nível a cada 20 m;
  - todas as superfícies e todos os volumes;
  - as pontes, a rota e os portais com altitude;
  - a legenda e a escala.
- **Como testar:** abrir o SVG no navegador e passar o mouse num volume ou num portal para ver a altura. Regenerar a cada fase.

### [x] A10. Mapa no menu

- **O que foi feito:** a entrada `MapId.METROPOLITAN` em `world/maps.ts`, chamada "Metropolitan (em construção)", só com voo livre.
- **Como testar:** `maps.test.ts` e o menu de seleção de mapa.

---

## Parte B: o que falta

A ordem abaixo é a recomendada. As tarefas marcadas como **decisão** precisam de uma resposta sua antes de começar.

### [x] B1. Validações em voo pendentes

- **Contexto:** os passos 4, 7 e 8 têm testes automáticos verdes, mas só o porto foi validado em voo.
- **Validado em voo (2026-11-27):** aprovado nos quatro itens — Downtown legível e simétrica a 3,6 km; estádio e orla sem objeto flutuando ou enterrado e resorts alinhados à costa; pontes com rampas sem degrau, 45 m livres sob o tabuleiro do porto e colisão suave não pegando o jato acima; os 12 portais acendem na ordem e resetam 6 s após o último.
- **O que fazer:** voar e conferir:
  1. A Downtown legível a 3,6 km, sem corte assimétrico (§8 do plano).
  2. O estádio e a orla: nada flutuando nem enterrado e resorts alinhados com a costa.
  3. As pontes:
     - rampas sem degrau estranho;
     - possibilidade de passar por baixo do tabuleiro do porto (45 m livres);
     - a colisão suave não pegando o jato acima das pontes.
  4. O percurso: os 12 portais na ordem, cada um acendendo ao passar e todos resetando 6 s depois do último.
- **Como testar:** em voo livre, usando o SVG como guia. Anote o que não ficou bom.
- **Pronto quando:** você aprovar cada item. Registrar "validado em voo" no §6 do plano.

### [ ] B2. Teto de instâncias (Q14), **decisão**

- **Contexto:** a Q14 fixou 430 instâncias na janela de streaming. O mapa já tem 930 volumes, todos num único `InstancedMesh`, ou seja, uma chamada de desenho. Ainda faltam 4 regiões, e duas delas são enormes (Residential e Industrial, com cerca de 170 km² cada).
- **O que fazer:**
  1. Medir no HUD de desempenho: FPS, tempo de quadro e draw calls na partida, sobre a Downtown e no meio do percurso.
  2. Escolher entre:
     - manter tudo carregado e subir o teto;
     - fazer streaming por setor de 4 × 4 km (Q9);
     - fazer corte por distância com HLOD (tarefa B9).
  3. Atualizar a Q14 e o §4.7 do plano.
- **Como testar:** as medições acima, nos perfis de qualidade Low, Med e Ultra.
- **Pronto quando:** houver um teto novo escrito no plano, com a medição que o justifica.

- **Decisão (2026-12-02):** streaming por setor de 4 × 4 km com HLOD nos setores distantes.
- **Progresso (2026-12-02):** implementado em `world/metroSectors.ts` (setores, janela 3 × 3, histerese de 500 m, HLOD por setor) e `MetropolitanCityStream.ts` (4 malhas instanciadas reabastecidas só quando o setor central muda). Tetos: 2.000 instâncias na janela, 600 no HLOD, 2.500 árvores na janela. Pior janela nos dados: 1.217 volumes e 2.114 árvores. Teste em `metroRegions.test.ts`. **Falta:** medir FPS, tempo de quadro e draw calls em voo (Low, Med e Ultra) e escrever o número final na Q14.

### [x] B3. Modo CheckPoint completo no Metropolitan

- **Contexto:** os 12 portais já existem e acendem, mas sem tempo, HUD, vitória, derrota nem recompensa. Hoje o `CheckpointCourse` só gera percursos procedurais por nível (Pacific).
- **O que fazer:**
  1. Em `missions/CheckpointCourse.ts`, adicionar um início com portais fixos, por exemplo `startFixed(gates, timeLimit)`, reaproveitando o `tick` e o `isThroughGate`.
  2. Em `world/maps.ts`, liberar `PlayMode.CHECKPOINT` no Metropolitan.
  3. Em `FlightScene.ts`, no ramo `metroTest`:
     - usar `buildMetroCheckpoint` no lugar dos níveis do Pacific;
     - ligar o HUD de portal e de tempo já existente;
     - tirar os portais de enfeite do `MetropolitanTestWorld` enquanto o modo estiver ativo.
  4. Definir o tempo limite medindo um voo real. Partida mais percurso dão cerca de 50 km; somar uma margem de cerca de 30%.
  5. Recompensa: conferir como a economia (`packages/economy`) valida o CheckPoint do Pacific e criar a entrada do Metropolitan no servidor. O cliente nunca é fonte da verdade.
- **Como testar:**
  - Teste unitário do `startFixed`: passar pelos 12 portais termina em WIN, e o tempo esgotado termina em FAIL com o motivo `TIME`.
  - Em voo: escolher Metropolitan e CheckPoint, completar o percurso, ver o resultado e a recompensa creditada pela API.
- **Pronto quando:** o percurso puder ser completado e perdido, com o resultado validado pelo servidor.
- **Progresso (2026-11-27):** implementado. `CheckpointCourse.startFixed(gates, timeLimit)` reaproveita o `tick` e o `restart`; `maps.ts` libera `PlayMode.CHECKPOINT` no Metropolitan; `FlightScene` parte a 400 m e usa `METRO_CHECKPOINT_TIME_LIMIT = 210 s` (12 portais, ~50 km); `MetropolitanTestWorld` expõe os portais e esconde o curso de enfeite enquanto o modo está ativo; `Gameplay` não desbloqueia níveis do Pacific, não mostra "próximo nível" e envia `mapId: "metropolitan"` na recompensa; o servidor limita `timeLeftSec` a 210 s antes do bônus e do ranking. Testes verdes: `startFixed` (WIN, FAIL/TIME, restart, curso vazio), mapa aceitando CheckPoint, clamp da economia; `typecheck` e `build` limpos; API e2e creditou 170 e gravou 3100 no ranking. **Aprovado pelo usuário em 2026-11-27** para seguir.

### [ ] B4. Borda circular, aviso e nuvens (Q20, Q23, Q25 e Q26)

- **Contexto:** hoje o jato pode passar dos 29 km sem aviso nenhum. Só a Arena tem contenção (`jet.containBox`).
- **O que fazer:**
  1. Em game-core, criar uma função pura de intensidade do aviso: 0 até `R - 2 km` e 1 na borda, com curva suave.
  2. Em `JetSimulation`, criar uma contenção circular no estilo do `containBox`, que vira o jato de volta perto de R.
  3. No HUD, mostrar o aviso de retorno, cada vez mais forte com a intensidade.
  4. No render, criar uma faixa de nuvens no anel entre `R - 2 km` e R, sem colisão e sem bloquear a visão (Q23). Usar como base a regra de borda da Arena e o `CloudField`.
- **Como testar:**
  - Teste unitário da curva de intensidade (0, meio e 1) e da contenção: o jato nunca sai do círculo.
  - Em voo: ir para o leste além do porto até a borda; o aviso aparece a 2 km e as nuvens entram aos poucos.
- **Pronto quando:** não der para sair do mundo, e o aviso e as nuvens funcionarem.
- **Progresso (2026-11-27):** implementado. `world/boundary.ts` calcula a intensidade do aviso (0 até R − 2 km, smoothstep até 1 na borda); `JetSimulation.containCircle` vira o nariz para dentro e trava a posição no círculo; `FlightScene` aplica só no Metropolitan e publica `edgeWarn`; o HUD mostra "LIMITE DO MAPA" e "RETORNE" com opacidade crescente; `CloudField` ganhou `ring` (posições absolutas, sem reciclagem) e o Metropolitan cria uma faixa fixa de 48 nuvens entre R − 2 km e R. Testes: curva de intensidade (0, meio, 1, borda), contenção circular (nunca sai de R, nariz volta), 157 testes verdes; typecheck e build limpos. **Falta a validação em voo:** ir a leste até a borda e conferir aviso, nuvens e retorno.

### [ ] B5. Alerta de proximidade das torres (Q2) e auto pull só pelo terreno (§4.2)

- **Contexto:** a Q2 diz que os avisos de altitude medem só o terreno e que as torres geram apenas um alerta de proximidade. Não achei esse alerta no código, e o voo aprovado no passo 3 não o testou.
- **O que fazer:**
  1. Confirmar que o aviso de altitude e o auto pull usam só `world.sampleFloor` (terreno), nunca o topo de prédio.
  2. Criar o alerta de proximidade: usando `buildings.getCollisionAabbs(origin, raio)`, avisar quando o jato estiver a menos de cerca de 150 m de um volume à frente, sem travar o jogador.
  3. Criar o som e o indicador do alerta no HUD.
- **Como testar:**
  - Teste unitário da detecção: volume à frente a 100 m alerta; volume atrás não alerta.
  - Em voo: passar rente a um ícone da Downtown e ver o alerta, sem auto pull.
- **Pronto quando:** o alerta for claro e o voo entre torres continuar aprovado (Q18).

- **Decisão (2026-12-02):** disparo por tempo até o impacto.
- **Progresso (2026-12-02):** confirmado que o aviso de altitude e o auto pull usam só o terreno (`solidFloor` → `sampleFloor`). `world/proximity.ts` lança um raio na direção da velocidade contra as caixas de colisão: atenção a 4 s, alerta a 2,5 s, sem mexer no controle. HUD "OBSTÁCULO À FRENTE" / "OBSTÁCULO · DESVIE" e um bipe duplo diferente do de altitude. Testes em `proximity.test.ts`. **Falta:** passar rente a um ícone em voo.

### [ ] B6. Regiões 5 a 8, passo 9

Cada região segue o mesmo molde das anteriores:

1. Criar um módulo `world/metro<Região>.ts` determinístico.
2. Escrever o teste `metro<Região>.test.ts` contra o terreno real, cobrindo:
   - todo canto de volume dentro da região;
   - ruas livres;
   - sem sobreposição com pontes, rampas e canais;
   - orçamento da região;
   - determinismo.
3. Exportar no `index.ts`.
4. Adicionar a cor do tipo novo em `MetropolitanBlockoutMesh.ts`.
5. Ligar no `warm()` do `MetropolitanTestWorld`.
6. Regenerar o SVG.
7. Escrever o passo no plano.
8. Fazer commit e push.

Depende da decisão B2, porque as regiões grandes não cabem no teto atual.

- [ ] **B6.1 Financial District** (laranja, 39 km², platô de 10 m, entre o canal leste e o Harbor)
  - **O que fazer:** escritórios densos de 60 a 200 m (só a Downtown passa de 200 m, Q1), quadras regulares e uma praça corporativa. Deixar livre a cabeceira da ponte leste e o corredor do percurso (portal 8 a 230 m).
  - **Como testar:** os testes do molde. Em voo, entre a ponte leste e o portal 8.
- [ ] **B6.2 Residential District** (amarelo, 177 km², platô de 14 m, a oeste da Downtown)
  - **O que fazer:** bairros de casas e prédios de 3 a 12 andares, com densidade caindo para longe do canal. Deixar livre a cabeceira da ponte oeste e os portais 2 a 4 (260 a 330 m).
  - **Como testar:** os testes do molde. Em voo, a partida passando pelos portais 2 a 4.
- [ ] **B6.3 Industrial Zone** (marrom, 167 km², platô de 7 m, a nordeste)
  - **O que fazer:** galpões, fábricas, silos, chaminés e pátios de ferrovia ligados ao porto.
  - **Como testar:** os testes do molde. Em voo, a nordeste do aeroporto.
- [ ] **B6.4 Green Zone** (verde, 223 km², colinas até 140 m, a sudoeste)
  - **O que fazer:** parque e floresta (árvores instanciadas, não prédios), lagos e trilhas. Nada em encosta íngreme: medir a inclinação pelo heightmap.
  - **Como testar:** os testes do molde, mais o teste de inclinação máxima sob cada objeto. Em voo, sobre as colinas a sudoeste.

- **Progresso (2026-12-02):** as 4 regiões estão em blockout, com testes do molde em `metroRegions.test.ts` e cores no render. Financial 437, Residential 1.111, Industrial 679 volumes e 189 trilhos, Green 3.035 tufos, 33 lagos e 5 trilhas. Tudo junto em `world/metroCity.ts`; o `MetropolitanWorld` carrega pelo streaming da B2. SVG regenerado. **Falta:** validar cada região em voo (tabela da B15).

### [ ] B7. Passada de detalhe do porto e da ponte estaiada

- **Contexto:** a ponte do porto tem só pilones, sem estais. O porto segue o layout, ainda não a foto `referencias/harbor.jpg`.
- **O que fazer:**
  1. Estais: adicionar `pitch` ao `MetroBuilding`, ou desenhar os cabos com uma geometria de linhas em leque partindo de cada pilone.
  2. Porto, conforme a foto:
     - quebra-mares;
     - guindastes STS vermelhos e azuis;
     - mais berços;
     - ferrovia no pátio;
     - armazéns em fileira.
- **Como testar:** atualizar `metroHarbor.test.ts` (quebra-mar no mar, guindaste no cais). Em voo, comparar com a foto lado a lado.
- **Pronto quando:** você validar comparando com a foto.

- **Decisão (2026-12-02):** estais como linhas.
- **Progresso (2026-12-02):** `buildBridgeStays` gera 72 estais em leque (9 por lado de cada perna de torre), desenhados como uma `LineSegments`, sem colisão. Porto: 2 quebra-mares no mar com vão de 700 m, 3 berços no cais com navio e 2 guindastes cada, guindastes vermelhos e azuis, ramal ferroviário atrás do pátio ligado à linha de carga. **Falta:** comparar com a foto em voo.

### [ ] B8. Metropolitan como mapa de verdade (`MapDefinition` completo, §5)

- **Contexto:** hoje o Metropolitan roda dentro de um "mundo de teste" e de um ramo especial do `FlightScene`, e as funções de terreno ainda leem o mapa ativo fixo.
- **O que fazer:**
  1. Completar o contrato com aeroporto, máscara, slots e pontes.
  2. Passar o mapa como parâmetro nas funções de terreno.
  3. Trocar o ramo `metroTest` por um mundo Metropolitan que siga a mesma interface do Pacific.
  4. Tirar o "(em construção)" do nome quando as regiões estiverem aprovadas.
- **Como testar:** todos os testes do núcleo, mais o Pacific e a Arena sem regressão em voo.
- **Pronto quando:** não houver mais `metroTest` no `FlightScene`.

- **Decisão (2026-12-02):** tirar o "(em construção)" só depois que todas as regiões passarem na B15.
- **Progresso (2026-12-02):** `world/mapRuntime.ts` descreve partida, altitude inicial, borda, alerta e CheckPoint fixo de cada mapa. O `FlightScene` não tem mais `metroTest`; o mundo virou `MetropolitanWorld` (arquivo renomeado).
- **Progresso (2026-12-03):** as funções de terreno recebem o mapa como parâmetro (`map: MapDefinition`, com o Pacific como padrão): `sampleHeight`, `sampleHeight01`, `sampleRegion`, `solidFloor`, `isInsideMap`, a grade de chunks (`worldToChunk`, `chunkInMap`, `chunkOrigin`, `neededChunks`, `neededChunksLookahead`, `sortChunksByPriority`, `approachCorridorChunks`, `chunkCenterDistance`), `generateChunkMesh`, `gatherBuildings`, `buildPlaces` e `radarCoastPolys`. O contrato ganhou `airbase` (opcional), e a `sampleRegion` e os prédios procedurais não leem mais o `AIRBASE` fixo. O `WorldSystem` é dono do mapa e o repassa para `TerrainStreamer`, `BuildingField`, `CityHlod`, `VegetationField` e `HorizonSilhouette`. O worker de chunks recebe o `mapId` e resolve o mapa em `terrainMapById`. O `MapRuntime` ganhou `terrain` (o Pacific aponta para `PACIFIC_MAP`; a Arena e o Metropolitan têm terreno próprio). Testes em `mapParam.test.ts` (241 testes verdes), typecheck e build limpos, worker conferido no navegador. **Falta:** voar no Pacific e na Arena para confirmar que nada mudou, e tirar o "(em construção)" depois da B15.

### [ ] B9. Streaming, HLOD e corte por distância (§4.4)

- **Contexto:** `CityHlod` e `gatherBuildings` cortam por ordem de laço, e a silhueta some de um lado só. O Metropolitan carrega todos os volumes de uma vez.
- **O que fazer:**
  1. Trocar o corte por ordem fixa por um corte por distância ou por amostragem espaçada.
  2. Para o Metropolitan, aplicar a escolha da B2 (setores de 4 × 4 km ou HLOD) e manter a silhueta das regiões distantes.
- **Como testar:**
  - Teste unitário: com mais candidatos que `MAX`, os escolhidos são os mais próximos, distribuídos dos dois lados.
  - Em voo: girar 360° a 3,6 km da Downtown, sem lado faltando.
- **Pronto quando:** a silhueta estiver simétrica e a medição couber no teto da B2.

- **Progresso (2026-12-02):** `gatherBuildings` e `CityHlod` percorrem as células da mais perto para a mais longe, então o teto corta o anel de fora por igual (teste em `chunkGather.test.ts`). No Metropolitan, a escolha da B2 está aplicada. **Falta:** girar 360° a 3,6 km da Downtown em voo.

### [ ] B10. Slots de publicidade, preparo técnico (passo 10, Q4 e §4.6)

- **O que fazer:**
  1. Montar a tabela de slots: tipo, superfície, tamanho e campo `premium` (painéis da Downtown, naming rights do estádio).
  2. Criar um atlas de anúncios com offset de UV por instância, sem um material por marca.
  3. Usar só marcas fictícias (parecer §4.6).
- **Como testar:**
  - Teste unitário: cada slot cabe na fachada do volume a que pertence.
  - Em voo: os painéis aparecem na Downtown e no estádio, e as draw calls não sobem por marca.
- **Pronto quando:** os slots estiverem prontos sem venda ativa, e o orçamento estiver medido.

- **Decisão (2026-12-02):** 8 marcas fictícias de placeholder, para você aprovar.
- **Progresso (2026-12-02):** `world/metroAds.ts` com 44 slots (4 faces de cada ícone, premium; 20 torres mais altas; 4 naming rights no estádio) e `MetroAdPanels.ts` com atlas em canvas e offset de UV por instância (uma chamada de desenho para todas as marcas). Testes em `metroAds.test.ts`. **Falta:** aprovar as marcas e ver os painéis em voo.

### [ ] B11. Tráfego aéreo em silhuetas (passo 11, Q21)

- **O que fazer:** ligar o `AirTraffic` (`game-render/src/world/AirTraffic.ts`) no `MetropolitanTestWorld`, com rotas de pouso e decolagem nas duas pistas. Só silhuetas distantes, sem interação e sem radar.
- **Como testar:** em voo, ver aviões chegando e saindo do aeroporto ao longe. Conferir que eles não entram na colisão nem no radar.
- **Pronto quando:** os aviões estiverem visíveis e sem efeito no jogo.

- **Progresso (2026-12-02):** `world/metroTraffic.ts` e `MetroAirTraffic.ts`: 2 pousos na pista oeste e 2 decolagens na pista leste por ciclo de 300 s, fora da colisão e do radar. Testes em `metroTraffic.test.ts`. **Falta:** ver em voo.

### [ ] B12. Orçamento por região medido e fechado (passo 12, §4.7)

- **O que fazer:** medir FPS, draw calls e instâncias por região no cruzeiro e em voo baixo, e preencher uma tabela no plano. O teto é de 120 draw calls no cruzeiro (ideal 80), conforme `migracao-threejs-v1.md`.
- **Como testar:** o HUD de desempenho nos perfis Low, Med e Ultra, nos mesmos pontos de medição da B2.
- **Pronto quando:** todas as regiões couberem no teto e a tabela estiver no plano.

### [ ] B13. Fachadas (doc `fachadas-atlas-v1.md`, fases F0 a F4)

- **Contexto:** os blockouts são caixas de cor sólida. As fachadas entram depois que as regiões forem aprovadas.
- **O que fazer:** seguir as fases do doc de fachadas: F0 (janelas em metros), F1 (atlas e UV por instância), F2 (destruição com o mesmo atlas), F3 (horizonte) e F4 (landmarks e ads). Para a cidade vinda de CityJSON, ver `cidade-cityjson-atlas-v1.md` (fases C0 a C3).
- **Como testar:** os critérios de aceite de cada doc.

### [ ] B14. Refinos de terreno e zoneamento (§5)

- **O que fazer:**
  - Ajustar os contornos dos polígonos à imagem de layout, incluindo o contorno de ilha.
  - Suavizar o zigue-zague do canal Downtown ↔ Financial, perto de z = -6.000.
  - Revisar a forma quadrada da ocupação.
- **Como testar:**
  - Regenerar o terreno e rodar todos os testes: as regiões já construídas não podem perder pedaço.
  - Comparar o `zoning_preview.png` e o SVG com a imagem de layout.
- **Pronto quando:** você aprovar comparando com a imagem de referência.

- **Decisão (2026-12-02):** contorno orgânico de ilha.
- **Progresso (2026-12-02):** `build-terrain.mjs` regenerado: ilha num disco de 25,5 km com costa de ruído ±1,4 km, mesma área de terra, cais do Harbor reto em x = 20 km, costa preservada perto do estádio, canais oeste e leste com eixo suavizado. Binários copiados para `apps/web/public/maps/metropolitan/`. Todas as regiões e testes continuam verdes. Backup do terreno antigo fora do repositório. **Falta:** aprovar comparando com a imagem de layout (recarregar com Ctrl+Shift+R).

### [ ] B15. Aprovação final por região (§8 do plano)

Para cada região, conferir:

- O voo atravessa a região sem aviso de altitude indevido.
- A silhueta é legível a 3,6 km.
- O platô é plano, sem prédio em encosta.
- O orçamento está dentro do teto.
- A máscara bate com a imagem de referência.
- Não há costura na borda circular.

| Região | Voo | Silhueta | Platô | Orçamento | Máscara |
| --- | --- | --- | --- | --- | --- |
| Downtown | [x] | [x] | [x] | [ ] | [x] |
| Airport | [ ] | [ ] | [x] | [ ] | [x] |
| Harbor | [x] | [ ] | [x] | [ ] | [x] |
| Coastal | [x] | [ ] | [x] | [ ] | [x] |
| Financial | [ ] | [ ] | [ ] | [ ] | [ ] |
| Residential | [ ] | [ ] | [ ] | [ ] | [ ] |
| Industrial | [ ] | [ ] | [ ] | [ ] | [ ] |
| Green Zone | [ ] | [ ] | [ ] | [ ] | [ ] |

### [ ] B16. Ruas, avenidas e rodovias

- **Contexto (levantado em 2026-12-03):** quase não há malha viária desenhada.
  - **Ruas das quadras:** na Downtown (ruas de 70 m e avenidas de 150 m), na Financial, na Residential e na Industrial, as ruas são só o vão entre as quadras. Não há asfalto, faixa nem calçada. Os corredores já são mantidos livres pelos testes.
  - **O que já existe como superfície** (`MetroSlab`, sem colisão): a avenida da orla da Coastal (30 m, a única estrada desenhada), as taxiways e o pátio do aeroporto, a ferrovia de carga da Industrial até o porto e as 5 trilhas da Green Zone.
  - **Pontes:** as 3 têm tabuleiro de 36 m, mas nenhuma estrada chega ou sai delas.
  - O plano V1 nunca definiu uma malha viária, só "ruas largas" na Downtown.
- **Decisão pendente:**
  1. **Como desenhar:**
     - placas instanciadas (`MetroSlab` de tipo `road`), nítidas em voo baixo;
     - ou ruas pintadas no próprio terreno, por cor de vértice ou textura de zoneamento, que não geram geometria nova e ajudam no FPS, mas ficam menos nítidas de perto.
  2. **Traçado das rodovias entre regiões:** aeroporto → Downtown, Downtown → pontes oeste e leste, porto → Industrial.
- **O que fazer:**
  1. **Ruas das quadras:** gerar as ruas a partir da grade que cada região já usa (`metroDowntown.ts`, `metroFinancial.ts`, `metroResidential.ts`, `metroIndustrial.ts`), com as avenidas principais mais largas.
  2. **Rodovias:** traçar as vias principais entre regiões, com rampas até as cabeceiras das pontes, sem cruzar canais fora das pontes nem invadir o corredor do CheckPoint.
  3. **Render:** uma única malha instanciada para todas as ruas (ou a textura no terreno), para o custo em draw calls ficar fixo.
  4. **Depois, junto com as fachadas (B13):** asfalto, marcações de faixa e calçadas.
  5. Regenerar o SVG e registrar no plano.
- **Como testar:**
  - Testes do molde: toda rua sobre chão plano dentro da região, nenhuma rua sob um volume, rodovias ligadas às cabeceiras das pontes e sem atravessar canal fora delas. Determinismo.
  - Orçamento: as instâncias de rua dentro do teto da Q14, e as draw calls medidas (B12).
  - Em voo: as avenidas da Downtown legíveis a 3,6 km e as rodovias levando às pontes.
- **Pronto quando:** as regiões urbanas tiverem ruas visíveis, as pontes estiverem ligadas por rodovia e o FPS no Ultra não cair por causa delas.

- **Decisão (2026-12-03):** ruas pintadas no terreno (mais leves para o FPS); rodovias aeroporto → Downtown, Downtown → pontes oeste e leste, e porto → Industrial.
- **Progresso (2026-12-03):** implementado.
  - **Dados:** `world/metroRoads.ts` gera as linhas a partir das grades de cada região e as recorta à própria zona, sem pintar sobre a água. São 278 trechos e 74 km² de asfalto, em cerca de 40 ms.
    - Larguras: Downtown com ruas de 44 m e avenidas centrais de 110 m; Financial com 50 m; Residential com 20 m; Industrial com 26 m, sem ruas no corredor da ferrovia.
  - **Rodovias de 32 m:**
    - Aeroporto → Downtown: sai do pátio pelo vão entre os hangares (x = -689), vira em z = -11.500 e desce pela avenida x = -400.
    - Pontes: a avenida z = -5.000 segue até a rua x = -5.600 da Residential e até a rua x = 4.980 da Financial.
    - Industrial → porto: em x = 17.060, ao lado da ferrovia; entra no porto por z = -3.500 até uma via de serviço de 22 m atrás dos armazéns (x = 18.360).
  - **Render:** `rasterizeMetroRoads` pinta uma máscara de 4096 × 2253 (10 m por pixel, cerca de 9 MB, ~25 ms) com cobertura exata nas bordas. O shader do próprio terreno (`MetropolitanTerrainMesh.ts`) escurece o chão onde há rua, e mais ainda nas rodovias. Não há geometria nem chamada de desenho extra.
  - **Testes:** `metroRoads.test.ts` (9 testes): nada sobre a água, ruas só na própria região, nenhum volume sobre rua (exceto as rampas das pontes), rodovias contínuas e ligadas às ruas de destino, inclinação de no máximo 10% fora dos canais, cobertura exata e determinismo.
  - **SVG:** regenerado, com as ruas e a legenda.
  - **Falta:** validar em voo baixo (legibilidade a 3,6 km, ruas nítidas perto do chão) e medir o FPS no Ultra junto com a B12.

---

## Parte C: fora da V1 (só para referência)

Missões Attack, interceptação e corridas; dirigíveis e faixas aéreas; marina, centro de convenções, usina e torre de comunicação; ciclo de dia e noite, chuva e neblina; venda de anúncios; fachadas em 4K. Ver o §7 do plano.

---

## Notas técnicas

- **Arquivo travado no Windows:** com o `npm run dev` rodando, o Vite às vezes mantém um `.ts` mapeado, e a edição falha com `ftruncate`. Se acontecer, pare o servidor, edite e suba de novo. Outra saída é regravar o arquivo sem truncar.
- **Terreno novo:** depois de rodar o `build-terrain.mjs`, copie os binários para `apps/web/public/maps/metropolitan/` e recarregue com Ctrl+Shift+R.
- **Commits:** nunca incluir `audio/*.wav`, `audio/jet/`, os `.blend` e `.blend1` do Pacific nem o `pacific_islands_complete.glb` (105 MB, acima do limite do GitHub).
