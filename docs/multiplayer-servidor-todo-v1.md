# Servidor multiplayer: o que falta

**Atualizado em:** 2026-12-03 (Fase 6 no ar na VPS, `be052b4-dirty`, recompensas ligadas; falta o teste de carga)
**Plano geral:** `docs/multiplayer-tvt-v1.md` (fases 0 a 6 do TvT). Este arquivo detalha só o lado do **servidor** e o que ainda falta para o TvT ficar jogável e seguro.

Marque `[x]` ao concluir. Cada fase termina com um critério de "pronto" que dá para testar.

---

## Onde estamos

| Item | Estado |
| --- | --- |
| Servidor (`apps/game-server`) | Node + `ws`, 30 Hz, autoritativo para o **voo e o combate** (lock, mísseis, flares, dano, morte, placar). Protocolo 3. A VPS roda a Fase 6 (`version` `be052b4-dirty` no `/health`) |
| Hospedagem | VPS Hostinger São Paulo, container `afd-game` em `/opt/afd-game`, rede `n8n-stack_default` |
| Endereço | `wss://srv1975703.hstgr.cloud/afd/` (Caddy, `handle_path /afd/*`) |
| Login | `AUTH_MODE=api`: valida o token com `GET https://airforcedashi.vercel.app/api/me` e confere se o jato e as armas do `hello` são do jogador (senão `loadout`, 4003) |
| Origens aceitas | localhost, `https://airforcedashi.vercel.app` e os previews `airforcedashi-*-gabriells-projects-e500fc5c.vercel.app`; qualquer outro site é recusado (401). A API da Vercel tem o mesmo CORS |
| Testes de ponta a ponta na VPS | 1v1: ~32 snapshots/s, 101 de 101 inputs confirmados, RTT 5–9 ms. 2v2: 30,1 snapshots/s, CPU do container 4,2%, 21,6 MiB |
| Recompensas e reconexão (Fase 5) | No ar: o log `config` da VPS traz `"rewards": true` e o segredo no container tem 16 caracteres, igual ao `.env` local e ao mínimo da API |
| Operação (Fase 6) | Publicada na VPS em 2026-12-03. O `/health` mostra `version`, `protocol`, `draining` e `live`. Falta o teste de carga com bots |
| Cliente | Lobby real conectado ao servidor, HUD de combate completo (placar, tempo, kills, vida, proteção, kill feed), tela de resultado |

---

## Fase A: fechar o que ficou aberto ✅

Implementada em `45c6938` (multiplayer commitado) e `ac8892f` (origens e loadout), documentada em `bc82fec`. O servidor da VPS já roda esse código.

- [x] **Commitar o trabalho do multiplayer** (`45c6938`): `packages/net-protocol`, `apps/game-server`, `game-core` (`sim/`, `net/`, `math/quat.ts`, `math/rng.ts`, `JetSimulation`), `game-render/src/net`, `apps/web/src/net`, `NetTest.tsx`, `FreeFlight.tsx`, `FlightScene.ts`
- [x] **Teste com 4 jogadores** (2v2) na VPS: 30,1 snapshots/s, CPU do container 4,2%, 21,6 MiB de memória
- [x] **Origens permitidas mais estritas** (`ac8892f`): o padrão do código passou a ser só localhost, `https://airforcedashi.vercel.app` e os previews do projeto (`airforcedashi-*-gabriells-projects-e500fc5c.vercel.app`), sem `*.vercel.app` genérico. `ALLOWED_ORIGINS` no `.env` continua podendo sobrescrever, mas não é preciso. A API da Vercel ganhou o mesmo CORS. Verificado na VPS: origem do projeto e localhost dão 101, outro `*.vercel.app` dá 401
- [x] **Conferir aeronave e armamento do `hello`** (`ac8892f`): o jato precisa estar na frota do jogador (vinda do `/me`) e cada arma precisa ser compatível com o jato; senão o servidor responde `error: "loadout"` e fecha com 4003. Verificado na VPS. `PROTOCOL_VERSION` continua 2
- [x] **Limpar os convidados de teste** no Supabase: `NETTEST`, `NETPROBE`, `PROBE-A`, `PROBE-B` já não existiam; os 8 bots do teste 2v2 foram apagados

### Verificações manuais que ainda valem a pena

Não bloqueiam a Fase 3, mas dependem de alguém na frente do jogo ou da VPS:

- [ ] **Teste no navegador contra a VPS:** dois navegadores diferentes (o token fica no `localStorage`, e o mesmo jogador entrando duas vezes derruba o primeiro), Vite com `VITE_API_URL=https://airforcedashi.vercel.app/api`, página `http://localhost:5173/?mp=wss://srv1975703.hstgr.cloud/afd/`. Confirmar de perto o modelo, a skin e a pós-combustão do jato remoto, e as correções em 0 no HUD de rede
- [ ] **Sentir o voo** com o passo fixo em monitores de 60 Hz e 144 Hz
- [ ] **VPS:** reiniciar quando der (o Ubuntu pede `System restart required`, 49 atualizações pendentes), confirmar que o `afd-game` volta sozinho (`restart: unless-stopped`) (relógio conferido em 03/12/2026: NTP ativo e sincronizado)

**Pronto quando:** duas pessoas em PCs diferentes voam juntas pela VPS, vendo uma à outra, com o código commitado. O código e a VPS estão prontos; falta só o teste com pessoas.

---

## Fase 3: combate no servidor ✅

O servidor é dono de tudo o que decide quem acerta quem. O cliente só manda os botões, prevê o próprio voo e desenha o que o servidor diz.

> **Correção deste to-do (2026-12-03):** uma versão anterior marcava a Fase 3 como pronta, mas o código era um rascunho que não compilava, com fogo amigo, lock em aliados, munição gasta em dobro, mísseis que não sumiam ao acertar, flares sem efeito, `setTimeout` para voltar ao lobby e nenhum teste de combate. Foi reescrita; o que está abaixo é o estado verificado.

Arquivos: `apps/game-server/src/combat.ts` (regras puras), `apps/game-server/src/room.ts` (a partida), `packages/net-protocol/src/index.ts` (protocolo 3), `packages/game-render/src/net/NetCombat.ts` e `FlightScene.ts` (cliente), `apps/web/src/net/NetClient.ts`, `apps/web/src/net/MatchHud.tsx`, `apps/web/src/NetTest.tsx`.

### 3.1 Estado da partida

- [x] Estado de combate por jogador na `Room`: vida, trilhos de mísseis (`Arsenal`), flares (`CountermeasureSystem`), lock (`TargetLockTracker`), vivo/morto, tempo para renascer, proteção de spawn, abates e mortes
- [x] Ordem fixa do passo documentada no topo de `room.ts`: inputs → voo (coleta os pulsos FIRE/FLARE de cada quadro simulado) → locks → disparos → flares e recarga → mísseis (busca, desvio, acerto, dano) → morte e respawn → vitória → snapshot
- [x] Aleatoriedade com semente: a semente da partida vem de `opts.seed` ou é sorteada uma vez; cada jogador tem o próprio gerador de flares derivado dela

### 3.2 Lock e RWR

- [x] `TargetLockTracker` roda no servidor ao longo do **nariz** do jato (não do vetor velocidade). Candidatos: só inimigos vivos e sem proteção de spawn
- [x] O snapshot leva `lockId`, `lockProgress` e a flag `LOCKED` de cada jato
- [x] O cliente desenha a caixa de lock no jato remoto travado e o RWR vem do servidor: míssil com `target` = eu acende o alerta de míssil, inimigo com `lockId` = eu acende o de radar

### 3.3 Mísseis

- [x] `FIRE` é um pulso por quadro de input; o servidor confere munição (perfil da arma: `resolveLoadoutPerformance().aaCombat`) e cadência (0,35 s). Recarga de um míssil por vez
- [x] Lock completo no disparo → míssil guiado naquele jogador (curva de 2,4 rad/s, igual ao single player). Sem lock → tiro reto com queda leve
- [x] Simulação a 30 Hz num módulo próprio (`combat.ts`), sem o `MissileSystem` de missão (que não tem dono, time nem alvo por jogador)
- [x] Snapshot leva os mísseis vivos (`id`, dono, alvo, posição, velocidade). O cliente desenha com o `MissileFx` em vagas estáveis, adianta pela velocidade até o tempo atual e explode quando o id some
- [x] Tempo de vida, queda no mar (y ≤ 0) e alvo morto/protegido/saiu encerram ou cegam o míssil (alvo perdido → segue reto)
- [ ] Previsão do próprio disparo (o míssil aparece ~1 RTT depois do clique). Avaliar quando houver teste com ping real

### 3.4 Flares

- [x] `FLARE` usa o `CountermeasureSystem` do jogador no servidor. Um buscador que se aproxima (80–900 m, fechando) troca para a nuvem de flares e **nunca mais volta**; a espoleta também ignora o jato que o enganou
- [x] Flag `FLARES` no snapshot; o cliente desenha a nuvem nos jatos remotos. O modo automático de flares das configurações usa as ameaças vindas do servidor

### 3.5 Acerto, dano, morte e respawn

- [x] Acerto por varredura (segmento do míssil no tick, no referencial do jato): mísseis a ~45 m por tick não atravessam o alvo. Raio = `hitRadius` da arma + 8 m
- [x] Sem fogo amigo. Dano = 55% do dano da arma (dois acertos derrubam)
- [x] Morte: flag `DEAD`, o jato para de voar mas os inputs continuam confirmados; evento `kill` (quem, em quem, arma, tempo) para todos
- [x] Respawn em 4 s no ponto de nascimento do time, com vida, mísseis e flares cheios e 3 s de proteção (flag `PROTECTED`: ninguém trava nem acerta). Atirar encerra a proteção
- [x] **Decisão:** chão e limites da Arena **não** matam. O modelo de voo já impede a queda (piloto automático acima do chão, paredes suaves no `containBox`), igual ao single player. Só míssil derruba
- [x] Cliente: explosão e jato escondido ao morrer, tela "ABATIDO por X · retorno em N s", nada de voo nem input enquanto morto, volta pelo snap de reconciliação

### 3.6 Placar e fim de partida

- [x] Placar por time no snapshot (`score`) e por jogador (`kills`, `deaths`); tempo restante (`timeLeft`)
- [x] Vitória conferida a cada tick: limite de abates (padrão 10, `KILL_LIMIT`), relógio (padrão 600 s, `MATCH_SECONDS`; empate se igual) ou W.O. quando um time esvazia
- [x] Fase `ended`: mensagem `end` com vencedor, motivo, placar, duração e a lista de jogadores (quem saiu fica com `abandoned: true`, para a Fase 5). Volta ao lobby depois de 8 s **contados em ticks** (sem `setTimeout`), todos com `ready = false`
- [x] Cliente de teste: placar, relógio, barra de casco, K/D e lista de abates (`MatchHud`), tela de resultado ao receber `end`, volta para a sala quando ela volta ao lobby

### 3.7 Testes

- [x] Protocolo 3 (`PROTOCOL_VERSION = 3`): ida e volta de jatos, mísseis, placar, `kill` e `end`; dados malformados descartados
- [x] `combat.test.ts` (11): recarga e cadência, dano PvP, tiro reto, guiado vira, flare desvia só na faixa e não volta, alvo perdido, acerto sem atravessar, movimento relativo, vencedor
- [x] `room.combat.test.ts` (11): trava e mata com mísseis guiados e conta o abate; mísseis no snapshot; morto não voa; respawn com proteção; atirar tira a proteção; flare salva; aliado nunca travado nem atingido; fim por abates e volta ao lobby; fim por tempo (empate); W.O. com abandono; lock no snapshot
- [x] `combat.net.test.ts`: dois clientes sem tela por socket de verdade: um trava e dispara, o outro morre, os dois recebem `kill` e `end`, a sala volta ao lobby
- [x] Teste no navegador (local, contra um bot): o bot trava e dispara, o míssil aparece, o jato explode, "ABATIDO por BOT", lista de abates e placar 0–1 corretos
- [x] **Na VPS, com duas pessoas:** subir o servidor novo (protocolo 3; o site publicado precisa do cliente novo ao mesmo tempo) e jogar um 1v1 até o fim (feito junto com o teste da Fase 4, 2026-12-03)

**Pronto quando:** numa sala 1v1 pela VPS, um jogador trava, dispara, o outro solta flare ou morre, renasce, e a partida termina com vencedor. Verificado na VPS com duas pessoas.

---

## Fase 4: lobby de verdade e HUD ✅

> **Correção deste to-do (2026-12-03):** outra versão marcava tudo como feito, mas o `Lobby.tsx` não compilava (o build da Vercel falharia), o botão **Pronto** ficava travado depois de criar ou entrar numa sala (a partida nunca começava), o radar não tinha cores por time e as configurações mudadas durante a partida eram descartadas. Foi corrigido; abaixo está o estado verificado.

- [x] `Lobby.tsx` ligado ao servidor: conectar, criar sala 2v2 ou 4v4, entrar por código, ver as vagas dos dois times, trocar de time, pronto, contagem e início da partida
- [x] Fora o que era fixo: ACE-9 e GHOST, "3 / 8", "Ping 28ms" (agora o `rttMs` real, atualizado a cada segundo) e "Pacific Islands · 4v4" (agora Arena, com o tamanho e o código da sala). O jato de cada piloto aparece pelo nome (`aircraftLabel`)
- [x] Sem a vitória simulada do botão **Pronto** (`simulateMatch` e o `/rewards/grant` saíram do lobby). A API recusa `mode: "tvt"` vindo do cliente desde a Fase 5
- [x] Endereço do servidor vem de `DEFAULT_SERVER_URL` (localhost no dev, VPS em produção) e o token da sessão de economia; sem campo de URL
- [x] HUD de TvT: placar, tempo, casco, K/D e lista de abates (`MatchHud`) e, no radar, aliados em azul e inimigos em vermelho
- [x] Resultado ao receber `end`: tela sobre o voo congelado e, de volta ao lobby, a mesma tela em janela com **Fechar**
- [x] Mensagens de erro legíveis por código do protocolo (sala cheia, sala não existe, versão desatualizada → "recarregue a página", login, loadout) e aviso quando a conexão cai
- [x] Tela de teste `?mp` removida: `NetTest.tsx`, o `?mp` do `App.tsx` e o CSS dela
- [x] Configurações mudadas no menu de pausa durante a partida são salvas como no voo livre
- [x] Avatar de cada piloto no lobby: `avatarId` opcional no `hello` (0..5; cliente antigo = 0) e em `PlayerInfo`. Continua protocolo v3
- [x] **Loadout** a partir da sala mantém a conexão e a vaga: o `NetClient` fica em `net/lobbySession.ts`, fora do React. Ao sair do lobby o jogador deixa de estar pronto, e o Hangar mostra **← Sala**. Na volta, o cliente manda `{t:"loadout"}` com jato, skin, armas e avatar. O servidor confere de novo a posse e a compatibilidade (`loadoutAllowed`) e só aceita na fase de lobby; se recusar, responde `error loadout` sem derrubar a conexão. A conexão só fecha ao sair do par Lobby/Hangar (por exemplo, voltando ao Pré ou ao Menu)
- [x] **Abandonar** a partida (menu de pausa) volta ao lobby fora da sala, com o aviso "Você abandonou a partida." (antes a tela mostrava a sala antiga)

**Verificado no navegador (local, contra um bot):** conectar, código inválido ("Sala não encontrada."), criar 2v2, o bot entra no time vermelho, Pronto, contagem, partida com HUD, inimigo vermelho no radar, abatido e respawn, o bot sai → "VITÓRIA · time adversário saiu", volta ao lobby com o resultado e Pronto liberado. Depois: avatar do bot visível para o outro jogador, ida ao Loadout e volta para a mesma sala sem reconectar (troca de míssil e skin aceita pelo servidor), saída do par Lobby/Hangar fecha a conexão, Abandonar limpa a sala. Typecheck, 327 testes e build do web passando.

**Pronto quando:** dá para jogar uma partida inteira pelo site publicado na Vercel, do menu ao resultado, sem a tela de teste. Feito: `d43197c` publicado, servidor na VPS conferido pelo hash, partida entre duas pessoas pelo site sem problemas (2026-12-03).

---

## Fase 5: recompensas e integridade ✅ (falta o segredo em produção)

Quem venceu uma partida TvT agora só o servidor do jogo diz. Ao fim de cada partida ele manda o resultado de todos para a API, que paga cada jogador uma única vez.

- [x] **Recompensa dada pelo servidor.** Rota `POST /server/match-result` na API, que só aceita o segredo `GAME_SERVER_SECRET` (comparação em tempo constante; sem segredo, ou com menos de 16 caracteres, a rota responde 503 e o servidor não manda nada). O corpo é validado (`parseMatchReport`: id, vencedor, motivo, até 8 jogadores, sem repetidos, números inteiros). O servidor envia com limite de 8 s e tenta de novo em 1 s, 4 s e 15 s; recusa (4xx) não é repetida. Cada jogador online recebe `{t:"reward"}` com créditos, XP, multa e saldo, e o lobby mostra "+160 CR · +145 XP" na tela de resultado e atualiza os créditos do topo
- [x] `/rewards/grant` recusa `mode: "tvt"` (403 `tvt_server_only`), e a própria economia só paga TvT marcado como vindo do servidor (`trusted`)
- [x] `matchId` é um UUID gerado pelo servidor no início da partida (vai no `start` e no `end`). A economia grava `tvt:<matchId>:<playerId>`, então reenviar o mesmo resultado não paga ninguém de novo
- [x] **Abandono:** quem sai antes do fim não ganha nada e perde 25 CR (`TVT_ABANDON_PENALTY`, nunca abaixo de zero). Contra combinar vitória: uma desistência do outro time antes de 60 s (`TVT_MIN_FORFEIT_WIN_SEC`) não conta como vitória, só como participação
- [x] **Reconexão:** se a conexão cai no meio da partida (ou na contagem), o servidor guarda a vaga por `RECONNECT_SECONDS` (20 s; 0 desliga) e voa o jato no último comando. O cliente tenta voltar sozinho a cada 1,5 s por até 18 s, mostra "CONEXÃO PERDIDA · Reconectando…" e segura o jato na tela. Na volta o `welcome` diz `resumed: true`, o servidor manda a sala e a partida de novo, e o jogador segue com o mesmo jato, vida e placar. Um segundo login com o socket antigo ainda pendurado também assume a vaga. Passado o prazo, o jogador sai como abandono (o time pode perder por desistência). No lobby, cair continua tirando da sala na hora
- [x] Cache do `/me` por 5 min (até 2000 tokens; só respostas boas). Se o jato ou a arma for recusado, o servidor pergunta de novo à API antes de recusar: quem comprou um jato no Hangar com a sala aberta não fica preso no cache
- [x] Logs de abuso e de partida (JSON por linha): `rate_limited`, `bad_messages`, `input_flood` (mais de 90 quadros de input descartados em 10 s), `player_dropped`, `player_resumed`, `reconnect_timeout`, `match_end` (placar, duração, quem abandonou), `rewards` e `reward_*` (erros e novas tentativas)
- [x] Correção na economia: vencer nunca dá menos XP que perder (antes, com poucos abates, o vencedor ganhava 144 XP e o perdedor 145)
- [x] **Produção:** `GAME_SERVER_SECRET` está na Vercel e no `/opt/afd-game/.env` (16 caracteres, o mesmo valor dos dois lados). Em 2026-12-03 o container foi recriado com a Fase 6 e o log `config` saiu com `"rewards": true` (antes era `rewards_off`)

**Verificado localmente (2026-12-03):** API só em memória (porta 8788, sem Supabase) e servidor em modo `api` (porta 2568) com segredo de teste. Script com dois jogadores reais: TvT pelo cliente recusado (403), partida até o limite de abates com os dois pagos e carteiras batendo, queda e volta na mesma vaga e na mesma partida com inputs aceitos, queda sem volta → desistência, abandono e multa de 25 CR, desistência cedo sem vitória. No navegador: aviso de reconexão, volta automática, "+160 CR · +145 XP" no resultado, créditos do topo atualizados (660 → 820) e "Partida abandonada: −25 CR" (820 → 795). Typecheck, 349 testes e builds (site, servidor e API da Vercel) passando.

**Pronto quando:** o cliente não consegue mais dar recompensa de TvT para si mesmo, e cair a internet por alguns segundos não tira o jogador da partida. Os dois valem em produção: a API recusa TvT vindo do cliente, e o servidor da VPS está com `"rewards": true`.

---

## Fase 6: operação na VPS ✅ (no ar; falta o teste de carga)

Atualizar o servidor virou um comando, o `/health` diz qual versão está no ar, e um restart não derruba as partidas em andamento. Deploy de 2026-12-03: hash `84bbfb63e211c9231198c90dd53e73df74088f0e72214a261c593d376da7308c`, `/health` com `"version": "be052b4-dirty"`. O sufixo `-dirty` vem só de uma alteração local em `n8n-alerta-health.json`; o código do servidor é o commit `be052b4`, que inclui a Fase 6 (`3a93567`).

- [x] **Script de deploy** (`apps/game-server/deploy/deploy.ps1`): roda os testes do servidor, gera o pacote, envia `Dockerfile`, `compose.yml`, `server.mjs` e `loadtest.mjs` com `scp` (sua chave `id_ed25519_vps`) e mostra o hash e os comandos para rodar na VPS. O restart continua com você, na VPS
- [x] **Versão no `/health`:** o build (`scripts/build.mjs`) grava o commit no pacote (`-dirty` se havia mudança sem commit). O `/health` mostra `version`, `protocol`, `uptimeSec`, `draining`, `conns`, `rooms`, `players` e `live` (partidas em andamento); a linha `config` do log também traz a versão
- [x] **Atualizar sem derrubar partidas:** no SIGTERM (`docker stop`, `docker compose up` depois de um build) o servidor para de aceitar salas novas (`create`, `join` e `ready` respondem `error: "draining"`, e o lobby mostra "O servidor vai reiniciar em instantes"), espera as partidas em andamento e o envio das recompensas acabarem, até `DRAIN_SECONDS` (padrão 300), e fecha os sockets com 1012. Quem cair no meio continua podendo voltar durante a espera. O `compose.yml` dá 330 s (`stop_grace_period`) antes do Docker matar o processo. Um segundo sinal, ou Ctrl+C, para na hora
- [x] **Logs:** além de `match_end`, `rewards` e os de abuso, agora há `match_start` (sala, matchId, tamanho, jogadores), `stats` a cada 10 min enquanto houver alguém conectado (`STATS_SECONDS`), `ip_limited`, `server_full`, `drain_start` e `drain_done` (quanto esperou, quantas partidas cortou)
- [x] **Limites por IP:** até 12 sockets abertos por IP (`MAX_CONNS_PER_IP`, recusa com HTTP 429) e 500 no total (`MAX_CONNS`, 503). O IP vem do `X-Forwarded-For` que o Caddy acrescenta (o último da lista, então um cabeçalho forjado pelo cliente não escapa do limite); ligado por padrão em produção (`TRUST_PROXY`). 12 deixa uma casa com vários jogadores e reconexões jogar junto
- [x] **Teste de carga com bots** (`apps/game-server/scripts/loadtest.ts`, empacotado em `deploy/loadtest.mjs`): abre N salas 4v4 de bots que voam e atiram e mede snapshots/s por bot, atraso do input e banda. No PC (2026-12-03): 4 salas (32 bots) e 16 salas (128 bots) a 30,0 snapshots/s por bot, atraso de 0,6 quadro, sem quedas; 128 jogadores geram ~6 MB/s de download (~45 KB/s por jogador)
- [ ] **Teste de carga na VPS:** medir com 4, 8 e 16 salas num container separado com o mesmo limite de 1 CPU e 512 MB (comandos abaixo), olhando `docker stats` e se o n8n continua respondendo
- [x] **Alerta de queda no n8n:** configurado em 2026-12-03 (o n8n alcança o servidor: `200`, `"ok": true`). Workflow em `apps/game-server/deploy/n8n-alerta-health.json` (importar no n8n, escolher a credencial do Gmail, trocar o destinatário e ativar). A cada minuto consulta `http://afd-game:2567/health` pela rede Docker (timeout 5 s; de dentro do container do n8n o domínio público resolve para 127.0.1.1 e dá ECONNREFUSED); manda e-mail quando falha 2 vezes seguidas e outro quando volta, nunca repetido. O estado fica no *Static Data*, que só é salvo com o workflow ativo. Limite: se a VPS inteira cair, o n8n cai junto e não avisa. Teste rápido do e-mail: URL `/health-teste`, `FALHAS_PARA_ALERTAR = 1`, *Execute workflow*, e desfazer as duas mudanças
- [x] **`MIN_PLAYERS=2` revisado:** fica 2. Com poucos jogadores ainda, deixar uma sala 2v2 ou 4v4 começar como 1v1 é o que permite jogar; as duas equipes precisam ter alguém. Aumentar quando houver gente para encher salas

### Teste de carga na VPS

Com o `loadtest.mjs` já em `/opt/afd-game` (o `deploy.ps1` envia), suba um servidor de teste separado, sem login e sem limite por IP, com os mesmos limites de CPU e memória:

```bash
docker run -d --name afd-game-load --network n8n-stack_default --cpus 1 -m 512m   -e NODE_ENV=development -e AUTH_MODE=dev -e MAX_CONNS_PER_IP=1000 -e STATS_SECONDS=0 afd-game:latest
docker run --rm --network n8n-stack_default -v /opt/afd-game/loadtest.mjs:/app/loadtest.mjs:ro   node:22-alpine node /app/loadtest.mjs ws://afd-game-load:2567 --rooms 4 --seconds 60
```

Repita com `--rooms 8` e `--rooms 16`. Em outro terminal, `docker stats afd-game-load` mostra CPU e memória. No fim, `docker rm -f afd-game-load`. O resultado é bom enquanto a média ficar perto de 30 snapshots/s e nenhum socket for fechado.

**Pronto quando:** atualizar o servidor é um comando, uma queda gera aviso, e o teste de carga mostra quantas salas a VPS aguenta. O comando, o restart sem derrubar partidas, o alerta e o deploy estão prontos; falta o teste de carga na VPS.

---

## Fora da v1

Matchmaking por habilidade, ranking competitivo, salas públicas listadas, chat, modo espectador, replays, mais de um mapa no TvT e servidores em outras regiões.

---

## Referência rápida

| Tarefa | Como |
| --- | --- |
| Servidor local | `npm run game-server` (frente a frente) ou `npm run game-server:formation` (lado a lado) |
| Testes do servidor | `npm run test -w @afd/game-server` |
| Bundle para a VPS | `npm run build -w @afd/game-server` → `apps/game-server/deploy/server.mjs` e `loadtest.mjs` |
| Deploy (PC) | `powershell -ExecutionPolicy Bypass -File apps/game-server/deploy/deploy.ps1` (testes, build, `scp`, mostra os comandos da VPS) |
| Teste de carga local | `npm run loadtest -w @afd/game-server -- ws://localhost:2567 --rooms 4` (servidor com `MAX_CONNS_PER_IP=1000`) |
| Enviar para a VPS (PC) | `scp -i $env:USERPROFILE\.ssh\id_ed25519_vps apps/game-server/deploy/Dockerfile apps/game-server/deploy/compose.yml apps/game-server/deploy/server.mjs root@82.25.68.209:/opt/afd-game/` |
| Subir na VPS | `cd /opt/afd-game && docker compose build && docker compose up -d` (espera as partidas em andamento acabarem, até 5 min) |
| Recriar com `.env` novo | `docker compose up -d --force-recreate` |
| Logs | `docker logs afd-game --tail 50` |
| Saúde | `curl -s https://srv1975703.hstgr.cloud/afd/health` |
| Regras da partida | `KILL_LIMIT` (padrão 10) e `MATCH_SECONDS` (padrão 600) no `/opt/afd-game/.env` |
| Recompensas | `GAME_SERVER_SECRET` igual na Vercel e no `/opt/afd-game/.env` (16+ caracteres) |
| Reconexão | `RECONNECT_SECONDS` (padrão 20, 0 desliga) no `/opt/afd-game/.env` |
| Restart sem derrubar partidas | `DRAIN_SECONDS` (padrão 300, menor que o `stop_grace_period` de 330 s do `compose.yml`) |
| Limites de conexão | `MAX_CONNS_PER_IP` (padrão 12) e `MAX_CONNS` (padrão 500) |
| Qual versão está no ar | `curl -s https://srv1975703.hstgr.cloud/afd/health` → `version` |
| Lado a lado na VPS | `SPAWN_MODE=formation` no `/opt/afd-game/.env` e recriar |
| Voltar o Caddy | `cat /opt/n8n-stack/Caddyfile.bak-afd > /opt/n8n-stack/Caddyfile` e `caddy reload` |

---

## Partida rápida (dez/2026)

Entrar sem código. Compatível com o `PROTOCOL_VERSION` 5 (mensagens e campos novos são opcionais).

- [x] `quick`: entra na sala aberta no lobby com mais pessoas; se não houver, cria uma sala rápida 2v2
- [x] "Criar sala" segue privada; com "Aberta ao público" a partida rápida também envia gente para ela (o dono continua mandando)
- [x] Sala rápida começa sozinha: 10 s com pessoas nas duas equipes, sem bots; senão, em 30 s completa com bots. "Começar já" (todos) pula a espera
- [x] Sozinho depois de uma partida, a próxima contra bots pede um clique (aba parada não gera XP)
- [x] Ida ao hangar segura o relógio por até 60 s (`away`)
- [ ] Publicar na VPS (antes da web) e testar com dois navegadores
