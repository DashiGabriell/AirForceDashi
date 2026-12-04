# Bots inimigos (IA): o que falta

**Atualizado em:** 2026-12-03 (plano; nada implementado)
**Relacionados:** `docs/multiplayer-tvt-v1.md` (TvT), `docs/multiplayer-servidor-todo-v1.md` (servidor), `docs/economia-v1.md` (recompensas).

Jatos inimigos controlados por IA para completar salas do TvT e, mais tarde, treinar offline. Marque `[x]` ao concluir. Cada fase termina com um critério de "pronto" que dá para testar.

---

## Onde estamos

| Item | Estado |
| --- | --- |
| Bot no jogo | **Fases 1 e 2 feitas** (dez/2026): `BotBrain` no game-core, bots na sala do servidor, controles no lobby e recompensa reduzida. Falta ajuste jogando, teto diário e treino offline |
| Sala no servidor | `apps/game-server/src/room.ts`: cada jogador é um `Slot` com um `Peer` (conexão) e uma fila `inputs` de `InputFrame`. A simulação (`simulate`, `stepJet`, `stepLock`, `stepFire`, `stepGun`, `stepFlaresAndRearm`) só olha a fila, não a conexão |
| Peças prontas no `game-core` | `JetSimulation`, `targetLock`, `rwr` (`evaluateRwr`), `countermeasures`, `GunSystem`, `MissilePool` |
| Mínimo para começar | `MIN_PLAYERS=2`, com uma pessoa em cada equipe |

---

## Decisões de arquitetura

- **O bot roda no servidor, como um jogador sem conexão.** Ele ocupa um `Slot` igual aos outros, com um `Peer` cujo `send` descarta as mensagens. A cada passo da simulação, o cérebro gera um `InputFrame` e o coloca na fila `inputs`. A física, o lock, os mísseis, o canhão, os flares e o dano são os mesmos dos humanos, então o bot não tem como trapacear.
- **O cérebro fica em `packages/game-core/src/ai/`**, puro (sem rede e sem `Date.now`), com sementes fixas. Dá para testar bot contra bot sem rede e, depois, reaproveitar no navegador para um treino offline.
- **O cérebro só vê o que um piloto veria:** posições, velocidades, lock e RWR, tudo vindo do estado da sala. Nada de prever o input de um humano.
- **O cliente quase não muda:** o bot chega nos snapshots como qualquer jato. Só entra uma marca `bot` em `PlayerInfo` para mostrar "BOT" no lobby, no placar, no radar e na lista de abates.

---

## Fase 1: cérebro e testes sem rede

O bot voa sozinho sem cair, persegue, trava, atira e se defende, num teste automático.

- [x] `packages/game-core/src/ai/BotBrain.ts`: `think(view, dt) → FlightInput`, onde `view` traz o próprio jato, os aliados, os inimigos, o próprio lock, o RWR, os mísseis que vêm na direção dele e a arena (chão e bordas)
- [x] **Comportamentos por prioridade**, um por vez, com histerese para não ficar trocando a cada passo:
  1. **Segurança:** altura mínima sobre o terreno (olhando à frente, pela velocidade), limite da arena e velocidade mínima (afterburner abaixo dela)
  2. **Defesa:** com míssil vindo (RWR `launch`), solta flares e faz curva forte perpendicular ao míssil; volta a atacar quando a ameaça passa
  3. **Ataque:** escolhe o alvo (distância, ângulo e quem está mirando nele, com troca só quando o novo alvo é bem melhor), persegue mirando à frente dele, mantém o alvo no cone de lock, lança dentro do alcance e usa o canhão de perto com mira à frente
  4. **Patrulha:** sem alvo, voa para o centro da área de combate em altura média
- [x] **Piloto de baixo nível:** transformar "quero ir para esta direção, a esta velocidade" em pitch, roll e throttle (inclinar e puxar, como um humano), sem atalhos na física
- [x] **Dificuldade** (`BotSkill`: `easy`, `normal`, `hard`):
  - tempo de reação de 0,6 s, 0,35 s e 0,15 s;
  - erro de mira (ruído lento, não tremido);
  - G máximo aceito na curva;
  - chance e atraso de soltar flares;
  - disciplina de míssil (no fácil, lança fora do alcance às vezes).
- [x] Nunca com mira perfeita: mesmo o `hard` erra rajadas e perde locks
- [x] Testes em `packages/game-core/src/ai/*.test.ts`:
  - 10 min de voo sem alvo em cada mapa do TvT, sem bater no chão nem sair da arena;
  - 1 bot contra 1 bot parado: trava e abate;
  - 1 contra 1 bot `normal` contra `normal`: os dois abatem e morrem, o placar não fica 0 a 0 nem 10 a 0;
  - míssil vindo: solta flares e curva;
  - mesma semente dá o mesmo resultado.

**Pronto quando:** uma partida simulada 4v4 só de bots chega ao fim (limite de abates ou de tempo), sem nenhum bot morrer por bater no chão, em todos os mapas do TvT.

---

## Fase 2: bots na sala do servidor e no lobby

Dá para jogar contra bots de verdade, pelo navegador.

- [x] `room.ts`: `addBot(team, skill)` e `removeBot(id)`. O `Peer` do bot tem id próprio (`bot-<sala>-<n>`), callsign `BOT-<nome>`, jato e armas sorteados entre os liberados para o TvT, `send` vazio, e está sempre pronto
- [x] A cada tick, antes do `simulate`, a sala monta o `view` de cada bot, chama o cérebro e coloca o `InputFrame` na fila. O bot passa pelo mesmo `budget` e pelas mesmas checagens dos humanos
- [x] Protocolo: `PlayerInfo.bot?: boolean`. Mensagens do dono da sala `addBot { team, skill }` e `removeBot { id }`; só o dono pode, e só no lobby. Feito como `PlayerInfo.bot?: BotSkill`, `add_bot`/`remove_bot` e erro `not_host`. O `PROTOCOL_VERSION` **não** subiu (continua 4): os campos são opcionais e cliente/servidor antigos seguem compatíveis, então Vercel e VPS podem ser publicados em momentos diferentes
- [x] **Humano toma a vaga de um bot:** quem entra numa sala cheia, mas com bot, substitui um bot da equipe com menos humanos (só no lobby; durante a partida, não)
- [x] Bots contam para o mínimo de jogadores e para o "as duas equipes têm alguém". Uma sala só com bots não começa, porque precisa de pelo menos um humano pronto
- [x] Quando o último humano sai, a sala fecha com os bots (sem partidas fantasmas)
- [x] Lobby (`apps/web/src/Lobby.tsx`): botão "Adicionar bot" em cada equipe e escolha da dificuldade (só o dono vê), "×" para remover e etiqueta "BOT" na lista
- [x] HUD: "BOT" no placar, no radar e na lista de abates (pelo callsign `BOT-<NOME>`; no lobby, etiqueta "BOT · dificuldade")
- [x] Logs: `match_start` com o número de bots; `stats` com o número de bots ativos
- [x] Testes em `room.test.ts`: adicionar e remover bot, humano toma a vaga, partida 1 humano contra 1 bot começa e termina, sala fecha sem humanos

**Pronto quando:** você abre uma sala, adiciona 3 bots, joga um 2v2 contra 2 bots no navegador (local e na VPS), e um amigo que entra na sala toma a vaga de um bot.

---

## Fase 3: ajuste jogando

- [ ] Jogar 5 partidas por dificuldade e anotar: quantos abates o bot faz por partida, se ele morre sozinho, se dá para fugir dele e se ele parece "robótico"
- [ ] Meta: um jogador médio ganha do `easy` com folga, empata com o `normal` e perde do `hard` quase sempre
- [x] Variar o comportamento entre bots da mesma sala (pequena aleatoriedade na agressividade e na altura preferida) para não virarem um enxame idêntico
- [ ] Medir CPU com 4 salas 4v4 com 6 bots cada no teste de carga; o cérebro não pode custar mais que a física

**Pronto quando:** as três dificuldades são diferentes ao jogar e ninguém morre "do nada" para um bot.

---

## Fase 4: recompensas e treino offline

- [ ] **Recompensas** (parcial: fração e abates de bot feitos; teto diário pendente) (`economia-v1.md`, "Repetições automatizadas não geram Credits indefinidos"):
  - [x] abate de bot não conta para bônus, operações e medalhas (`botKills` no relatório);
  - [x] partida com bots rende uma fração dos Credits e XP: `botMatchScale` = 0,5 × humanos/(humanos+bots), entre 0,1 e 0,5;
  - [ ] teto diário de Credits vindo de partidas com bots;
  - [x] o servidor manda no relatório `bots` e `botKills` por jogador (bots ficam fora da lista paga), e a API valida e decide o valor.
- [ ] **Treino offline:** um modo no menu, fora do multiplayer, que roda a mesma simulação e os mesmos bots no navegador (1 contra 1 até 4 contra 4), sem servidor e sem recompensa, ou com a recompensa de missão

**Pronto quando:** jogar contra bots não vira farm de Credits, e dá para treinar contra a IA sem internet.

---

## Decisões em aberto

| Decisão | Sugestão |
| --- | --- |
| Como os bots entram | O dono adiciona. Depois, opção "completar com bots após 30 s" |
| Bots em partida em andamento | Não. Só no lobby, para não mudar o equilíbrio no meio |
| Recompensa contra bots | Fração proporcional aos humanos, com teto diário |
| Nomes | `BOT-` + nome de piloto curto, sempre marcados como bot (nunca fingir que é gente) |

---

## Fora da v1

IA de ataque ao solo e missões de campanha com inimigos, IA que aprende com o jogador, formação e comunicação entre bots (pedir ajuda, cercar), bots com voz.
