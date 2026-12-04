<p align="center">
  <img src="docs/images/readme/hero.png" width="100%" alt="Air Force Dashi — arcade de voo no navegador" />
</p>

<p align="center">
  <a href="#tecnologia"><img src="https://img.shields.io/badge/Three.js-0.182-0b0c0e?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js" /></a>
  <a href="#tecnologia"><img src="https://img.shields.io/badge/React-19-0b0c0e?style=for-the-badge&logo=react&logoColor=61dafb" alt="React 19" /></a>
  <a href="#tecnologia"><img src="https://img.shields.io/badge/TypeScript-strict-0b0c0e?style=for-the-badge&logo=typescript&logoColor=3178c6" alt="TypeScript" /></a>
  <a href="#rodar-local"><img src="https://img.shields.io/badge/Node-%E2%89%A520-0b0c0e?style=for-the-badge&logo=nodedotjs&logoColor=5fa04e" alt="Node ≥ 20" /></a>
  <a href="#licença"><img src="https://img.shields.io/badge/license-MIT-d11e24?style=for-the-badge" alt="MIT" /></a>
</p>

<p align="center">
  <b><a href="#o-jogo">O jogo</a></b> &nbsp;·&nbsp;
  <b><a href="#em-voo">Em voo</a></b> &nbsp;·&nbsp;
  <b><a href="#hubs-do-piloto">Hubs</a></b> &nbsp;·&nbsp;
  <b><a href="#modos-de-jogo">Modos</a></b> &nbsp;·&nbsp;
  <b><a href="#controles">Controles</a></b> &nbsp;·&nbsp;
  <b><a href="#tecnologia">Tecnologia</a></b> &nbsp;·&nbsp;
  <b><a href="#rodar-local">Rodar local</a></b>
</p>

<br/>

<a id="o-jogo"></a>
<img src="docs/images/readme/sec-01-o-jogo.png" width="100%" alt="01 · O jogo" />

**Air Force Dashi** é um arcade de voo com cara de produto: sessões curtas no navegador, voo caprichado e um meta-game completo — Hangar, Carreira, Loja e combate **Time vs Time** online.

| | |
|---|---|
| ✈️ **Frota de caças** | F-22, F-35, Su-57, F-15, Rafale, Gripen e mais — loadout ar-ar / ar-solo, skins e emblemas |
| 🎯 **6 modos** | Checkpoint, Anti-Drone, Tiro ao Alvo, Ataque, Team vs Team e Voo Livre |
| 🗺️ **3 mapas** | Pacific Islands (16×16 km), Arena e Metropolitan (em construção) |
| 🖥️ **HUD tático** | Fitas de velocidade/altitude, radar, trava A/A·A/G, RWR e mapa tático na pausa |
| 🎥 **3 câmeras** | Perseguição, traseira e **cabine** com glass cockpit de 3 MFDs |
| 🌐 **Multiplayer** | Servidor autoritativo com predição no cliente, abates, respawn e placar |
| 💎 **Sem pay-to-win** | Créditos se ganham jogando; a Loja vende só cosméticos |
| ⚙️ **Gráficos Low → Ultra** | Resolução interna adaptativa e densidade de efeitos por qualidade |

<br/>

<a id="em-voo"></a>
<img src="docs/images/readme/sec-02-em-voo.png" width="100%" alt="02 · Em voo" />

<p align="center">
  <img src="docs/images/readme/shot-hud.jpg" width="100%" alt="Em voo — HUD tático no Checkpoint" />
</p>

<p align="center">
  <img src="docs/images/readme/shot-cockpit.jpg" width="49%" alt="Cabine — glass cockpit com 3 MFDs" />
  <img src="docs/images/readme/shot-briefing.jpg" width="49%" alt="Briefing do modo ao iniciar a partida" />
</p>

<p align="center">
  <img src="docs/images/readme/shot-pausa.jpg" width="100%" alt="Pausa — mapa tático e configurações" />
</p>

<br/>

<a id="hubs-do-piloto"></a>
<img src="docs/images/readme/sec-03-hubs-do-piloto.png" width="100%" alt="03 · Hubs do piloto" />

<p align="center">
  <img src="docs/images/readme/shot-menu.jpg" width="100%" alt="Menu principal" />
</p>

<p align="center">
  <img src="docs/images/readme/shot-premission.jpg" width="49%" alt="Pré-partida — modo, cenário e aeronave" />
  <img src="docs/images/readme/shot-hangar.jpg" width="49%" alt="Hangar — frota e loadout" />
</p>

<p align="center">
  <img src="docs/images/readme/shot-carreira.jpg" width="49%" alt="Carreira — operações diárias e semanais" />
  <img src="docs/images/readme/shot-loja.jpg" width="49%" alt="Loja — ofertas do dia" />
</p>

| Hub | Papel |
|-----|-------|
| **Menu principal** | Identidade do piloto, operações do dia, prêmio diário e correio |
| **Pré-partida** | Modo → cenário → aeronave → decolar |
| **Hangar** | Frota, loadout, skins, emblemas e maestria |
| **Carreira** | Operações diárias/semanais, patente, temporada, ranking e eventos |
| **Loja** | Ofertas do dia, Créditos, Dashi Coins e Passe |
| **Perfil · Config** | Callsign, avatar e medalhas · áudio, gráficos, mira e HUD |
| **Lobby** | Salas Time vs Time com times, prontos e contagem |

Fluxo: **Menu → Pré-partida → Briefing → Voo → Resultado**. Detalhes de UX em [`docs/telas-produto-v1.md`](docs/telas-produto-v1.md).

<br/>

<a id="modos-de-jogo"></a>
<img src="docs/images/readme/sec-04-modos-de-jogo.png" width="100%" alt="04 · Modos de jogo" />

<p align="center">
  <img src="docs/images/readme/modes.jpg" width="100%" alt="Os 6 modos de jogo" />
</p>

| Modo | Objetivo | Níveis |
|------|----------|:------:|
| **Checkpoint** | Atravesse os anéis na ordem antes do tempo zerar | 30 + circuito urbano |
| **Anti-Drone** | Derrube ondas de Geran, Orlan e Lancet antes que vazem | 30 |
| **Tiro ao Alvo** | Treino de mira com trava livre, obrigatória ou proibida | 30 |
| **Ataque** | Destrua alvos no solo dentro do tempo | 10 |
| **Team vs Team** | 4v4 online — primeiro a 10 abates ou mais abates em 10 min | — |
| **Voo Livre** | Explore os mapas sem tempo nem ranking | — |

<br/>

<a id="controles"></a>
<img src="docs/images/readme/sec-05-controles.png" width="100%" alt="05 · Controles" />

| Comando | Ação | | Comando | Ação |
|---------|------|-|---------|------|
| `W` `S` · `↑` `↓` | Arfagem | | `Clique` · `V` | Atirar |
| `A` `D` · `←` `→` | Rolagem e curva | | `R` · roda do mouse | Trocar arma |
| `Shift` · botão direito | Pós-combustor | | `X` | Flares |
| `E` | Freio aerodinâmico | | `F` | Tonneau |
| `Espaço` | Trocar câmera | | `C` | Olhar para trás |
| `Q` + roda | Câmera de inspeção | | `Esc` | Pausa e mapa tático |
| `M` | Som liga/desliga | | `Enter` | Decolar (no briefing) |

<br/>

<a id="tecnologia"></a>
<img src="docs/images/readme/sec-06-tecnologia.png" width="100%" alt="06 · Tecnologia" />

| Camada | Tecnologia |
|--------|------------|
| **Cliente** | Vite 6 · React 19 · Three.js 0.182 · TypeScript |
| **Simulação** | `@afd/game-core` — voo, missões, IA e progresso, sem WebGL |
| **Render** | `@afd/game-render` — cena de voo, preview do hangar, VFX |
| **Multiplayer** | `apps/game-server` (WebSocket autoritativo) + `@afd/net-protocol` |
| **Economia** | `@afd/economy` + DTOs em `@afd/shared-types` |
| **API** | Hono em `apps/api` |
| **Persistência** | Supabase (opcional — service role só no servidor) |

```
AirForceDashi/
├── apps/
│   ├── web/            # Cliente Vite + React + Three
│   ├── api/            # Hono — carteira, recompensas, loja, persistência
│   └── game-server/    # Servidor TvT (salas, combate, placar)
├── packages/
│   ├── game-core/      # Simulação, missões, frota, IA
│   ├── game-render/    # Cena de voo, hangar, efeitos
│   ├── economy/        # Regras de economia e LiveOps
│   ├── net-protocol/   # Mensagens cliente ↔ servidor
│   └── shared-types/   # Enums, DTOs e budgets
├── supabase/           # Migrations (public.afd_*)
├── reestilo/           # Ensaio visual + áudio de UI
├── tools/              # Bundle, migrations, harness
└── docs/               # Economia, telas, multiplayer, VFX…
```

<br/>

<a id="rodar-local"></a>
<img src="docs/images/readme/sec-07-rodar-local.png" width="100%" alt="07 · Rodar local" />

Requisitos: **Node ≥ 20** e um navegador moderno (Chrome recomendado).

```bash
git clone https://github.com/DashiGabriell/AirForceDashi.git
cd AirForceDashi
npm install
cp .env.example .env   # opcional: chaves do Supabase
```

```bash
npm run api           # API Hono       · http://localhost:8787
npm run dev           # Cliente Vite   · http://localhost:5173 (proxy → API)
npm run game-server   # Servidor TvT   · ws://localhost:2567
```

Suba **api** e **dev** juntos para carteira, recompensas e sincronização. O **game-server** só é preciso para o Team vs Team. Sem Supabase o jogo roda com progresso local e a API guarda a economia em memória.

<details>
<summary><b>Variáveis de ambiente</b></summary>

| Variável | Onde | Uso |
|----------|------|-----|
| `VITE_SUPABASE_URL` | cliente | URL do projeto |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | cliente | chave pública (anon) |
| `VITE_API_URL` | cliente | API fora do proxy local (opcional) |
| `VITE_GAME_SERVER_URL` | cliente | servidor TvT (padrão `ws://localhost:2567`) |
| `SUPABASE_URL` | API | URL do projeto |
| `SUPABASE_SERVICE_ROLE_KEY` | API | persistência no servidor — nunca no Vite |

</details>

<details>
<summary><b>Scripts</b></summary>

```bash
npm run build       # build do cliente
npm run preview
npm run typecheck   # todos os pacotes
npm run test        # game-core, economy, api, net-protocol, game-render, game-server
npm run budget      # gate de tamanho do JS em apps/web/dist
```

</details>

<details>
<summary><b>Deploy</b></summary>

- **Cliente + API (Vercel):** projeto no root do monorepo, `npm run build:vercel` → estático em `apps/web/dist` + função `api/[[...route]].js`. Configure `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`.
- **Servidor TvT (VPS):** veja [`docs/multiplayer-tvt-v1.md`](docs/multiplayer-tvt-v1.md).
- **Supabase:** schema em [`supabase/migrations/`](supabase/migrations/) — veja [`supabase/README.md`](supabase/README.md).

</details>

<details>
<summary><b>Documentação</b></summary>

| Doc | Domínio |
|-----|---------|
| [`docs/telas-produto-v1.md`](docs/telas-produto-v1.md) | Hubs e fluxos |
| [`docs/economia-v1.md`](docs/economia-v1.md) | Créditos, XP, loja e backend |
| [`docs/multiplayer-tvt-v1.md`](docs/multiplayer-tvt-v1.md) | Time vs Time e servidor |
| [`docs/bots-ia-v1.md`](docs/bots-ia-v1.md) | IA dos bots |
| [`docs/migracao-threejs-v1.md`](docs/migracao-threejs-v1.md) | Engine web e performance |
| [`docs/decisao-vfx-misseis-v1.md`](docs/decisao-vfx-misseis-v1.md) | VFX de mísseis e explosões |
| [`docs/destruicao-predios-v1.md`](docs/destruicao-predios-v1.md) | Colapso de prédios (Ataque) |
| [`docs/mapa-03-arena-v1.md`](docs/mapa-03-arena-v1.md) | Mapa Arena |

</details>

<br/>

---

<p align="center">
  <img src="docs/images/brand-emblem.png" width="88" alt="Air Force Dashi" /><br/>
  <sub>Feito por <b>DashiGabriell</b> · Three.js · React · Vite · Hono · Supabase</sub><br/>
  <sub><a id="licença"></a>Distribuído sob a licença <b>MIT</b> — veja <a href="LICENSE">LICENSE</a>.</sub>
</p>
