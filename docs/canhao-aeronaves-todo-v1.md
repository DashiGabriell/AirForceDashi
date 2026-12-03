# Canhão interno por aeronave: o que falta

**Atualizado em:** 2026-12-03 (decisões do jogador registradas na seção 2)
**Status:** implementado em código (Fases 1 a 8 e 10; typecheck e testes passando, voo livre e pré-missão verificados no navegador). D7 resolvida (F-4EJ Kai com M61A1), portas do F-22/F-35 conferidas (sem porta separada no GLB), resumo no PreMission feito. O que ainda falta está na seção 10 ("Pendências"). Bocas do canhão ficam em `game-core/src/combat/gunMounts.ts` (o servidor usa as mesmas).
**Escopo:** dar a cada jato da frota o canhão que o modelo real usa (calibre, munição, cadência, posição na fuselagem), com munição escolhida no loadout e troca de arma pelo scroll, jogável no single player e no TvT autoritativo
**Docs relacionados:** [`decisao-vfx-misseis-v1.md`](decisao-vfx-misseis-v1.md) (VFX e performance), [`multiplayer-servidor-todo-v1.md`](multiplayer-servidor-todo-v1.md) (servidor), [`multiplayer-tvt-v1.md`](multiplayer-tvt-v1.md) (plano do TvT), [`economia-v1.md`](economia-v1.md) (preços e recompensas)

Marque `[x]` ao concluir. Cada fase termina com um critério de "pronto" que dá para testar.

---

## 1. Onde estamos

| Item | Estado hoje |
| --- | --- |
| Armas | Só mísseis e bombas: 22 itens em `packages/game-core/src/progress/weapons.ts`, dois slots por jato (`aaWeaponId`, `agWeaponId`). No modo Ataque o jato usa o slot ar-solo; nos outros, o ar-ar (`FlightScene.ts`, perto da linha 398) |
| Disparo | `FlightInput.fire` é um **pulso** (clique esquerdo ou `V`), um míssil por clique: `MissileSystem.tryFire` em `combat/MissilePool.ts` |
| Canhão | **Não existe.** Nenhuma referência a canhão em `game-core`, `game-render`, `apps/web` ou `apps/game-server` |
| Scroll do mouse | `FlightInput.wheel` só é usado no zoom da câmera de inspeção (segurando `Q`), em `cameras/FlightCamera.ts`. Fora da inspeção o scroll está **livre** |
| HUD | Radar no canto inferior direito (`.fhud__radar` em `apps/web/src/styles.css`: `right: 18px; bottom: 18px; width: 196px`, fundo escuro com borda vermelha em cima) |
| Loadout | Salvo por aeronave em `progress/localProgress.ts` e no perfil do Supabase (`695927c`). Vai para o servidor no `hello` e na mensagem `loadout`, e o servidor confere em `loadoutAllowed` (`apps/game-server/src/server.ts`) |
| Simulação | Passo fixo `SIM_HZ = 30` (`packages/net-protocol`), igual no cliente e no servidor |
| Servidor | Autoritativo para voo e combate (`apps/game-server/src/combat.ts`, `room.ts`). Vida de 0 a 1, míssil faz 55% do dano PvE (`PVP_DAMAGE_SCALE`), **sem compensação de lag** (não há rewind de posições) |
| Protocolo | `PROTOCOL_VERSION = 3`. Botões usados: bits 0 a 4 (`AFTERBURNER`, `AIRBRAKE`, `FIRE`, `FLARE`, `BARREL_ROLL`). Flags de jato usadas: bits 0 a 5 |

---

## 2. Decisões

### 2.1 Já decididas

- [x] **D1. Troca de arma pelo scroll do mouse.** O scroll alterna entre **MÍSSIL** e **CANHÃO**, e o mesmo botão de tiro (clique esquerdo ou `V`) dispara a arma selecionada: no míssil continua um tiro por clique, no canhão atira enquanto o botão estiver pressionado. Um indicador no HUD, logo acima do radar, mostra a arma ativa (Fase 6).
- [x] **D2. O canhão vem com o jato; a munição é item de loadout.** O canhão não é escolhido e não ocupa slot. A **munição** dele vira um terceiro item do loadout, com tipos que melhoram um aspecto do ataque e pioram outro (seção 5).
- [x] **D5. Quem não tem canhão continua sem.** Para esses jatos o scroll não troca de arma, e o indicador mostra `SEM CANHÃO`. Isso vale para o B-2, o U-2 e o YF-23 (ver D6).
- [x] **D6. YF-23 sem canhão.** Os protótipos voaram sem canhão instalado (o projeto só previa um M61), então pela regra D5 ele fica sem.
- [x] **D9. Munição e cadência reais.** Cada canhão usa a munição e a cadência do modelo real. O balanceamento mexe só no dano, na dispersão e no raio de acerto.
- [x] **D10. Dano equilibrado a partir de dados reais.** Fórmula e tabela na seção 4.2.
- [x] **D11. Tiros simulados em pacotes, sem o jogador perceber.** A simulação junta os tiros de cada passo num pacote, mas o que o jogador vê, ouve e sente é tiro a tiro (seção 4.4).

### 2.2 Ainda abertas

- [x] **D3/D4. Regras de munição** aprovadas como na seção 6.1 (recarga após 6 s a 10%/s no single player; pente por vida no TvT; sem superaquecimento).
- [x] **D7. F-4: fica com canhão.** O GLB (`apps/web/public/models/f4_game.glb`) é um F-4EJ Kai da JASDF (versão japonesa do F-4E, número 57-6913) e tem a carenagem do canhão sob o nariz: uma quilha estreita (0,08 a 0,11 m de largura no modelo de 9 m) que vai da entrada de ar até a base do radome. Recebe o M61A1 com 640 tiros, como o F-4E.
- [ ] **D8. Compensação de lag no TvT.** Recomendado: começar sem rewind, medir no teste com pessoas e só então decidir (Fase 10.4).
- [ ] **D12. Preço dos tipos de munição.** Recomendado: a munição padrão vem de graça com o jato; os outros tipos são liberados uma vez por canhão na Loja, com preço definido em [`economia-v1.md`](economia-v1.md). Alternativa: todos liberados desde o início.
- [x] **D13 (implementada: `R` e botão `ARMA`). Tecla de troca para quem não tem scroll** (touchpad, toque). Recomendado: `R` alterna a arma no teclado, e no toque um botão `ARMA` ao lado de `FIRE`.

---

## 3. Ficha técnica por aeronave

Valores públicos aproximados dos canhões reais. Antes de fechar a Fase 1, confira cada linha contra uma segunda fonte e marque a coluna "Conferido".

| ID | Aeronave | Canhão | Calibre | Munição | Cadência (tiros/min) | Velocidade de boca (m/s) | Segundos de fogo | Posição do canhão | Conferido |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `f22` | F-22 Raptor | M61A2 Vulcan | 20 mm | 480 | 6.000 | ~1.050 | 4,8 | Raiz da asa direita, atrás de uma porta que abre para atirar | [ ] |
| `f15` | F-15E Strike Eagle (o GLB é um F-15E) | M61A1 Vulcan | 20 mm | 512 | 6.000 | ~1.050 | 5,1 | Raiz da asa direita | [ ] |
| `f16` | F-16 Falcon | M61A1 Vulcan | 20 mm | 511 | 6.000 | ~1.050 | 5,1 | Lado esquerdo, na junção asa-fuselagem atrás da cabine | [ ] |
| `fa18` | F/A-18F Super Hornet | M61A2 Vulcan | 20 mm | 412 | 6.000 | ~1.050 | 4,1 | Nariz, no topo, linha central | [ ] |
| `typhoon` | Eurofighter Typhoon | Mauser BK-27 | 27 mm | 150 | 1.700 | ~1.025 | 5,3 | Raiz da asa direita | [ ] |
| `rafale` | Rafale M | GIAT 30M791 | 30 mm | 125 | 2.500 | ~1.025 | 3,0 | Lado direito da fuselagem, junto à entrada de ar | [ ] |
| `su35` | Su-35 | GSh-30-1 | 30 mm | 150 | 1.500 | ~860 | 6,0 | Extensão do bordo de ataque (LERX) direita | [ ] |
| `f35` | F-35 Lightning II (versão A) | GAU-22/A Equalizer | 25 mm | 181 | 3.300 | ~1.040 | 3,3 | Lado esquerdo, em cima da entrada de ar, atrás de uma porta | [ ] |
| `f14` | F-14 Tomcat | M61A1 Vulcan | 20 mm | 675 | 6.000 | ~1.050 | 6,75 | Lado esquerdo, parte de baixo da fuselagem dianteira | [ ] |
| `gripen` | JAS 39 Gripen (C/D) | Mauser BK-27 | 27 mm | 120 | 1.700 | ~1.025 | 4,2 | Lado esquerdo, parte de baixo da fuselagem | [ ] |
| `mirage2000` | Mirage 2000 | 2× DEFA 554 | 30 mm | 2× 125 | 2× 1.500 | ~815 | 5,0 | Dois canhões, um sob cada entrada de ar | [ ] |
| `f2` | Mitsubishi F-2 | JM61A1 (M61 licenciado) | 20 mm | 512 | 6.000 | ~1.050 | 5,1 | Raiz da asa esquerda (como o F-16) | [ ] |
| `mig29` | MiG-29 | GSh-30-1 | 30 mm | 150 | 1.500 | ~860 | 6,0 | LERX esquerda | [ ] |
| `mig35` | MiG-35 | GSh-30-1 | 30 mm | 150 | 1.500 | ~860 | 6,0 | LERX esquerda | [ ] |
| `su57` | Su-57 Felon | 9A1-4071K (GSh-30-1 modernizado) | 30 mm | 150 | 1.500 | ~860 | 6,0 | LERX direita | [ ] |
| `f4` | F-4EJ Kai Phantom II (D7: tem a carenagem) | M61A1 Vulcan | 20 mm | 640 | 6.000 | ~1.050 | 6,4 | Sob o nariz, linha central | [ ] |
| `su34` | Su-34 Fullback | GSh-30-1 | 30 mm | 180 | 1.500 | ~860 | 7,2 | LERX direita | [ ] |
| `a10` | A-10 Thunderbolt II | GAU-8/A Avenger | 30 mm | 1.174 | 3.900 | ~1.010 | 18,1 | Nariz, levemente à esquerda, para o cano que dispara ficar no eixo central | [ ] |
| `yf23` | YF-23 Black Widow | **Nenhum** (D6) | — | — | — | — | — | — | [ ] |
| `b2` | B-2 Spirit | **Nenhum** (D5) | — | — | — | — | — | — | [ ] |
| `u2` | U-2 Dragon Lady | **Nenhum** (D5) | — | — | — | — | — | — | [ ] |

"Segundos de fogo" = munição ÷ (cadência ÷ 60). É o número que o jogador sente: o F-15 atira por 9,4 s, o Rafale por 3 s. Isso é a identidade de cada jato e não muda no balanceamento (D9).

### 3.1 Famílias de canhão

Os 18 jatos com canhão usam 7 canhões diferentes. Eles viram 8 entradas no catálogo porque o M61 aparece em duas versões.

| ID do canhão | Canhão | Usado por | Personalidade no jogo |
| --- | --- | --- | --- |
| `m61a1` | M61A1 Vulcan 20 mm | F-15, F-16, F-14, F-2, F-4E | Cadência altíssima, rajada contínua, perdoa erro de mira |
| `m61a2` | M61A2 Vulcan 20 mm | F-22, F/A-18F | Igual ao M61A1 (a diferença real é o peso) |
| `gau22` | GAU-22/A 25 mm | F-35 | Pouca munição, rajadas curtas e precisas |
| `bk27` | Mauser BK-27 27 mm | Typhoon, Gripen | Meio termo: cadência média, tiro pesado |
| `30m791` | GIAT 30M791 30 mm | Rafale | Pente mais curto da frota, cada tiro dói |
| `defa554` | 2× DEFA 554 30 mm | Mirage 2000 | Dois canos, projétil lento: exige mais antecipação |
| `gsh301` | GSh-30-1 30 mm | MiG-29, MiG-35, Su-35, Su-57, Su-34 | Cadência baixa, projétil lento, golpes fortes |
| `gau8` | GAU-8/A Avenger 30 mm | A-10 | O canhão da frota: 18 s de fogo, destrói alvos em solo |

---

## 4. Modelo de jogo do canhão

### 4.1 Balística

- [x] **Projéteis em pacotes.** A 6.000 tiros/min são 100 tiros/s, ou 3,33 por passo de simulação (30 Hz). Cada canhão solta **um pacote por passo** com os tiros daquele passo. Um acumulador fracionário decide quantos tiros o pacote leva (M61: 3 ou 4 alternando; GSh-30-1: 0 ou 1, média 0,83). Pacote com 0 tiros não é criado. Cada tiro do pacote guarda o **instante exato de saída dentro do passo** (ver 4.4).
- [x] **Velocidade herdada.** Velocidade do pacote = velocidade do jato + direção do cano × velocidade de boca × multiplicador da munição (seção 5). Sem isso, um jato a 800 m/s ultrapassa os próprios tiros.
- [x] **Queda e arrasto arcade.** Gravidade leve (≈ 4 m/s², como o `DUMB_DROP` do míssil burro) e vida de 1,5 s. Alcance útil: ≈ 1.200 m para 20/25/27 mm, ≈ 1.000 m para o GSh-30-1 e a DEFA 554, que são mais lentos.
- [x] **Dispersão.** Cone em miliradianos por canhão (M61 ≈ 8 mrad, GAU-8 ≈ 5, GSh-30-1 ≈ 6). No pacote, a dispersão vira **raio de acerto que cresce com a distância** (raio = raio base + distância × dispersão), em vez de sortear tiro por tiro. Determinístico, logo igual no cliente e no servidor.
- [x] **Teste de acerto por segmento.** Segmento (posição anterior → atual) contra esfera do alvo, como o míssil já faz em `tryHitSegment`. Num passo o pacote anda até ≈ 62 m em relação ao alvo; o teste por segmento cobre isso, então nenhum tiro "atravessa" o alvo sem contar. No PvP, esfera = `JET_RADIUS` (8 m) + raio do pacote.
- [x] **Coleta de lixo.** Pacote que bate no chão, na água, em prédio (AABB da cidade) ou estoura a vida é desativado. Pool fixo: 1,5 s × 30 Hz = 45 pacotes por cano; o Mirage, com 2 canos, usa 90.

### 4.2 Dano equilibrado a partir de dados reais (D10)

**Princípio:** o dano de cada canhão nasce do **peso de projéteis que ele lança por segundo** (massa do projétil × tiros por segundo), que é a medida real de quanto estrago uma rajada faz. Esse número é comprimido por raiz quadrada, para o GAU-8 não ficar três vezes mais forte que um M61, e depois preso a uma faixa, para nenhum caça ficar para trás.

**Fórmula:**

1. `peso por segundo (kg/s)` = massa do projétil × cadência ÷ 60 (× 2 canos no Mirage).
2. `dps bruto` = 0,379 × √(peso por segundo). A constante faz o M61 dar exatamente 1,20 de vida por segundo.
3. `dps final` = `dps bruto` preso entre **1,10 e 1,40** para caças. O **A-10 é exceção**, preso em **1,75**: ele é lento e fácil de pegar por trás, então pode bater mais forte de frente.
4. `dano por tiro` = `dps final` ÷ (cadência ÷ 60).
5. **Ajuda de mira para projéteis lentos:** canhões com velocidade de boca abaixo de 900 m/s (GSh-30-1, DEFA 554) ganham +15% no raio de acerto, para compensar a antecipação maior sem mexer no dano.

| Canhão | Massa do projétil (aprox.) | Peso por segundo | dps bruto | **dps final** | Abate com todos os tiros acertando | **Dano por tiro** |
| --- | --- | --- | --- | --- | --- | --- |
| `m61a1` / `m61a2` | ~100 g | 10,0 kg/s | 1,20 | **1,20** | 0,83 s | 0,012 |
| `gau22` | ~185 g | 10,2 kg/s | 1,21 | **1,21** | 0,83 s | 0,022 |
| `bk27` | ~260 g | 7,4 kg/s | 1,03 | **1,10** (mínimo da faixa) | 0,91 s | 0,039 |
| `30m791` | ~265 g | 11,0 kg/s | 1,26 | **1,26** | 0,79 s | 0,030 |
| `defa554` (2 canos) | ~250 g | 12,5 kg/s | 1,34 | **1,34** | 0,75 s | 0,027 |
| `gsh301` | ~390 g | 9,75 kg/s | 1,18 | **1,18** | 0,85 s | 0,047 |
| `gau8` | ~400 g | 26,0 kg/s | 1,93 | **1,75** (teto do A-10) | 0,57 s | 0,027 |

As massas são de referência pública e precisam de conferência na Fase 1, junto com a seção 3. Se uma massa mudar, recalcule a linha pela fórmula; não ajuste o dps à mão.

**Por que fica equilibrado:**

- Todos os caças ficam entre 0,75 e 0,91 s para abater com a rajada perfeita. Na prática o jogador acerta parte da rajada, então o abate real leva de 1,5 a 3 s de mira boa, e o míssil continua sendo a arma principal.
- Quem tem pouca munição (Rafale, F-35) não ganha dano extra: a diferença real de pente é a identidade do jato (D9).
- O 30 mm russo acerta menos vezes por segundo, mas cada tiro vale quase 4 vezes um tiro de 20 mm. O jogador sente "golpes pesados" sem que o tempo para abater mude muito.

**Multiplicadores por alvo** (antes do ajuste da munição, seção 5):

| Alvo | Multiplicador |
| --- | --- |
| Jato inimigo | ×1 |
| Drone (Anti-Drone) | ×3 |
| Alvo de treino | ×1 |
| Alvo em solo e destrutível no Ataque | ×0,25; **GAU-8 ×1** (o A-10 é feito para isso) |
| Prédio da cidade | Só faísca, sem dano estrutural |

- [x] Constante `GUN_PVP_DAMAGE_SCALE = 1` em `apps/game-server/src/combat.ts`, ao lado de `PVP_DAMAGE_SCALE` (a tabela já está na escala PvP).

### 4.3 Regras

- [x] Com o **canhão** selecionado, atira enquanto o botão de tiro estiver pressionado e houver munição. Sem lock, sem DLZ.
- [x] Com o **míssil** selecionado, o comportamento de hoje fica igual (um tiro por clique).
- [x] Trocar de arma no meio de uma rajada para o canhão na hora. Para atirar com a nova arma, é preciso soltar o botão e apertar de novo, para um clique não virar míssil sem querer.
- [x] Sem fogo amigo no TvT (igual aos mísseis).
- [x] Atirar com o canhão **encerra a proteção de spawn**, como o míssil já faz.
- [x] Morto, em contagem regressiva, pausado ou com a missão encerrada: não atira.
- [ ] **Coice do GAU-8 (opcional, só no A-10):** −15 m/s por segundo de fogo contínuo. O A-10 real perde velocidade de forma perceptível ao atirar.

### 4.4 Pacotes sem prejudicar a experiência (D11)

Os pacotes existem só para a simulação e a rede. Nada que o jogador vê, ouve ou sente pode "andar em degraus de 30 Hz".

- [x] **Traçantes tiro a tiro na tela.** O render desenha cada traçante na posição do seu tiro, usando o instante de saída guardado no pacote (4.1) e a interpolação da tela (60 ou 144 fps). Na tela a rajada é contínua, sem grupos de 3 ou 4 tiros juntos.
- [x] **Clarão e som por quadro de tela, não por passo.** O clarão de boca troca de variação a cada quadro enquanto atira; o som é um loop que começa no instante em que o botão é pressionado.
- [x] **Resposta imediata.** O primeiro tiro sai no mesmo quadro em que o botão é pressionado, sem esperar o próximo passo da simulação: o cliente adianta o visual e o som, e o pacote entra no passo seguinte.
- [x] **Acerto distribuído.** Quando um pacote acerta, as faíscas e o som de acerto se espalham pelos tiros do pacote ao longo do quadro, não num estouro único.
- [x] **No multiplayer**, os próprios traçantes saem na hora (previsão local, só visual). As faíscas no alvo aparecem se o teste local acertar; o marcador de acerto e o dano vêm do servidor.
- [ ] **Teste de sensação (obrigatório para fechar a Fase 7):** gravar um vídeo a 60 fps de uma rajada do M61 e de uma do GSh-30-1 e conferir quadro a quadro que não há grupos visíveis nem buracos nos traçantes.

---

## 5. Munição como item de loadout (D2)

O canhão vem com o jato; a munição dele é escolhida no Hangar, como os mísseis. Cada tipo melhora um aspecto do ataque e piora outro. Não existe munição "melhor em tudo".

### 5.1 Tipos (iguais para todos os canhões)

O jogo usa 4 tipos genéricos, com as mesmas regras em todos os canhões. Cada canhão mostra os tipos com o **nome da munição real** que corresponde a eles (5.2).

| Tipo | Ideia | Contra jatos e drones | Contra solo | Velocidade do projétil | Raio de acerto | Outro efeito |
| --- | --- | --- | --- | --- | --- | --- |
| **Mista** (padrão) | Cinto de combate misto, equilibrado | ×1,00 | ×1,00 | ×1,00 | ×1,00 | — |
| **Explosiva-incendiária** (ar-ar) | Estoura no alvo, ruim contra blindagem | **×1,15** | ×0,60 | ×0,97 | ×1,00 | — |
| **Perfurante** (ar-solo) | Fura blindagem, pouco estilhaço | ×0,90 | **×2,00** | **×1,04** | ×0,95 | — |
| **Traçante / fragmentação** | Mais traçantes, estilhaços perto do alvo | ×0,85 | ×0,85 | ×1,00 | **×1,15** | Traçante a cada 2 tiros (mais fácil de corrigir a mira); os outros jogadores também veem a rajada com mais clareza |

O multiplicador de solo da munição se soma ao do canhão (4.2): o GAU-8 com perfurante faz ×2 em solo, e um M61 com perfurante faz 0,25 × 2 = ×0,5.

### 5.2 Munições reais de cada canhão

Nome mostrado no Hangar para cada tipo. Conferir os nomes na Fase 1; quando um canhão não tiver equivalente real para um tipo, ele **não oferece** esse tipo (não inventar munição).

| Canhão | Mista | Explosiva-incendiária | Perfurante | Traçante / fragmentação |
| --- | --- | --- | --- | --- |
| M61A1 / M61A2 (20×102 mm) | Cinto de combate (PGU-28/B + M56) | M56A3 HEI | M53 API | M940 MPTS |
| GAU-22/A (25×137 mm) | Cinto de combate | PGU-32/U SAPHEI-T | PGU-47/U APEX | PGU-48/B FAP |
| BK-27 (27×145 mm) | Cinto de combate | HEI-T | FAPDS | Traçante (conferir) |
| GIAT 30M791 (30×150 mm) | Cinto de combate | HEI (conferir) | SAPHEI (conferir) | Traçante (conferir) |
| DEFA 554 (30×113 mm) | Cinto de combate | HEI (conferir) | AP (conferir) | Traçante (conferir) |
| GSh-30-1 (30×165 mm) | Cinto de combate | OFZ (alto-explosivo incendiário) | BR (perfurante traçante) | OR-T (fragmentação traçante) |
| GAU-8/A (30×173 mm) | Cinto de combate (PGU-14 + PGU-13, 5 para 1) | PGU-13/B HEI | PGU-14/B API | Não oferecido (conferir) |

### 5.3 Tarefas do loadout

- [x] `AircraftLoadout` ganha `gunAmmoId` (`"mixed" | "hei" | "ap" | "tracer"`), com padrão `"mixed"`.
- [x] `normalizeAircraftLoadout`: munição incompatível com o canhão do jato, ou jato sem canhão, cai para `"mixed"` ou vazio.
- [x] `resolveLoadoutPerformance` passa a devolver o perfil do canhão já com a munição aplicada (`gunCombat`), como faz com `aaCombat` e `agCombat`. A munição **não** muda o peso nem o voo.
- [x] Salvar e carregar `gunAmmoId` onde o loadout já é salvo: `progress/localProgress.ts` e o perfil no Supabase. Loadouts antigos sem o campo viram `"mixed"`.
- [x] Protocolo: `gunAmmoId` no `hello` e na mensagem `loadout`; o servidor confere em `loadoutAllowed` se a munição é compatível com o canhão do jato e, se a D12 for aprovada, se o jogador a tem liberada.
- [x] Testes: normalização (munição incompatível, jato sem canhão, campo ausente) e multiplicadores aplicados no perfil.

---

## 6. Regras de munição: exemplos de outros jogos (D3/D4)

Resumo breve de como outros jogos de combate aéreo tratam a munição do canhão. Conferir os detalhes antes de citar em material público.

| Jogo | Regra | O que aproveitar |
| --- | --- | --- |
| **War Thunder** | Munição real e limitada; o jogador escolhe o **cinto** (ar-ar, ar-solo, traçante, furtivo sem traçante) no loadout; recarrega pousando na base; o cano esquenta e pode travar | A escolha de cinto com vantagens e desvantagens, que é a ideia da seção 5 |
| **DCS World** | Munição e cintos reais, escolhidos no rearme em solo; sem recarga em voo | Munição real (D9) |
| **Ace Combat** | Munição grande, o canhão é a arma secundária, foco arcade | Canhão como complemento do míssil |
| **Project Wingman** | Sem limite de munição; o limite é o **superaquecimento** do canhão | Recarga contínua sem punir o jogador |
| **Battlefield** (jatos) | Sem limite de munição, com superaquecimento e tempo para esfriar | Partidas rápidas sem o jogador ficar "desarmado" |

### 6.1 Proposta para o Air Force Dashi

A munição e a cadência são reais (D9). Para não deixar o jogador desarmado por muito tempo:

- [x] **Single player (D3):** pente real por surtida; depois de **6 s sem atirar**, o pente recarrega 10% por segundo (cheio em 10 s). Uma barra fina no indicador de arma mostra a recarga. No Checkpoint o canhão fica desligado, como os flares.
- [x] **TvT (D4):** pente real **por vida**, sem recarga durante a vida; ao renascer o pente volta cheio. Assim a escolha do jato pesa: o F-15 tem 9,4 s de fogo por vida, o Rafale tem 3 s.
- [x] **Sem superaquecimento nesta versão:** com pente real, ele seria uma segunda trava que só frustra o jogador. Fica na lista de ideias futuras (seção 9).

---

## 7. Plano de implementação

### Fase 1: dados (catálogo)

Arquivos novos: `packages/game-core/src/progress/guns.ts` e `packages/game-core/src/progress/gunAmmo.ts`.

- [x] Tipo `GunDef`: `id`, `label`, `shortLabel`, `caliberMm`, `barrels` (1 ou 2), `roundsPerMin`, `muzzleVelocity`, `projectileMassKg`, `dispersionMrad`, `groundMult`, `life`, `blurb`, `soundId`, `tracerColor`. O `dpsPvp` é **calculado** pela fórmula de 4.2, não digitado.
- [x] `GUNS`: as 8 entradas da seção 3.1.
- [x] `AIRCRAFT_GUN: Record<FleetAircraftId, { gunId: string; rounds: number; note?: string } | null>` com as 21 aeronaves da seção 3. B-2, U-2 e YF-23 com `null`; F-4 conforme a D7.
- [x] `GUN_AMMO`: os 4 tipos da seção 5.1 com os multiplicadores, e por canhão a lista de tipos oferecidos com o nome real (5.2).
- [x] Funções: `gunForAircraft(aircraft)`, `gunMagazineSeconds(aircraft)`, `gunDps(gun)`, `gunDamagePerRound(gun)`, `ammoForGun(gunId)`.
- [x] Exportar em `packages/game-core/src/index.ts`.
- [x] Testes `guns.test.ts`:
  - todo `FleetAircraftId` de `FLEET` tem entrada em `AIRCRAFT_GUN`;
  - B-2, U-2 e YF-23 são `null`;
  - todo `gunId` existe em `GUNS`;
  - "segundos de fogo" batem com a seção 3 (±0,05 s);
  - `gunDps` bate com a coluna "dps final" de 4.2 (±0,01) e respeita a faixa 1,10 a 1,40 (A-10 em 1,75);
  - nenhum canhão oferece um tipo de munição sem nome real definido.
- [ ] Conferir as tabelas 3, 4.2 (massas) e 5.2 (nomes) e marcar "Conferido".

**Pronto quando:** `npm test` em `game-core` passa e as três tabelas estão conferidas.

### Fase 2: simulação no `game-core`

Arquivo novo: `packages/game-core/src/combat/GunSystem.ts`.

- [x] `GunSystem` com `ammo`, acumulador fracionário, pool de pacotes e `setGun(gunDef, rounds, ammoDef)`.
- [x] `fire(dt, muzzles[], jetVelocity, aimDir)`: cria os pacotes do passo, cada tiro com o instante de saída dentro do passo; devolve quantos tiros saíram (para som e VFX).
- [x] `tick(dt, sampleFloor, waterLevel, buildings?)`: move os pacotes, aplica queda, desativa no chão, na água e em prédios; devolve os impactos (posição, tipo de superfície) para o VFX.
- [x] `hitTestSphere(cx, cy, cz, r, targetKind)`: segmento × esfera para cada pacote ativo; devolve o dano com os multiplicadores de alvo e de munição, e desativa os pacotes que acertaram.
- [x] `rearm(dt)` com a regra de 6.1 (só single player).
- [x] Sem `Math.random`. Se algum efeito precisar de sorteio, usar `math/rng.ts` com semente.
- [x] Testes `GunSystem.test.ts`:
  - M61 em 1 s simulado (30 passos) gasta 100 ± 1 tiros; GSh-30-1 gasta 25 ± 1;
  - munição nunca fica negativa, e o último pacote leva só o que sobrou;
  - pacote herda a velocidade do jato;
  - acerta uma esfera parada a 600 m à frente; erra uma a 600 m com 10° de desvio;
  - não atravessa um alvo que cruza a 300 m/s (teste de "tunelamento");
  - desativa ao tocar a água;
  - Mirage solta 2 pacotes por passo, um de cada cano;
  - munição perfurante dobra o dano em alvo de solo; explosiva tira 40%;
  - recarga só começa após 6 s sem atirar.

**Pronto quando:** os testes passam e um teste de desempenho com 4 jatos atirando sem parar fica abaixo de 0,2 ms por passo. *Testes passando (13 em `GunSystem.test.ts`); a medição de 0,2 ms ainda não foi feita.*

### Fase 3: entrada e troca de arma

- [x] `FlightInput.fireHeld: boolean` (botão de tiro **segurado**) ao lado do pulso `fire` que já existe, em `packages/game-core/src/input.ts`, mais `emptyInput()`. O clique esquerdo e o `V` alimentam os dois.
- [x] `FlightInput.weaponCycle: number` (+1 ou −1 por passo do scroll) separado de `wheel`.
- [x] **Scroll fora da inspeção troca de arma; segurando `Q` continua dando zoom**, como hoje. A divisão é feita na amostragem do input, para a câmera de inspeção não mudar.
- [x] **Uma troca por "dente" do scroll:** acumular o `deltaY` e trocar a cada 100 unidades, com intervalo mínimo de 150 ms entre trocas. Isso evita que um touchpad troque de arma dez vezes num deslize.
- [x] Tecla `R` alterna a arma (D13).
- [x] Soltar o botão ao perder o foco da janela (`blur`), para o canhão não ficar travado atirando.
- [x] `apps/web/src/TouchControls.tsx`: botão `ARMA` que alterna, e `FIRE` passa a manter pressionado com `setVirtual` (o pulso do míssil continua saindo na borda de descida).
- [x] Estado `selectedWeapon: "missile" | "gun"` na cena, começando em `"missile"` (comportamento de hoje). Jato sem canhão ignora a troca.
- [x] Atualizar a tela de controles/ajuda que lista as teclas, se houver (procurar por `KeyV`/"FIRE" em `apps/web/src`).

**Pronto quando:** o scroll alterna a arma uma vez por dente fora da inspeção, dá zoom segurando `Q`, e segurar o clique com o canhão selecionado mantém `fireHeld = true`, inclusive ao trocar de aba.

### Fase 4: posição dos canos em cada modelo

O canhão precisa sair do lugar certo de cada GLB, não do nariz genérico.

- [x] *(Os pontos ficaram primeiro em `JetModel.ts` e depois foram movidos para `packages/game-core/src/combat/gunMounts.ts`, que o cliente e o servidor usam; o `JetModel.ts` só reexporta.)* Em `packages/game-render/src/jet/JetModel.ts`, criar `GUN_MOUNTS: Record<Aircraft, { x: number; y: number; z: number }[]>` no mesmo espaço local de `NOZZLES` (lista vazia para B-2, U-2 e YF-23; dois pontos para o Mirage).
- [x] Medir cada ponto no GLB de `apps/web/public/models/<id>_game.glb` (espaço local do modelo normalizado: 9 m de comprimento, nariz em −Z, x positivo à direita), seguindo a coluna "Posição do canhão" da seção 3:

| Aeronave | Ponto(s) local(is) x, y, z | Medido |
| --- | --- | --- |
| F-22 | (0,5; −0,35; −0,9) | [x] |
| F-15 | (0,56; −0,45; −0,54) | [x] |
| F-16 | (−0,42; −0,5; −1,17) | [x] |
| F/A-18F | (0; −0,44; −3,87) | [x] |
| Typhoon | (0,52; −0,85; −0,27) | [x] |
| Rafale | (0,55; −0,75; −1,26) | [x] |
| Su-35 | (0,4; −0,16; −1,62) | [x] |
| F-35 | (−0,48; 0,1; −1,08) | [x] |
| F-14 | (−0,35; −0,25; −2,88) | [x] |
| Gripen | (−0,41; −0,79; −0,36) | [x] |
| Mirage 2000 (2 pontos) | (±0,23; −1,0; −0,72) | [x] |
| F-2 | (−0,42; −0,58; −1,17) | [x] |
| MiG-29 | (−0,29; −0,29; −1,62) | [x] |
| MiG-35 | (−0,25; −0,25; −1,62) | [x] |
| Su-57 | (0,35; −0,15; −1,62) | [x] |
| F-4EJ Kai | (0; −0,72; −4,05) | [x] |
| Su-34 | (0,39; −0,16; −1,26) | [x] |
| A-10 | (−0,05; −0,25; −4,4) | [x] |

- [x] **Convergência:** os canos ficam fora do eixo (asa direita, LERX esquerda). Os tiros convergem para um ponto a 600 m à frente do nariz, senão o jato "atira torto". Direção do pacote = (ponto de convergência − cano), normalizada.
- [x] **Portas do F-22 e do F-35:** conferido. Os dois GLBs (`f22_game.glb`, `f35_game.glb`) têm um nó só (`Airframe`), uma malha com uma primitiva e nenhuma animação. A porta não é um objeto separado, então fica só o clarão na posição da porta.
- [ ] Teste visual: uma captura de cada jato atirando, câmera de inspeção (`Q`), conferindo que o clarão sai do lugar da tabela. *Feito só no F-22 (raiz da asa direita).*

**Pronto quando:** todas as aeronaves com canhão têm pontos medidos, e as capturas batem com a coluna "Posição do canhão".

### Fase 5: efeitos visuais e som

Seguir as regras de performance de [`decisao-vfx-misseis-v1.md`](decisao-vfx-misseis-v1.md): pool, batch, limites por qualidade. Seguir também a seção 4.4.

Arquivo novo: `packages/game-render/src/combat/GunFx.ts`.

- [x] **Traçantes:** um `InstancedMesh` só (traço alongado, aditivo), posicionados tiro a tiro (4.4). Um traçante a cada 5 tiros na munição comum e a cada 2 na traçante (5.1), com teto de ≈ 20 traçantes visíveis por segundo por canhão. Cor por família (`tracerColor`): ocidentais amarelo-alaranjado, russos verde-claro.
- [x] **Clarão de boca:** sprite com 2 ou 3 variações alternadas por quadro, em cada ponto de `GUN_MOUNTS`.
- [x] **Fumaça do cano:** fiapo curto que fica para trás, mais forte no GAU-8.
- [x] **Impactos:** faíscas em jato e prédio, coluna d'água pequena no mar, poeira no chão. Reaproveitar `DebrisField` nos acertos em jato.
- [x] **Limites por qualidade:** máximo de traçantes e impactos visíveis conforme `quality` (como `MissileFx(12, quality)`).
- [x] **Câmera:** tremor leve enquanto atira, mais forte no GAU-8.
- [x] **Som** em `apps/web/src/audio/GameAudio.ts`: evento em loop (`gun_start`, `gun_stop`), não um som por tiro.
  - [x] `gun_m61`: zumbido contínuo do Vulcan.
  - [x] `gun_30mm_slow`: estampidos distinguíveis (GSh-30-1, DEFA 554, 30M791).
  - [x] `gun_bk27` e `gun_gau22`: intermediários.
  - [x] `gun_gau8`: o rugido grave do A-10.
  - [x] Sem arquivos: os sons do canhão, do acerto e da troca de arma são **sintetizados** em `GameAudio.ts` (`synthGunLoop`, `playSynthBlip`), então não há licença a registrar.
  - [x] Volume relativo ajustado contra o `missile`.
  - [x] Som de acerto curto (tique metálico) só para quem atirou.
  - [x] Clique curto ao trocar de arma.

**Pronto quando:** na qualidade mais baixa, com 4 jatos atirando ao mesmo tempo, o tempo de quadro não sobe mais de 0,5 ms (medir com `PerfHud`). *Medição ainda não feita.*

### Fase 6: HUD

Em `apps/web/src/FlightHud.tsx` e `apps/web/src/styles.css` (e `CockpitOverlay.tsx` se a cabine tiver o próprio HUD).

- [x] **Indicador de arma acima do radar (D1):** caixa nova logo acima de `.fhud__radar`, com a mesma largura (196 px), o mesmo alinhamento à direita e o mesmo visual (fundo escuro, borda vermelha em cima). Rótulo `ARMA` e duas linhas:
  - `MSL` com o nome curto do míssil e os mísseis prontos (ex.: `AIM-9 ×4`);
  - `GUN` com o nome curto do canhão, a munição e a contagem (ex.: `M61A2 · HEI 480`).
  - A linha ativa fica destacada (texto branco, marcador à esquerda); a outra fica apagada.
  - Ao trocar, a caixa pisca uma vez (≈ 150 ms).
  - Jato sem canhão: a linha `GUN` mostra `SEM CANHÃO` em cinza e nunca fica ativa.
  - Barra fina de recarga do canhão (só single player, 6.1).
  - Contagem do canhão amarela abaixo de 25%, vermelha com `VAZIO` em 0.
- [x] Conferir que a caixa nova não cobre nada no celular (TouchControls) nem nos modos com HUD próprio (Checkpoint, Anti-Drone).
- [x] **Retícula do canhão (mira de antecipação):** só com o canhão selecionado. Com alvo travado, ou com o alvo mais próximo num cone de 20° à frente a menos de 1.500 m: tempo de voo = distância ÷ velocidade relativa do projétil; ponto = posição do alvo + velocidade do alvo × tempo de voo + queda. Desenhar a retícula ali com `projectWorld`, como `AimMarker` faz. Fora disso, cruz fixa no ponto de convergência.
- [x] **Distância** ao lado da retícula; verde dentro do alcance útil (4.1).
- [x] **Marcador de acerto:** "X" curto no centro quando um pacote acerta.
- [x] Com o míssil selecionado, o HUD de míssil continua exatamente como hoje.
- [x] Teste: alvo parado a 800 m, retícula no alvo; alvo cruzando a 200 m/s, retícula à frente dele, e atirar na retícula acerta (mesmos números num teste automatizado da Fase 2).

**Pronto quando:** dá para ver de relance qual arma está ativa, e dá para abater um drone do Anti-Drone só com o canhão, mirando pela retícula, em cada família de canhão.

### Fase 7: modos single player

Em `packages/game-render/src/FlightScene.ts`, junto ao bloco de mísseis (hoje perto da linha 1116).

- [x] Criar o `GunSystem` com `gunForAircraft(aircraft)` e o perfil `gunCombat` do loadout, e ligar ao `fireHeld` quando `selectedWeapon === "gun"`.
- [x] O bloco de mísseis só dispara quando `selectedWeapon === "missile"`.
- [x] Bloquear com as mesmas condições do míssil: `missionOver`, `session.paused`, morto ou em espera no multiplayer.
- [x] **Voo livre:** ligado, recarga de 6.1.
- [x] **Checkpoint:** desligado (como os flares); o indicador mostra só o míssil.
- [x] **Anti-Drone:** acerto em drone com ×3; somar no placar do modo, como `antidrone.tryHitSegment` faz para mísseis.
- [x] **Tiro ao alvo:** contar acertos de canhão. Se a política do alvo for `lock_required`, o canhão não pontua.
- [x] **Ataque:** dano em destrutíveis com o `groundMult` do canhão e da munição.
- [ ] Testes nos modos de missão, se houver testes de modo, para acerto de canhão contar e o Checkpoint ignorar. *Verificado só jogando; não há teste automatizado.*
- [ ] Teste de sensação da seção 4.4 (vídeo a 60 fps).

**Pronto quando:** cada modo se comporta conforme a lista acima, verificado jogando no navegador, e o vídeo da 4.4 não mostra degraus.

### Fase 8: Hangar, Loja e telas

- [x] Ficha do jato em `apps/web/src/Hangar.tsx`: linha "Canhão: M61A2 Vulcan · 20 mm · 480 tiros · 4,8 s de fogo". B-2, U-2 e YF-23: "Sem canhão".
- [x] **Escolha de munição** no Hangar, ao lado dos slots de míssil: lista dos tipos que o canhão oferece, com o nome real (5.2) e a vantagem e a desvantagem em uma linha cada (ex.: "+15% contra jatos · −40% contra solo"). Jato sem canhão não mostra o seletor.
- [ ] Se a D12 for aprovada: tipos bloqueados aparecem com cadeado e preço, e a compra fica na Loja (`Shop.tsx`).
- [x] `PreMission.tsx`: mostrar canhão e munição no resumo do loadout (linha "Canhão: M61A2 Vulcan · M56A3 HEI · 480 tiros", ou "Sem canhão").
- [ ] Tela de resultado: abates de canhão contados à parte, se o placar mostrar abates por arma.

**Pronto quando:** as 21 fichas mostram a linha certa do canhão, e a munição escolhida no Hangar chega à partida (conferir no HUD).

### Fase 9: multiplayer, preparação

- [ ] Registrar em [`multiplayer-servidor-todo-v1.md`](multiplayer-servidor-todo-v1.md) que o canhão entra como fase própria, para os dois to-dos não divergirem.

### Fase 10: multiplayer (TvT)

O servidor decide os acertos do canhão, como já faz com os mísseis. O cliente prevê os próprios traçantes para a resposta ser imediata (4.4).

#### 10.1 Protocolo (`packages/net-protocol/src/index.ts`)

- [x] `PROTOCOL_VERSION` de 3 para **4**.
- [x] `Btn.GUN = 1 << 5`: o cliente manda este bit em todo `InputFrame` em que o canhão está selecionado **e** o botão de tiro está pressionado. O servidor não precisa saber da troca de arma; o `Btn.FIRE` continua só para mísseis.
- [x] `JetFlag.GUN = 1 << 6`: o jato atirou neste passo. O cliente desenha os traçantes dos jatos remotos a partir da pose e dessa flag; **pacotes de canhão não vão no snapshot**.
- [x] `JetSnapshot.gunAmmo: number`, com empacotamento e desempacotamento (`packJet`/`unpackJet`).
- [x] `gunAmmoId` no `hello` e na mensagem `loadout` (5.3).
- [x] `KillEvent.weaponId`: abate por canhão manda o ID do canhão (`"gun:m61a2"`), para o kill feed mostrar o nome certo.
- [x] Mensagem `{ t: "hit"; target; dmg }` só para quem atirou, limitada a 10/s (`GUN_HIT_MSG_SEC = 0,1` s em `combat.ts`), para o marcador de acerto e o som.
- [ ] Testes de empacotar e desempacotar com os campos novos, e de um cliente com protocolo 3 ser recusado de forma clara. *Empacotar e desempacotar feitos; falta o teste de recusa do protocolo 3.*

#### 10.2 Servidor (`apps/game-server/src`)

- [x] `combat.ts`: `GunState` por jogador (munição, acumulador, pacotes, munição escolhida), reutilizando a lógica pura de `GunSystem` do `game-core`. Constante `GUN_PVP_DAMAGE_SCALE`.
- [x] `room.ts`: incluir o canhão na ordem fixa do passo, logo depois dos disparos de míssil: inputs → voo → locks → disparos de míssil → **canhão (criar pacotes, mover, acertar, dano)** → flares → mísseis → morte → vitória → snapshot. Atualizar o comentário do topo do arquivo.
- [x] `server.ts`: `loadoutAllowed` confere `gunAmmoId` (5.3).
- [x] O cliente só diz "botão pressionado"; quantos tiros saem é sempre o servidor que calcula.
- [x] Sem fogo amigo, alvo protegido não sofre dano, quem atira perde a proteção.
- [x] Munição cheia ao renascer (6.1).
- [x] Crédito do abate e `weaponId` do canhão no `KillEvent`.
- [ ] Testes em `room.combat.test.ts` e `combat.test.ts`. *Feitos: abate de frente com `gun:<id>`, flag e munição no snapshot, pente por vida e recarga ao renascer, fim da proteção de spawn, jato sem canhão, munição incompatível recusada (`server.test.ts` e `server.loadout.test.ts`). Faltam: colega de time, alvo protegido sem dano, HEI +15%.*
  - dois jatos de frente a 500 m, um atira 2 s com o M61: o outro morre;
  - colega de time na linha de tiro: nenhum dano;
  - alvo com proteção de spawn: nenhum dano; quem atirou perde a proteção;
  - munição acaba e para de sair pacote; renascer recarrega;
  - B-2, U-2 e YF-23 com `Btn.GUN`: nada acontece;
  - jogador que segura `GUN` por 10 min não gasta mais munição do que tem;
  - munição explosiva faz 15% mais dano em jato que a mista;
  - `hello` com munição incompatível é recusado (`loadout`, 4003);
  - abate por canhão gera `KillEvent` com o ID do canhão.
- [ ] Medir na VPS com 2v2 todo mundo atirando: CPU do container e snapshots/s, comparados com os números atuais (30,1 snapshots/s, CPU 4,2%).

#### 10.3 Cliente (`packages/game-render/src/net`, `apps/web/src/net`)

- [x] `FlightScene.ts`: com `net`, mandar `Btn.GUN` conforme 10.1 e prever os próprios traçantes e o som localmente (só visual).
- [x] `RemoteJets.ts` / `NetCombat.ts`: com `JetFlag.GUN`, desenhar clarão e traçantes nos pontos de `GUN_MOUNTS` da aeronave remota e tocar o som com atenuação por distância.
- [x] `MatchHud.tsx`: indicador de arma com `gunAmmo` vindo do servidor; kill feed com o nome do canhão. *O indicador é a mesma caixa do `FlightHud.tsx`. O kill feed do TvT não mostra a arma de nenhum abate (só "quem ✕ quem"), então não há o que mudar ali.*
- [x] Marcador de acerto vindo do servidor (10.1).

#### 10.4 Lag

O servidor não volta as posições no tempo. O atirador mira no jato remoto **interpolado**, que está um pouco no passado, e o servidor testa contra a posição **atual**.

- [ ] Medir com dois navegadores contra a VPS (RTT 5 a 9 ms em São Paulo) se a retícula acerta o que mostra.
- [ ] Se errar, primeiro aumentar o raio de acerto do canhão no PvP.
- [ ] Se ainda errar: histórico de 1 s de posições por jato no servidor e teste de acerto contra a posição de (agora − atraso de interpolação − RTT/2), limitado a 200 ms. Registrar a decisão em D8.

**Pronto quando:** dois jogadores em PCs diferentes trocam tiros de canhão pela VPS, os acertos que a retícula mostra são os que o servidor conta, e os testes da 10.2 passam.

### Fase 11: balanceamento e teste com pessoas

- [ ] Duelo 1v1 de canhão para cada família contra o M61, com munição mista: nenhuma deve vencer mais de 65% das vezes em mãos iguais.
- [ ] Cada tipo de munição deve ganhar em alguma situação e perder em outra; se um tipo for escolhido por mais de 60% dos jogadores, ele está forte demais.
- [ ] O canhão não pode virar a arma principal: em partidas de teste, abates de míssil devem continuar sendo a maioria.
- [ ] O A-10 precisa ser assustador de frente e fácil de pegar por trás.
- [ ] Ajustar só a faixa e o teto de 4.2, a dispersão, o raio de acerto e os multiplicadores de 5.1. **Munição e cadência ficam reais** (D9).
- [ ] Atualizar este doc com os valores finais.

**Pronto quando:** uma sessão de teste com pessoas termina sem ninguém apontar um canhão ou uma munição como "quebrado".

---

## 8. Arquivos tocados (resumo)

| Pacote | Arquivo | Mudança |
| --- | --- | --- |
| `game-core` | `progress/guns.ts` (novo) | Catálogo de canhões, mapa por aeronave, fórmula de dano |
| `game-core` | `progress/gunAmmo.ts` (novo) | Tipos de munição e nomes reais por canhão |
| `game-core` | `progress/weapons.ts`, `progress/localProgress.ts` | `gunAmmoId` no loadout |
| `game-core` | `balance/performance.ts` | `gunCombat` no perfil do loadout |
| `game-core` | `combat/GunSystem.ts` (novo) | Balística, munição, acerto |
| `game-core` | `input.ts` | `fireHeld`, `weaponCycle`, scroll dividido entre troca de arma e zoom, tecla `R` |
| `game-core` | `index.ts` | Exportações |
| `game-render` | `jet/JetModel.ts` | `GUN_MOUNTS` por aeronave |
| `game-render` | `combat/GunFx.ts` (novo) | Traçantes, clarão, impactos |
| `game-render` | `FlightScene.ts` | Arma selecionada e integração nos modos |
| `game-render` | `net/NetCombat.ts`, `net/RemoteJets.ts` | Canhão dos jatos remotos |
| `net-protocol` | `src/index.ts` | Protocolo 4: `Btn.GUN`, `JetFlag.GUN`, `gunAmmo`, `gunAmmoId`, `hit` |
| `game-server` | `combat.ts`, `room.ts`, `server.ts` | Canhão autoritativo e conferência da munição |
| `web` | `FlightHud.tsx`, `styles.css`, `CockpitOverlay.tsx` | Indicador de arma acima do radar, retícula, marcador de acerto |
| `web` | `TouchControls.tsx` | Botão `ARMA`, `FIRE` segurável |
| `web` | `audio/GameAudio.ts`, `public/audio/jet/` | Sons de canhão e de troca de arma |
| `web` | `Hangar.tsx`, `Shop.tsx`, `PreMission.tsx` | Ficha do canhão e escolha de munição |
| `web` | `net/MatchHud.tsx` | Indicador de arma e kill feed no TvT |

---

## 9. Fora do escopo desta versão (ideias futuras)

- Superaquecimento do cano (ver seção 6).
- Munição "furtiva" sem traçante, como no War Thunder: o inimigo não vê de onde vem a rajada, mas o atirador também perde a referência visual.
- Canhões em casulo externo (o F-35B e o F-35C usam o GAU-22 em casulo; o jogo trata o F-35 como versão A).
- Dano localizado (motor, asa, cabine).
- Canhões de cauda e torres (não há bombardeiro com torre na frota).

---

## 10. Pendências (estado em 03/12/2026)

O canhão está jogável no single player e no TvT. Ainda falta:

- [ ] **D8:** decidir a compensação de lag depois do teste com pessoas (10.4).
- [ ] **D12:** decidir o preço dos tipos de munição; hoje todos vêm liberados.
- [ ] **Conferir as tabelas** 3, 4.2 (massas) e 5.2 (nomes marcados "conferir") contra fontes.
- [ ] **Vídeo da 4.4:** rajada do M61 e do GSh-30-1 a 60 fps, quadro a quadro.
- [ ] **Medições de desempenho:** 0,2 ms por passo (Fase 2), 0,5 ms por quadro na qualidade baixa (Fase 5) e CPU/snapshots na VPS com 2v2 atirando (10.2).
- [ ] **Teste visual dos 18 canos** com a câmera de inspeção (só o F-22 foi conferido).
- [ ] **Testes que faltam:** recusa do protocolo 3; no servidor, colega de time, alvo protegido sem dano e HEI +15%; acerto de canhão nos modos de missão.
- [ ] **Coice do GAU-8** no A-10 (opcional).
- [ ] **Tela de resultado** com abates por arma, se o placar passar a separar.
- [ ] **Fase 9:** registrar o canhão em [`multiplayer-servidor-todo-v1.md`](multiplayer-servidor-todo-v1.md).
- [ ] **Fase 11:** balanceamento com pessoas.
- [x] **A-10 e F-14 assados de lado no GLB:** o bake tomava o maior eixo como comprimento, e nesses dois a envergadura ganha (B-2 e U-2 tinham o mesmo erro). Corrigido com `length_axis` e `nose_at_min` por jato em `tools/build_fleet_phase_b.py` e `_c.py`, GLBs regerados. Pontos da Fase 4 conferidos na malha nova: F-14 mantido, A-10 descido para a boca do GAU-8 (−0,03; −0,63; −4,5).
