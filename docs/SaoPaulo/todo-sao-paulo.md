# To-do: São Paulo como mapa de voo

Mapa jogável da cidade real, só cenário. Sem economia, sem calendário novo, sem missões.

Este arquivo é o contrato. Constantes, eixos, filtros e arquivos estão fechados aqui. Um exemplo genérico de Three.js (escala de 10 m por unidade, relevo de 120 m, altura de prédio inventada, `FogExp2`, `MeshStandardMaterial`) não se aplica a este jogo.

**Escala do jogo:** 1 unidade = 1 metro. +X é leste, +Z é sul, +Y é para cima. O heading `Math.PI` aponta para +Z (sul). O mesmo eixo já vale para o Metropolitan.

**O que já existe e será reusado, sem reescrever:**

- Menu de mapas (`MAPS` em `packages/game-core/src/world/maps.ts`, lista em `apps/web/src/PreMission.tsx`).
- Altura do chão no jato (`jet.setGroundSampler`). O aviso de altitude (`SAFE_AGL` 110 m, `CRITICAL_AGL` 36 m) e o piso de 8 m em `JetSimulation.integrate` passam a valer assim que `sampleFloor` devolver o heightmap.
- Céu, sol e hemisférica (`SkySystem`). Esse sistema zera `scene.fog` de propósito. Não criar outra névoa nem outra luz.
- Nuvens (`CloudField`), com o deck absoluto indicado na tarefa A7.
- Limite de mapa (`jet.containBox`).
- Padrão de malha do Metropolitan: grade 2049², malha desenhada de 4 em 4 nós (`METRO_MESH_STRIDE`), `MeshLambertMaterial` com cor por vértice. Copiar o padrão. Não editar `MetropolitanTerrainMesh.ts` nem os arquivos do Metropolitan.

---

## Decisões fechadas

| Item | Valor | Por quê |
| --- | --- | --- |
| Id do mapa | `sao-paulo` (`MapId.SAO_PAULO`) | Novo mapa. O Metropolitan continua sendo a cidade autoral. |
| Modos na primeira versão | só `PlayMode.FREE_FLIGHT` | Outros modos caem no Pacific por `resolveMap`. |
| Origem | Praça da Sé, lat `-23.55052`, lon `-46.63331` | Centro da cidade. Sé fica em `(0, 0)`. |
| Área de dados | quadrado de 40 km, metade `20_000` m | Cobre Sé, Paulista, Ibirapuera, Jaraguá, Congonhas, Ponte Estaiada e Guarulhos. A Billings fica quase toda fora. |
| Área de voo | o mesmo quadrado, `containBox(20000, 1800)` | Guarulhos está a ~21 km de Sé em linha reta, dentro do quadrado e fora do círculo inscrito. `containCircle` deixaria o aeroporto inacessível. |
| Grade | `N = 2049`, `STEP = 19.53125` m (`40000 / 2048`) | Mesma densidade de arquivo que o Metropolitan (8,4 MB cru, gzip no disco). O nó `(i, j)` está em `x = -20000 + i·STEP`, `z = -20000 + j·STEP`. A linha `j = 0` é o norte. |
| Altura | metros acima do nível do mar, `H_MAX = 1400` | O planalto está por volta de 720 m e o Jaraguá por volta de 1135 m. `u16 = round(metros / 1400 × 65535)`. Não subtrair um datum: o altímetro lê `y`. |
| Prédios | só os que têm `height` ou `building:levels` no OpenStreetMap, altura ≥ limite, no máximo 12.000 | Sem altura aleatória. Casa sem tag não entra. |
| Vias | `highway` = `motorway`, `trunk`, `primary` | `secondary` enche o mapa e não se lê em voo. |
| Água | `waterway` = `river` ou `canal`, mais polígonos `natural=water` | Córrego (`stream`) não entra. |
| Partida | `x = 0`, `z = -5000`, heading `Math.PI`, `y = sampleFloor + 500` | 5 km ao norte da Sé, nariz para o sul, 500 m acima do chão. Não usar `CRUISE_ALT` (2200): sobre este planalto isso seria outra altura, e cairia dentro das nuvens. |

Projeção única, usada pelo gerador e pelo jogo. Não usar outra.

```
metrosPorGrauLat = 111320
metrosPorGrauLon = 111320 × cos(origemLat × π / 180)

x = (lon − origemLon) × metrosPorGrauLon
z = −(lat − origemLat) × metrosPorGrauLat

lon = origemLon + x / metrosPorGrauLon
lat = origemLat − z / metrosPorGrauLat
```

BBox do quadrado, calculado por essa fórmula (o script recalcula; estes números são a conferência):

| Borda | Valor |
| --- | --- |
| Sul | `-23.730182` |
| Norte | `-23.370858` |
| Oeste | `-46.829296` |
| Leste | `-46.437324` |

Pontos de aceite. Tolerância de 150 m no teste de projeção, porque a coordenada publicada do lugar não é um vértice do OSM.

| Lugar | x (m) | z (m) |
| --- | --- | --- |
| Praça da Sé | 0 | 0 |
| Avenida Paulista (MASP) | -2305 | 1211 |
| Parque Ibirapuera | -2479 | 4105 |
| Pico do Jaraguá | -13551 | -10266 |
| Ponte Estaiada | -6632 | 6922 |
| Congonhas | -2377 | 8414 |
| Guarulhos (terminal) | 16349 | -13361 |
| Marginal Tietê (Ponte das Bandeiras) | 389 | -2897 |

Jaraguá e Guarulhos precisam estar dentro de ±20.000 m. O teste de terreno exige o Jaraguá pelo menos 250 m acima do ponto do Tietê. A diferença real é cerca de 400 m; 250 m reprova um heightmap plano, invertido ou no datum errado.

---

## Arquivos

Fonte única dos números: `packages/game-core/src/world/saoPaulo.ts`. Os scripts em `tools/sao-paulo/` importam esse módulo com `tsx`, como `tools/metropolitan/export-map-svg.mts` já importa o núcleo. Nenhuma constante é reescrita dentro do script.

| Caminho | Papel |
| --- | --- |
| `packages/game-core/src/world/saoPaulo.ts` | Constantes, projeção, leitura de altura, tipos. |
| `packages/game-core/src/world/saoPaulo.test.ts` | Projeção, bbox, pontos de aceite. |
| `tools/sao-paulo/build-heightmap.mts` | GeoTIFF → `heightmap_2049.u16.gz` + `zones_2049.u8.gz` + `manifest.json`. |
| `tools/sao-paulo/fetch-osm.mts` | Overpass → GeoJSON em `source/`, depois `buildings.json` e `lines.json`. |
| `assets/maps/sao-paulo/source/` | GeoTIFF e GeoJSON crus. Entra no `.gitignore`. Não commitar. |
| `assets/maps/sao-paulo/` | `manifest.json`, `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `buildings.json`, `lines.json`. Estes sim são commitados. |
| `apps/web/public/maps/sao-paulo/` | Cópia dos cinco arquivos de cima. O Vite serve daqui. |
| `packages/game-render/src/world/SaoPauloWorld.ts` | Cena do mapa. |
| `packages/game-render/src/world/SaoPauloTerrainLoader.ts` | `fetch` + gunzip, a mesma regra do `MetropolitanTerrainLoader` (se o Vite já descompactou, não inflar de novo). |

`manifest.json` gravado pelo gerador e lido pelo jogo:

```json
{
  "version": 1,
  "originLat": -23.55052,
  "originLon": -46.63331,
  "half": 20000,
  "n": 2049,
  "step": 19.53125,
  "hMax": 1400,
  "minBuildingHeight": 18,
  "buildingCount": 0,
  "riverCount": 0,
  "roadCount": 0,
  "lakeCount": 0
}
```

O carregador recusa o mapa se `version`, `n`, `half`, `step` ou `hMax` divergirem de `saoPaulo.ts`.

---

## Como gerar os dados

### Relevo

Baixar o Copernicus DEM GLO-30 (cerca de 30 m) dos quatro tiles que cobrem o bbox e colocar os `.tif` em `assets/maps/sao-paulo/source/`:

- `S24 W047`, `S24 W046`, `S23 W047`, `S23 W046`

Portal: Copernicus Data Space. Não usar Google, Terrain.party nem um PNG de 8 bits. 8 bits em 1400 m dá degraus de ~5 m, visíveis no cockpit.

O script amostra **o nó da grade**, não o centro de um pixel do warp:

1. Para cada `i, j` em `0 … 2048`, calcular `(x, z)` e converter para `(lon, lat)` com a projeção deste documento.
2. Ler o GeoTIFF cujo bbox contém o ponto. Amostra bilinear.
3. `nodata` ou valor fora de `0 … 1400` interrompe o script e imprime `i, j, lon, lat`. Não preencher com zero.
4. Gravar uint16 little-endian e gzip.

### Zoneamento (cor do terreno)

Mesma grade, um byte por nó. Pintado no vértice, como o Metropolitan. A via não vai nessa máscara: uma avenida é mais estreita que o passo de 78 m da malha desenhada (2049 / 4).

| Código | Cor RGB | Origem |
| --- | --- | --- |
| 0 | 28, 86, 128 | polígono `natural=water` ou `water=*` |
| 1 | 58, 150, 72 | `leisure=park` ou `landuse=forest` |
| 2 | 90, 92, 88 | resto (chão urbano) |

Ordem: água por cima de parque, parque por cima do urbano. Rasterizar pelo bbox do polígono e testar ponto-no-polígono só nas células desse bbox.

### OpenStreetMap

`fetch-osm.mts` baixa do Overpass (`https://overpass-api.de/api/interpreter`). O bbox é o deste documento, calculado no código. Se uma resposta estourar o tempo ou passar de 200 MB, o script divide o quadrado em quatro e junta. Não exportar na mão pelo site.

Prédios, só quem tem tag de altura:

```
[out:json][timeout:180];
(
  way["building"]["height"]({{bbox}});
  way["building"]["building:levels"]({{bbox}});
  relation["building"]["height"]({{bbox}});
  relation["building"]["building:levels"]({{bbox}});
);
out body;
>;
out skel qt;
```

Água e vias:

```
[out:json][timeout:180];
(
  way["waterway"~"^(river|canal)$"]({{bbox}});
  way["natural"="water"]({{bbox}});
  way["highway"~"^(motorway|trunk|primary)$"]({{bbox}});
);
out body;
>;
out skel qt;
```

Conversão de prédio:

1. Anel externo do `Polygon` ou, no `MultiPolygon`, o anel de maior número de pontos.
2. Altura em metros: tag `height` (número no começo da string, `"30 m"` vale 30) ou `building:levels × 3.2`. Sem os dois, descarta. Sem `Math.random`.
3. Centro e lados pelo retângulo envolvente do anel, em metros, pela projeção. Sem rotação: o prédio fica alinhado aos eixos. Em voo a diferença não se lê; a rotação errada de um anel côncavo se leria.
4. Descartar o que sair do quadrado ou tiver o maior lado menor que 12 m.
5. Limite de altura inicial: 18 m. Se passar de 12.000 prédios, o script sobe o limite nesta ordem fixa: 18, 24, 36, 48. Grava o valor usado em `minBuildingHeight`. Se aos 48 m ainda passar de 12.000, o script falha. Não cortar a lista por ordem do arquivo.
6. Cor não vai no JSON. Na hora de desenhar, a instância `i` usa a paleta `[0x8a95a5, 0x9aa3ad, 0x7c8796, 0xa6aeb8, 0x6f7a87]` no índice `i % 5`.

Cada item de `buildings.json`:

```json
{ "x": 0, "z": 0, "width": 0, "depth": 0, "height": 0 }
```

Números com no máximo 2 casas. `width` é o lado em X, `depth` o lado em Z, `height` em metros.

`lines.json`:

```json
{
  "rivers": [[[0, 0], [1, 1]]],
  "roads": [{ "kind": "primary", "points": [[0, 0], [1, 1]] }],
  "lakes": [[[0, 0], [1, 0], [1, 1]]]
}
```

Pontos fora do quadrado (margem de 50 m) saem. Trecho com menos de 2 pontos sai. `kind` só pode ser `motorway`, `trunk` ou `primary`.

### Cópia para o jogo

Depois de gerar, copiar os cinco arquivos de `assets/maps/sao-paulo/` para `apps/web/public/maps/sao-paulo/`. Sem essa cópia o `fetch` responde 404.

---

## Parte A — mapa voável

Marque `[x]` só quando o critério da tarefa passar.

### [ ] A1. Constantes e projeção

- **Fazer:** criar `saoPaulo.ts` com origem, `HALF`, `N`, `STEP`, `H_MAX`, partida, paleta, cores de zona e as duas funções da projeção (`geoToWorld`, `worldToGeo`). Exportar no `index.ts` do `game-core`.
- **Teste:** `saoPaulo.test.ts`. Sé em `(0, 0)` com erro menor que 1 m. Os oito pontos da tabela, com erro menor que 150 m. Jaraguá e Guarulhos com `|x| ≤ 20000` e `|z| ≤ 20000`. Ida e volta de um ponto `(x, z)` com erro menor que 0,05 m.
- **Pronto quando:** `npm run test -w @afd/game-core` passa.

### [ ] A2. Heightmap e zonas

- **Fazer:** `build-heightmap.mts` como na seção "Relevo" e "Zoneamento". Dependência de desenvolvimento: pacote `geotiff`.
- **Teste:** teste de arquivo que abre o gzip (a mesma cautela do metro: aceitar cru ou gzip), confere `2049 × 2049` uint16, todo valor em `0 … 65535`, e a altura em metros no Jaraguá ≥ altura no Tietê + 250. Zonas do mesmo tamanho, só bytes 0, 1 ou 2.
- **Pronto quando:** o teste passa e `manifest.json` tem `n`, `step` e `hMax` iguais ao código.

### [ ] A3. Prédios, rios, lagos e vias

- **Fazer:** `fetch-osm.mts` com as consultas e as regras da seção OpenStreetMap.
- **Teste:** todo prédio dentro do quadrado, `height` ≥ `minBuildingHeight`, `width` e `depth` ≥ 12, contagem ≤ 12.000 e igual a `buildingCount`. Algum trecho de rio passa a menos de 500 m de `(389, -2897)`. Algum trecho `primary`, `trunk` ou `motorway` passa a menos de 400 m de `(-2305, 1211)`.
- **Pronto quando:** os dois testes passam e os JSON estão em `assets/` e em `public/maps/sao-paulo/`.

### [ ] A4. Malha do terreno

- **Fazer:** em `SaoPauloWorld`, carregar heightmap e zonas. Construir uma malha com stride 4 (513² vértices, ~78 m), cópia do laço de `buildMetroTerrainMesh`: posição Y em metros, cor do código de zona, dois triângulos por célula com a mesma ordem de índices (virado para cima), `computeVertexNormals`, `MeshLambertMaterial` com `vertexColors: true`. Nome do mesh: `SaoPauloTerrain`.
- **Altura de consulta:** `sampleFloor(x, z)` é bilinear na grade 2049, igual a `sampleMetroHeight`, usando `HALF` e `H_MAX` daqui. Fora da grade, grampear na borda. Não chamar o `sampleHeight` do Pacific.
- **Pronto quando:** um teste compara `sampleFloor` no centro de quatro nós com a interpolação manual desses nós.

### [ ] A5. Prédios instanciados e colisão

- **Fazer:** um `InstancedMesh` só. `BoxGeometry(1, 1, 1)` transladada em Y por `0.5` (o pivô fica na base). `MeshLambertMaterial` branco, `setColorAt` com a paleta. Para cada prédio: `y = sampleFloor(x, z) - 1` (1 m para baixo, para a base não flutuar na encosta), escala `(width, height, depth)`. `instanceMatrix` estático. `frustumCulled = false` e `computeBoundingSphere()` uma vez: a cidade inteira é um draw call e a esfera cobre os 40 km.
- **Colisão:** AABB no formato `BuildingAabb` já usado pelo Metropolitan (`cx, cy, cz, hx, hy, hz`). `cy` no meio da caixa, `hy = height / 2`. `getCollisionAabbs(origin, radius)` filtra por `|dx| ≤ radius + hx` e `|dz| ≤ radius + hz`, como `BlockoutBuildings`. `hideBuilding` não faz nada nesta versão.
- **Pronto quando:** o `FlightScene` já consulta `world.buildings.getCollisionAabbs` num raio de 1100 m. Com o mapa no ar, esse retorno não é vazio sobre a Paulista e é vazio no meio do Tietê.

### [ ] A6. Rios, lagos e avenidas

Tudo visual. A colisão do jato continua sendo o heightmap mais os AABB dos prédios. A fita fica alguns metros acima do chão; o jato tem folga de 8 m e não “cai” no rio.

- **Rio:** fita. Largura total 120 m (metade 60). Em cada ponto, a tangente no plano XZ, a perpendicular, e as duas bordas em `sampleFloor + 2`. Dois triângulos por segmento. `MeshLambertMaterial` cor `0x2b6cb0`, `side: DoubleSide`.
- **Lago / represa:** polígono fechado num Y único. `waterY` = percentil 20 das alturas do terreno nos vértices do contorno, mais 1 m. Triangulação do contorno (orelhas ou biblioteca já usada no repo; se não houver, uma fita não serve para lago). Mesmo material do rio.
- **Via:** fita, não `LineSegments` (linha de 1 px some em altitude). Largura total 40 m para `motorway` e `trunk`, 24 m para `primary`. Altura `sampleFloor + 0.8`. Cor `0xc4b49a`.
- **Cruzamento:** a via entra por baixo da fita do rio. Não levantar a via inteira para “fazer ponte”. A Ponte Estaiada é a tarefa B2.
- **Pronto quando:** em voo, o Tietê e o Pinheiros se leem como faixa contínua, e a Paulista e as marginais se leem como linhas mais claras que o chão, sem piscar (z-fighting). Se piscar, subir o offset do rio para 3 m e o da via para 1,2 m. Não passar disso.

### [ ] A7. Entrar no jogo

- **Fazer:**
  - `MapId.SAO_PAULO = "sao-paulo"` em `maps.ts`, com nome `São Paulo` e blurb `Cidade real. Relevo, rios e prédios altos. Voo livre.` Modos: só voo livre.
  - `FlightScene`: ramo novo, ao lado de arena e metropolitan. Não marcar como `flatWorld`. Partida da constante. `groundY = world.sampleFloor(spawnX, spawnZ)`, `spawnY = groundY + 500`. `jet.containBox(20000, 1800, dt)`.
  - `SaoPauloWorld` expõe o que o `FlightScene` já chama: `sampleFloor`, `buildings.getCollisionAabbs`, `buildings.hideBuilding`, `constructions.segment` (vazio, como `EmptyConstructions`), `clock` (`DayClock` já existente), `warm`, `update` devolvendo `WorldFrameInfo`, `dispose`.
  - Céu: `new SkySystem(scene)`. Não setar `scene.fog`. Não criar luz extra.
  - Nuvens: `new CloudField({ deck: { min: 1700, max: 3200 }, fixedDensity: 0.45 })`. A base fica acima do Jaraguá (~1135 m) e acima da partida (~1200–1600 m).
  - Seis lugares no radar, com as coordenadas da tabela: Sé, Paulista, Ibirapuera, Jaraguá, Ponte Estaiada, Congonhas. Só o nome no sistema de lugares que já existe. Sem mesh.
  - `dispose` libera geometria e material do terreno, do `InstancedMesh` e das fitas.
- **Não fazer:** gerenciador novo de mapas, trocar `near`/`far` da câmera, ligar economia, ligar Attack ou CheckPoint neste id.
- **Pronto quando:** `npm run typecheck` passa e o mapa aparece no menu de voo livre.

### [ ] A8. Aceite em voo

`npm run dev`. No menu, São Paulo, voo livre. Recarregar com Ctrl+Shift+R na primeira vez, para não pegar cache.

| O que olhar | Onde | Resultado |
| --- | --- | --- |
| Partida | `(0, -5000)`, 500 m acima do chão | Sé à frente, cidade abaixo, sem nascer dentro da nuvem nem do prédio. |
| Relevo | seguir para noroeste até `(-13551, -10266)` | O maciço do Jaraguá sobe em relação ao vale. O aviso de altitude fala perto do morro e cala em cruzeiro. |
| Eixo | `(-2305, 1211)` | Faixa da Paulista e caixas altas dos dois lados. No cockpit, a caixa tem altura de prédio, não de quarteirão infinito. |
| Água | `(389, -2897)` e o eixo do Pinheiros | Faixa contínua, sem serra de z-fighting. |
| Borda | voar até `x = 20000` | O nariz volta para dentro. O chão não acaba num buraco antes da borda. |
| Troca | sair para o menu e entrar no Pacific | Pacific igual ao de antes. Memória de geometrias no renderer não sobe a cada ida e volta (olhar `renderer.info.memory` duas vezes). |

A parte A termina aqui. O mapa já é selecionável.

---

## Parte B — depois do aceite em voo

Não começar antes da A8. Cada item é independente.

### [ ] B1. Fachada de janela

Uma `CanvasTexture` 256², grade 8×16, gerada uma vez no `warm`. `RepeatWrapping`, repetição 2×4, anisotropy 4. Entra no `map` do material do `InstancedMesh`. `dispose` da textura junto com o mapa. Se cintilar no rasante, baixar a repetição. Não subir de 256.

### [ ] B2. Ponte Estaiada

Um grupo em `(-6632, 6922)`: tabuleiro de `160 × 8 × 18` m e mastro de `12 × 140 × 12` m, `MeshLambertMaterial`, base em `sampleFloor`. Heading alinhado ao trecho de rio mais próximo (tangente desse trecho). Não carregar `.glb` nesta tarefa. Não duplicar o prédio do OSM no mesmo ponto: descartar caixas cujo centro caia a menos de 80 m do marco.

### [ ] B3. Ibirapuera

Disco verde em `(-2479, 4105)`, raio 400 m, `y = sampleFloor + 1.5`, cor `0x2f6f44`. Só se a zona 1 da tarefa A2 não tiver marcado o parque. Se a zona já pinta o parque, esta tarefa fica cancelada.

### [ ] B4. Água com brilho

Só se a fita lambert da A6 parecer chapada em voo. Trocar o material do rio e do lago por um shader que some uma normal animada, sem render target e sem segunda câmera. O céu e a névoa existentes continuam. Não portar `onBeforeCompile` de `MeshStandardMaterial`: este jogo ilumina com Lambert e o `SkySystem`.

---

## Fora deste mapa

- Tiles 3D do Google e qualquer malha fotogramétrica dentro do jogo.
- Textura de satélite no chão.
- Prédio baixo, lote, árvore, carro, semáforo.
- Simulação de trânsito, economia, relógio de colheita.
- Missões, portais, alvos, destruição de prédio (`hideBuilding` fica vazio).
- Aeroportos jogáveis (Congonhas e Guarulhos aparecem como chão e, se o OSM tiver tag de altura, como caixas). Pista marcada é outro trabalho.
- Billings inteira. O recorte de 40 km não a cobre. Ampliar o quadrado é outro contrato: muda `HALF`, a grade e o bbox juntos.
