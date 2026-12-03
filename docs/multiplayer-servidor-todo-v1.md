# Servidor multiplayer: o que falta

**Atualizado em:** 2026-12-02
**Plano geral:** `docs/multiplayer-tvt-v1.md` (fases 0 a 6 do TvT). Este arquivo detalha só o lado do **servidor** e o que ainda falta para o TvT ficar jogável e seguro.

Marque `[x]` ao concluir. Cada fase termina com um critério de "pronto" que dá para testar.

---

## Onde estamos

| Item | Estado |
| --- | --- |
| Servidor (`apps/game-server`) | Node + `ws`, 30 Hz, autoritativo para o **voo** |
| Hospedagem | VPS Hostinger São Paulo, container `afd-game` em `/opt/afd-game`, rede `n8n-stack_default` |
| Endereço | `wss://srv1975703.hstgr.cloud/afd/` (Caddy, `handle_path /afd/*`) |
| Login | `AUTH_MODE=api`: valida o token com `GET https://airforcedashi.vercel.app/api/me` |
| Teste de ponta a ponta na VPS | 2 jogadores, sala, contagem, ~32 snapshots/s, 101 de 101 inputs confirmados, RTT 5–9 ms |
| O que o servidor **ainda não faz** | combate, placar, fim de partida, recompensa, reconexão |
| Cliente | só a tela de teste `?mp`, que existe apenas no código local (o multiplayer não foi commitado) |

---

## Fase A: fechar o que ficou aberto

Pendências pequenas, antes de começar o combate.

- [x] **Commitar o trabalho do multiplayer.** (feito em `45c6938`; origens e loadout em `ac8892f`) Tudo das fases 0–2 e o servidor estão só na máquina local: `packages/net-protocol`, `apps/game-server`, `game-core` (`sim/`, `net/`, `math/quat.ts`, `math/rng.ts`, `JetSimulation`), `game-render/src/net`, `apps/web/src/net`, `NetTest.tsx`, `FreeFlight.tsx`, `FlightScene.ts`. Separar dos outros trabalhos em andamento (mapas, `PauseMenu`, `Gameplay`) em commits próprios
- [ ] **Teste no navegador contra a VPS.** Dois navegadores diferentes (o token fica no `localStorage`, e o mesmo jogador entrando duas vezes derruba o primeiro), Vite com `VITE_API_URL=https://airforcedashi.vercel.app/api`, página `http://localhost:5173/?mp=wss://srv1975703.hstgr.cloud/afd/`. Confirmar o modelo, a skin e a pós-combustão do jato remoto de perto e as correções em 0 no HUD de rede
- [x] **Teste com 4 jogadores** (2v2) na VPS: 30,1 snapshots/s, CPU do container 4,2%, 21,6 MiB de memória
- [ ] **Sentir o voo** com o passo fixo em 60 Hz e 144 Hz
- [x] **Origens permitidas mais estritas.** Verificado na VPS: origens do projeto e localhost dão 101; origens de fora dão 401. Sem `ALLOWED_ORIGINS` no `.env`: o padrão do código já é essa lista Hoje o padrão aceita qualquer `*.vercel.app`, inclusive sites de outras pessoas. Trocar por `ALLOWED_ORIGINS` no `.env` da VPS com só `https://airforcedashi.vercel.app`, os previews do projeto (`https://airforcedashi-*-gabriells-projects-e500fc5c.vercel.app`) e localhost
- [x] **Conferir aeronave e armamento do `hello`.** Verificado na VPS: jato não possuído e arma incompatível dão `loadout` com 4003 Hoje o servidor aceita o que o cliente diz. O `/me` já devolve a frota e o inventário: guardar isso no `Authenticator` e recusar (`error: "loadout"`) avião ou arma que o jogador não tem
- [ ] **VPS:** reiniciar quando der (o Ubuntu pede `System restart required`, 49 atualizações pendentes) e confirmar que o `afd-game` volta sozinho (`restart: unless-stopped`). Conferir o relógio (`timedatectl`: NTP ativo)
- [x] **Limpar os convidados de teste** no Supabase: `NETTEST`, `NETPROBE`, `PROBE-A`, `PROBE-B` já não existiam; os 8 bots do teste foram apagados

**Pronto quando:** duas pessoas em PCs diferentes voam juntas pela VPS, vendo uma à outra, com o código commitado.

---

## Fase 3: combate no servidor

O servidor passa a ser dono de tudo o que decide quem acerta quem. O cliente só mostra e prevê o próprio jato.

### 3.1 Estado da partida

- [ ] `Room` ganha o estado de combate por jogador: vida (já vai no snapshot como `health`), munição de mísseis e flares por arma do loadout, `alive`, tempo para renascer, abates e mortes
- [ ] Ordem fixa do passo do servidor: inputs → voo → disparos → mísseis → flares → colisões e acertos → mortes e respawn → snapshot. Documentar no topo de `room.ts`
- [ ] Tudo o que é aleatório usa o `Rng` da sala (semente em `MatchStart.seed`), nunca `Math.random`

### 3.2 Lock e RWR

- [ ] Rodar `TargetLockTracker` (`game-core/src/combat/targetLock.ts`) no servidor para cada jogador, com os inimigos da sala como alvos (aliados nunca)
- [ ] O lock vira estado do servidor: quem está travando quem e o progresso do lock. Mandar para o cliente para o HUD mostrar o lock e o RWR (`evaluateRwr`) avisar quem está sendo travado
- [ ] O cliente pode mostrar o progresso do lock local para a sensação, mas o disparo só vale com o lock confirmado pelo servidor

### 3.3 Mísseis

- [ ] Botão `FIRE` (já existe em `Btn`): o servidor confere munição, cadência e lock, e cria o míssil na sala
- [ ] Simular os mísseis no servidor a 30 Hz com a mesma física do single player (verificar se `MissilePool` não depende de three.js; se depender, separar a parte de física para o `game-core`)
- [ ] Protocolo: mísseis vivos no snapshot (id, dono, posição, direção, alvo) **ou** eventos `missile_fire` / `missile_end` com o cliente simulando a trajetória. Decidir pelo tamanho: com 8 jogadores e vários mísseis, eventos gastam menos banda
- [ ] O cliente desenha os mísseis interpolados como os jatos remotos; o próprio disparo aparece na hora (previsão) e é corrigido quando o servidor confirma
- [ ] Tempo de vida, perda de lock e queda no chão encerram o míssil

### 3.4 Flares

- [ ] Botão `FLARE`: o servidor solta os flares (`countermeasures.ts`, já com semente) e calcula se o míssil troca de alvo
- [ ] Flag `JetFlag.FLARES` no snapshot para o cliente mostrar o efeito nos jatos remotos

### 3.5 Acerto, dano, morte e respawn

- [ ] Detecção de acerto no servidor (distância de proximidade do míssil ao jato), com dano por arma
- [ ] Morte: `JetFlag.DEAD`, o jato para de receber input, evento `kill` (quem matou, quem morreu, arma)
- [ ] Colisão com o chão e com os limites da Arena também matam (hoje `containBox` só segura o jato)
- [ ] Respawn depois de N segundos no lado do time, com alguns segundos de proteção
- [ ] Morto não trava ninguém e não pode ser travado

### 3.6 Placar e fim de partida

- [ ] Placar por time e por jogador (abates, mortes, assistências se for simples)
- [ ] Condição de vitória: primeiro time a X abates **ou** maior placar ao fim de Y minutos (valores em `docs/telas-produto-v1.md` §3.10)
- [ ] Fase `ended` na `Room`: congela a partida, manda o resultado (`t: "end"`, com placar final e vencedor) e volta a sala para o lobby depois de alguns segundos
- [ ] Jogador que sai no meio conta como abandono (usado na Fase 5)

### 3.7 Testes

- [ ] Testes de sala: lock só em inimigo, disparo sem munição é ignorado, míssil acerta e mata, flare desvia com semente fixa, respawn, placar e vitória
- [ ] Teste de rede estilo `netloop.test.ts` com dois clientes sem tela: um trava e dispara no outro, o outro morre e renasce
- [ ] Subir `PROTOCOL_VERSION` para 3 (as mensagens mudam); o servidor já recusa versão errada com o código 4000

**Pronto quando:** numa sala 1v1 pela VPS, um jogador trava, dispara, o outro solta flare ou morre, renasce, e a partida termina com vencedor.

---

## Fase 4: lobby de verdade e HUD

- [ ] Ligar `Lobby.tsx` ao servidor: criar sala, entrar por código, ver as vagas dos dois times, trocar de time, pronto, contagem
- [ ] Ler o endereço do servidor de `DEFAULT_SERVER_URL` (já aponta para a VPS em produção) e o token da sessão de economia, sem campo de URL
- [ ] HUD de TvT: placar dos times, tempo restante, lista de abates, aliados e inimigos com cores diferentes no radar
- [ ] Tela de resultado do time ao receber `end`
- [ ] Mensagens de erro legíveis: sala cheia, sala não existe, versão desatualizada ("recarregue a página"), conexão caiu
- [ ] Remover a tela de teste `?mp` (`NetTest.tsx`) e o `?mp` do `App.tsx`

**Pronto quando:** dá para jogar uma partida inteira pelo site publicado na Vercel, do menu ao resultado, sem a tela de teste.

---

## Fase 5: recompensas e integridade

- [ ] **Recompensa dada pelo servidor.** Hoje `/rewards/grant` aceita o que o cliente manda (incluindo `mode: "tvt"`, `won` e `kills`). Criar uma rota só para o servidor do jogo, por exemplo `POST /api/server/match-result`, protegida por um segredo compartilhado (`GAME_SERVER_SECRET` na Vercel e no `.env` da VPS), com o resultado de todos os jogadores da partida
- [ ] Recusar `mode: "tvt"` vindo do cliente em `/rewards/grant`
- [ ] `matchId` gerado pelo servidor e único, para a API não pagar a mesma partida duas vezes
- [ ] Penalidade para quem abandona (`abandoned: true` já existe na economia)
- [ ] **Reconexão:** se a conexão cair, o jogador tem alguns segundos (ex.: 20 s) para voltar com o mesmo token e retomar o mesmo jato; o servidor mantém a vaga e voa o jato sozinho nesse meio tempo (já faz isso após 200 ms sem input)
- [ ] Guardar em cache o resultado do `/me` por alguns minutos, para reconexões e entradas repetidas não chamarem a API toda vez
- [ ] Validações extras de input: o servidor já limita valores e cadência; registrar no log quem passa dos limites com frequência

**Pronto quando:** o cliente não consegue mais dar recompensa de TvT para si mesmo, e cair a internet por alguns segundos não tira o jogador da partida.

---

## Fase 6: operação na VPS

O deploy básico está feito. Falta tornar a operação repetível e observável.

- [ ] **Script de deploy** (`apps/game-server/deploy/deploy.ps1`): gera o bundle, envia `server.mjs`, `Dockerfile` e `compose.yml` com `scp`, e mostra os comandos de `docker compose up -d --build` para rodar na VPS
- [ ] **Versão do servidor no `/health`** (hash do commit e `PROTOCOL_VERSION`), para saber o que está rodando
- [ ] **Atualizar sem derrubar partidas:** ao receber SIGTERM, parar de aceitar salas novas, esperar as partidas em andamento terminarem (com um limite de tempo) e só então sair
- [ ] **Monitoramento:** um alerta simples de queda (por exemplo um workflow do n8n que chama `https://srv1975703.hstgr.cloud/afd/health` a cada minuto e avisa no WhatsApp/Telegram)
- [ ] **Logs:** o servidor já escreve JSON por linha. Acrescentar eventos de partida (início, fim, placar, abandono) para ver o uso real com `docker logs afd-game`
- [ ] **Teste de carga com bots:** um script que abre N clientes sem tela (base: o teste de partida usado no deploy) em salas 4v4. Medir CPU, memória e banda com 4, 8 e 16 salas. O container tem 1 CPU e 512 MB; o n8n e o Postgres não podem sentir
- [ ] **Limites por IP** no servidor (conexões abertas por IP), contra alguém abrindo centenas de sockets
- [ ] Revisar se `MIN_PLAYERS=2` continua certo depois do lobby (pode ser 2 para testes e 2 por time em produção)

**Pronto quando:** atualizar o servidor é um comando, uma queda gera aviso, e o teste de carga mostra quantas salas a VPS aguenta.

---

## Fora da v1

Matchmaking por habilidade, ranking competitivo, salas públicas listadas, chat, modo espectador, replays, mais de um mapa no TvT e servidores em outras regiões.

---

## Referência rápida

| Tarefa | Como |
| --- | --- |
| Servidor local | `npm run game-server` (frente a frente) ou `npm run game-server:formation` (lado a lado) |
| Testes do servidor | `npm run test -w @afd/game-server` |
| Bundle para a VPS | `npm run build -w @afd/game-server` → `apps/game-server/deploy/server.mjs` |
| Enviar para a VPS (PC) | `scp -i $env:USERPROFILE\.ssh\id_ed25519_vps apps/game-server/deploy/Dockerfile apps/game-server/deploy/compose.yml apps/game-server/deploy/server.mjs root@82.25.68.209:/opt/afd-game/` |
| Subir na VPS | `cd /opt/afd-game && docker compose up -d --build` |
| Recriar com `.env` novo | `docker compose up -d --force-recreate` |
| Logs | `docker logs afd-game --tail 50` |
| Saúde | `curl -s https://srv1975703.hstgr.cloud/afd/health` |
| Lado a lado na VPS | `SPAWN_MODE=formation` no `/opt/afd-game/.env` e recriar |
| Voltar o Caddy | `cat /opt/n8n-stack/Caddyfile.bak-afd > /opt/n8n-stack/Caddyfile` e `caddy reload` |
