# Decalques no avião — etapa 4 (passo a passo de implementação)

Objetivo: o decalque comprado na loja aparece **no avião** (Hangar, voo solo e
multiplayer), por cima de qualquer pintura, no ponto escolhido pelo piloto. No
fim, a venda é liberada (`DECALS_FOR_SALE = true`).

Este documento é para quem for implementar. Leia tudo antes de começar.

---

## 0. O que já existe (não refazer)

| Peça | Onde | Estado |
| --- | --- | --- |
| Tipo `decal`, prefixo `dcl_`, tabela `afd_cosmetics` | `packages/economy/src/cosmetics.ts`, `supabase/migrations/20261209120000_afd_cosmetics.sql` | pronto (migration aplicada) |
| Pontos e tamanhos da arte | `DECAL_SLOTS` em `cosmetics.ts`: `tail` 1024², `nose` 1024², `fuselage` 2048×1024, `wing_wide` 2048×1024, `wing_square` 1024²; `bothSides` em tail/fuselage | pronto |
| Envio e conferência da arte no painel | `apps/web/src/ops/Cosmetics.tsx` + `cosmeticImage.ts` (PNG transparente, margem 5%, tingível) | pronto |
| API grava arte, recusa fora da especificação | `AdminService.saveCosmetic` (`packages/economy/src/admin.ts`), `POST /admin/cosmetics` | pronto |
| Trava de venda | `DECALS_FOR_SALE = false` e `isCosmeticSellable` em `cosmetics.ts`; `setActive` recusa ligar decalque (`not_for_sale`); `validateCosmetic` força `active: false` | **remover no fim (passo 9)** |
| Leitura pelo jogo | `GET /cosmetics` → `apps/web/src/api/publishedCosmetics.ts` (hoje só molduras e emblemas) | ampliar |
| Pintura do avião | `applyJetSkin` / `attachFlightJet` em `packages/game-render/src/jet/JetModel.ts` (um mesh Meshy por avião, material "paint") | base para o decalque |
| Prévia do Hangar | `packages/game-render/src/jet/JetHangarPreview.ts` | usar para testar |
| Multiplayer: o que cada piloto leva | `packages/net-protocol/src/index.ts` (`PlayerInfo`, hello/loadout; molde: `frameId` + `frameIdOf`), `apps/game-server/src/room.ts` | ampliar |

Modelos: `apps/web/public/models/<id>_game.glb` (15+ aeronaves; `MODEL_URL` em `JetModel.ts`).

---

## 1. Decisão técnica: como colar o decalque

**Use `DecalGeometry` do three.js (projeção em tempo real), não composição de textura UV.**

- Os glb do Meshy têm UV em atlas picotado: compor a textura exige um mapa de
  posição por texel de cada aeronave, o que é caro de gerar e manter.
- `DecalGeometry` (`three/examples/jsm/geometries/DecalGeometry.js`) recorta o
  pedaço do mesh dentro de uma caixa projetora e cria um mesh novo com UV
  próprio. Isso funciona com qualquer pintura (fábrica, tinta ou textura), sem
  mexer na skin.
- Custo: 1 mesh e 1 draw call por decalque. Com no máximo 5 pontos por avião e
  8 jogadores, isso é aceitável. Gere a geometria **uma vez** por
  (aeronave, ponto) e reaproveite entre aviões iguais. Só a textura muda.
- Material: `MeshStandardMaterial` com `map` = PNG do decalque, `transparent`,
  `depthWrite: false`, `polygonOffset: true` (`factor -4`, `units -4`), e
  `metalness`/`roughness` copiados da pintura para não destoar. Para decalque
  `tintable`, use `color` = cor escolhida (a arte vem em cinza e o multiply tinge).
- LOD: se houver LOD (veja `fillProcedural` e o carregamento do glb), aplique só
  no nível mais detalhado e esconda à distância (> ~1500 m), ou deixe sem
  decalque o avião procedural/placeholder.

> Isto substitui o "compor skin + decalques numa textura" do plano original.
> O resultado visual é o mesmo e é bem mais simples e robusto.

---

## 2. Pontos de aplicação por aeronave (dados)

Crie `packages/game-render/src/jet/decalAnchors.ts` (ou em `game-core`, se o
servidor precisar validar):

```ts
export interface DecalAnchor {
  /** Centro da caixa projetora, no espaço do modelo (já escalado como no jogo). */
  position: [number, number, number];
  /** Direção da projeção (normal que aponta PARA a superfície). */
  normal: [number, number, number];
  /** Rotação do decalque em volta da normal (graus), para alinhar com o avião. */
  roll: number;
  /** Tamanho máximo: largura × altura (m) — proporção do ponto (1:1 ou 2:1). */
  size: [number, number];
  /** Profundidade da caixa (m): grande o bastante para pegar a curva, pequena para não vazar. */
  depth: number;
}
export type DecalSlotId = "tail" | "nose" | "fuselage" | "wing_wide" | "wing_square";
/** Por aeronave → por ponto → um ou dois âncoras (E/D quando `bothSides`). */
export const DECAL_ANCHORS: Partial<Record<Aircraft, Partial<Record<DecalSlotId, DecalAnchor[]>>>>;
```

Regras:
- `tail` e `fuselage` levam **duas** âncoras (esquerda e direita). A da direita
  é a da esquerda espelhada em X, com o `roll` ajustado para o texto **não
  ficar espelhado**: na direita, inverta a UV (`flipX`) no material ou na
  geometria. O painel promete que "o jogo corrige texto espelhado".
- `wing_*`: só a asa de cima (esquerda, ou as duas se ficar bom), projetando
  de cima para baixo.
- `nose`: as duas laterais do nariz, ou o topo. Escolha o que fica bom em cada
  avião e documente.
- Aeronave sem âncora para um ponto: o decalque daquele ponto **não aparece
  nela**, sem erro. A loja e o Hangar devem dizer isso (passo 7).

**Ferramenta para achar as âncoras (faça isto primeiro):** uma página de dev só
para isso, por exemplo `apps/web/src/dev/DecalAnchors.tsx` atrás de
`?dev=decals`, ou uma aba do painel Ops. Ela deve:
1. Carregar a aeronave (reusar `attachFlightJet`) com um decalque de teste
   (grade xadrez com seta "↑ FRENTE" e a palavra "TEXTO").
2. Ao clicar no avião, fazer raycast e pegar o ponto + a normal da face →
   preencher `position`/`normal`.
3. Ter sliders de `roll`, `size` e `depth`, mostrando a caixa projetora
   (`BoxHelper`) e o decalque aplicado ao vivo.
4. Ter um botão "Copiar JSON" que gera a entrada de `DECAL_ANCHORS`.

Preencha primeiro **F-22 e F-15**, que são o caminho principal, valide no jogo e
depois o resto da frota.

---

## 3. Montar e aplicar (game-render)

Crie `packages/game-render/src/jet/JetDecals.ts`:

```ts
export interface JetDecalLook { slot: DecalSlotId; image: string; tint?: string | null }
export function applyJetDecals(root: Object3D, aircraft: Aircraft, decals: JetDecalLook[]): () => void; // devolve dispose
```

- Encontre o mesh da pintura com o mesmo critério de `isPaintMaterial`
  (`JetModel.ts`). Exporte esse helper em vez de copiar.
- Para cada decalque com âncora: `new DecalGeometry(paintMesh, pos, euler, size3)`.
  `euler` sai da normal + `roll`. Adicione o mesh resultante **como filho do
  mesh da pintura**, para acompanhar animação e transformações.
- Cache: `Map<"${aircraft}:${slot}:${lado}", BufferGeometry>`. Gere a geometria
  depois que o glb carregar. `attachFlightJet` já tem o callback
  `onAirframe`: reaplique ali, porque o modelo procedural vem primeiro e o glb
  chega depois.
- Textura: `TextureLoader`, `colorSpace = SRGBColorSpace`, `anisotropy` igual
  à da pintura, cache por URL.
- `dispose` remove os meshes e libera os materiais. As geometrias do cache
  ficam.
- Integre em `attachFlightJet`/`FlightJetHandle` um `setDecals(decals)`, como o
  `setSkin`. Assim Hangar, voo e jatos remotos ganham decalque pelo mesmo
  caminho.

---

## 4. Escolha do piloto (o que vai em cada ponto)

O decalque é **por aeronave** (combinado no plano: "skin + decals[ponto]").

- **Servidor (economia):** guarde a escolha no inventário. Recomendo um mapa
  por jogador, `decalLoadout: Record<aircraftId, Partial<Record<slot, itemId>>>`,
  em vez de `equipped` booleano, porque o mesmo decalque pode ir em aviões
  diferentes.
  - Nova rota `POST /inventory/decals { aircraftId, slot, itemId | null }`:
    valida posse, o `slot` do decalque igual ao ponto (decalque de cauda só vai
    na cauda) e a âncora daquela aeronave.
  - Persistência no Supabase: migration nova, por exemplo
    `afd_player_decals(player_id, aircraft_id, slot, item_id, primary key(player_id, aircraft_id, slot))`,
    com RLS e grants só para `service_role`, igual às outras tabelas `afd_*`.
    Carregue no `/me` (snapshot) e grave no `persist.ts`.
  - Testes em `packages/economy` (posse, ponto errado, trocar, tirar) e em
    `apps/api` (rota de ponta a ponta), no molde de
    `packages/economy/src/cosmetics.test.ts` e `apps/api/src/cosmetics.test.ts`.
- **Cliente:** `publishedCosmetics.ts` passa a guardar os decalques (`kind: "decal"`,
  `slot`, `tintable`, `image`, `thumb`), como fiz com os emblemas
  (`publishedEmblem`/`useEmblems`). Um store `useMyDecals(aircraft)` vem do
  `/me` e atualiza de forma otimista ao trocar, como `chooseFrame` em
  `Profile.tsx`.
- **Cor do decalque tingível:** se for permitir que o piloto escolha a cor,
  guarde `tint` junto (hex validado). Senão, use a cor do painel. Decida e
  documente.

---

## 5. Hangar (UI)

Em `apps/web/src/Hangar.tsx`, aba Equipar, grupo "Visual": um novo slot
**Decalques** com uma linha por ponto que a aeronave aceita (cauda, nariz,
fuselagem, asa).
- Cada linha tem "Nenhum" + os decalques comprados **daquele ponto**
  (miniatura + nome), mais o atalho "Na loja" se houver decalques do ponto que
  o piloto não tem. É o mesmo padrão que fiz no slot Emblema.
- Escolher aplica na hora na prévia (`preview.setDecals`) e chama a rota do
  passo 4.
- Ponto sem âncora na aeronave atual: a linha não aparece.
- Visual: siga `.hg-opt`/`.hg-opt__emblem` em `reestilo-telas.css`, com o mesmo
  acabamento premium.

---

## 6. Voo solo e multiplayer

- **Solo:** onde `FlightScene` cria o jato do jogador (`attachFlightJet`),
  passe os decalques da aeronave escolhida.
- **Multiplayer:** copie o caminho do `frameId`:
  - `net-protocol`: `PlayerInfo.decals?: { slot, itemId }[]` (máx. 5), validados
    por regex `^dcl_[a-z0-9][a-z0-9_-]{1,47}$` e slot conhecido; inválido é
    descartado (como `frameIdOf`). Atualize os testes em `index.test.ts`.
  - `apps/game-server/src/room.ts`: guarde no peer e mande no `state()`, como o
    `frameId`. Teste em `room.test.ts`.
  - Cliente: `NetClient`/`Lobby.tsx` enviam no hello/loadout. `RemoteJets.ts`
    resolve o `itemId` → imagem via `publishedCosmetics` e chama
    `setDecals`.
  - O servidor de jogo **não** confere posse (como acontece com skin e
    moldura). Se quiser, valide no hello com a API depois.

---

## 7. Loja

- O card do decalque mostra a miniatura (já funciona com `is-contain` em
  `Shop.tsx`) e uma linha "Ponto: Cauda", mais "Serve em: F-22, F-15…" a partir
  de `DECAL_ANCHORS`.
- O detalhe/prévia da compra mostra o decalque aplicado numa aeronave do
  jogador, se der (reusar a prévia 3D).

---

## 8. Painel Ops

- Na prévia do decalque (`Cosmetics.tsx`), acrescente uma **prévia 3D**: um
  seletor de aeronave + `applyJetDecals` sobre o modelo. Isso mostra ao admin o
  resultado real antes de pôr à venda.
- O card do decalque ganha "Tirar da loja"/"Pôr à venda", igual à moldura:
  remova as exceções `r.kind === "decal"` / `kind !== "decal"` em
  `Cosmetics.tsx`, `ShopItems.tsx` e `OpsApp.tsx` (contagem).
- Troque os textos de "rascunho, fora da loja" pelos de venda: a nota da aba
  Decalques, o rótulo "Guardar rascunho" e a dica do preço.

---

## 9. Liberar a venda (por último, só com tudo acima testado)

1. `packages/economy/src/cosmetics.ts`: `DECALS_FOR_SALE = true`.
2. `admin.ts`: tire a recusa `not_for_sale` em `setActive` e o
   `active: false` forçado em `validateCosmetic` (hoje via `isCosmeticSellable`,
   que passa a liberar sozinho).
3. Os rascunhos já gravados continuam `active = false`. O admin liga cada um no
   painel. **Não** ligue tudo por migration.
4. Ajuste os testes que hoje esperam o bloqueio
   (`cosmetics.test.ts`: "ficam guardados fora da loja e não podem ser ligados",
   e "ignora inválidas e decalques").

---

## 10. Testes e verificação (obrigatório antes de entregar)

- `npx vitest run` em `packages/economy`, `packages/game-core`, `apps/api`,
  `packages/net-protocol`, `apps/game-server`, `packages/game-render`, e
  `npx tsc --noEmit -p apps/web`. Tudo verde.
- No navegador, num jogo de teste local (API em memória):
  - publicar um decalque de cada ponto no painel;
  - comprar na loja;
  - equipar no Hangar e girar o avião: o decalque aparece no lugar certo, sem
    vazar para a asa/canopi, sem z-fighting, e o **texto lê certo dos dois lados**;
  - trocar de pintura (fábrica, tinta e textura): o decalque continua por cima;
  - voo solo;
  - multiplayer com 2 abas: um vê o decalque do outro.
- Desempenho: com 8 jatos e todos os pontos ocupados, o FPS não pode cair de
  forma perceptível. Compare com e sem decalques.

---

## Cuidados

- Não commitar sem o dono pedir. Migrations novas só são aplicadas no Supabase
  com aprovação explícita.
- Tudo em pt-BR (UI e comentários), com o visual premium do jogo, inclusive no
  painel.
- Lacuna conhecida, que vale também aqui: o jogo só recebe as definições dos
  itens **à venda** (`persist.ts` carrega `afd_cosmetics`/`afd_skins` com
  `active = true`). Um decalque tirado da loja some do avião de quem comprou.
  Corrija junto ou antes: carregar também os inativos só para desenhar o que o
  piloto já tem, mantendo a loja filtrada por `active`.
