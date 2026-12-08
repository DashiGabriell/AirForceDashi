---
name: skin-textura
description: Cria uma skin de textura (pintura inteira, estampa, cor + logo, faixa + número) para uma aeronave do AirForceDashi usando o estúdio de skins (skins/, Python sem IA) e publica na loja pelo painel Ops (aba Skins). Também gera o gabarito de vistas de uma aeronave e projeta uma pintura feita sobre ele. Use quando o usuário mandar uma pintura/livrea/skin em imagem, pedir "o gabarito do <avião>", "uma skin para o <avião>", ou falar do estúdio/aba Skins do painel.
---

# Skins de textura

Validado no F-22 (dez/2026). Responda em pt-BR. **O usuário nunca abre o Blender nem mexe em UV.** Não há IA no
estúdio: a pintura é feita por geometria (vistas, normais, locais do modelo) e matemática de cor (paleta k-means).

## Peças

| Peça | Onde |
| --- | --- |
| Motor de projeção (gabarito, aplicar, prévias) | `skins/engine/skin_tool.py` |
| Compositor (estampa, barriga, faixa, logo, número) | `skins/engine/compose.py` |
| Estúdio HTTP (porta 8790, dados em `skins/data/`) | `skins/server.py` — `python skins/server.py` |
| Tela do painel | `apps/web/src/ops/Skins.tsx` (+ `skinsApi.ts`) |
| Publicação | `POST /admin/skins` → `afd_skins` + bucket `afd-skins` (migration `20261208200000_afd_skins.sql`) |
| Jogo | `GET /skins` → `upsertJetSkins` (`apps/web/src/api/publishedSkins.ts`); hangar só mostra a skin com posse |

**Não crie arquivos `inspect.py`, `json.py` etc. no scratchpad**: eles sombreiam a biblioteca padrão.

## A. Fluxo normal: aba Skins do painel Ops

1. Suba o estúdio: `preview_start` com o nome `skins` (ou `python skins/server.py`). O painel mostra instruções se
   ele estiver fora do ar.
2. No painel (`/ops.html#skins`, conta admin): **+ Nova skin** → aeronave, nome, imagem, referência opcional,
   modelo de composição (Automático escolhe: gabarito pintado → pintura completa; PNG transparente → cor + logo;
   foto/estampa → estampa).
3. O estúdio pinta e a prévia 3D abre. Para cada versão: **Aprovar**, **Reprovar**, **Gerar variação** (sorteia
   cores, giro e escala) ou **Ajustar** (cores, camadas, locais do logo/número) → **Gerar com ajustes**.
   O logo pode usar outra imagem (campo "Logo (opcional)" ou Ajustar → Logo → **+ Outra imagem**; servidor:
   `POST /projects/<id>/logos`, parâmetro `logo.image` = `logo-N.png`). Cores aceitam qualquer `#rrggbb`.
   Acabamento (`params.finish`: matte | satin | gloss | metallic) vai para `afd_skins.finish` ao publicar e vira
   metal/rugosidade no jogo (`skinFinishPbr` em game-core).
4. Versão aprovada → **Confirmar** → identificador `skin_...`, nome, raridade, preço em DC → **Publicar**.
   - A textura e a miniatura (WebP) vão para a API, que grava no Storage e na tabela.
   - Editar preço e nome, ou tirar da loja, é feito no painel "Publicadas na loja".
   - Para trocar a pintura, confirme outra versão no mesmo projeto e use **Atualizar na loja**.
5. No jogo: a skin aparece na Loja (com a miniatura) e, depois de comprada, no **Hangar → Pintura** da aeronave
   dela. Sem posse, ela aparece trancada ("Na loja").

Primeira skin de uma aeronave: o estúdio mapeia o modelo (cache em `skins/data/cache/<aviao>/`), o que pode levar
até 1 minuto. As seguintes levam de 4 a 11 s.

## B. Gabarito de vistas (pintura completa feita à mão)

No painel: **Nova skin → Baixar gabarito**. Pela linha de comando:

```bash
K="C:/Users/Gabriell/Documents/AirForceDashi/skins/engine/skin_tool.py"
G="C:/Users/Gabriell/Documents/AirForceDashi/apps/web/public/models/<arquivo>_game.glb"
python "$K" template "$G" <scratch>/tpl --name <id>
```

O GLB de cada aeronave está na tabela `AIRCRAFT` de `skins/server.py` (e em `*_MODEL_URL` no `JetModel.ts`).

Arquivos gerados:
- `<id>_gabarito.png`: guia sombreado com contornos e rótulos.
- `<id>_base_fabrica.png`: as vistas com a pintura atual, sem luz. É o ponto de partida ideal.
- `<id>_contorno.png`: camada transparente só com contornos, para ficar no topo do editor.
- `<id>_layout.json` e `preview/`.

Copie esses quatro arquivos para `assets/skins/<id>/`. Se o modelo trocar (novo GLB do Meshy), **o gabarito precisa
ser refeito**, o cache do estúdio apagado (`skins/data/cache/<id>/`) e as skins reaplicadas.

**Como funciona (para explicar ao usuário):**
- 6 vistas ortográficas na mesma escala: topo, baixo, lado esquerdo, frente, lado direito e trás.
- Cada ponto do avião recebe a cor da vista que olha para ele mais de frente (`SHARP = 8`).
- **Áreas escurecidas de uma vista são pintadas por outra.** Ex.: a lateral de cima da fuselagem do F-22 vem do
  TOPO, não do LADO.
- Pixel transparente mantém a pintura de fábrica. A cabine (hachura vermelha) nunca é pintada.
- As linhas de painel da fábrica ficam por cima (só escurecem).

**Orientação ao usuário (mande junto):**
- Pinte sobre `<id>_base_fabrica.png` e entregue **PNG no mesmo tamanho** (F-22: 4096 × 2848). Outro tamanho com
  a mesma proporção é aceito.
- Fique dentro das silhuetas. Use a régua de 1 m para dimensionar números e faixas.
- Números e emblemas nas áreas **claras** de cada vista.
- Faixas que atravessam vistas precisam ser pintadas nas duas, na mesma posição.
- Sem marcas reais de forças aéreas nem logotipos de terceiros.

Para conferir uma pintura sem o painel:

```bash
python "$K" apply "$G" <scratch>/in/pintura.png <scratch>/out --name <arquivo>
```

- `COBERTURA vistos` deve ficar perto de 99% (F-22: 99,2%).
- Confira `out/preview/contato.png` com Read e mande ao usuário (SendUserFile).
- Para publicar, envie a mesma imagem pela aba Skins (o Automático reconhece o gabarito).

## Verificar mudanças no código das skins

```bash
cd packages/game-core && npx tsc --noEmit -p . && npx vitest run src/progress
cd ../economy && npx tsc --noEmit -p . && npx vitest run src/skins.test.ts
cd ../../apps/api && npx tsc --noEmit -p . && npx vitest run src/skins.test.ts
cd ../web && npx tsc --noEmit -p .
```

No navegador: se 5173/8787 estiverem ocupadas por outra conversa, use `api-memory` + `web-bots` (porta 5174).
Não entre como convidado por conta própria. Sem login, monte a tela direto na página do painel:

```js
const R = await import('/@id/react'); const React = R.default ?? R;
const D = await import('/@id/react-dom/client'); const createRoot = D.createRoot ?? D.default.createRoot;
const { Skins } = await import('/src/ops/Skins.tsx');
document.body.innerHTML = '<div class="ops"><main class="ops-main" id="h" style="grid-column:1/-1"></main></div>';
const rows = { seasons: [], season_rewards: [], mission_pool: [], liveops_settings: [], events: [],
  event_missions: [], mail: [], shop_offers: [], skins: [] };
createRoot(document.getElementById('h')).render(React.createElement(Skins, { ctx: {
  state: { rows, rejected: [], items: [], rewardItems: [], limits: { rotationSlots: 4 } },
  setState() {}, toast: console.log } }));
```

Publicar exige login de admin; sem ele a gaveta mostra "Sessão expirada" (esperado).

## Limites conhecidos

- Superfícies que nenhuma vista enxerga (interior das entradas de ar) recebem a cor da vista mais de frente.
- A cabine é detectada por cor (âmbar/dourado da textura de fábrica). Em outra cor, confira a hachura no gabarito
  e ajuste `canopy_mask`.
- Logo e número são carimbados em locais achados pela geometria (deriva, laterais do nariz, asas, barriga). Em
  aeronave sem um desses locais, o chip fica desligado no painel.
- Textura final de 2048 px.
