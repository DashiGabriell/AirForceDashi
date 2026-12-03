# To-do: São Paulo como mapa de voo (v2)

Mapa jogável da cidade real, só cenário, só voo livre. Sem economia, sem missões, sem multiplayer.

Este arquivo é o contrato. Constantes, eixos, filtros, fontes de dados e arquivos estão fechados aqui. Quem implementar não inventa número: se um número daqui se mostrar errado, corrige-se **primeiro este documento**, depois o código.

A v2 substitui a v1. O que mudou e por quê está no fim do documento, em "Mudanças em relação à v1".

**Escala e eixos:** 1 unidade = 1 metro. +X é leste, +Z é sul, +Y é para cima. Heading `Math.PI` aponta para +Z (sul). São os mesmos eixos do Metropolitan.

**Ordem de trabalho:** Fase S (sondagem) → Parte A (mapa voável) → Parte B (acabamento). Não começar a Parte A antes de fechar os portões da Fase S. Ali se descobre se os dados reais servem. Escrever render antes disso é arriscar retrabalho.

---

## 1. O que já existe e será reusado

Tudo conferido no código em 2026-12-02.

| Peça | Onde | Como o mapa usa |
| --- | --- | --- |
| Lista de mapas | `MAPS` e `MapId` em `packages/game-core/src/world/maps.ts` | Ganha `SAO_PAULO`. O `PreMission.tsx` lista `MAPS` sozinho e desabilita o mapa nos modos que ele não aceita (`mapAllows`). |
| Regras por mapa | `mapRuntime()` em `packages/game-core/src/world/mapRuntime.ts` | Ganha a entrada `SAO_PAULO`: spawn, `airStart`, altitude de partida, limite `box` e alerta de obstáculo. O `FlightScene` **não ramifica por id de mapa**, exceto para escolher a classe do mundo (regra B8 já em vigor). |
| Escolha do mundo | `FlightScene.ts`, linhas ~278–284 | Mais um ramo: `mapId === MapId.SAO_PAULO ? new SaoPauloWorld(scene, quality)`. |
| Superfície que o `FlightScene` chama no mundo | idem | `sampleFloor`, `buildings.getCollisionAabbs`, `buildings.hideBuilding`, `constructions.segment`, `clock.hour`, `clock.phase`, `warm`, `update`, `dispose`. Nada além disso. O `npm run typecheck` é o juiz. |
| Altura do chão no jato | `jet.setGroundSampler(world.sampleFloor)` | Aviso de altitude (`SAFE_AGL` 110 m, `CRITICAL_AGL` 36 m) e piso de colisão passam a valer sozinhos. |
| Limite do mapa | `runtime.boundary` com `kind: "box"` → `jet.containBox` | `{ kind: "box", half: 20000, margin: 1800 }`. |
| Alerta de prédio à frente | `runtime.obstacleAlert` → `obstacleAhead(...)` | Ligado (`true`): há prédios de 100 m+ no centro. |
| Céu | `SkySystem(scene, { dayHaze, vivid })` | Zera `scene.fog` de propósito. Não criar névoa nem luz extra. |
| Relógio | `DayClock(12)` sem avançar, igual ao Metropolitan | Meio-dia fixo na v1. |
| Nuvens | `CloudField({ clusters, deck, fixedDensity, windAngle })` | Deck absoluto, ver seção 3. |
| Lugares no HUD | `PlaceOfInterest` + `nearestPlace(wx, wz, places, 3500)` em `places.ts` | `update()` devolve o lugar mais próximo. Tipos aceitos: `CITY`, `SUBURB`, `AIRPORT`, `FARM`. |
| Mapa da pausa | `PauseMapView` e `pauseMapView()` em `apps/web/src/PauseMenu.tsx` | Ganha `PAUSE_MAP_SAO_PAULO`. A imagem é gerada por script, como `tools/metropolitan/export-pause-map.py`. |
| Carregador `.gz` | `fetchGunzip` em `MetropolitanTerrainLoader.ts` | Mesma regra: se o Vite já descompactou, não inflar de novo. Copiar a função, não importar do arquivo do metro. |
| Malha do terreno | `buildMetroTerrainMesh` | Mesmo laço e mesma ordem de índices (`a, c, b` / `b, c, d`, diagonal de `b` a `c`). Não editar os arquivos do Metropolitan. |
| Colisão de prédio | `BuildingAabb` (`cx, cy, cz, hx, hy, hz`), `BUILDING_COLLISION_XZ = 0.92`, grade de 1 km do `BlockoutBuildings` | Copiar o padrão da grade de 1 km. |
| Scripts em TypeScript | `npx tsx tools/...mts` importando `packages/game-core/src/...ts` | Os scripts de São Paulo importam as constantes do núcleo. Nenhum número é reescrito dentro de script. |
| Testes | `vitest` em `@afd/game-core` (`npm run test -w @afd/game-core`) | Toda conta (projeção, amostragem, fitas, leitura de arquivo) fica no `game-core` para ser testável. O `game-render` não tem testes: ele só embrulha arrays prontos em objetos Three. |

**Multiplayer:** o TvT vai para o lobby com o mapa fixo `arena` (`net-protocol`, `mapId: "arena"`). São Paulo nunca chega ao servidor, e nada no servidor muda.

---

## 2. Decisões fechadas

| Item | Valor | Por quê |
| --- | --- | --- |
| Id | `MapId.SAO_PAULO = "sao-paulo"` | Mapa novo. O Metropolitan continua sendo a cidade autoral. |
| Nome no menu | `São Paulo` | |
| Blurb | `Cidade real em escala 1:1. Relevo, rios, avenidas e prédios altos. Voo livre.` | |
| Modos | só `PlayMode.FREE_FLIGHT` | Os outros modos caem no Pacific por `resolveMap`. |
| Origem | Praça da Sé, lat `-23.55052`, lon `-46.63331` → `(0, 0)` | Centro histórico. |
| Área | quadrado de 40 km, `SP_HALF = 20_000` m | Cobre Sé, Paulista, Ibirapuera, Jaraguá, Congonhas, Ponte Estaiada, Guarulhos e o norte da Guarapiranga. A Billings fica quase toda fora. |
| Limite de voo | `box`, `half 20000`, `margin 1800` | Guarulhos está a ~21 km da Sé, dentro do quadrado e fora do círculo inscrito. |
| Grade de dados | `SP_GRID_N = 2049`, `SP_STEP = 19.53125` m (`40000 / 2048`) | Nó `(i, j)` em `x = -20000 + i·STEP`, `z = -20000 + j·STEP`. Linha `j = 0` é o norte. Índice `k = j·N + i`. |
| Altura | metros acima do nível do mar, `SP_H_MAX = 1400`, `u16 = round(m / 1400 × 65535)` | Planalto ~720–800 m, Jaraguá ~1135 m. Sem datum: o altímetro lê `y`. Resolução de 2,1 cm. |
| Malha desenhada | `low`: stride 4 (513², ~78 m). `medium`, `high`, `ultra`: stride 2 (1025², ~39 m) | Com 78 m, o vale do Tietê e o Jaraguá ficam facetados. Uma chamada de desenho só, ~2,1 M triângulos no stride 2. |
| Altura de consulta | **a mesma superfície que está desenhada** (`sampleSpSurface`, triângulo exato no stride da malha) | Colisão, aviso de altitude, base de prédio e fitas leem o chão que o jogador vê. A v1 lia a grade fina e desenhava a grossa: o rio sumia no vale e o jato batia em chão invisível. |
| Relevo | Copernicus GLO-30 (modelo de superfície) **limpo** por abertura morfológica (seção 5.2) | O GLO-30 traz topo de prédio e copa de árvore embutidos. Sem limpeza, o centro vira morro e a caixa do OSM fica em cima dele. |
| Prédios | OSM com `height` ou `building:levels`, ≥ limite de altura, no máximo 12.000, retângulo orientado | Sem altura inventada. Retângulo orientado porque a malha do centro não é alinhada ao norte. |
| Vias | `highway` = `motorway`, `trunk`, `primary` | `secondary` enche o mapa e não se lê em voo. Há um orçamento de vértices (seção 9). |
| Rios | linhas `waterway` = `river` ou `canal` | Córrego (`stream`) não entra. |
| Lagos | `natural=water` (way **e** relation), sem `water=river/canal/stream`, área ≥ 20.000 m² | Rio desenhado como polígono plano fica enterrado em trecho longo. Rio é fita; lago é plano. |
| Parques / aeroportos | `leisure=park`, `landuse=forest`, `natural=wood`, `aeroway=aerodrome` | Só cor de chão. A v1 usava parque no zoneamento, mas não tinha consulta para buscá-lo. |
| Partida | `x = 0`, `z = -5000`, heading `Math.PI`, **altitude absoluta 1400 m** (`airStart: true`) | 5 km ao norte da Sé (Santana), nariz para o sul. O chão ali fica entre ~740 e 800 m: ~600 m acima do chão, acima do Jaraguá e abaixo das nuvens. Não usar `CRUISE_ALT` (2200). |
| Nuvens | `deck { min: 2300, max: 3500 }`, `fixedDensity 0.45`, `clusters 24`, `windAngle 0.55` | Base ~900 m acima da partida. |
| Borda | avental plano de 20 a 60 km com saia vertical (seção 7, A6) | A câmera vê até 36 km (`FlightCamera`, `far = 36000`) e não há névoa. Sem o avental, a cidade acaba num precipício visível. |

### Projeção (única, usada pelo gerador e pelo jogo)

```
metrosPorGrauLat = 111320
metrosPorGrauLon = 111320 × cos(origemLat × π / 180)     // ≈ 102047,9

x =  (lon − origemLon) × metrosPorGrauLon
z = −(lat − origemLat) × metrosPorGrauLat

lon = origemLon + x / metrosPorGrauLon
lat = origemLat − z / metrosPorGrauLat
```

É uma equirretangular local. Nas bordas, o erro em relação à distância geodésica é de poucas dezenas de metros, o que é irrelevante para o jogo. O que importa é que o gerador e o jogo usem a mesma fórmula.

BBox do quadrado (o script recalcula; estes números são a conferência):

| Borda | Valor |
| --- | --- |
| Sul | `-23.730182` |
| Norte | `-23.370858` |
| Oeste | `-46.829296` |
| Leste | `-46.437324` |

### Pontos de aceite

Tolerância de 150 m no teste de projeção, porque a coordenada publicada de um lugar não é um vértice do OSM.

| Lugar | x (m) | z (m) | Tipo no HUD |
| --- | --- | --- | --- |
| Praça da Sé | 0 | 0 | `CITY` |
| Avenida Paulista (MASP) | -2305 | 1211 | `CITY` |
| Parque Ibirapuera | -2479 | 4105 | `SUBURB` |
| Pico do Jaraguá | -13551 | -10266 | `SUBURB` |
| Ponte Estaiada | -6632 | 6922 | `SUBURB` |
| Congonhas | -2377 | 8414 | `AIRPORT` |
| Guarulhos (terminal) | 16349 | -13361 | `AIRPORT` |
| Marginal Tietê (Ponte das Bandeiras) | 389 | -2897 | `SUBURB` |

Os oito viram `SP_PLACES` em `saoPaulo.ts`: o HUD mostra o nome, e o mapa da pausa marca o ponto.

---

## 3. Constantes (`packages/game-core/src/world/saoPaulo.ts`)

Fonte única. Exportadas no `index.ts` do `game-core`.

```ts
export const SP_ORIGIN = { lat: -23.55052, lon: -46.63331 } as const;
export const SP_HALF = 20_000;
export const SP_GRID_N = 2049;
export const SP_STEP = (2 * SP_HALF) / (SP_GRID_N - 1); // 19.53125
export const SP_H_MAX = 1400;
export const SP_MARGIN = 1800;
export const SP_SPAWN = { x: 0, z: -5000, heading: Math.PI } as const;
export const SP_START_ALT = 1400;
export const SP_CLOUD_DECK = { min: 2300, max: 3500 } as const;
export const SP_MESH_STRIDE = { low: 4, medium: 2, high: 2, ultra: 2 } as const;
export const SP_APRON_OUTER = 60_000;
export const SP_MANIFEST_VERSION = 1;

/** Zona por nó (u8). Ordem de pintura: água > aeroporto > parque > urbano. */
export const SP_ZONE = { WATER: 0, PARK: 1, URBAN: 2, AIRPORT: 3 } as const;
export const SP_GROUND_RGB = {
  0: [30, 92, 140],
  1: [62, 120, 66],
  2: [118, 118, 114],
  3: [140, 140, 132],
} as const;

export const SP_BUILDING_PALETTE = [0x8a95a5, 0x9aa3ad, 0x7c8796, 0xa6aeb8, 0x6f7a87] as const;
export const SP_WATER_COLOR = 0x2b6cb0;
export const SP_ROAD_COLOR = 0xc4b49a;

export const SP_RIVER_WIDTH = { major: 90, other: 40 } as const; // Tietê, Pinheiros, Tamanduateí = major
export const SP_ROAD_WIDTH = { motorway: 40, trunk: 40, primary: 24 } as const;
export const SP_RIVER_LIFT = 1.5;  // m acima da superfície desenhada
export const SP_ROAD_LIFT = 1.0;
export const SP_RIBBON_MAX_SEG = 18; // m; fita reamostrada para seguir a malha

export const SP_BUILDING_MIN_SIDE = 12;
export const SP_BUILDING_MAX = 12_000;
export const SP_BUILDING_HEIGHT_LADDER = [18, 24, 36, 48] as const;
export const SP_BUILDING_HEIGHT_CAP = 240; // acima disso é erro de tag e o prédio sai
export const SP_LEVEL_HEIGHT = 3.2;
```

Funções no mesmo arquivo:

- `spGeoToWorld(lat, lon) → { x, z }` e `spWorldToGeo(x, z) → { lat, lon }`.
- `spBBox() → { south, north, west, east }`.
- `decodeSpHeights(bytes)`: mesma regra de `decodeMetroHeights`, recusa tamanho errado.
- `sampleSpSurface(t, x, z, stride)`: altura em metros **no triângulo da malha desenhada**:
  1. `fx = clamp((x + HALF) / (STEP·stride), 0, cells)`, idem `fz`, com `cells = (N − 1) / stride`.
  2. Célula `(i0, j0)`, frações `tx`, `tz`. Os nós `a = (i0, j0)`, `b = (i0+1, j0)`, `c = (i0, j0+1)`, `d = (i0+1, j0+1)` são lidos na grade fina em `(i·stride, j·stride)`.
  3. Se `tx + tz ≤ 1`: `h = a + (b − a)·tx + (c − a)·tz`. Senão: `h = d + (c − d)·(1 − tx) + (b − d)·(1 − tz)`.
  4. Essa é a diagonal `b–c` da malha (`a, c, b` / `b, c, d`). Se a ordem de índices mudar, esta função muda junto.
- `spZoneAt(t, x, z)`: nó mais próximo da grade fina.
- `SP_PLACES: PlaceOfInterest[]`.

`SaoPauloWorld.sampleFloor = (x, z) => sampleSpSurface(t, x, z, stride)`. Antes de o terreno carregar, devolve `SP_START_ALT − 600`, nunca `WATER_LEVEL`: zero metro aqui seria 750 m abaixo do chão real.

---

## 4. Arquivos

| Caminho | Papel |
| --- | --- |
| `packages/game-core/src/world/saoPaulo.ts` | Constantes, projeção, `sampleSpSurface`, `SP_PLACES`, tipos dos JSON. |
| `packages/game-core/src/world/saoPauloGeometry.ts` | Funções puras que devolvem `Float32Array`/`Uint32Array`: malha do terreno, avental, fitas, matrizes dos prédios, AABBs. Sem Three. |
| `packages/game-core/src/world/saoPaulo.test.ts` | Projeção, bbox, pontos de aceite, `sampleSpSurface`. |
| `packages/game-core/src/world/saoPauloGeometry.test.ts` | Fitas, avental, prédios. |
| `packages/game-core/src/world/saoPauloData.test.ts` | Lê os arquivos reais de `assets/maps/sao-paulo/` (pula com `it.skipIf` se não existirem) e confere o contrato. |
| `packages/game-core/src/world/mapRuntime.ts` (+ teste) | Entrada `SAO_PAULO`. |
| `packages/game-core/src/world/maps.ts` | `MapId.SAO_PAULO` e item em `MAPS`. |
| `tools/sao-paulo/probe.mts` | Fase S: contagens e medições, sem gravar dados do jogo. |
| `tools/sao-paulo/fetch-dem.mts` | Baixa o(s) tile(s) do Copernicus para `source/`. |
| `tools/sao-paulo/fetch-osm.mts` | Overpass → `source/osm-*.json` (cache) → `source/*.geojson` → `buildings.json`, `lines.json`, `source/areas.geojson`. |
| `tools/sao-paulo/build-heightmap.mts` | DEM + áreas → `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `manifest.json`. |
| `tools/sao-paulo/export-pause-map.py` | `map.png` 1024² do menu de pausa (numpy + PIL, como o do metro). |
| `tools/sao-paulo/publish.mts` | Confere o `manifest` e copia os arquivos para `apps/web/public/maps/sao-paulo/`. |
| `tools/sao-paulo/README.md` | Os comandos, na ordem. |
| `assets/maps/sao-paulo/source/` | GeoTIFF, respostas cruas do Overpass, GeoJSON. **No `.gitignore`.** |
| `assets/maps/sao-paulo/` | `manifest.json`, `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `buildings.json`, `lines.json`, `map.png`, `LICENSE-DATA.md`. Commitados. |
| `apps/web/public/maps/sao-paulo/` | Cópia feita pelo `publish.mts`. O Vite serve daqui. |
| `packages/game-render/src/world/SaoPauloTerrainLoader.ts` | `fetch` + gunzip dos cinco arquivos + checagem do `manifest`. |
| `packages/game-render/src/world/SaoPauloWorld.ts` | Cena do mapa. |
| `apps/web/src/PauseMenu.tsx` | `PAUSE_MAP_SAO_PAULO`. |

Dependências de desenvolvimento novas, na raiz: `tsx` (já está no `node_modules`, mas explícita), `geotiff`, `osmtogeojson` e `earcut`. Nenhuma dependência nova em pacote de runtime.

`.gitignore`: acrescentar `assets/maps/sao-paulo/source/`.

### `manifest.json`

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
  "lakeCount": 0,
  "demSource": "Copernicus GLO-30 (tiles: S24_W047)",
  "demClean": { "openRadiusNodes": 4, "blurSigmaNodes": 1 },
  "osmTimestamp": "2026-12-01T00:00:00Z",
  "generatedAt": "2026-12-02T00:00:00Z"
}
```

O carregador recusa o mapa (erro na tela de boot, sem cair num chão plano) se `version`, `n`, `half`, `step` ou `hMax` divergirem de `saoPaulo.ts`. `osmTimestamp` vem do campo `osm3s.timestamp_osm_base` da resposta do Overpass.

### `buildings.json`

```json
[{ "x": 0, "z": 0, "w": 0, "d": 0, "rot": 0, "h": 0, "minH": 0 }]
```

- `w`: lado ao longo do eixo local X depois da rotação. `d`: lado ao longo do eixo local Z. `rot`: radianos em torno de +Y, em `[0, π/2)`.
- `h`: altura do topo acima do chão. `minH`: base acima do chão (≠ 0 só em `building:part` com `min_height`).
- No máximo 2 casas decimais. Ordem: por `z`, depois `x` (arquivo determinístico, diff legível).

### `lines.json`

```json
{
  "rivers": [{ "major": true, "points": [[0, 0], [1, 1]] }],
  "roads": [{ "kind": "primary", "points": [[0, 0], [1, 1]] }],
  "lakes": [{ "y": 0, "vertices": [0, 0, 1, 0, 1, 1], "indices": [0, 1, 2] }]
}
```

- Pontos com 1 casa decimal, simplificados por Douglas–Peucker com tolerância de 3 m antes de gravar.
- `lakes` já vem triangulado (`earcut` no gerador). `vertices` é `[x0, z0, x1, z1, ...]`. `y` é o nível da água em metros, o mesmo que o gerador usou para aplainar o heightmap.
- Recorte: linha cortada na borda do quadrado + 50 m. Polígono de lago recortado contra o quadrado (Sutherland–Hodgman). Trecho com menos de 2 pontos sai.

### `LICENSE-DATA.md`

Texto de atribuição do OSM (ODbL) e do Copernicus. Os JSON derivados do OSM são uma base derivada: ficam sob ODbL, e o arquivo diz isso. O texto do Copernicus é copiado da licença que vem com o tile, não escrito de memória.

---

## 5. Fase S: sondagem de dados

Objetivo: medir os dados reais antes de escrever render. Saída: a seção "Resultado da sondagem" preenchida no fim deste documento. Cada item tem um portão que diz o que fazer com o número medido.

### [ ] S0. Contagens no Overpass (`probe.mts --osm`)

Consultas com `out count;` no bbox, uma de cada vez:

| Medida | Consulta |
| --- | --- |
| Prédios com altura | `way["building"]["height"]` + `way["building"]["building:levels"]` + as mesmas em `relation` |
| Partes com altura | `way["building:part"]["height"]` + `["building:levels"]` |
| Prédios ≥ 18 m | baixar os elementos com altura e contar localmente pela regra 5.3 |
| Vias | `way["highway"~"^(motorway\|trunk\|primary)$"]`, mais o total de km (`out geom;`, somar os segmentos) |
| Lagos | `natural=water` (way + relation), sem `water=river/canal/stream` |

**Portão S0:**

| Prédios ≥ 18 m no bbox | Decisão |
| --- | --- |
| ≥ 2.000 | Segue o plano. |
| 300 a 1.999 | Segue o plano, e a tarefa B5 (outra fonte de prédios) sobe de prioridade para logo depois da A9. |
| < 300 | Para. Antes da Parte A, investigar outra fonte (GeoSampa, da prefeitura, ou outra base aberta) e reescrever a seção 5.3 com ela. Não inventar altura. |

| Total de vias | Decisão |
| --- | --- |
| ≤ 3.000 km | Todas as `primary` entram. |
| > 3.000 km | `primary` só dentro de 10 km da Sé. `motorway` e `trunk` entram sempre. |

### [ ] S1. Relevo (`fetch-dem.mts` + `probe.mts --dem`)

1. Tiles: para cada canto do bbox, `latTile = floor(lat)` e `lonTile = floor(lon)`. Nome: `Copernicus_DSM_COG_10_S{|latTile|}_00_W{|lonTile| com 3 dígitos}_00_DEM`. Para este bbox o resultado esperado é um tile só, `S24_00_W047_00`. O script **confere o bbox real do GeoTIFF baixado**: se algum canto do quadrado não estiver coberto, baixa o vizinho e avisa.
2. Fonte: bucket público do Copernicus DEM na AWS Open Data (`copernicus-dem-30m`), arquivo `<nome>/<nome>.tif`. Conferir o endereço exato na página do dataset no momento do S1. Se o bucket não responder, o portal Copernicus Data Space serve o mesmo produto.
3. Medir no DEM cru, por amostragem bilinear:
   - Altura no ponto da Sé, no MASP, no Jaraguá (máximo num raio de 300 m), no Tietê `(389, -2897)` e na partida `(0, -5000)`.
   - **Altura excedente do centro:** num quadrado de 1 km em volta de `(-2305, 1211)` (Paulista), a diferença entre o percentil 95 e o percentil 10. Se for maior que 40 m, são os prédios aparecendo no DEM.
4. Aplicar a limpeza da seção 5.2 e medir de novo.

**Portão S1:**
- Jaraguá limpo ≥ Tietê limpo + 250 m. Se falhar, reduzir `openRadiusNodes` de 4 para 3 e medir de novo. Se ainda falhar, registrar e decidir antes da A2.
- Excedente do centro depois da limpeza ≤ 25 m. Se falhar, subir `openRadiusNodes` para 5 (~215 m) e conferir de novo o Jaraguá.
- Partida: o chão limpo em `(0, -5000)` fica entre 650 e 900 m. Se não ficar, ajustar `SP_START_ALT` para chão + 600 e corrigir a tabela de decisões.

### [ ] S2. Desempenho de referência

Medir no PC de desenvolvimento, com `renderer.info.render.triangles` e o contador de FPS do jogo, o Metropolitan em voo livre, na qualidade `medium`. Esse número é a referência para o orçamento da seção 9.

### [ ] S3. Fechar o documento

Preencher "Resultado da sondagem" com os números de S0–S2 e as decisões tomadas. Só então marcar a Fase S como feita.

---

## 6. Pipeline de dados

Ordem dos comandos (fica também no `tools/sao-paulo/README.md`):

```
npx tsx tools/sao-paulo/fetch-dem.mts
npx tsx tools/sao-paulo/fetch-osm.mts          # --refresh para ignorar o cache
npx tsx tools/sao-paulo/build-heightmap.mts    # precisa de source/areas.geojson e lines.json
python tools/sao-paulo/export-pause-map.py
npx tsx tools/sao-paulo/publish.mts
npm run test -w @afd/game-core
```

O `fetch-osm` vem antes do `build-heightmap` porque o heightmap usa os polígonos de água e de parque para a zona e para aplainar os lagos.

### 6.1 Overpass (`fetch-osm.mts`)

- Endpoint `https://overpass-api.de/api/interpreter`. Uma requisição por vez. User-Agent genérico (`afd-map-tools`), sem e-mail nem nome.
- Resposta crua salva em `source/osm-<consulta>-<quadrante>.json`. Sem `--refresh`, o script usa o cache e não chama a rede.
- Se a resposta der timeout, HTTP 429/504 ou passar de 200 MB, divide o bbox em 4 e depois em 16. Espera 30 s entre tentativas, com no máximo 5 tentativas por pedaço. Junta pelos ids do OSM, sem duplicar.
- Conversão para GeoJSON com `osmtogeojson`, que monta os multipolígonos das `relation`.

Consulta 1, prédios:

```
[out:json][timeout:180];
(
  way["building"]["height"]({{bbox}});
  way["building"]["building:levels"]({{bbox}});
  relation["building"]["height"]({{bbox}});
  relation["building"]["building:levels"]({{bbox}});
  way["building:part"]["height"]({{bbox}});
  way["building:part"]["building:levels"]({{bbox}});
);
out body;
>;
out skel qt;
```

Consulta 2, água e vias:

```
[out:json][timeout:180];
(
  way["waterway"~"^(river|canal)$"]({{bbox}});
  way["natural"="water"]({{bbox}});
  relation["natural"="water"]({{bbox}});
  way["highway"~"^(motorway|trunk|primary)$"]({{bbox}});
);
out body;
>;
out skel qt;
```

Consulta 3, áreas para a cor do chão:

```
[out:json][timeout:180];
(
  way["leisure"="park"]({{bbox}});
  relation["leisure"="park"]({{bbox}});
  way["landuse"="forest"]({{bbox}});
  relation["landuse"="forest"]({{bbox}});
  way["natural"="wood"]({{bbox}});
  relation["natural"="wood"]({{bbox}});
  way["aeroway"="aerodrome"]({{bbox}});
  relation["aeroway"="aerodrome"]({{bbox}});
);
out body;
>;
out skel qt;
```

`{{bbox}}` é `sul,oeste,norte,leste`, calculado por `spBBox()`.

### 6.2 Heightmap e zonas (`build-heightmap.mts`)

1. **Amostrar:** para cada nó `(i, j)`, calcular `(x, z)`, converter para `(lon, lat)` e ler o GeoTIFF com interpolação bilinear. Valor `nodata` ou fora de `0 … 1400` interrompe o script e imprime `i, j, lon, lat, valor`. Não preencher com zero.
2. **Limpar o modelo de superfície** (o GLO-30 traz prédios e árvores):
   - Abertura morfológica com janela quadrada de raio `r = 4` nós (9×9, ~176 m): primeiro erosão (mínimo na janela), depois dilatação (máximo na janela). As duas são separáveis: linhas, depois colunas. Isso tira de cima do terreno tudo o que é mais estreito que ~176 m, como prédio e quarteirão, e preserva morro e vale, que têm quilômetros.
   - Depois, desfoque gaussiano com `σ = 1` nó (kernel 5×5), para tirar os degraus da abertura.
   - Os dois parâmetros vão para `manifest.demClean`. Valores definitivos vêm do portão S1.
3. **Aplainar os lagos:** para cada lago, `y` = percentil 20 das alturas limpas nos vértices do contorno, mais 1 m. Os nós dentro do polígono recebem `y − 1.5`. O mesmo `y` vai para `lines.json`. O plano do lago fica 1,5 m acima do fundo e nunca é atravessado pelo terreno.
4. **Zonas:** um byte por nó, valor inicial `URBAN`. Pintar nesta ordem, cada um por cima do anterior: parque/floresta/mata → aeroporto → água (lagos **e** polígonos `water=river/canal`, que aqui só dão cor). Rasterizar pelo bbox do polígono, testando ponto-no-polígono só nas células desse bbox, com os furos (`inner`) respeitados.
5. **Gravar:** uint16 little-endian e u8, gzip nível 9. O `manifest.json` sai com as contagens dos dois scripts.

### 6.3 Prédios

1. Do GeoJSON, `Polygon` ou `MultiPolygon` com tag `building` ou `building:part`. No `MultiPolygon`, só o polígono de maior área.
2. **Altura** (`h`), sem `Math.random`:
   - Tag `height`: o primeiro número da string (`"30"`, `"30 m"`, `"30m"`, `"30;35"` → 30). Se a string termina em `ft` ou `'`, multiplicar por 0,3048.
   - Senão, `building:levels × 3.2` (só o primeiro número; `building:levels` > 60 é descartado).
   - Sem nenhum dos dois, o prédio sai. Com `h > 240`, sai e o id vai para o log de erros de tag.
3. `minH`: só em `building:part`, de `min_height` ou `building:min_level × 3.2`. Senão 0.
4. **Partes substituem o contorno:** se o centro de alguma `building:part` cai dentro de um `building`, esse `building` sai e as partes ficam. Assim, uma torre de pódio mais lâmina não vira um bloco só com a altura da lâmina.
5. **Retângulo orientado de área mínima:** casca convexa do anel externo (em metros, pela projeção), depois rotating calipers. O resultado dá `x, z, w, d, rot`. É determinístico e não sofre com anel côncavo, porque usa a casca.
6. Descarta o que tem o centro fora do quadrado ou `max(w, d) < 12`.
7. **Limite de quantidade:** com o limite de altura em 18, se passar de 12.000, sobe para 24, depois 36, depois 48 (`SP_BUILDING_HEIGHT_LADDER`). O valor usado vai para `minBuildingHeight`. Se aos 48 ainda passar, o script falha. Nunca cortar pela ordem do arquivo.

### 6.4 Rios, vias e lagos

- `major = true` quando a tag `name` contém `Tietê`, `Pinheiros` ou `Tamanduateí`.
- `kind` só pode ser `motorway`, `trunk` ou `primary`. Os `*_link` ficam fora.
- Corte de `primary` por distância, se o portão S0 mandar.
- Lago: `natural=water` sem `water` em `river`, `canal`, `stream`, `ditch`, `drain`. Área ≥ 20.000 m², recortado no quadrado e triangulado com `earcut` (furos incluídos).

### 6.5 Mapa da pausa (`export-pause-map.py`)

1024×1024, norte para cima, cobrindo exatamente o quadrado de 40 km. Cor de `SP_GROUND_RGB` por zona, relevo sombreado (luz de noroeste), rios em azul com 3 px, vias `motorway`/`trunk` com 2 px e `primary` com 1 px, sem prédios. Lê os arquivos de `assets/maps/sao-paulo/`.

### 6.6 Publicar (`publish.mts`)

Confere o `manifest` contra `saoPaulo.ts`, o tamanho dos binários (`n² × 2` e `n²` depois do gunzip) e o orçamento de tamanho da seção 9. Depois copia `manifest.json`, `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `buildings.json`, `lines.json` e `map.png` para `apps/web/public/maps/sao-paulo/`. Se algo divergir, falha sem copiar nada.

---

## 7. Parte A: mapa voável

Marque `[x]` só quando o critério "Pronto quando" passar.

### [ ] A1. Constantes, projeção e amostragem

- **Fazer:** `saoPaulo.ts` como na seção 3, exportado no `index.ts`.
- **Teste** (`saoPaulo.test.ts`):
  - Sé em `(0, 0)` com erro < 1 m.
  - Os oito pontos da tabela com erro < 150 m.
  - Jaraguá e Guarulhos com `|x|, |z| ≤ 20000`.
  - Ida e volta `(x, z) → geo → (x, z)` com erro < 0,05 m em 100 pontos fixos.
  - `spBBox()` igual à tabela com 6 casas.
  - `sampleSpSurface` numa grade sintética de 9×9, com stride 1, 2 e 4: no nó, devolve a altura do nó; no meio da aresta `a–b`, a média; nos dois lados da diagonal `b–c`, a fórmula do triângulo; fora da grade, o valor da borda.
- **Pronto quando:** `npm run test -w @afd/game-core` passa.

### [ ] A2. Dados do OSM

- **Fazer:** `fetch-osm.mts`, seções 6.1, 6.3 e 6.4.
- **Teste** (`saoPauloData.test.ts`, parte prédios e linhas):
  - Todo prédio com o centro dentro do quadrado, `h ≥ minBuildingHeight`, `h ≤ 240`, `max(w, d) ≥ 12`, `0 ≤ rot < π/2`.
  - Contagem ≤ 12.000 e igual a `buildingCount`.
  - Algum rio `major` a menos de 500 m de `(389, -2897)`.
  - Alguma via a menos de 400 m de `(-2305, 1211)`.
  - Algum prédio com `h ≥ 100` a menos de 1.500 m de `(-2305, 1211)`.
  - Todo lago com `indices.length % 3 === 0` e índices dentro de `vertices`.
- **Pronto quando:** o teste passa e o log mostra quantos prédios saíram por cada regra.

### [ ] A3. Heightmap e zonas

- **Fazer:** `fetch-dem.mts` e `build-heightmap.mts`, seção 6.2, com os parâmetros fechados no S1.
- **Teste** (`saoPauloData.test.ts`, parte terreno):
  - Os dois arquivos abrem crus ou em gzip. O heightmap tem `2049² × 2` bytes; as zonas, `2049²` bytes, só com os valores 0–3.
  - Jaraguá (máximo num raio de 300 m) ≥ Tietê + 250.
  - Partida `(0, -5000)` entre 650 e 900 m.
  - Zona em `(389, -2897)` ou num raio de 150 m: algum nó `WATER`. Zona em `(-2479, 4105)`: `PARK`. Zona em `(-2377, 8414)`: `AIRPORT`.
  - `manifest` com `n`, `step`, `hMax`, `half` e `version` iguais ao código.
- **Pronto quando:** o teste passa.

### [ ] A4. Geometria pura (`saoPauloGeometry.ts`)

Tudo devolve arrays tipados. Nada de Three aqui.

- `buildSpTerrainArrays(t, stride)`: posições, cores (sRGB → linear, como o metro faz com `Color.setRGB(..., SRGBColorSpace)`; aqui a conversão é feita à mão com a mesma fórmula) e índices na ordem `a, c, b` / `b, c, d`.
- `buildSpApron(t, stride)`:
  - Saia: nos quatro lados da malha, uma tira vertical de cada vértice da borda até `apronY`.
  - Avental: moldura plana de 8 quads de `±20000` a `±60000` em `apronY` = média das alturas da borda − 2 m, cor `URBAN` escurecida a 85 %.
- `buildSpRibbon(points, width, lift, surface)`, em que `surface(x, z)` é o `sampleSpSurface` já com o stride:
  1. Reamostra a polilinha para segmentos ≤ `SP_RIBBON_MAX_SEG`.
  2. Em cada ponto, a tangente é a média normalizada dos dois segmentos vizinhos, e a perpendicular sai dela. Nas curvas, o deslocamento é `largura / 2 / cos(θ/2)`, com mitra limitada a 2× a meia largura.
  3. As duas bordas ficam em `surface(borda) + lift`, cada uma com o seu próprio `y`. Dois triângulos por segmento, virados para cima.
- `buildSpBuildingMatrices(buildings, surface)`:
  - Para cada prédio, base = mínimo de `surface` nos 4 cantos do retângulo − 1 m, mais `minH`.
  - Matriz = translação `(x, base, z)` · rotação `rot` em Y · escala `(w, h − minH, d)`, sobre uma caixa unitária com o pivô na base.
  - Devolve um `Float32Array` de 16 × n.
- `buildSpAabbs(buildings, surface)`: `hx = (|cos|·w + |sin|·d) / 2 × BUILDING_COLLISION_XZ`, idem `hz` trocando `w` por `d`. `cy` no meio da caixa, `hy = (h − minH) / 2`, `id = "sp-" + índice`.
- **Teste** (`saoPauloGeometry.test.ts`):
  - Terreno: `m² × 3` posições, `(m − 1)² × 6` índices, normal (produto vetorial) do primeiro triângulo com Y > 0.
  - Fita sobre um terreno sintético em V (vale): todo vértice com `y ≥ surface(x, z) + lift − 0,01`, e largura medida entre as bordas igual à pedida ± 1 % nos trechos retos.
  - Prédio sobre uma rampa: base ≤ superfície nos 4 cantos.
  - AABB de um prédio de 40×20 com `rot = π/4` dá `hx = hz = 21,2 × 0,92` ± 0,1.
  - Avental: nenhum vértice da moldura dentro de `|x|, |z| < 20000`.
- **Pronto quando:** os testes passam.

### [ ] A5. Carregador e mundo (`SaoPauloTerrainLoader.ts`, `SaoPauloWorld.ts`)

- **Carregador:** baixa os cinco arquivos em paralelo (`fetchGunzip` copiado do metro). Confere o `manifest` antes de decodificar. Erro de rede ou de contrato vira uma exceção com mensagem em português, que a tela de boot já mostra.
- **Construtor** `new SaoPauloWorld(scene, quality)`:
  - `stride = SP_MESH_STRIDE[quality]`.
  - `sky = new SkySystem(scene, { dayHaze: 0x9fb9d6, vivid: 0.75 })`. O céu de São Paulo é mais pálido que o do Metropolitan.
  - `clock = new DayClock(12)`.
  - `clouds = new CloudField({ clusters: 24, deck: SP_CLOUD_DECK, fixedDensity: 0.45, windAngle: 0.55 })`.
- **`warm(wx, wz, motion, onProgress)`**, na primeira chamada:
  1. `0.05`: começa o download.
  2. `0.55`: arquivos prontos.
  3. Monta o terreno (`MeshLambertMaterial({ vertexColors: true })`, nome `SaoPauloTerrain`) e o avental com a saia (mesmo material, nome `SaoPauloApron`).
  4. `0.7`: monta os prédios. Um `InstancedMesh` com `BoxGeometry(1, 1, 1).translate(0, 0.5, 0)`, `MeshLambertMaterial({ color: 0xffffff })`, `setColorAt(i, SP_BUILDING_PALETTE[i % 5])`, `instanceMatrix` estático, `computeBoundingSphere()` uma vez e `frustumCulled = false`. Nome `SaoPauloBuildings`.
  5. `0.85`: monta as fitas, com uma `BufferGeometry` para os rios e outra para as vias (fitas da mesma classe juntas, duas chamadas de desenho).
     - Rios: `MeshLambertMaterial({ color: SP_WATER_COLOR, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })`, `renderOrder 2`.
     - Vias: cor `SP_ROAD_COLOR`, `polygonOffsetFactor: -1`, `polygonOffsetUnits: -4`, `renderOrder 1`.
     - Lagos: uma geometria com os triângulos prontos de `lines.json` em `y`, com o mesmo material dos rios.
  6. Colisão: `SaoPauloBuildings` (a classe, não o mesh) com a mesma grade de 1 km do `BlockoutBuildings`, alimentada por `buildSpAabbs`. `hideBuilding` não faz nada nesta versão.
  7. `sky.update(clock, wx, wz, SP_START_ALT)`, `clouds.seed(wx, wz)`, `onProgress(1)`.
- **`update(dt, wx, wz, wy)`:** `sky.update`, `clouds.update` (névoa das nuvens com `near 6000`, `far 14000`, cor `sky.fogTint`) e devolve `{ place: nearestPlace(wx, wz, SP_PLACES), dayFactor, hour, phase, radarContacts: [] }`.
- **`constructions`:** `EmptyConstructions` (copiar a classe de 10 linhas; não importar do metro).
- **`dispose()`:** remove da cena e libera a geometria e o material do terreno, do avental, do `InstancedMesh` (mais `.dispose()` do mesh), das três fitas, das nuvens e do céu.
- **Pronto quando:** `npm run typecheck` passa.

### [ ] A6. Entrar no jogo

- `maps.ts`: `MapId.SAO_PAULO` e o item em `MAPS` (nome, blurb e modos da seção 2).
- `mapRuntime.ts`:

  ```ts
  const SAO_PAULO: MapRuntime = {
    id: MapId.SAO_PAULO,
    spawn: SP_SPAWN,
    airStart: true,
    startAlt: () => SP_START_ALT,
    boundary: { kind: "box", half: SP_HALF, margin: SP_MARGIN },
    obstacleAlert: true,
    fixedCheckpoint: false,
  };
  ```

  Teste em `mapRuntime.test.ts`: `airStart` verdadeiro, `startAlt(FREE_FLIGHT) === 1400`, `boundary.kind === "box"`.
- `FlightScene.ts`: só o ramo da classe do mundo, passando `quality`. Nenhum outro `if` por mapa.
- `PauseMenu.tsx`:
  - `PAUSE_MAP_SAO_PAULO`: `worldSize 40000`, `img "/maps/sao-paulo/map.png?v=1"`, `title "São Paulo"`, `tickKm [-20, -10, 0, 10, 20]`, `ringsKm [5, 10]`, `airbase false`, `places: () => SP_PLACES`, `nearRadius 3500`, `scaleSteps [1000, 2000, 5000, 10000]`.
  - `pauseMapView` com o terceiro caso.
- Crédito: no `PreMission`, quando São Paulo está selecionado, a linha de cenário ganha `Dados © OpenStreetMap contributors · Copernicus DEM`. É uma linha pequena, sem modal.
- **Não fazer:** gerenciador novo de mapas, trocar `near`/`far` da câmera, ligar economia, missões ou outros modos neste id.
- **Pronto quando:** `npm run typecheck` e `npm run test -w @afd/game-core` passam, e São Paulo aparece habilitado no voo livre e desabilitado nos outros modos.

### [ ] A7. Aceite em voo

`npm run dev`, menu, São Paulo, voo livre. Na primeira vez, Ctrl+Shift+R.

| O que olhar | Onde | Resultado esperado |
| --- | --- | --- |
| Boot | tela de carregamento | Barra até 100 % sem erro no console. Tempo anotado no "Resultado da sondagem". |
| Partida | `(0, -5000)`, 1400 m | Sé à frente, cidade abaixo, fora de nuvem e de prédio, aviso de altitude calado. |
| Relevo | rumo a `(-13551, -10266)` | O maciço do Jaraguá sobe sobre o vale. O aviso de altitude fala perto do morro e cala em cruzeiro. |
| Centro | `(-2305, 1211)` | Faixa da Paulista e caixas altas dos dois lados, alinhadas com a avenida, não com o norte. Sem morro embaixo das torres. |
| Rio | `(389, -2897)` e o Pinheiros | Faixa contínua, sem sumir no vale e sem serrilhado de z-fighting. |
| Prédio no chão | rasante em encosta | Base sem flutuar e sem afundar mais que ~1 m. |
| Colisão | jogar o jato num prédio alto | Explode na caixa, não antes nem depois. O alerta de obstáculo avisa antes. |
| Borda | voar até `x = 20000` | O nariz volta. Olhando para fora, o avental continua o chão até o horizonte, sem precipício nem buraco. |
| Pausa | Esc | Mapa de São Paulo com a posição do jato no lugar certo (conferir na Sé). |
| Qualidade `low` | trocar nas configurações | Malha com stride 4, sem rio enterrado (a fita segue o stride). |
| Troca de mapa | sair e entrar no Pacific, 3 vezes | Pacific igual ao de antes. `renderer.info.memory.geometries` e `.textures` voltam ao mesmo número a cada ida e volta. |

### [ ] A8. Orçamento

Conferir os números da seção 9 com o mapa no ar, nos mesmos pontos do aceite. Anotar no "Resultado da sondagem". Se o FPS em `medium` ficar abaixo de 90 % da referência do S2, aplicar nesta ordem e medir de novo a cada passo:

1. Stride 4 também em `medium`.
2. `primary` só dentro de 10 km da Sé.
3. Limite de altura dos prédios no próximo degrau da escada.

### [ ] A9. Commit

Arquivos de `assets/maps/sao-paulo/` (sem `source/`), `public/maps/sao-paulo/`, código e este documento atualizado. O `.blend` e os outros arquivos não relacionados ficam fora do commit.

A Parte A termina aqui. O mapa já é selecionável.

---

## 8. Parte B: depois do aceite

Não começar antes da A7. Cada item é independente.

### [ ] B1. Fachada de janela

`CanvasTexture` de 256², grade de 8×16 janelas, gerada uma vez no `warm`. `RepeatWrapping`, anisotropia 4. Repetição por instância via UV: a `BoxGeometry` unitária ganha UV em metros escalada no shader (`onBeforeCompile` no Lambert, lendo a escala da `instanceMatrix`), com uma janela a cada 3,2 m de altura. Se cintilar no rasante, usar mipmaps e baixar a densidade. Não subir de 256². `dispose` da textura junto com o mapa.

### [ ] B2. Ponte Estaiada

Grupo em `(-6632, 6922)`: tabuleiro de `160 × 8 × 18` m e mastro de `12 × 140 × 12` m, `MeshLambertMaterial`, base no `sampleFloor`. Heading = tangente do trecho de rio `major` mais próximo. Sem `.glb`. Prédios do OSM com o centro a menos de 80 m do marco são descartados. Os estais podem vir depois, como `LineSegments`, igual ao `buildCableLines` do metro.

### [ ] B3. Rios e lagos no radar

O `FlightScene` lê `metroWorld?.radarCoast`. Trocar por `"radarCoast" in world ? world.radarCoast : null`, que é a única mudança fora do mundo. Expor os lagos e o contorno do polígono do Tietê e do Pinheiros como `RadarPoly[]`.

### [ ] B4. Água com brilho

Só se a fita Lambert parecer chapada. `onBeforeCompile` no `MeshLambertMaterial` da água, com uma normal animada por ruído em função de `(x, z, tempo)`. Sem render target e sem segunda câmera.

### [ ] B5. Outra fonte de prédios

Entra só se o portão S0 mandar. Investigar as bases abertas da prefeitura (GeoSampa) para contorno com altura ou número de pavimentos: licença, formato, cobertura e data. Se servir, mesmo contrato de `buildings.json`, e esta seção ganha as regras dessa fonte. Até lá, não é tarefa.

### [ ] B6. Pistas de Congonhas e Guarulhos

Fitas planas com `aeroway=runway` (largura pela tag `width`, senão 45 m), cor de asfalto, sem pouso. Só visual.

---

## 9. Orçamento

| Item | Limite | Como medir |
| --- | --- | --- |
| `heightmap_2049.u16.gz` | ≤ 7 MB | `publish.mts` |
| `zones_2049.u8.gz` | ≤ 0,5 MB | idem |
| `buildings.json` | ≤ 1,2 MB cru | idem |
| `lines.json` | ≤ 4 MB cru | idem; se passar, tolerância do Douglas–Peucker 3 → 5 m |
| `map.png` | ≤ 1,5 MB | idem |
| Triângulos do terreno | 2,1 M (stride 2) / 0,52 M (stride 4) | `renderer.info.render.triangles` |
| Prédios | ≤ 12.000 instâncias, 1 chamada de desenho | contagem |
| Fitas (rios + vias) | ≤ 600.000 vértices | log do `warm` |
| Chamadas de desenho do mapa | ≤ 8 (terreno, avental, prédios, rios, vias, lagos, nuvens) | `renderer.info.render.calls` |
| `warm` no PC de desenvolvimento | ≤ 4 s depois do download | `performance.now()` no `warm`, com log |
| FPS em `medium` | ≥ 90 % do Metropolitan (S2) | contador do jogo |

---

## 10. Licenças e créditos

- **OpenStreetMap (ODbL 1.0):** crédito "© OpenStreetMap contributors" visível no jogo (A6) e no `LICENSE-DATA.md`. `buildings.json` e `lines.json` são base derivada, distribuída publicamente pelo site, e ficam sob ODbL. Isso não afeta o código do jogo.
- **Copernicus DEM GLO-30:** uso livre com atribuição. O texto exato vem do arquivo de licença distribuído com o tile.
- **FABDEM** (Copernicus com prédios e floresta removidos) **não é usado:** a licença dele é não comercial.
- Google 3D Tiles, imagem de satélite e qualquer dado sem licença aberta ficam fora.

---

## 11. Riscos e resposta

| Risco | Sinal | Resposta |
| --- | --- | --- |
| Pouco prédio com altura no OSM | S0 < 2.000 | Portão S0 → B5. |
| A limpeza do DEM come o Jaraguá | S1: Jaraguá < Tietê + 250 | Raio 4 → 3. Se não bastar, máscara: abertura só na zona `URBAN`. |
| A limpeza não tira as torres | S1: excedente > 25 m | Raio 4 → 5. |
| Rio enterrado ou serrilhado | A7 | Lift 1,5 → 2,5 m e `polygonOffsetUnits` −8 → −16. Não passar disso: se continuar, a fita não está seguindo a superfície desenhada, e o problema está no código. |
| Overpass recusa ou cai | 429/504 em sequência | Cache em `source/`; dividir em 16; tentar em outro horário. Não baixar à mão pelo site. |
| Pouco FPS em PC fraco | A8 | Sequência da A8; `low` já usa stride 4. |
| Arquivo pesado no deploy | `publish.mts` | Orçamento da seção 9. A Vercel serve `.gz` estático do `public/`. |
| Coordenada de aceite errada | teste da A1 falha por > 150 m num ponto só | Conferir o ponto no OSM e corrigir a tabela deste documento (e só ela). |

---

## 12. Fora deste mapa

- Tiles 3D do Google, malha fotogramétrica, textura de satélite.
- Prédio sem tag de altura, lote, árvore, carro, semáforo.
- Trânsito, economia, relógio de colheita, ciclo dia/noite.
- Missões, portais, alvos, destruição de prédio (`hideBuilding` fica vazio).
- Pouso e decolagem em aeroporto.
- Multiplayer neste mapa.
- Billings inteira. Ampliar o quadrado é outro contrato: muda `SP_HALF`, a grade, o bbox, os tiles e o orçamento juntos.

---

## Resultado da sondagem

Preencher na Fase S e na A7/A8. Até lá, vazio.

| Medida | Valor | Data |
| --- | --- | --- |
| Prédios com altura no bbox (way + relation) | | |
| Partes com altura | | |
| Prédios ≥ 18 m depois das regras | | |
| Limite de altura usado | | |
| km de vias (motorway / trunk / primary) | | |
| Lagos ≥ 20.000 m² | | |
| Tiles do DEM baixados | | |
| Sé / MASP / Jaraguá / Tietê / partida, DEM cru (m) | | |
| Idem, DEM limpo (m) | | |
| Excedente do centro, cru → limpo (m) | | |
| Parâmetros finais da limpeza | | |
| FPS do Metropolitan em `medium` (referência) | | |
| FPS de São Paulo em `medium` / `low` | | |
| Tempo de `warm` | | |
| Tamanho dos arquivos publicados | | |

---

## Mudanças em relação à v1

- **Integração:** a v1 previa ramos no `FlightScene` para spawn e limite. O código atual usa o `mapRuntime` (B8), e a v2 encaixa o mapa nele. O único ramo é a classe do mundo.
- **Partida:** sai `sampleFloor + 500` calculado no `FlightScene`, entra altitude absoluta de 1400 m via `startAlt`, que é o que o `airStart` já sabe fazer.
- **Superfície única:** colisão, aviso, prédios e fitas leem o triângulo desenhado. A v1 lia a grade fina e desenhava a grossa.
- **Malha:** stride 2 nas qualidades acima de `low`.
- **Relevo:** limpeza do modelo de superfície (abertura + desfoque) e aplainamento dos lagos.
- **Prédios:** retângulo orientado em vez de caixa alinhada ao norte; `building:part` e `min_height`; teto de 240 m; portão para o caso de haver prédio de menos.
- **Áreas:** consulta de parque, mata e aeroporto, que faltava; zona `AIRPORT`.
- **Água:** lago por `relation` também; rio como fita, lago como plano já triangulado pelo gerador.
- **Borda:** avental e saia contra o precipício visível (a câmera vê até 36 km, sem névoa).
- **Pausa, HUD e créditos:** mapa da pausa, lugares no HUD e atribuição OSM/Copernicus.
- **Tiles do DEM:** calculados a partir do bbox (esperado: só `S24_W047`) e conferidos no arquivo.
- **Fase S:** medição dos dados reais com portões de decisão antes de qualquer render.
