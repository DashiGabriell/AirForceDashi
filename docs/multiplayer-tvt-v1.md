# Multiplayer TvT, v1

**Atualizado em:** 2026-12-02 (Fases 0, 1 e 2 feitas; servidor no ar na VPS em `wss://srv1975703.hstgr.cloud/afd/`)
**Mapa:** Arena (`docs/mapa-03-arena-v1.md` §8: a rede só carrega aviões e armas)
**Produto:** `docs/telas-produto-v1.md` §3.10 (TvT, sem vender poder)
**Servidor, o que falta em detalhe:** `docs/multiplayer-servidor-todo-v1.md`

Primeira versão jogável de Team vs Team: salas por código, 2v2 ou 4v4 na Arena, servidor autoritativo numa VPS em São Paulo. Marque `[x]` ao concluir.

---

## Fase 0: preparação

- [x] Separar a simulação da renderização: passo fixo de 30 Hz (`SIM_HZ` em `@afd/net-protocol`) para o voo, com o render interpolando entre dois passos (`FixedStepper` em `game-core/src/sim/fixedStep.ts`; uso em `FlightScene.tick`). Só o voo do jato está no passo fixo; mísseis, flares e efeitos seguem no dt do frame até a Fase 3, quando passam para o servidor
- [ ] Sentir o voo com o passo fixo num monitor de 60 Hz e num de 144 Hz (responsividade e suavidade da câmera)
- [x] Trocar o `Math.random` de `combat/countermeasures.ts` por um gerador com semente (`math/rng.ts`)
- [x] Criar `packages/net-protocol`: mensagens tipadas e serialização compartilhadas por cliente e servidor
- [x] Incluir `.env*` no `.vercelignore`

## Fase 1: servidor de partidas (`apps/game-server`)

- [x] Servidor Node + WebSocket (`ws` puro), porta 2567, com `/health`. Limites por socket: 16 KB por frame, 120 mensagens/s, 10 mensagens inválidas, 5 s para mandar `hello`. Só aceita origens localhost e `*.vercel.app`
- [x] Validar o token do jogador ao conectar. Os tokens são da API de economia (não JWT do Supabase), então o servidor pergunta à API com `GET /me` (`AUTH_MODE=api`, obrigatório em produção). Login duplicado derruba a conexão anterior. `AUTH_MODE=dev` aceita qualquer um, só local
- [x] Salas por código: criar, entrar, sair, marcar pronto, trocar de time, 2v2 ou 4v4. Contagem de 5 s quando todos estão prontos e os dois times têm gente (`MIN_PLAYERS`, padrão 2)
- [x] Loop do servidor a 30 Hz com correção de deriva, autoritativo, rodando o `JetSimulation` do `game-core` na mesma ordem do passo fixo do cliente (teste de paridade bit a bit em `room.test.ts`)
- [ ] Conferir se aeronave e armamento do `hello` pertencem ao jogador (hoje o servidor confia no cliente; a lista está no `/me`)

**Rodar local:** `npm run start -w @afd/game-server` (porta 2567, `AUTH_MODE=dev`). **Testes:** `npm run test -w @afd/game-server`. **Bundle para a VPS:** `npm run build -w @afd/game-server` gera `apps/game-server/deploy/server.mjs`.

## Fase 2: netcode no cliente

- [x] Envio dos inputs numerados, um por passo de 30 Hz, agrupados por quadro. O cliente simula o input já arredondado como no fio (`quantizeInput`), senão a previsão se afasta do servidor
- [x] Previsão do próprio jato e correção (`JetPredictor` em `game-core/src/net/prediction.ts`): guarda o estado completo de cada passo (`JetSimulation.saveState`), compara com o servidor no tick confirmado e, se diferir mais de 5 cm, volta, aplica o estado do servidor e refaz os inputs pendentes. O snapshot leva velocidade, manche e fase do tonneau, para a volta ser exata. Correções visíveis deslizam em ~120 ms (acima de 50 m, salto)
- [x] O servidor avança cada jato um passo por input recebido, com orçamento de 1 passo por tick (máx. 4 acumulados) contra acelerar o jogo; só depois de 200 ms sem input ele voa o jato sozinho. Online, o cliente recupera até 1 s de passos depois de uma travada, em vez de descartar
- [x] Interpolação dos jatos remotos 100 ms no passado (`SnapshotBuffer` em `net-protocol/src/interp.ts`), com relógio que absorve jitter e até 120 ms de extrapolação
- [x] Desenhar os jatos remotos com o modelo, a skin e a pós-combustão de cada jogador (`game-render/src/net/RemoteJets.ts`) e mostrá-los no radar
- [x] Tela de teste: `http://localhost:5173/?mp` (ou `?mp=ws://host:porta&room=CÓDIGO`). Some na Fase 4
- [ ] Ver o jato remoto de perto numa aba visível: no teste daqui o painel do navegador estava escondido (1 quadro/s), então só deu para confirmar o contato no radar, não o modelo
- [ ] Testar com latência real (VPS em São Paulo) e com 4 jogadores

**Teste de ponta a ponta:** `apps/game-server/src/netloop.test.ts` liga um cliente sem navegador no servidor real e voa 4 s com manobras, pós-combustão, tonneau e uma travada de 150 ms: zero correções.

## Fase 3: combate PvP

- [ ] Jato inimigo como alvo de lock e de RWR
- [ ] Mísseis e flares simulados no servidor
- [ ] Acerto, dano, morte e respawn
- [ ] Times, placar e condição de vitória (abates ou tempo)
- [ ] Arena como único mapa da v1

## Fase 4: lobby e HUD

- [ ] Ligar a `Lobby.tsx` ao servidor real: código da sala, vagas e pronto
- [ ] HUD de TvT: placar, lista de abates e aliado/inimigo no radar
- [ ] Tela de resultado do time

## Fase 5: recompensas e integridade

- [ ] O servidor da partida envia o grant à API com um segredo; o cliente deixa de mandar recompensa de TvT
- [ ] Penalidade de recompensa para quem abandona
- [ ] Reconexão dentro de alguns segundos

## Fase 6: deploy na VPS

- [x] 2 GB de swap (swappiness 10)
- [x] Dockerfile e compose próprio (`apps/game-server/deploy/`), para `/opt/afd-game`, na rede `n8n-stack_default`, com limite de 1 CPU e 512 MB, reinício automático, healthcheck e logs rotacionados. Imagem testada localmente
- [x] Copiar `deploy/` para a VPS, criar o `.env` a partir do `.env.example` e subir com `docker compose up -d --build`. Rodando com `AUTH_MODE=api` e `AFD_API_URL=https://airforcedashi.vercel.app/api`: token inválido é recusado (4001), convidado da API entra
- [x] Confirmar que a API na Vercel persiste os jogadores no Supabase. `/api/*` dava 404 em produção (a pasta `api/` era gerada no build e estava no `.gitignore`); agora `tools/build-api-vercel.mjs` monta `.vercel/output` com a função. `https://airforcedashi.vercel.app/api/health` responde `persist: true`, e o `/me` acha o token de um convidado recém-criado
- [x] Rota no Caddyfile (ver abaixo). `https://srv1975703.hstgr.cloud/afd/health` responde o servidor do jogo; backup em `/opt/n8n-stack/Caddyfile.bak-afd`
- [x] Limites de CPU e memória, reinício automático e logs (no compose)
- [ ] Teste de carga com bots

Fica fora da v1: matchmaking por habilidade, ranking competitivo, chat e modo espectador.

---

## VPS (Hostinger KVM 2, São Paulo)

Ubuntu 24.04, 2 vCPU, 8 GB, Docker já instalado. Divide a máquina com o `n8n-stack` (n8n, Postgres, Caddy, Evolution). O acesso é manual: os comandos são rodados no terminal da VPS e a saída é colada na conversa.

| Item | Valor |
| --- | --- |
| Caddyfile | `/opt/n8n-stack/Caddyfile` (montado como arquivo único no container) |
| Rede Docker | `n8n-stack_default` |
| Compose do jogo | `/opt/afd-game` |
| Container do jogo | `afd-game`, porta interna 2567 |
| URL pública | `wss://srv1975703.hstgr.cloud/afd/` |

Trecho do Caddyfile, no bloco `https://srv1975703.hstgr.cloud`, logo antes do `reverse_proxy n8n:5678` do final. Só aplicar quando o servidor do jogo existir, senão `/afd/` devolve 502:

```
        handle_path /afd/* {
                reverse_proxy afd-game:2567
        }
```

Aplicação:

```bash
cp /opt/n8n-stack/Caddyfile /opt/n8n-stack/Caddyfile.bak-afd
nano /opt/n8n-stack/Caddyfile          # nano grava no mesmo inode; vim/sed -i não
docker exec n8n-stack-caddy-1 grep -n afd /etc/caddy/Caddyfile
docker exec n8n-stack-caddy-1 caddy validate --config /etc/caddy/Caddyfile
docker exec n8n-stack-caddy-1 caddy reload --config /etc/caddy/Caddyfile
```

Se o `grep` dentro do container não mostrar `afd`: `docker restart n8n-stack-caddy-1` (alguns segundos fora do ar).
