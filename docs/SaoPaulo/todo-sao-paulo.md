# To-do: São Paulo como mapa de voo (v2.9)

Mapa jogável da cidade real: voo livre e, desde a v2.9, CheckPoint em três percursos autorais. Sem as demais missões, sem multiplayer.

Este arquivo é o contrato. Constantes, eixos, filtros, fontes de dados e arquivos estão fechados aqui. Quem implementar não inventa número: se um número daqui se mostrar errado, corrige-se **primeiro este documento**, depois o código.

A v2.9 substitui as versões anteriores. O que mudou e por quê está no fim, em "Histórico de mudanças".

**Escala e eixos:** 1 unidade = 1 metro. +X é leste, +Z é sul, +Y é para cima. Heading `Math.PI` aponta para +Z (sul). São os mesmos eixos do Metropolitan.

**Ordem de trabalho:** Fase S (sondagem) → Parte A (mapa voável) → Parte B (acabamento). Não começar a Parte A antes de fechar os portões da Fase S: é ali que se descobre se os dados reais servem. Escrever render antes disso é arriscar retrabalho.

**Padrão de qualidade das vias e da água:** avenidas, viadutos, rios e lagos são **geometria de verdade**, não pintura no chão:
- vias com leito escavado no relevo, faixas pintadas e acostamento;
- pontes e viadutos com tabuleiro, guarda-corpo e pilares, e colisão;
- rios canalizados com muro de concreto;
- lagos com margem;
- água com superfície própria, animada, com reflexo do céu e brilho do sol.

---

## 1. O que já existe e será reusado

Tudo conferido no código em 2026-12-08 (depois do commit `7fea30c`).

| Peça | Onde | Como o mapa usa |
| --- | --- | --- |
| Lista de mapas | `MAPS` e `MapId` em `packages/game-core/src/world/maps.ts` | Ganha `SAO_PAULO`. O `PreMission.tsx` lista `MAPS` sozinho e desabilita o mapa nos modos que ele não aceita (`mapAllows`). |
| Regras por mapa | `mapRuntime()` em `packages/game-core/src/world/mapRuntime.ts` | Ganha a entrada `SAO_PAULO`: spawn, `airStart`, altitude de partida, limite `box` e alerta de obstáculo. **Sem** o campo `terrain`, que serve só ao heightfield do Pacific (o Arena e o Metropolitan também não o usam). |
| Escolha do mundo | `FlightScene.ts`, linhas ~388–393 | Mais um ramo: `mapId === MapId.SAO_PAULO ? new SaoPauloWorld(scene, quality)`. |
| Radar do HUD | `FlightScene.ts`, linha ~2260: `radarCoast: metroWorld?.radarCoast ?? (mapId === MapId.ARENA ? NO_RADAR_COAST : null)` | Com `null`, o `FlightHud` desenha **o litoral do Pacific**. O mapa precisa entregar o seu `radarCoast` (A6). Essa é a segunda e última mudança no `FlightScene`. |
| Superfície que o `FlightScene` chama no mundo | idem | `sampleFloor`, `buildings.getCollisionAabbs`, `buildings.hideBuilding`, `constructions.segment`, `clock.hour`, `clock.phase`, `warm`, `update`, `dispose` e o `radarCoast` acima. O `npm run typecheck` é o juiz. |
| Altura do chão no jato | `jet.setGroundSampler(world.sampleFloor)` | O aviso de altitude (`SAFE_AGL` 110 m, `CRITICAL_AGL` 36 m), o piso de colisão e a mira AR-SOLO passam a valer sozinhos. O `sampleFloor` de São Paulo inclui o nível da água (seção 3). |
| Limite do mapa | `runtime.boundary` com `kind: "box"` → `jet.containBox` | `{ kind: "box", half: 20000, margin: 1800 }`. |
| Alerta de obstáculo | `runtime.obstacleAlert` → `obstacleAhead(...)` lendo `getCollisionAabbs` | Ligado (`true`): há prédios de 100 m+ no centro, além de viadutos e pilares. |
| Peça orientada com colisão | `MetroBuilding` com `yaw` e `footprintHalfExtents` em `metroBridges.ts`; os tabuleiros das pontes do Metropolitan já são peças assim | Tabuleiros e pilares dos viadutos de São Paulo viram peças curtas orientadas, que entram na mesma grade de colisão dos prédios. |
| Céu | `SkySystem(scene, { dayHaze, vivid })`, com `fogTint` (a cor do horizonte) | Zera `scene.fog` de propósito. Não criar névoa nem luz extra. A água lê a `fogTint` para refletir o céu. |
| Relógio | `DayClock(12)` sem avançar, como no Metropolitan; tem `sunDir` | Meio-dia fixo. O brilho da água usa o `sunDir`. |
| Nuvens | `CloudField({ clusters, deck, fixedDensity, windAngle })` | Deck absoluto, ver a seção 3. |
| Lugares no HUD | `PlaceOfInterest` + `nearestPlace(wx, wz, places, 3500)` em `places.ts`; nome traduzido por `placeLabel()` em `apps/web/src/placeLabel.ts` | `update()` devolve o lugar mais próximo. Os nomes de São Paulo já estão em português e o `placeLabel` os devolve como estão. |
| Card de briefing | `apps/web/src/briefing.ts` (`MAP_LABEL: Record<MapId, string>`) | É um `Record` sobre o `MapId`: **o typecheck quebra** até entrar `[MapId.SAO_PAULO]: "São Paulo"` (A6). |
| Mapa da pausa (tacmap) | `PauseMapView` e `pauseMapView()` em `apps/web/src/PauseMenu.tsx` | Ganha `PAUSE_MAP_SAO_PAULO`, com `zoneInsetPct` para tracejar o limite, como no Arena. A imagem sai de um script, como `tools/metropolitan/export-pause-map.py`. |
| Carregador `.gz` | `fetchGunzip` em `MetropolitanTerrainLoader.ts` | Mesma regra: se o Vite já descompactou, não inflar de novo. Copiar a função, não importar do arquivo do metro. |
| Malha do terreno | `buildMetroTerrainMesh` | Mesmo laço e mesma ordem de índices (`a, c, b` / `b, c, d`, com a diagonal de `b` a `c`). |
| Patch de shader no Lambert | `paintRoads` em `MetropolitanTerrainMesh.ts` (`onBeforeCompile` + `customProgramCacheKey`) | É só a **técnica** de referência para o shader das vias (A5). As vias de São Paulo não são pintadas no terreno. |
| Colisão de prédio | `BuildingAabb` (`cx, cy, cz, hx, hy, hz`), `BUILDING_COLLISION_XZ = 0.92`, grade de 1 km do `BlockoutBuildings` | Copiar o padrão da grade de 1 km. |
| Scripts em TypeScript | `npx tsx tools/...mts` importando `packages/game-core/src/...ts` | Os scripts de São Paulo importam as constantes do núcleo. Nenhum número é reescrito dentro de script. |
| Testes | `vitest` em `@afd/game-core` e `@afd/game-render` (o `npm run test` da raiz roda os dois) | Toda conta (projeção, amostragem, perfis de via, malha da água, leitura de arquivo) fica no `game-core`. No `game-render`, só o que é dele: shaders e `dispose`. |

**Multiplayer:** o TvT vai para o lobby com o mapa fixo `arena` (`Lobby.tsx` e `net-protocol`, `mapId: "arena"`). São Paulo nunca chega ao servidor, e nada muda no servidor.

---

## 2. Decisões fechadas

| Item | Valor | Por quê |
| --- | --- | --- |
| Id | `MapId.SAO_PAULO = "sao-paulo"` | Mapa novo. O Metropolitan continua sendo a cidade autoral. |
| Nome no menu | `São Paulo` | |
| Blurb | `Cidade real em escala 1:1. Relevo, rios, avenidas, viadutos e prédios altos. Voo livre.` | |
| Modos | só `PlayMode.FREE_FLIGHT` | Os outros modos caem no Pacific por `resolveMap`. |
| Origem | Praça da Sé, lat `-23.55052`, lon `-46.63331` → `(0, 0)` | Centro histórico. |
| Área | quadrado de 40 km, `SP_HALF = 20_000` m | Cobre Sé, Paulista, Ibirapuera, Jaraguá, Congonhas, Ponte Estaiada, Guarulhos e o norte da Guarapiranga. A Billings fica quase toda fora. |
| Limite de voo | `box`, `half 20000`, `margin 1800` | Guarulhos está a ~21 km da Sé, dentro do quadrado e fora do círculo inscrito. |
| Grade de dados | `SP_GRID_N = 2049`, `SP_STEP = 19.53125` m (`40000 / 2048`) | O nó `(i, j)` fica em `x = -20000 + i·STEP`, `z = -20000 + j·STEP`. A linha `j = 0` é o norte. Índice `k = j·N + i`. |
| Altura | metros acima do nível do mar, `SP_H_MAX = 1400`, `u16 = round(m / 1400 × 65535)` | Planalto entre ~720 e 800 m, Jaraguá ~1135 m. Sem datum: o altímetro lê `y`. Resolução de 2,1 cm. |
| Malha desenhada | `low`: stride 4 (513², ~78 m). `medium`, `high`, `ultra`: stride 2 (1025², ~39 m) | Com 78 m, o vale do Tietê e o Jaraguá ficam facetados. Uma chamada de desenho só, ~2,1 M triângulos no stride 2. |
| Altura de consulta | **a mesma superfície que está desenhada** (`sampleSpSurface`, triângulo exato no stride da malha), mais o nível da água onde houver água | Colisão, aviso de altitude, mira AR-SOLO, base de prédio e assentamento das vias leem o chão que o jogador vê. |
| Relevo | Copernicus GLO-30 (modelo de superfície) **limpo** por abertura morfológica, **com leito de via e calha de rio escavados** (seção 6.2) | O GLO-30 traz prédios e árvores embutidos. A escavação faz a via assentar sem flutuar e o rio correr abaixo da margem. |
| Prédios | OSM com `height` ou `building:levels`, ≥ o limite de altura, no máximo 12.000, em retângulo orientado | Sem altura inventada. Retângulo orientado porque a malha do centro não é alinhada ao norte. |
| Vias | `motorway`, `trunk`, `primary`, `motorway_link`, `trunk_link`, como **faixas de geometria** com a largura real | As alças (`*_link`) desenham os trevos das marginais. `secondary` enche o mapa e não se lê em voo. |
| Pista e faixas | asfalto com faixas pintadas no shader da própria via: borda branca contínua, divisória branca tracejada, eixo amarelo duplo em mão dupla, apagadas perto dos cruzamentos | Padrão brasileiro. Sem textura de imagem: o desenho sai da coordenada da via, nítido a qualquer distância. |
| Pontes e viadutos | `bridge=yes` com `layer`: tabuleiro elevado com folga mínima, guarda-corpo, pilares e colisão. Rampas com no máximo 6 % de inclinação | Os trevos das marginais e os viadutos do centro são parte da cara da cidade. |
| Túneis | `tunnel=yes` e `covered=yes` não são desenhados | Não aparecem de cima. |
| Rios | polígono da calha (`natural=water` + `water=river/canal`) quando existir; senão, faixa pela linha `waterway` | O Tietê, o Pinheiros e o Tamanduateí estão mapeados como polígono no OSM, e a largura sai real. |
| Rios canalizados | Tietê, Pinheiros e Tamanduateí ganham **muro de concreto** na margem | São canais de concreto na vida real. O muro também esconde a transição entre o terreno e a água. |
| Lagos | `natural=water` (way **e** relation), sem `water=river/canal/stream`, área ≥ 20.000 m², com superfície plana e margem natural | Ibirapuera, Guarapiranga (norte) e os lagos de parque. |
| Água | malha própria com shader: ondulação animada, reflexo do céu por Fresnel, brilho do sol e correnteza na direção do rio | Rio de São Paulo é verde-acinzentado, não azul de piscina. |
| Parques e aeroportos | `leisure=park`, `landuse=forest`, `natural=wood`, `aeroway=aerodrome` | Só cor de chão (cor do vértice). |
| Partida | `x = 0`, `z = -5000`, heading `Math.PI`, **altitude absoluta de 1400 m** (`airStart: true`) | 5 km ao norte da Sé (Santana), nariz para o sul. O chão ali fica entre ~740 e 800 m: são ~600 m acima do chão, acima do Jaraguá e abaixo das nuvens. Não usar `CRUISE_ALT` (2200). |
| Nuvens | `deck { min: 2300, max: 3500 }`, `fixedDensity 0.45`, `clusters 24`, `windAngle 0.55` | Base ~900 m acima da partida. |
| Borda | avental plano de 20 a 60 km com saia vertical (A4) | A câmera vê até 36 km (`FlightCamera`, `far = 36000`) e não há névoa. Sem o avental, a cidade acaba num precipício visível. |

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

Os oito viram `SP_PLACES` em `saoPaulo.ts`: o HUD mostra o nome e o tacmap marca o ponto.

---

## 3. Constantes (`packages/game-core/src/world/saoPaulo.ts`)

Fonte única. Tudo exportado no `index.ts` do `game-core`.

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
export const SP_MESH_STRIDE = { low: 4, medium: 2, high: 2, ultra: 2 } as const; // Record<QualityProfile, number>
export const SP_APRON_OUTER = 60_000;
export const SP_MANIFEST_VERSION = 1;

/** Zona por nó (u8). Ordem de pintura: água > aeroporto > parque > urbano. */
export const SP_ZONE = { WATER: 0, PARK: 1, URBAN: 2, AIRPORT: 3 } as const;
// Levemente fria de propósito (v2.6): o sol quente do céu puxa para o marrom.
export const SP_GROUND_RGB = {
  0: [38, 54, 60],    // fundo de rio/lago (fica embaixo da água)
  1: [56, 116, 72],
  2: [104, 114, 128],
  3: [122, 132, 148],
} as const;

// ---- Vias ----
export const SP_ROAD_KINDS = ["motorway", "trunk", "primary", "motorway_link", "trunk_link"] as const;
export const SP_LANE_WIDTH = 3.5;          // m
export const SP_SHOULDER = 0.75;           // m de cada lado, além das faixas
export const SP_DEFAULT_LANES = { motorway: 3, trunk: 3, primary_oneway: 2, primary_twoway: 4, link: 1 } as const;
export const SP_ROAD_LIFT = 0.25;          // asfalto acima do leito escavado
export const SP_ROAD_SKIRT = 2.5;          // saia lateral abaixo da borda (aterro/meio-fio)
export const SP_ROAD_SAMPLE = { flat: 20, rough: 8, roughDelta: 1 } as const; // m; reamostragem
export const SP_ROAD_PROFILE_RADIUS = 15;  // m; média do perfil em volta do ponto
export const SP_JUNCTION_FADE = 1.5;       // × largura: faixas somem perto do cruzamento
export const SP_ROAD_SECTOR = 8_000;       // m; vias agrupadas por setor (culling)

// ---- Pontes e viadutos ----
export const SP_BRIDGE_CLEAR_WATER = 8;    // m acima do nível da água
export const SP_BRIDGE_CLEAR_ROAD = 6;     // m acima da via de baixo (layer menor)
export const SP_BRIDGE_MAX_GRADE = 0.06;   // rampa máxima
export const SP_DECK_THICKNESS = 1.6;
export const SP_PARAPET = { h: 1.1, w: 0.4 } as const;
export const SP_PIER = { w: 2.4, d: 2.4, spacing: 35, minHeight: 3 } as const;
export const SP_DECK_PIECE = 30;           // m; peça de colisão do tabuleiro

// ---- Água ----
export const SP_RIVER_WIDTH = { major: 90, other: 30 } as const; // só para rio sem polígono
export const SP_MAJOR_RIVERS = ["Tietê", "Pinheiros", "Tamanduateí"] as const;
export const SP_RIVER_BANK_DROP = 3;       // nível da água abaixo da margem, m
export const SP_RIVER_BED_DEPTH = 4;       // leito abaixo do nível da água
export const SP_WALL_TOP = 1.0;            // muro sobe acima da margem (mureta)
export const SP_LAKE_BANK_DROP = 0.5;
export const SP_LAKE_BED_DEPTH = 3;
export const SP_WATER_EDGE_MAX = 60;       // m; refino dos triângulos da água

// ---- Cores (sRGB) ----
export const SP_ASPHALT_RGB = { highway: "#34373b", primary: "#45484c" } as const;
export const SP_MARK_WHITE = "#e8e6df";
export const SP_MARK_YELLOW = "#e2b23a";
export const SP_CONCRETE_RGB = "#9a978f";
export const SP_WATER_RGB = {
  river: { deep: "#33473d", shallow: "#566a55" },
  lake: { deep: "#22465c", shallow: "#3d6a80" },
} as const;

// ---- Prédios ----
export const SP_BUILDING_PALETTE = [0x8a95a5, 0x9aa3ad, 0x7c8796, 0xa6aeb8, 0x6f7a87] as const;
export const SP_BUILDING_MIN_SIDE = 12;
export const SP_BUILDING_MAX = 12_000;
export const SP_BUILDING_HEIGHT_LADDER = [18, 24, 36, 48] as const;
export const SP_BUILDING_HEIGHT_CAP = 240; // acima disso é erro de tag e o prédio sai
export const SP_LEVEL_HEIGHT = 3.2;
```

Funções no mesmo arquivo:

- `spGeoToWorld(lat, lon) → { x, z }` e `spWorldToGeo(x, z) → { lat, lon }`.
- `spBBox() → { south, north, west, east }`.
- `decodeSpHeights(bytes)`: mesma regra do `decodeMetroHeights`, recusa tamanho errado. Serve também para o grid de nível da água.
- `sampleSpSurface(t, x, z, stride)` devolve a altura em metros **no triângulo da malha desenhada**:
  1. `fx = clamp((x + HALF) / (STEP·stride), 0, cells)`, e o mesmo para `fz`, com `cells = (N − 1) / stride`.
  2. Célula `(i0, j0)` e frações `tx`, `tz`. Os nós `a = (i0, j0)`, `b = (i0+1, j0)`, `c = (i0, j0+1)` e `d = (i0+1, j0+1)` são lidos na grade fina em `(i·stride, j·stride)`.
  3. Se `tx + tz ≤ 1`: `h = a + (b − a)·tx + (c − a)·tz`. Senão: `h = d + (c − d)·(1 − tx) + (b − d)·(1 − tz)`.
  4. Essa é a diagonal `b–c` da malha (`a, c, b` / `b, c, d`). Se a ordem dos índices mudar, esta função muda junto.
- `sampleSpWater(t, x, z)`: nível da água em metros no ponto, interpolado só entre os nós de água da grade fina (`waterLevel > 0`). Devolve `−Infinity` fora da água.
- `spFloor(t, x, z, stride) = max(sampleSpSurface(...), sampleSpWater(...))`. O jato bate na **superfície da água**, não no leito.
- `spRoadProfile(t, x, z, stride)`: média de `sampleSpSurface` no centro e em 4 pontos a `SP_ROAD_PROFILE_RADIUS` (norte, sul, leste e oeste). Depende só da posição, então duas vias que se encontram no mesmo nó têm a mesma altura, sem degrau.
- `spZoneAt(t, x, z)`: nó mais próximo da grade fina.
- `checkSpManifest(m)`: devolve a lista de divergências contra as constantes. O carregador e o `publish.mts` usam a mesma função.
- `SP_PLACES: PlaceOfInterest[]`.

`SaoPauloWorld.sampleFloor = (x, z) => spFloor(t, x, z, stride)`. Antes de o terreno carregar, devolve `SP_START_ALT − 600`, nunca `WATER_LEVEL`: zero metro aqui seria 750 m abaixo do chão real.

---

## 4. Arquivos

| Caminho | Papel |
| --- | --- |
| `packages/game-core/src/world/saoPaulo.ts` | Constantes, projeção, amostragens, `checkSpManifest`, `SP_PLACES` e os tipos dos JSON. |
| `packages/game-core/src/world/saoPauloRoads.ts` | Grafo de vias, alturas por nó, perfil de ponte e rampa, e geometria das vias, pontes, pilares e peças de colisão. Funções puras, sem Three. |
| `packages/game-core/src/world/saoPauloWater.ts` | Nível do rio ao longo da correnteza (monotônico), reamostragem da linha central, dilatação da máscara e a malha da água a partir das grades (`buildSpWaterArrays`). Funções puras. |
| `packages/game-core/src/world/saoPauloGeometry.ts` | Terreno, avental, matrizes e AABBs dos prédios. Funções puras. |
| `packages/game-core/src/world/saoPauloRaster.ts` | Rasterização usada pelo gerador: linha com largura e polígono com furos na grade. |
| `packages/game-core/src/world/saoPauloEstaiada.ts` | Mastro em X, estais e colisão da Ponte Estaiada (B2); `spBeamMatrix` para vigas inclinadas. |
| `packages/game-core/src/world/saoPauloRunways.ts` | Tipo `SpRunway`, designadores das cabeceiras, perfil linear e a malha das pistas (B4). |
| `packages/game-core/src/world/saoPauloStreets.ts` | Campo de distância das ruas (B6) e o filtro de linha do arquivo. |
| `tools/sao-paulo/build-streets.mts` | Gera `streets_4096.u8.gz` a partir das consultas `streets-major` e `streets-minor` (B6). |
| `packages/game-core/src/world/radarTerrain.ts` | Ganha `spRadarWaterPolys(t)`, irmã do `metroRadarCoastPolys`: contorno da água para o radar. |
| `packages/game-core/src/world/saoPaulo*.test.ts` | Um teste por arquivo acima, mais o `saoPauloData.test.ts`, que lê os arquivos reais de `assets/maps/sao-paulo/` (pula com `it.skipIf` se não existirem). |
| `packages/game-core/src/world/mapRuntime.ts` (+ teste) | Entrada `SAO_PAULO`. |
| `packages/game-core/src/world/maps.ts` | `MapId.SAO_PAULO` e o item em `MAPS`. |
| `tools/sao-paulo/probe.mts` | Fase S: contagens e medições, sem gravar dados do jogo. |
| `tools/sao-paulo/fetch-dem.mts` | Baixa o(s) tile(s) do Copernicus para `source/`. |
| `tools/sao-paulo/fetch-osm.mts` | Overpass → `source/osm-{roads,water,areas,buildings}.json` (cache). A conversão para GeoJSON e os JSON do jogo saem no `build-terrain.mts`. |
| `tools/sao-paulo/build-terrain.mts` | DEM + áreas + vias + água + prédios → `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `waterlevel_2049.u16.gz`, `waterflow_2049.u8.gz`, `buildings.json`, `roads.json`, `water.json`, `manifest.json`. `--sem-predios` aceita a falta do dump de prédios. |
| `tools/sao-paulo/export-pause-map.py` | `map.png` de 1024² do tacmap (numpy + PIL, como o do metro). |
| `tools/sao-paulo/publish.mts` | Confere o `manifest` e copia os arquivos para `apps/web/public/maps/sao-paulo/`. |
| `tools/sao-paulo/README.md` | Os comandos, na ordem. |
| `assets/maps/sao-paulo/source/` | GeoTIFF, respostas cruas do Overpass, GeoJSON. **No `.gitignore`.** |
| `assets/maps/sao-paulo/` | `manifest.json`, `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `waterlevel_2049.u16.gz`, `waterflow_2049.u8.gz`, `buildings.json`, `roads.json`, `water.json`, `runways.json`, `streets_4096.u8.gz`, `map.png`, `LICENSE-DATA.md`. Commitados. |
| `apps/web/public/maps/sao-paulo/` | Cópia feita pelo `publish.mts`. O Vite serve daqui. |
| `packages/game-render/src/world/SaoPauloTerrainLoader.ts` | `fetch` + gunzip + `checkSpManifest`. |
| `packages/game-render/src/world/SaoPauloRoadMaterial.ts` | Material das vias: asfalto, faixas, concreto (A5). |
| `packages/game-render/src/world/SaoPauloWaterMaterial.ts` | Material da água (A5). |
| `packages/game-render/src/world/SaoPauloBuildingMaterial.ts` | Fachada de janelas dos prédios (B1). |
| `packages/game-render/src/world/SaoPauloRunwayMaterial.ts` | Marcas das pistas (B4). |
| `packages/game-render/src/world/SaoPauloTerrainMaterial.ts` | Chão com as ruas pintadas (B6). |
| `packages/game-render/src/world/SaoPaulo*.test.ts` | Testes dos dois materiais (patch e uniforms) e do `dispose` do mundo. |
| `packages/game-render/src/world/SaoPauloWorld.ts` | Cena do mapa. |
| `packages/game-render/src/FlightScene.ts` | Ramo do mundo e leitura do `radarCoast` (A6). |
| `apps/web/src/PauseMenu.tsx` | `PAUSE_MAP_SAO_PAULO`. |
| `apps/web/src/briefing.ts` | `MAP_LABEL` e a regra extra do voo livre em São Paulo. |

Dependências novas de desenvolvimento, na raiz: `tsx` (já está no `node_modules`, mas fica explícito), `geotiff` e `osmtogeojson`. Nenhuma dependência nova em pacote de runtime. (O `earcut` entrou na v2.2 e ficou sem uso na v2.3, quando a água passou a ser malha de grade; pode sair do `package.json`.)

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
  "roadCount": 0,
  "roadKm": 0,
  "bridgeCount": 0,
  "riverCount": 0,
  "lakeCount": 0,
  "demSource": "Copernicus GLO-30 (tiles: S24_W047)",
  "demClean": { "openRadiusNodes": 4, "blurSigmaNodes": 1 },
  "osmTimestamp": "2026-12-01T00:00:00Z",
  "generatedAt": "2026-12-02T00:00:00Z"
}
```

O carregador recusa o mapa se o `checkSpManifest` apontar divergência em `version`, `n`, `half`, `step` ou `hMax`. A recusa aparece como erro na tela de boot, nunca como um chão plano. O `osmTimestamp` vem do campo `osm3s.timestamp_osm_base` da resposta do Overpass.

### `waterlevel_2049.u16.gz`

Mesma grade e mesma codificação do heightmap (`u16 = round(m / 1400 × 65535)`). Vale **0 onde não há água**; nos nós de água, guarda o nível da superfície. Quase todo o arquivo é zero, e o gzip fica pequeno.

A máscara de água é dilatada em `WATER_DILATE = 4` nós: a malha da água entra sob a margem, e a margem é erguida a pelo menos `nível + BANK_ABOVE_WATER` (1 m), então a borda nunca aparece como fresta. Por isso há nós com nível > 0 fora da zona `WATER`; o contrário (zona `WATER` sem nível) não pode acontecer, e o `saoPauloData.test.ts` confere.

### `waterflow_2049.u8.gz`

Mesma grade, um byte por nó: `0` = lago (água parada) ou seco; `1..255` = ângulo da correnteza, `encodeSpFlow(atan2(dz, dx))`. O jogo lê a direção com `decodeSpFlow`. Uma célula é rio se algum dos 4 cantos tem byte ≠ 0.

### `buildings.json`

```json
[{ "x": 0, "z": 0, "w": 0, "d": 0, "rot": 0, "h": 0, "minH": 0 }]
```

- `w` é o lado ao longo do eixo X local depois da rotação; `d`, o lado ao longo do eixo Z local. `rot` é o ângulo em radianos em torno de +Y, em `[0, π/2)`.
- `h` é a altura do topo acima do chão. `minH` é a base acima do chão (≠ 0 só em `building:part` com `min_height`).
- No máximo 2 casas decimais. Ordenado por `z`, depois por `x`: o arquivo sai determinístico e o diff fica legível.

### `roads.json`

```json
{
  "nodes": [[0, 0]],
  "ways": [
    {
      "kind": "primary",
      "name": "Avenida Paulista",
      "lanes": 4,
      "width": 15.5,
      "oneway": false,
      "layer": 0,
      "bridge": false,
      "nodes": [0, 1, 2],
      "lift": [null, 7.5, null]
    }
  ]
}
```

- `nodes` guarda `[x, z]` com 1 casa decimal. Um nó compartilhado por mais de uma via aparece uma vez só: é assim que o jogo sabe onde fica o cruzamento.
- `lift[k]` é a altura **absoluta** mínima do asfalto naquele nó, já com folga e rampa (seção 6.5). `null` quer dizer que a via segue o chão.
- `width` já é a largura final, com faixas e acostamento, **limitada a 40 m** (a Castelo Branco tem 12 faixas e daria 43,5 m).
- `bridge` vem da tag `bridge` do OSM e marca onde a via ganha tabuleiro, guarda-corpo e pilares.
- Pontos simplificados por Douglas–Peucker com tolerância de 2 m. Os nós compartilhados nunca são removidos.
- Vias com `tunnel` ou `covered` não entram.

### `water.json`

```json
{
  "walls": [{ "points": [[0, 0]], "top": [0], "bottom": [0] }],
  "centerlines": [{ "major": true, "name": "Rio Tietê", "points": [[0, 0]] }],
  "lakes": [{ "name": "Lago do Ibirapuera", "y": 0, "area": 0 }]
}
```

- **A superfície da água não está aqui** (mudou na v2.3): ela sai de `waterlevel_2049` e `waterflow_2049`, um quad por célula da grade cujos 4 cantos têm água. Ver seção 6.6.
- `walls` são os muros dos rios canalizados, com topo e base absolutos por ponto.
- `centerlines` vão no sentido da correnteza e servem ao tacmap, ao radar e à tangente da Ponte Estaiada (B2).
- `lakes` guarda só os metadados (nome, nível, área em m²).

### `runways.json` (B4)

```json
[{ "ref": "17R/35L", "width": 45, "a": [0, 0], "b": [0, 0], "ya": 0, "yb": 0 }]
```

- `a` e `b` são as cabeceiras (a mais a oeste é `a`); `ya`/`yb` é o perfil linear do terreno nas pontas. O asfalto fica 0,05 m acima do perfil, e o chão foi aplainado 0,25 m abaixo dele (seção 6.6b).
- `ref` vazio quando o OSM não tem; aí o número sai do rumo magnético (declinação −21,5°).

### `LICENSE-DATA.md`

Texto de atribuição do OSM (ODbL) e do Copernicus. Os JSON derivados do OSM formam uma base derivada: ficam sob ODbL, e o arquivo diz isso. O texto do Copernicus é copiado da licença que vem com o tile, não escrito de memória.

---

## 5. Fase S: sondagem de dados

Objetivo: medir os dados reais antes de escrever o render. A saída é a seção "Resultado da sondagem", no fim deste documento, preenchida. Cada item tem um portão que diz o que fazer com o número medido.

### [x] S0. Contagens no Overpass (`probe.mts --osm`)

| Medida | Consulta |
| --- | --- |
| Prédios com altura | `way["building"]["height"]` + `way["building"]["building:levels"]` + as mesmas em `relation` |
| Partes com altura | `way["building:part"]["height"]` + `["building:levels"]` |
| Prédios ≥ 18 m | baixar os elementos com altura e contar localmente pela regra da seção 6.3 |
| Vias | as cinco classes de `SP_ROAD_KINDS`: contagem, km totais (`out geom;`), % com `lanes`, % com `width` |
| Pontes | vias com `bridge=yes`: contagem e % com `layer` |
| Rios | polígonos `water=river/canal` com nome Tietê, Pinheiros ou Tamanduateí; e linhas `waterway` com esses nomes, com a direção conferida |
| Lagos | `natural=water` (way + relation), sem `water=river/canal/stream` |

**Portão S0, prédios:**

| Prédios ≥ 18 m no bbox | Decisão |
| --- | --- |
| ≥ 2.000 | Segue o plano. |
| 300 a 1.999 | Segue o plano, e a tarefa B3 (outra fonte de prédios) sobe de prioridade para logo depois da A9. |
| < 300 | Para. Antes da Parte A, investigar outra fonte (GeoSampa, da prefeitura, ou outra base aberta) e reescrever a seção 6.3 com ela. Não inventar altura. |

**Portão S0, vias:**

| km de vias (as cinco classes) | Decisão |
| --- | --- |
| ≤ 3.000 | Todas entram. |
| > 3.000 | `primary` só dentro de 12 km da Sé. As vias expressas e as alças entram sempre. |

**Portão S0, rios:** se o Tietê ou o Pinheiros não tiverem polígono de calha no bbox, eles usam a faixa pela linha central com `SP_RIVER_WIDTH.major`, e o caso fica registrado. A linha central é obrigatória: sem ela não há direção da correnteza (seção 6.6).

### [x] S1. Relevo (`fetch-dem.mts` + `probe.mts --dem`)

1. Tiles: para cada canto do bbox, `latTile = floor(lat)` e `lonTile = floor(lon)`. Nome: `Copernicus_DSM_COG_10_S{|latTile|}_00_W{|lonTile| com 3 dígitos}_00_DEM`. Para este bbox, o esperado é um tile só, `S24_00_W047_00`. O script **confere o bbox real do GeoTIFF baixado**: se algum canto do quadrado não estiver coberto, baixa o vizinho e avisa.
2. Fonte: o bucket público do Copernicus DEM na AWS Open Data (`copernicus-dem-30m`), arquivo `<nome>/<nome>.tif`. Conferir o endereço exato na página do dataset no momento do S1. Se o bucket não responder, o portal Copernicus Data Space serve o mesmo produto.
3. Medir no DEM cru, por amostragem bilinear:
   - a altura na Sé, no MASP, no Jaraguá (máximo num raio de 300 m), no Tietê `(389, -2897)` e na partida `(0, -5000)`;
   - **a altura excedente do centro:** num quadrado de 1 km em volta de `(-2305, 1211)` (Paulista), a diferença entre o percentil 95 e o percentil 10. Se passar de 40 m, são os prédios aparecendo no DEM.
4. Aplicar a limpeza da seção 6.2 e medir de novo.

**Portão S1:**
- Jaraguá limpo ≥ Tietê limpo + 250 m. Se falhar, reduzir `openRadiusNodes` de 4 para 3 e medir de novo. Se ainda falhar, registrar e decidir antes da A2.
- Excedente do centro depois da limpeza ≤ 25 m. Se falhar, subir `openRadiusNodes` para 5 (~215 m) e conferir de novo o Jaraguá.
- Partida: o chão limpo em `(0, -5000)` fica entre 650 e 900 m. Se não ficar, ajustar `SP_START_ALT` para o chão + 600 e corrigir a tabela de decisões.

### [ ] S2. Desempenho de referência

Medir no PC de desenvolvimento o Metropolitan em voo livre, na qualidade `medium`, com `renderer.info.render.triangles`, `renderer.info.render.calls` e o FPS do `PerfHud`. Esses números são a referência do orçamento da seção 9.

**Estado (2026-12-08):** pendente, e só vale medido com a janela do jogo **à vista** (`document.visibilityState === "visible"`): com a página escondida o navegador estrangula o `requestAnimationFrame` e o FPS não significa nada. Antes desta data o `PerfHud` mostrava `draw 1 / tris 2` em qualquer mapa: o `renderer.info` zerava a cada `render()`, e o último passo é o quad do pós-processamento. Corrigido com `renderer.info.autoReset = false` no `FlightScene` (as telas já zeram uma vez por quadro). Procedimento: F3 liga o painel; 15 s em voo nivelado na partida de cada mapa, mesma janela, mesma qualidade.

### [x] S3. Fechar o documento

Preencher "Resultado da sondagem" com os números de S0 a S2 e as decisões tomadas. Só então marcar a Fase S como feita.

---

## 6. Pipeline de dados

Ordem dos comandos (fica também no `tools/sao-paulo/README.md`):

```
npx tsx tools/sao-paulo/fetch-dem.mts
npx tsx tools/sao-paulo/fetch-osm.mts          # --refresh para ignorar o cache
npx tsx tools/sao-paulo/build-terrain.mts      # precisa do DEM e dos GeoJSON/JSON do passo anterior
python tools/sao-paulo/export-pause-map.py
npx tsx tools/sao-paulo/publish.mts
npm run test
```

O `fetch-osm` vem antes do `build-terrain` porque o terreno é escavado sob as vias e os rios, e os níveis da água saem do terreno limpo.

### 6.1 Overpass (`fetch-osm.mts`)

- Endpoint `https://overpass-api.de/api/interpreter`. Uma requisição por vez. User-Agent genérico (`afd-map-tools`), sem e-mail e sem nome.
- A resposta crua fica salva em `source/osm-<consulta>-<quadrante>.json`. Sem `--refresh`, o script usa esse cache e não chama a rede.
- Se a resposta der timeout, HTTP 429/504 ou passar de 200 MB, o script divide o bbox em 4 e depois em 16. Espera 30 s entre tentativas, com no máximo 5 tentativas por pedaço. Junta pelos ids do OSM, sem duplicar.
- A conversão para GeoJSON usa o `osmtogeojson`, que monta os multipolígonos das `relation`. Para as vias, o script lê o JSON cru do Overpass, e não o GeoJSON, para não perder os **ids dos nós**, que formam o grafo.

Consulta 1, prédios. **Filtrada no servidor** (v2.3): São Paulo tem alturas importadas em massa, até de casas, e a consulta sem filtro passou de 500 MB e estourou o limite de string do Node. Só entram `height` ≥ 18 m ou `building:levels` ≥ 6 (6 × 3,2 = 19,2 m); o resultado tem ~446 mil elementos (38 MB):

```
[out:json][timeout:180];
(
  way["building"]["height"~"^(1[89]|[2-9][0-9]|[1-9][0-9][0-9])([.,][0-9]+)? ?m?$"]({{bbox}});
  way["building"]["building:levels"~"^([6-9]|[1-9][0-9])([.,][0-9]+)?$"]({{bbox}});
  relation["building"]["height"~"^(1[89]|[2-9][0-9]|[1-9][0-9][0-9])([.,][0-9]+)? ?m?$"]({{bbox}});
  relation["building"]["building:levels"~"^([6-9]|[1-9][0-9])([.,][0-9]+)?$"]({{bbox}});
  way["building:part"]["height"~"^(1[89]|[2-9][0-9]|[1-9][0-9][0-9])([.,][0-9]+)? ?m?$"]({{bbox}});
  way["building:part"]["building:levels"~"^([6-9]|[1-9][0-9])([.,][0-9]+)?$"]({{bbox}});
);
out body;
>;
out skel qt;
```

Consulta 2, vias:

```
[out:json][timeout:180];
(
  way["highway"~"^(motorway|trunk|primary|motorway_link|trunk_link)$"]({{bbox}});
);
out body;
>;
out skel qt;
```

Consulta 3, água:

```
[out:json][timeout:180];
(
  way["waterway"~"^(river|canal)$"]({{bbox}});
  way["natural"="water"]({{bbox}});
  relation["natural"="water"]({{bbox}});
);
out body;
>;
out skel qt;
```

Consulta 4, áreas para a cor do chão:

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

### 6.2 Terreno (`build-terrain.mts`, parte 1)

1. **Amostrar:** para cada nó `(i, j)`, calcular `(x, z)`, converter para `(lon, lat)` e ler o GeoTIFF com interpolação bilinear. Um valor `nodata` ou fora de `0 … 1400` interrompe o script e imprime `i, j, lon, lat, valor`. Não preencher com zero.
2. **Limpar o modelo de superfície**, que traz prédios e árvores:
   - Abertura morfológica com janela quadrada de raio `r = 4` nós (9×9, ~176 m): primeiro a erosão (mínimo na janela), depois a dilatação (máximo na janela). As duas são separáveis: linhas, depois colunas.
   - Desfoque gaussiano com `σ = 1` nó (kernel 5×5).
   - Os dois parâmetros vão para `manifest.demClean`. Os valores definitivos vêm do portão S1.
3. **Calha dos rios e fundo dos lagos:** com os níveis da seção 6.6, os nós dentro do polígono de água recebem `nível − SP_RIVER_BED_DEPTH` (rio) ou `nível − SP_LAKE_BED_DEPTH` (lago). Os nós de água gravam o nível no `waterlevel_2049`.
4. **Leito das vias:** para cada via que segue o chão (`lift` nulo), nos nós a até `width / 2 + 8 m` da linha central, a altura é puxada para o perfil da via: `H = mix(H, perfil, peso)`, com `peso = 1` até `width / 2 + 2 m` e caindo linearmente até 0 em `width / 2 + 8 m`. O perfil aqui é a média de 5 pontos a 15 m sobre o terreno limpo, a mesma conta do `spRoadProfile`. Sob as pontes, nada é escavado.
5. **Gravar** os u16 little-endian com gzip nível 9.

A ordem importa: limpar → calha → leito. Um leito de via nunca escava dentro da água.

### 6.3 Prédios

1. Do GeoJSON, entram `Polygon` ou `MultiPolygon` com tag `building` ou `building:part`. No `MultiPolygon`, só o polígono de maior área.
2. **Altura** (`h`), sem `Math.random`:
   - Com a tag `height`, vale o primeiro número da string (`"30"`, `"30 m"`, `"30m"` e `"30;35"` dão 30). Se a string termina em `ft` ou `'`, multiplicar por 0,3048.
   - Sem ela, `building:levels × 3.2` (só o primeiro número; `building:levels` acima de 60 é descartado).
   - Sem nenhum dos dois, o prédio sai. Com `h > 240`, sai e o id vai para o log de erros de tag.
3. `minH`: só em `building:part`, a partir de `min_height` ou de `building:min_level × 3.2`. Senão, 0.
4. **Partes substituem o contorno:** se o centro de alguma `building:part` cai dentro de um `building`, esse `building` sai e as partes ficam.
5. **Retângulo orientado de área mínima:** casca convexa do anel externo (em metros, pela projeção), depois rotating calipers. O resultado dá `x, z, w, d, rot`.
6. Sai o prédio com o centro fora do quadrado, com `max(w, d) < 12` ou com o centro dentro da água ou do leito de uma via expressa (erro de mapeamento ou prédio sobre a pista).
7. **Limite de quantidade:** com o limite de altura em 18, se passar de 12.000 prédios, o limite sobe para 24, depois 36, depois 48 (`SP_BUILDING_HEIGHT_LADDER`). O valor usado vai para `minBuildingHeight`. Se aos 48 ainda passar, o script falha. Nunca cortar pela ordem do arquivo.

### 6.4 Zonas (`zones_2049.u8.gz`)

Um byte por nó, com valor inicial `URBAN`. Pintar nesta ordem, cada camada por cima da anterior:

1. Parque, floresta e mata → `PARK`.
2. Aeroporto → `AIRPORT`.
3. Água → `WATER` (os mesmos polígonos e faixas da seção 6.6).

Polígono: rasterizado pelo seu bbox, testando ponto-no-polígono só nas células desse bbox, com os furos (`inner`) respeitados. A zona só dá a cor do vértice: o fundo de água fica escuro e coberto pela superfície da água.

### 6.5 Vias (`roads.json`)

1. **Grafo:** cada via do OSM vira uma `way`, e os nós do OSM viram índices em `nodes`. Os nós usados por mais de uma via são os cruzamentos.
2. **Largura:**
   - `width` numérico entre 4 e 40 → usa.
   - Senão, `lanes × SP_LANE_WIDTH + 2 × SP_SHOULDER`.
   - `lanes` ausente → `SP_DEFAULT_LANES`: expressa 3, alça 1, `primary` de mão única 2, de mão dupla 4.
   - A Marginal com pistas separadas já vem como duas vias no OSM. Não juntar.
3. **Pontes (`bridge=yes`):** para cada trecho de ponte, achar o que passa por baixo, cruzando segmento com segmento:
   - Água (polígono ou faixa de rio): exigência `nível + SP_BRIDGE_CLEAR_WATER`.
   - Via com `layer` menor (ou sem `bridge`): exigência `altura daquela via + SP_BRIDGE_CLEAR_ROAD + SP_DECK_THICKNESS`.
   - Sem nada embaixo (viaduto sobre um vale ou sobre uma rua menor que não está no mapa): exigência `chão + SP_DECK_THICKNESS + 1`.
4. **Rampa:** a altura mínima em cada nó é o máximo, sobre todas as exigências `k`, de `exigência_k − SP_BRIDGE_MAX_GRADE × distância_k`, medida **pelo grafo** (Dijkstra a partir dos pontos de exigência, até 300 m). Assim a rampa sobe também pelas vias vizinhas, que viram aterro, como na vida real. Onde essa altura passa do perfil do chão + 0,01 m, ela vai para o `lift` do nó; senão, fica `null`. A propagação para quando a altura chega ao chão. (Com 0,5 m, o pé da rampa ficava num degrau de até meio metro.) A geometria só trata o trecho como elevado (tabuleiro, pilares, guarda-corpo) onde `lift − chão > 3 m`.
5. **Recorte:** pontos fora do quadrado + 50 m saem. Uma via com menos de 2 pontos sai. Corte de `primary` por distância, se o portão S0 mandar.

### 6.6 Água (`build-terrain.mts`, parte 2 → `water.json`)

1. **Rios com polígono** (`natural=water` + `water=river/canal`): o polígono é a calha. Rios sem polígono viram uma faixa ao longo da linha `waterway`: largura pela tag `width`; sem ela, `canal` = 12 m; senão `SP_RIVER_WIDTH` (o Pinheiros, sem polígono com nome, usa a faixa de 90 m). Linhas `waterway` com `tunnel`/`covered` ou com nome "Antigo curso…" não entram.
2. **Correnteza:** a linha `waterway` com o mesmo nome dá a direção, porque no OSM a ordem dos pontos é o sentido da água. Para cada ponto da linha central, a cada 50 m:
   - `margem(s)` = percentil 20 do terreno limpo nos nós a até 40 m fora da borda do polígono, numa janela de ±150 m ao longo do rio;
   - `nível(s) = margem(s) − SP_RIVER_BANK_DROP`;
   - **monotônico:** `nível(s) = min(nível(s), nível(s − 1))` no sentido da correnteza. Rio não sobe.
3. **Malha da superfície (v2.3):** os polígonos e faixas são rasterizados na grade; cada nó de água recebe o nível e a direção da correnteza do ponto da linha central mais próximo, gravados em `waterlevel_2049` e `waterflow_2049`. A máscara é dilatada em 4 nós e a margem é erguida a `nível + 1 m`. O jogo monta um quad por célula com os 4 cantos molhados (`buildSpWaterArrays`), separado em rios e lagos. Isso substitui o `earcut`: a malha casa nó a nó com o terreno, sem fresta nem refino.
4. **Muros** (só nos rios de `SP_MAJOR_RIVERS`): ao longo da borda de cada polígono, o topo é `terreno limpo na margem + SP_WALL_TOP` e a base é `nível − 1`.
5. **Lagos:** `nível` = percentil 10 do terreno limpo nos vértices do contorno − `SP_LAKE_BANK_DROP`. Superfície num `y` único, na mesma malha de grade dos rios. Sem muro: a margem é o próprio terreno, que desce até o fundo (seção 6.2, passo 3).
6. **Recorte:** polígonos recortados contra o quadrado (Sutherland–Hodgman) antes de rasterizar. O leito das vias (`floorMin`) nunca é escavado abaixo do fundo da água.

### 6.6b Pistas (`build-terrain.mts`, depois do leito das vias)

1. Consulta `runways` do Overpass: `way["aeroway"="runway"]`. O OSM divide a pista em pedaços e marca as cabeceiras deslocadas em ways próprios; os pedaços são agrupados pelo `ref`.
2. Eixo = o par de pontos mais distante do grupo. Sai a pista com ponta a menos de 200 m da borda do quadrado, a com `ref` e menos de 300 m, a sem `ref` e menos de `SP_RUNWAY_MIN_LENGTH` (800 m), e a sem `ref` com as duas pontas a menos de 150 m do eixo de uma com `ref` (duplicata).
3. Perfil: ajuste linear (mínimos quadrados) do terreno a cada 20 m ao longo do eixo.
4. Chão aplainado em `perfil − 0,25 m` até 40 m da borda da pista, com rampa de 25 m depois.
5. Medido: Congonhas 17R/35L e 17L/35R, Guarulhos 10L/28R e 10R/28L, Campo de Marte 12/30.

### 6.7 Mapa da pausa (`export-pause-map.py`)

1024×1024, norte para cima, cobrindo exatamente o quadrado de 40 km:
- cor de `SP_GROUND_RGB` por zona, com relevo sombreado e luz de noroeste;
- água na cor `shallow` do rio ou do lago;
- vias em cinza-claro, com a espessura proporcional à largura (mínimo de 1 px);
- sem prédios.

Lê os arquivos de `assets/maps/sao-paulo/`.

### 6.8 Publicar (`publish.mts`)

Antes de copiar, confere:
- o `manifest`, com `checkSpManifest`;
- o tamanho dos binários depois do gunzip (`n² × 2`, `n²` e `n² × 2`);
- os índices dos JSON (todo índice aponta para um vértice ou nó que existe);
- o orçamento de tamanho da seção 9.

Depois copia `manifest.json`, `heightmap_2049.u16.gz`, `zones_2049.u8.gz`, `waterlevel_2049.u16.gz`, `buildings.json`, `roads.json`, `water.json` e `map.png` para `apps/web/public/maps/sao-paulo/`. Se algo divergir, falha sem copiar nada.

---

## 7. Parte A: mapa voável

Marcar `[x]` só quando o critério "Pronto quando" passar.

### [x] A1. Constantes, projeção e amostragem

- **Fazer:** `saoPaulo.ts` como na seção 3, exportado no `index.ts`.
- **Teste** (`saoPaulo.test.ts`):
  - A Sé cai em `(0, 0)` com erro < 1 m.
  - Os oito pontos da tabela caem com erro < 150 m.
  - Jaraguá e Guarulhos ficam com `|x|, |z| ≤ 20000`.
  - A ida e volta `(x, z) → geo → (x, z)` erra menos de 0,05 m em 100 pontos fixos.
  - `spBBox()` bate com a tabela em 6 casas.
  - `sampleSpSurface`, numa grade sintética de 9×9 com stride 1, 2 e 4:
    - no nó, devolve a altura do nó;
    - no meio da aresta `a–b`, a média;
    - nos dois lados da diagonal `b–c`, a fórmula do triângulo;
    - fora da grade, o valor da borda.
  - `spFloor`:
    - num nó de água com nível acima do leito, devolve o nível;
    - fora da água, devolve a superfície.
  - `spRoadProfile` dá o mesmo valor no mesmo ponto, chamado de duas vias diferentes, o que exclui degrau no cruzamento.
  - `checkSpManifest` aceita o manifest de exemplo e aponta cada campo alterado.
- **Pronto quando:** `npm run test -w @afd/game-core` passa.

### [x] A2. Dados do OSM, grafo de vias e pontes

- **Fazer:** `saoPauloRaster.ts`, a parte de grafo e de perfil do `saoPauloRoads.ts` e o `fetch-osm.mts`, seções 6.1, 6.3 e 6.5.
- **Teste** (`saoPauloRoads.test.ts`, com dados sintéticos):
  - Largura:
    - `width = "12"` dá 12;
    - `lanes = 3` dá `3 × 3,5 + 1,5 = 12`;
    - `primary` sem tags e de mão dupla dá `4 × 3,5 + 1,5`.
  - Ponte reta de 100 m sobre um rio de nível 720: o lift do nó do meio fica ≥ 728.
  - Rampa: a altura cai no máximo 6 m a cada 100 m pelo grafo e continua na via vizinha sem `bridge`.
  - Viaduto (`layer 1`) sobre uma via de chão a 750 m: o lift no cruzamento fica ≥ `750 + 6 + 1,6`.
  - Dois nós compartilhados saem como um índice só.
- **Teste** (`saoPauloData.test.ts`, com os dados reais):
  - Todo prédio tem o centro dentro do quadrado, `h ≥ minBuildingHeight`, `h ≤ 240`, `max(w, d) ≥ 12` e `0 ≤ rot < π/2`. A contagem fica ≤ 12.000 e igual a `buildingCount`.
  - Há algum prédio com `h ≥ 100` a menos de 1.500 m de `(-2305, 1211)`.
  - Há alguma via a menos de 400 m de `(-2305, 1211)`.
  - Há alguma via com lift a menos de 1.500 m de `(389, -2897)` (as pontes do Tietê).
  - Todo índice de `ways[].nodes` existe e toda largura fica entre 4 e 40.
- **Pronto quando:** os testes passam e o log mostra quantos prédios e quantas vias saíram por cada regra.

### [x] A3. Terreno, água e zonas

- **Fazer:** `fetch-dem.mts`, `saoPauloWater.ts` e `build-terrain.mts`, seções 6.2, 6.4 e 6.6, com os parâmetros fechados no S1.
- **Teste** (`saoPauloWater.test.ts`, com dados sintéticos):
  - Nível monotônico: um rio com a margem subindo no meio não sobe o nível.
  - Refino: nenhuma aresta maior que 60 m e a área total igual à do polígono, com tolerância de ± 0,1 %.
  - O muro tem o topo acima e a base abaixo do nível em todos os pontos.
  - O lago fica num `y` único, abaixo de todos os pontos do contorno.
- **Teste** (`saoPauloData.test.ts`, parte de terreno, com os dados reais):
  - Os três binários abrem crus ou em gzip, com os tamanhos certos. As zonas só têm os valores de 0 a 3.
  - Jaraguá (máximo num raio de 300 m) ≥ Tietê + 250.
  - A partida `(0, -5000)` fica entre 650 e 900 m.
  - Há algum nó de água a até 150 m de `(389, -2897)`, com nível pelo menos 2 m abaixo do terreno a 150 m dali.
  - Zona `PARK` em `(-2479, 4105)` e `AIRPORT` em `(-2377, 8414)`.
  - No `water.json`, existe um rio `major` com "Tietê" no nome, com o nível caindo (ou parado) no sentido da correnteza ao longo de todo o trecho.
  - O `manifest` passa no `checkSpManifest`.
- **Pronto quando:** os testes passam.

### [x] A4. Geometria pura

Tudo devolve arrays tipados. Nada de Three aqui.

**Terreno e prédios** (`saoPauloGeometry.ts`):
- `buildSpTerrainArrays(t, stride)`: posições, cores e índices na ordem `a, c, b` / `b, c, d`. As cores vêm de `SP_GROUND_RGB` por zona, convertidas de sRGB para linear à mão, com a mesma fórmula do `Color.setRGB(..., SRGBColorSpace)`.
- `buildSpApron(t, stride)`:
  - **Saia:** nos quatro lados da malha, uma tira vertical de cada vértice da borda até `apronY`.
  - **Avental:** uma moldura plana de 8 quads, de `±20000` a `±60000`, em `apronY` = média das alturas da borda − 2 m, com a cor `URBAN` escurecida a 85 %.
- `buildSpBuildingMatrices(buildings, surface)`:
  - A base é o mínimo de `surface` nos 4 cantos − 1 m, mais `minH`.
  - Matriz = translação · rotação `rot` em Y · escala `(w, h − minH, d)`, sobre uma caixa unitária com o pivô na base.
- `buildSpAabbs(buildings, surface)`: `footprintHalfExtents({ w, d, yaw: rot })` × `BUILDING_COLLISION_XZ`, com `cy` no meio da caixa e `id = "sp-b" + índice`.

**Vias, pontes e muros** (`saoPauloRoads.ts`), por setor de `SP_ROAD_SECTOR`:
- **Altura do asfalto num ponto:** `y = max(spRoadProfile(x, z), lift interpolado) + SP_ROAD_LIFT`. Fora das pontes, `y` também nunca fica abaixo de `sampleSpSurface` nas duas bordas + 0,1.
- **Reamostragem:**
  - cada segmento fica com no máximo `SP_ROAD_SAMPLE.flat` (20 m);
  - cai para `rough` (8 m) onde a superfície varia mais que `roughDelta` (1 m) entre amostras;
  - os nós do OSM são mantidos.
- **Seção transversal por amostra:**
  - Topo: 2 vértices (borda esquerda e direita), a partir da tangente média dos segmentos vizinhos, com mitra limitada a 2× a meia largura.
  - Saia: 2 vértices, um em cada lado, de `y` até `surface − SP_ROAD_SKIRT`. Vira meio-fio no plano e aterro na rampa.
  - Ponte (`lift` não nulo e mais de 3 m acima do chão):
    - no lugar da saia, a lateral do tabuleiro, de `y` até `y − SP_DECK_THICKNESS`, mais a face de baixo;
    - guarda-corpo dos dois lados: caixa contínua de `SP_PARAPET.h × SP_PARAPET.w`.
- **Atributos por vértice:**
  - `aRoad = (u, v)`: `u` de −1 a +1 na largura e `v` em metros ao longo da via;
  - `aLane = (faixas, mão dupla 0/1, tom)`: `tom` 0 = asfalto expresso, 1 = asfalto `primary`, 2 = concreto (saia, tabuleiro, guarda-corpo);
  - `aMark` de 0 a 1: as faixas somem até 0 a menos de `SP_JUNCTION_FADE × largura` de um nó de cruzamento.
- **Pilares:** a cada `SP_PIER.spacing` ao longo da ponte, onde o tabuleiro fica mais de `SP_PIER.minHeight` acima do chão. Um pilar no eixo (dois, se a largura passar de 20 m), do chão (ou do leito do rio) até a face de baixo. A função devolve matrizes para um `InstancedMesh`.
- **Peças de colisão:** o tabuleiro de cada ponte é cortado em peças de até `SP_DECK_PIECE`, cada uma uma caixa orientada (`yaw` = direção da via) da face de baixo até o topo do guarda-corpo, e vira AABB por `footprintHalfExtents`. Os pilares viram AABB. O asfalto no chão não colide, porque é chão.
- **Muros:** fita vertical a partir do `water.json` (`walls`), com `tom = 2`.

**Teste** (`saoPauloGeometry.test.ts` e `saoPauloRoads.test.ts`):
- Terreno: `m² × 3` posições, `(m − 1)² × 6` índices e normal do primeiro triângulo com Y > 0.
- Prédio sobre rampa: a base fica ≤ à superfície nos 4 cantos.
- O AABB de um prédio de 40×20 com `rot = π/4` dá `hx = hz = 21,2 × 0,92`, com tolerância de ± 0,1.
- Avental: nenhum vértice da moldura dentro de `|x|, |z| < 20000`.
- Via sobre um terreno sintético em V (vale) e em Λ (crista):
  - todo vértice de topo fica ≥ `surface + 0,1` nas bordas;
  - a largura medida entre as bordas fica igual à pedida, com tolerância de ± 1 % nos trechos retos.
- Duas vias em T: os vértices de topo no nó comum têm o mesmo `y`.
- Ponte sintética: pilares espaçados de ≤ 35 m, nenhum pilar mais curto que 3 m e peças de colisão cobrindo o tabuleiro inteiro, sem buraco.

**Pronto quando:** os testes passam.

### [x] A5. Carregador, materiais e mundo

**Carregador** (`SaoPauloTerrainLoader.ts`):
- Baixa os sete arquivos do jogo em paralelo (todos menos o `map.png`), com o `fetchGunzip` copiado do metro.
- Roda o `checkSpManifest` antes de decodificar.
- Um erro de rede ou de contrato vira exceção com mensagem em português, que a tela de boot já mostra.

**Material das vias** (`SaoPauloRoadMaterial.ts`):
- `MeshLambertMaterial` com `onBeforeCompile`, na mesma técnica do `paintRoads` do metro. Chave de cache `afd-sp-road-v1`.
- **Asfalto:** cor por `tom` e uma variação de ruído de baixa frequência em `v` (manchas de remendo, ±4 % de luminância).
- **Faixas**, desenhadas em `u` e `v`:
  - Borda: branca contínua, 0,15 m, a 0,3 m da borda.
  - Divisória entre faixas no mesmo sentido: branca tracejada, 4 m pintados e 12 m vazios.
  - Eixo de via de mão dupla: amarela dupla contínua, 0,12 m cada, 0,15 m entre elas.
  - Antisserrilhado com `fwidth`. Quando a linha fica mais fina que meio pixel, ela some suavemente, sem cintilar de longe.
  - Multiplicadas por `aMark`: as faixas somem nos cruzamentos.
- **Concreto** (`tom = 2`): `SP_CONCRETE_RGB`, sem faixas.
- Uma `BufferGeometry` por setor de 8 km (até 25 meshes), todas com o mesmo material.

**Material da água** (`SaoPauloWaterMaterial.ts`):
- `ShaderMaterial` próprio, opaco, sem névoa (a cena não tem névoa).
- **Normal:** duas camadas de ruído de valor, em escalas de 18 m e 55 m, deslizando no tempo. No rio, deslizam na direção de `aFlow` a 0,6 m/s; no lago, só ondulam.
- **Cor:** `mix(deep, shallow, 0.35)`, misturada com `uHaze` (a `fogTint` do céu) por Fresnel de Schlick (`F0 = 0.02`).
- **Sol:** brilho especular com `uSunDir` (do `clock.sunDir`), expoente 120, intensidade × `clock.dayFactor`.
- **Uniforms:** `uTime`, `uSunDir`, `uHaze`, `uDay`, `uDeep`, `uShallow`. São atualizados no `update` do mundo. Rio e lago usam dois materiais com cores diferentes.
- `customProgramCacheKey` `afd-sp-water-v1`.

**Teste** (`SaoPauloRoadMaterial.test.ts`, `SaoPauloWaterMaterial.test.ts`):
- O patch das vias troca os `#include` esperados (`<common>`, `<begin_vertex>`, `<color_fragment>`), e os atributos aparecem no vertex shader.
- O material da água compila os uniforms acima, e o `update(t)` muda `uTime`.
- O `dispose` dos dois libera tudo.

**Mundo:** construtor `new SaoPauloWorld(scene, quality)`:
- `stride = SP_MESH_STRIDE[quality]`.
- `sky = new SkySystem(scene, { dayHaze: 0x9fb9d6, vivid: 0.75 })`.
- `clock = new DayClock(12)`.
- `clouds = new CloudField({ clusters: 24, deck: SP_CLOUD_DECK, fixedDensity: 0.45, windAngle: 0.55 })`.
- `radarCoast: RadarPoly[] | null = null` até o terreno carregar.

**`warm(wx, wz, motion, onProgress)`**, na primeira chamada:
1. Em `0.05`, começa o download.
2. Em `0.5`, os arquivos estão prontos.
3. Monta o terreno e o avental (`MeshLambertMaterial({ vertexColors: true })`, nomes `SaoPauloTerrain` e `SaoPauloApron`) e faz `radarCoast = spRadarWaterPolys(t)`.
4. Em `0.6`, monta a água: um mesh para os rios, um para os lagos e os muros entrando na geometria das vias. Nomes `SaoPauloRivers` e `SaoPauloLakes`.
5. Em `0.75`, monta as vias e as pontes (meshes `SaoPauloRoads-<setor>`) e os pilares (um `InstancedMesh`, material de concreto, nome `SaoPauloPiers`).
6. Em `0.85`, monta os prédios: um `InstancedMesh` com `BoxGeometry(1, 1, 1).translate(0, 0.5, 0)`, `MeshLambertMaterial({ color: 0xffffff })`, `setColorAt(i, SP_BUILDING_PALETTE[i % 5])`, `computeBoundingSphere()` uma vez e `frustumCulled = false`.
7. Monta a colisão: a classe `SaoPauloBuildings`, com a grade de 1 km do `BlockoutBuildings`, alimentada por prédios, peças de tabuleiro e pilares. `hideBuilding` não faz nada.
8. Por fim, `sky.update(clock, wx, wz, SP_START_ALT)`, `clouds.seed(wx, wz)` e `onProgress(1)`.
9. O tempo de cada etapa vai para o log (`performance.now()`), para a A8.

**`update(dt, wx, wz, wy)`:**
- Chama `sky.update` e `clouds.update` (névoa das nuvens com `near 6000`, `far 14000` e cor `sky.fogTint`).
- Atualiza os uniforms da água (`uTime += dt`, `uSunDir`, `uHaze`, `uDay`).
- Devolve `{ place: nearestPlace(wx, wz, SP_PLACES), dayFactor, hour, phase, radarContacts: [] }`.

**`constructions`:** `EmptyConstructions` (copiar a classe de 10 linhas). A colisão das pontes vai pelos AABBs.

**`dispose()`:** remove da cena e libera geometria, material e texturas de tudo o que foi montado, os `InstancedMesh` (mais o `.dispose()` deles), as nuvens e o céu.

**Pronto quando:** `npm run typecheck` e `npm run test` passam.

### [x] A6. Entrar no jogo

- `maps.ts`: `MapId.SAO_PAULO` e o item em `MAPS`, com o nome, o blurb e os modos da seção 2.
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
    // sem `terrain`: o mapa tem o próprio caminho de terreno, como o Metropolitan
  };
  ```

  Teste em `mapRuntime.test.ts`: `airStart` verdadeiro, `startAlt(FREE_FLIGHT) === 1400`, `boundary.kind === "box"` e `terrain` indefinido.
- `FlightScene.ts`, duas mudanças e só elas:
  1. o ramo `mapId === MapId.SAO_PAULO ? new SaoPauloWorld(scene, quality)` na escolha do mundo;
  2. o radar passa a ler `"radarCoast" in world ? world.radarCoast : (mapId === MapId.ARENA ? NO_RADAR_COAST : null)`. Sem isso, o radar de São Paulo mostra o litoral do Pacific.
- `briefing.ts`:
  - `MAP_LABEL[MapId.SAO_PAULO] = "São Paulo"`.
  - No voo livre em São Paulo, a regra `map` diz "Abra o mapa tático (Esc) para ver os bairros, os rios e os aeroportos." e entra a regra `{ icon: "warn", text: "Prédios, viadutos e pilares colidem. O alerta de obstáculo avisa antes." }`.
- `PauseMenu.tsx`:
  - `PAUSE_MAP_SAO_PAULO` com `worldSize 40000`, `img "/maps/sao-paulo/map.png?v=1"`, `title "São Paulo"`, `zoneInsetPct (SP_MARGIN / 40000) × 100`, `tickKm [-20, -10, 0, 10, 20]`, `ringsKm [5, 10]`, `airbase false`, `places: () => SP_PLACES`, `nearRadius 3500` e `scaleSteps [1000, 2000, 5000, 10000]`;
  - `pauseMapView` ganha o quarto caso.
- Crédito: no `PreMission`, com São Paulo selecionado, a linha de cenário ganha `Dados © OpenStreetMap contributors · Copernicus DEM`. É uma linha pequena, sem modal.
- **Não fazer:** gerenciador novo de mapas, mudar o `near`/`far` da câmera, ligar economia, missões ou outros modos neste id.
- **Pronto quando:** `npm run typecheck` e `npm run test` passam, e São Paulo aparece habilitado no voo livre e desabilitado nos outros modos.

### [~] A7. Aceite em voo

`npm run dev`, menu, Jogar, modo Voo Livre, cenário São Paulo. Na primeira vez, recarregar com Ctrl+Shift+R.

**Estado (2026-12-08):** conferidos briefing (com o crédito), boot sem erro, partida, radar com rios, colisão de prédios/viadutos/pilares e da Estaiada (teste), qualidade `low` (teste: sem postes, stride 4), troca de mapa (teste: `dispose` deixa a cena vazia e descarta toda geometria, material e textura) e mundo descartado durante o download. Ficam para conferir **à vista, em voo**: Marginal Tietê em rasante, trevos, cruzamentos, vias de longe, lago do Ibirapuera, mergulho na água, prédio em encosta, borda, tacmap na pausa.

| O que olhar | Onde | Resultado esperado |
| --- | --- | --- |
| Briefing | antes do voo | Card com "Voo Livre · São Paulo" e a regra de colisão. |
| Boot | tela de carregamento | A barra chega a 100 % sem erro no console. Os tempos vão para o "Resultado da sondagem". |
| Partida | `(0, -5000)`, 1400 m | Sé à frente, cidade abaixo, fora de nuvem e de prédio, aviso de altitude calado. |
| Radar | HUD | Contorno dos rios e lagos. Nenhuma ilha do Pacific. |
| Relevo | rumo a `(-13551, -10266)` | O maciço do Jaraguá sobe sobre o vale. O aviso de altitude fala perto do morro e cala em cruzeiro. |
| Marginal Tietê | `(389, -2897)`, rasante a 150 m | Calha com muro de concreto dos dois lados e a água abaixo da margem, com ondulação correndo para oeste e o sol brilhando nela. As pistas da marginal ficam ao lado do muro, com faixas, e as pontes cruzam por cima com pilares na água. |
| Trevos | Marginal Pinheiros, perto da Ponte Estaiada | As alças sobem em rampa e passam por cima das pistas de baixo, sem degrau, sem via enterrada e sem via flutuando. |
| Centro | `(-2305, 1211)` | Paulista com asfalto, faixas e eixo amarelo, e caixas altas dos dois lados, alinhadas com a avenida. Sem morro embaixo das torres. |
| Cruzamentos | qualquer cruzamento de duas avenidas | Asfalto contínuo, sem degrau e sem faixa pintada atravessando o cruzamento. |
| Vias de longe | cruzeiro a 1400 m | As faixas somem com a distância sem cintilar, e as avenidas continuam legíveis como linhas escuras. |
| Lago | Ibirapuera, `(-2479, 4105)` | Superfície plana, de cor diferente da do rio, com a margem descendo até a água sem muro. |
| Colisão | contra um prédio alto, um viaduto e um pilar | Explode na caixa, nem antes nem depois. O alerta de obstáculo avisa antes. Voar **por baixo** de uma ponte alta funciona. |
| Água | mergulho na represa | O jato bate na superfície da água, não no fundo. |
| Prédio no chão | rasante em encosta | A base não flutua e não afunda mais que ~1 m. |
| Borda | voar até `x = 20000` | O nariz volta. O avental continua o chão até o horizonte. |
| Pausa | Esc | Tacmap de São Paulo com o limite tracejado e a posição do jato certa (conferir na Sé). |
| Qualidade `low` | trocar nas configurações | Malha com stride 4. As vias continuam assentadas (o perfil segue o stride), sem afundar. |
| Troca de mapa | sair e entrar no Pacific, 3 vezes | O Pacific fica igual ao de antes, com o litoral dele no radar. `renderer.info.memory.geometries` e `.textures` voltam ao mesmo número a cada ida e volta. |

### [~] A8. Orçamento

**Estado (2026-12-08):** arquivos, vértices, instâncias, chamadas de desenho e tempo do `warm` conferidos (seção 9 e "Resultado da sondagem"). Falta o FPS comparado com o S2, que depende da janela à vista (ver S2).

Conferir os números da seção 9 com o mapa no ar, nos mesmos pontos do aceite, e anotá-los no "Resultado da sondagem". Se o FPS em `medium` ficar abaixo de 90 % da referência do S2, aplicar nesta ordem, medindo de novo a cada passo:

1. Stride 4 também em `medium` (afeta só o terreno).
2. Reamostragem das vias de 20/8 m para 30/12 m.
3. Limite de altura dos prédios no próximo degrau da escada.
4. `primary` só dentro de 12 km da Sé.

As faixas pintadas, as pontes e a água não são cortadas: são o motivo da v2.2.

### [x] A9. Commit

Entram os arquivos de `assets/maps/sao-paulo/` (sem `source/`), `public/maps/sao-paulo/`, o código e este documento atualizado.

A Parte A termina aqui. O mapa já é selecionável.

---

## 8. Parte B: depois do aceite

Não começar antes da A7. Cada item é independente.

### [x] B1. Fachada de janela

- Textura de 256² com grade de 8×16 janelas, gerada uma vez no `warm` como `DataTexture` (bytes em memória, sem `document`: o mesmo código roda no teste). `RepeatWrapping`, mipmaps, anisotropia 4.
- Repetição por instância em metros: o `onBeforeCompile` do Lambert lê a escala da `instanceMatrix` e usa a coordenada horizontal da face e a altura. Uma janela a cada 3,5 m × 3,2 m; térreo de 4 m sem janela; telhado sem janela.
- **Luz de preenchimento nas fachadas** (`BUILDING_FACADE_FILL = 0,28`, emissiva proporcional à cor): com o sol a pino, a parede vertical do Lambert ficava quase preta e a cidade virava um bloco escuro. Vidro claro e azulado (0,5–0,78).
- A textura é descartada junto com o material.

### [x] B2. Mastro e estais da Ponte Estaiada

- A ponte no OSM são as alças `motorway_link` sem nome com `bridge`; a mais próxima do marco fica a 5 m dele. O mastro vai nela.
- Mastro em X de 138 m, perpendicular à via, com duas pernas de 6×6 m que se cruzam na metade da altura. A abertura na base garante o tabuleiro entre as pernas com 4 m de folga de cada lado (no mínimo 30 m, no máximo 60 m de cada lado do eixo).
- 36 estais (9 por borda, nos dois sentidos), de 62 % a 95 % da altura até o guarda-corpo, de 24 a 150 m do mastro, pela polilinha da via. `LineSegments` com o `buildCableLines` do metro.
- Colisão: 14 fatias AABB por perna. Sem `.glb`.

### [—] B3. Outra fonte de prédios

Não entra: o portão S0 deu 9.313 prédios (≥ 2.000). Fica registrada para os prédios entre 18 e 48 m, que o limite cortou. Entra só se o portão S0 mandar. Investigar as bases abertas da prefeitura (GeoSampa) em busca de contorno com altura ou número de pavimentos: licença, formato, cobertura e data. Se servir, ela usa o mesmo contrato do `buildings.json`, e esta seção ganha as regras da nova fonte. Até lá, não é tarefa.

### [x] B4. Pistas de Congonhas e Guarulhos

Feito como na seção 6.6b, com Campo de Marte junto (ele também é `aeroway=runway` no quadrado). No jogo, uma malha só com saia nas quatro bordas e o material das pistas:
- largura pela tag `width` (senão 45 m);
- borda branca de 0,9 m, eixo tracejado de 30 m com 20 m de vão fora das zonas de cabeceira, faixas de cabeceira (1,8 m pintado, 1,8 m vazio, de 6 a 36 m da ponta);
- **número da pista em sete segmentos no shader**, no lugar da `CanvasTexture`: 9 m de altura, lido por quem pousa, letra embaixo e número em cima. L e C saem certos; o R sai como P (o mais próximo em sete segmentos).

Só visual, sem pouso. O tacmap desenha as pistas.

### [x] B5. Postes nas vias expressas

- Postes a cada ≥ 40 m em `motorway` e `trunk`, longe dos cruzamentos. Mão única (as marginais e vias expressas no OSM vêm separadas por sentido): na borda direita, a 1,2 m do asfalto, com o braço sobre a pista; no tabuleiro elevado, sobre o guarda-corpo. Mão dupla: no eixo, com dois braços.
- Mastro de 11 m, braço de 3,2 m e luminária numa geometria só. **Um `InstancedMesh` para o mapa inteiro**, e não um por setor: 25 setores estourariam o orçamento de 32 chamadas. Fora da qualidade `low`. Sem colisão e sem luz.
- Placas não entraram: ficam para quando houver uma fonte de sinalização no OSM que valha a pena.

### [x] B6. Ruas no chão

- As ruas (secondary, tertiary e links; residential, unclassified, living_street) **não viram malha**: entram como um campo de distância com sinal numa textura R8 de 4096² (9,77 m por texel), lida pelo material do terreno. Zero chamada de desenho e zero vértice a mais; o custo é uma leitura de textura no chão e 16 MB de GPU. Fora da qualidade `low`.
- Consultas `streets-major` e `streets-minor` (`out skel geom`, só a geometria). Medido: 3.910 km de ruas principais e 15.428 km de residenciais. Meia largura de 5,5 m e 3,8 m.
- Arquivo: byte = 128 + distância × 4 (1/4 m), saturado em +8 m fora da rua, com filtro de linha (diferença para o vizinho) antes do gzip. A 1/8 m até 16 m dava 7,1 MB.
- No shader, limiar no zero com `fwidth`: borda nítida de perto e suave de longe. Fora do quadrado (avental) não há rua.
- No mapa da pausa, traço claro pela cobertura de cada pixel. O PNG passou a ter paleta de 256 cores (0,39 MB).

### [x] B7. Linha d'água no contorno real

- Antes, o chão descia ao leito nó a nó (grade de 19,5 m), e a linha d'água era o desenho da máscara: cantos quadrados e degraus em rios e lagos.
- Agora, perto da água, o chão é uma rampa linear na distância com sinal até o contorno do OSM (anéis dos polígonos e bordas das faixas): `chão = nível − 0,2 · φ`. Por ser linear em φ, cada triângulo do terreno corta o plano da água no ponto certo, e a linha sai curva e lisa em qualquer qualidade. Rampa exata até 25 m da margem, mistura com o terreno até 60 m. (v2.8: era 0,08 até 40/80 m; rasa demais, deixava as marginais rentes à água.) Funções `spShoreDistance` e `spShoreHeight` (`saoPauloWater.ts`); teste com lago redondo e rio fino (erro < 2,5 m).
- Rio pela linha central com largura mínima de 50 m, inclusive dentro de polígono estreito (medido na perpendicular e centrado no meio do polígono, não na linha central do OSM, que corre fora do centro): mais fino que isso, o rio some em trechos no terreno de 39 m da qualidade `medium` e vira pontilhado.
- A lâmina d'água passa no máximo 30 m da linha d'água (`WATER_REACH`), só o bastante para fechar o quadrado da grade. Antes ia até a dilatação de 4 nós (78 m), por baixo das marginais a ~2 m do asfalto, e de longe a água vazava pela pista (precisão de profundidade). A água também tem `polygonOffset` para trás: no empate, chão e via ganham. Medido na Marginal Tietê: folga via−água mediana de 5 m (era 2 m) e 63% dos nós sem água por baixo.
- O mapa da pausa desenha a água pelo mesmo contorno (nível − chão, reamostrado em ponto flutuante).

---

## 9. Orçamento

| Item | Limite | Como medir |
| --- | --- | --- |
| `heightmap_2049.u16.gz` | ≤ 7 MB | `publish.mts` |
| `zones_2049.u8.gz` | ≤ 0,5 MB | idem |
| `waterlevel_2049.u16.gz` | ≤ 0,5 MB | idem; quase todo zero |
| `waterflow_2049.u8.gz` | ≤ 0,5 MB | idem |
| `buildings.json` | ≤ 1,2 MB cru | idem |
| `roads.json` | ≤ 4 MB cru | idem; se passar, a tolerância do Douglas–Peucker sobe de 2 para 4 m |
| `water.json` | ≤ 3 MB cru | idem (só muros, linhas centrais e lagos) |
| `map.png` | ≤ 1,5 MB | idem |
| `runways.json` | ≤ 0,05 MB | idem |
| `streets_4096.u8.gz` | ≤ 5 MB (16 MB de textura R8 na GPU, fora do `low`) | idem. Medido: 4,71 MB. |
| Triângulos do terreno | 2,1 M (stride 2) / 0,52 M (stride 4) | `renderer.info.render.triangles` |
| Vértices das vias, pontes e muros | ≤ 1,2 M no total | log do `warm`. Medido: 1,21 M, com 4 vértices por amostra (a saia reaproveita a borda do asfalto) e o tabuleiro reaproveitando a amostra anterior. |
| Vértices da água | ≤ 350 mil (v2.3; era 300 mil) | log do `warm`. A malha de grade com a dilatação de 4 nós dá 331 mil; não há refino a cortar, e engrossar a grade da água abriria fresta com o terreno. |
| Pilares | ≤ 8.000 instâncias, 1 chamada de desenho | log do `warm` |
| Postes (B5) | ≤ 25.000 instâncias, 1 chamada de desenho, fora do `low` | log do `warm`. Medido: 19.653. |
| Prédios | ≤ 12.000 instâncias, 1 chamada de desenho | contagem |
| Chamadas de desenho do mapa | ≤ 36 + nuvens (v2.4; era 32): terreno, avental, rios, lagos, pilares, prédios, postes, pistas, mastro e estais da Estaiada, até 25 setores de via | `SaoPauloWorld.test.ts` conta os objetos do mapa; `renderer.info.render.calls` no `PerfHud` (F3). Medido: 24 setores + 10 peças = 34. |
| `warm` no PC de desenvolvimento | ≤ 5 s depois do download | log do `warm` |
| FPS em `medium` | ≥ 90 % do Metropolitan (S2) | `PerfHud` |

---

## 10. Licenças e créditos

- **OpenStreetMap (ODbL 1.0):** o crédito "© OpenStreetMap contributors" fica visível no jogo (A6) e no `LICENSE-DATA.md`. `buildings.json`, `roads.json` e `water.json` formam uma base derivada, distribuída publicamente pelo site, e ficam sob ODbL. Isso não afeta o código do jogo.
- **Copernicus DEM GLO-30:** uso livre com atribuição. O texto exato vem do arquivo de licença distribuído com o tile.
- **FABDEM** (Copernicus com prédios e floresta removidos) **não é usado**, porque a licença dele é não comercial.
- Google 3D Tiles, imagem de satélite e qualquer dado sem licença aberta ficam fora.

---

## 11. Riscos e resposta

| Risco | Sinal | Resposta |
| --- | --- | --- |
| Pouco prédio com altura no OSM | S0 < 2.000 | Portão S0 → B3. |
| A limpeza do DEM come o Jaraguá | S1: Jaraguá < Tietê + 250 | Raio de 4 → 3. Se não bastar, abertura só na zona `URBAN`. |
| A limpeza não tira as torres | rugosidade da Paulista (p95 do resíduo contra gauss σ = 6) > 10 m | Raio de 4 → 5. (O "excedente" p95 − p10 mede o relevo natural da Paulista e não serve de portão; ver "Resultado da sondagem".) |
| Via flutuando ou enterrada | A7 | O asfalto segue `max(perfil, lift)` e nunca fica abaixo das bordas, e o leito foi escavado. Se ainda aparecer, a reamostragem `rough` cai de 8 para 5 m. Não subir o `SP_ROAD_LIFT`: via alta demais aparece como degrau. |
| Ponte sem folga ou rampa íngreme | teste da A2 ou A7 | Conferir `layer` e `bridge` no OSM naquele ponto. Se faltar tag, registrar o caso e corrigir só pela regra da seção 6.5, nunca à mão no JSON. |
| Rio "subindo" ou com degrau | teste da A3 | A linha `waterway` está invertida ou quebrada naquele trecho. O script avisa a direção usada; um rio com direção ambígua usa a direção do trecho mais longo com o mesmo nome. |
| Água z-fighting com o terreno | A7 | O leito fica 4 m abaixo da água e o muro esconde a borda. Se piscar na margem de lago, `SP_LAKE_BED_DEPTH` sobe de 3 para 5. |
| Faixas cintilando de longe | A7 | Conferir o `fwidth` no shader. A faixa tem que sumir antes de ficar mais fina que meio pixel. |
| Pouco FPS em PC fraco | A8 | Sequência da A8; `low` já usa stride 4. |
| Overpass recusa ou cai | 429/504 em sequência | Cache em `source/`; dividir em 16; tentar em outro horário. Não baixar à mão pelo site. |
| Arquivo pesado no deploy | `publish.mts` | Orçamento da seção 9. A Vercel serve `.gz` estático do `public/`. |
| Coordenada de aceite errada | o teste da A1 falha por > 150 m num ponto só | Conferir o ponto no OSM e corrigir a tabela deste documento (e só ela). |

---

## 12. Fora deste mapa

- Tiles 3D do Google, malha fotogramétrica, textura de satélite.
- Prédio sem tag de altura, lote, árvore, carro, semáforo.
- Ruas menores que `primary`.
- Trânsito, economia, relógio de colheita, ciclo dia/noite.
- Missões, portais, alvos, destruição de prédio ou de ponte (`hideBuilding` fica vazio).
- Pouso e decolagem em aeroporto.
- Multiplayer neste mapa, inclusive os bots do TvT.
- Desafios de aeronave e XP específicos do mapa: o voo livre em São Paulo segue as regras de recompensa do voo livre, sem nada próprio.
- A Billings inteira. Ampliar o quadrado é outro contrato: muda `SP_HALF`, a grade, o bbox, os tiles e o orçamento juntos.

---

## Resultado da sondagem

Medido em 2026-12-08 (Fase S e A7/A8).

| Medida | Valor | Data |
| --- | --- | --- |
| Prédios com altura no bbox (way + relation) | A consulta sem filtro passou de 500 MB: alturas importadas em massa. Com o filtro ≥ 18 m / ≥ 6 andares, 446.415 elementos (nós + ways), 38 MB. | 2026-12-08 |
| Partes com altura | incluídas na mesma consulta; 334 contornos substituídos por partes | 2026-12-08 |
| Prédios ≥ 18 m depois das regras | > 12.000 em 18, 24 e 36 m; **9.313 em 48 m**. Descartados: 4.071 pequenos, 17.031 abaixo do limite, 1 fora, 1 na água | 2026-12-08 |
| Limite de altura usado | **48 m** (último degrau da escada). Portão S0: ≥ 2.000, segue o plano. A B3 continua valendo para os prédios entre 18 e 48 m. | 2026-12-08 |
| Vias: contagem e km por classe | 15.623 ways, 2.604 km (2.659 km antes de tirar túneis e cobertas). Portão S0: ≤ 3.000 km, todas as classes entram | 2026-12-08 |
| Vias com `lanes` / com `width` (%) | 88–100 % por classe / 0 %. A largura sai das faixas, com teto de 40 m | 2026-12-08 |
| Pontes: contagem e % com `layer` | 910, 100 % com `layer` | 2026-12-08 |
| Tietê / Pinheiros / Tamanduateí com polígono? | Tietê: sim (8 polígonos). Pinheiros: **não** (nenhum polígono com nome) → faixa de 90 m pela linha central. Tamanduateí: sim (2). | 2026-12-08 |
| Lagos ≥ 20.000 m² | 561 candidatos `natural=water`; 54 lagos no mapa final | 2026-12-08 |
| Tiles do DEM baixados | 1: `S24_00_W047_00` (cobre o quadrado inteiro) | 2026-12-08 |
| Sé / MASP / Jaraguá / Tietê / partida, DEM cru (m) | 755,6 / 824,8 / 1.115 / 727,9 / 728,3 | 2026-12-08 |
| Idem, DEM limpo (m) | Jaraguá 1.072,1 · Tietê 724,0 · partida 726,0 · Sé 755,4. Jaraguá − Tietê = 348 m (portão ≥ 250: ok). Partida entre 650 e 900: ok, `SP_START_ALT` fica | 2026-12-08 |
| Excedente do centro, cru → limpo (m) | 44,3 → 36,1. **O portão ≤ 25 m estava mal especificado:** p95 − p10 num quadrado de 1 km mede a encosta natural da Paulista, não as torres. Medida substituta: p95 do resíduo contra gauss σ = 6 nós = 7,5 m depois da limpeza, ou seja, as torres saíram. | 2026-12-08 |
| Parâmetros finais da limpeza | abertura r = 4 nós, gauss σ = 1 nó | 2026-12-08 |
| Metropolitan em `medium`: FPS / triângulos / chamadas | **pendente**: as tentativas no painel do navegador do Claude rodaram com a página escondida (estrangulada) e foram descartadas | 2026-12-08 |
| São Paulo em `medium` / `low`: FPS / triângulos / chamadas | FPS **pendente** (idem). Chamadas do mapa: 34 em `medium` (24 setores + 10 peças), 33 em `low` (sem postes) | 2026-12-08 |
| Tempos do `warm` por etapa | download 1,0–2,9 s · terreno 0,6–0,9 s · água 0,15 s · vias 0,75–0,8 s · prédios < 0,03 s. Depois do download, < 2 s (limite 5 s) | 2026-12-08 |
| Vértices | vias + pontes + muros 1.211.148 · água 331.346 · 3.280 pilares · 9.313 prédios | 2026-12-08 |
| Tamanho dos arquivos publicados | heightmap 5,69 MB · zonas 0,12 · nível 0,09 · correnteza 0,10 · buildings 0,68 · roads 3,29 · water 0,41 · map.png 1,27 | 2026-12-08 |

---

## Histórico de mudanças

### v2.9 (2026-12-08): CheckPoint em São Paulo

- O mapa aceita CheckPoint, só em percursos autorais (os 30 níveis procedurais atravessariam prédios): Marginais (13 portais, 150 s), Paulista (10, 110 s) e Pico do Jaraguá (13, 80 s), cada um com ranking próprio em `checkpoint:<percurso>`.
- Portais em `packages/game-core/src/missions/saoPauloRoutes.ts` com altura absoluta gravada: o spawn e o limite do servidor precisam deles antes de os dados do mapa chegarem. Alturas levantadas sobre os dados reais (chão nos passos 1/2/4, água, telhados a 45 m da linha); o teste com os dados exige ≥ 50 m de folga em cada trecho e confere o mastro da Estaiada.
- O registro de percursos virou genérico (`CHECKPOINT_ROUTES`, campo `map`, `checkpointRoutesOn`). Se o terreno ou os prédios forem regenerados, rodar `saoPauloRoutes.test.ts`: se a folga cair, refazer as alturas.

### v2.8 (2026-12-08): água não invade mais as marginais

- B7: o Tietê alagava as marginais depois da v2.7. Três causas: cápsula de 50 m na linha central fora do centro do canal, lâmina d'água estendida 78 m além da margem e rampa de margem rasa (0,08). Correções: cápsula só em polígono estreito e centrada nele, lâmina até 30 m, rampa 0,2 até 25/60 m e `polygonOffset` na água. Carregador em `?v=4`.

### v2.7 (2026-12-08): água arredondada e ruas

- B7: margem modelada pela distância ao contorno real do OSM, sem os degraus da grade; rios com no mínimo 50 m de largura.
- B6: ruas pintadas no chão por um campo de distância 4096² (`streets_4096.u8.gz`, 4,71 MB). Nenhuma chamada de desenho a mais.
- Novas consultas `streets-major` e `streets-minor`; novo script `build-streets.mts`. O `heightmap` mudou e o carregador passou a pedir `?v=3`.
- Mapa da pausa com ruas, água pelo contorno e paleta de 256 cores.


### v2.6 (2026-12-08): chão sem tom marrom

- O cinza urbano (118,118,114) chegava à tela como (116,107,93), marrom: o sol do `SkySystem` é quente (0xffe6c8) e, com o hemisfério, ilumina com ~1,5× mais vermelho que azul no espaço linear.
- `SP_GROUND_RGB` passa a ser levemente frio (urbano 104,114,128), para chegar à tela como cinza neutro (~103,103,104). Parque, água e aeroporto ajustados da mesma forma. Conferido em voo.
- O mapa da pausa não tem essa luz: `export-pause-map.py` usa o resultado neutro (urbano 116,116,116), e não a cor-base fria. `map.png` regerado e publicado.


### v2.5 (2026-12-08): aceite e orçamento

- `PerfHud` volta a mostrar chamadas e triângulos do quadro inteiro (`renderer.info.autoReset = false`).
- `SaoPauloWorld.test.ts`: peças montadas, chamadas do mapa, qualidade `low`, troca de mapa sem vazamento e mundo descartado no meio do download.
- Orçamento de chamadas: 32 → 36 + nuvens, por causa das peças da Parte B.
- A7 e A8 parcialmente conferidos; o FPS e a inspeção visual ficam para uma sessão com a janela do jogo à vista.


### v2.4 (2026-12-08): Parte B

- B1, B2, B4 e B5 feitos; B3 não entra (portão S0). Detalhes e desvios em cada item da seção 8.
- Novo arquivo `runways.json` e nova consulta `runways` no Overpass. O chão sob as pistas é aplainado no gerador (seção 6.6b), então o `heightmap` mudou e o carregador passou a pedir `?v=2`.
- Fachada com textura em memória (`DataTexture`) e luz de preenchimento; número da pista em sete segmentos no shader; postes num `InstancedMesh` só.


### v2.3 (2026-12-08): ajustes da implementação da Parte A

O que a implementação mostrou e mudou no contrato:

- **Água em malha de grade:** a superfície sai de `waterlevel_2049` + o novo `waterflow_2049.u8.gz` (ângulo em byte, 0 = lago), um quad por célula. O `earcut` e os vértices/índices do `water.json` saíram; o `water.json` ficou com muros, linhas centrais e metadados dos lagos. Máscara dilatada em 4 nós e margem erguida a `nível + 1 m`; o leito das vias não desce abaixo do fundo da água.
- **Avental:** anel cujos vértices internos são a borda da malha e os externos a mesma borda × 3 (até ±60 km). Sem saia vertical.
- **Prédios:** a consulta filtra a altura no servidor (`height` ≥ 18 m ou `building:levels` ≥ 6). O limite final ficou em 48 m, com 9.313 prédios.
- **Vias:** largura com teto de 40 m; campo `bridge` no `roads.json`; `lift` gravado a partir de 0,01 m acima do chão (era 0,5 m), com propagação até o chão; `u` em metros; `aLane` virou vec4 `(faixas, mão dupla, tom, meia largura)`. A saia reaproveita a borda do asfalto: 4 vértices por amostra, 1,21 M no total.
- **Rios menores:** largura pela tag `width`, senão canal 12 m, senão 30 m. Linhas em túnel ou cobertas e "Antigo curso…" ficam fora.
- **Portão S1 do excedente** trocado pela medida de rugosidade (ver "Resultado da sondagem").
- **Orçamento da água:** de 300 mil para 350 mil vértices.


### v2.2 (2026-12-08): vias e água em geometria de verdade

A v2.1 pintava vias e água no shader do terreno. Ficava leve, mas chapado: sem pontes, sem calha, sem muro e sem água viva. A v2.2 troca a pintura por geometria:

- **Vias:**
  - faixas de geometria com a largura real (`lanes` e `width` do OSM);
  - leito escavado no relevo e perfil que só depende da posição, para não haver degrau nos cruzamentos;
  - saia de meio-fio e aterro;
  - faixas brasileiras desenhadas no shader, com antisserrilhado;
  - alças (`*_link`) incluídas.
- **Pontes e viadutos:**
  - tabuleiro, guarda-corpo e pilares;
  - folga mínima sobre a água e sobre a via de baixo;
  - rampa de 6 % pelo grafo;
  - colisão por peças orientadas, no padrão das pontes do Metropolitan.
- **Rios:**
  - calha pelo polígono do OSM;
  - nível que só desce no sentido da correnteza;
  - leito escavado;
  - muro de concreto no Tietê, no Pinheiros e no Tamanduateí.
- **Lagos:** superfície plana abaixo da margem natural.
- **Água:** shader próprio com ondulação, correnteza, reflexo do céu e brilho do sol. O jato bate na superfície (`waterlevel_2049`).
- **Arquivos:**
  - saem `roads_4096.u8.gz` e `lines.json`;
  - entram `roads.json`, `water.json` e `waterlevel_2049.u16.gz`;
  - o `build-heightmap.mts` vira `build-terrain.mts`.
- **Parte B:**
  - a Ponte Estaiada deixa de ser uma caixa inventada: o tabuleiro vem do OSM, e a B2 só acrescenta mastro e estais;
  - a água com brilho deixou de ser opcional e entrou na A5;
  - entrou a B5 (postes).

### v2.1 (2026-12-08): revisão contra o jogo atual

- O `FlightScene` desenha o litoral do Pacific quando o mundo não entrega `radarCoast`. O radar com rios e lagos entrou na Parte A.
- O card de briefing (`briefing.ts`) tem `MAP_LABEL: Record<MapId, string>`, e a entrada de São Paulo entrou na A6.
- O tacmap ganhou `zoneInsetPct`, e São Paulo o usa.
- O `mapRuntime` ganhou o campo `terrain`, e São Paulo não o define.
- O `game-render` agora roda `vitest`.
- O botão "Voo Livre" saiu do menu principal. O caminho agora é Jogar → Voo Livre → São Paulo.
- Não afetam o mapa: mira no mouse, mira AR-SOLO, killcam, bots e voz do TvT, economia em XP/Dashi Coin e o novo F-22.

### v2 (2026-12-02)

- Encaixe no `mapRuntime` (B8).
- Partida em altitude absoluta.
- Superfície única para desenho e consulta, com stride 2.
- Limpeza do DEM.
- Prédios em retângulo orientado, com `building:part`.
- Consulta de parques e aeroportos.
- Avental na borda.
- Tacmap, HUD e créditos.
- Fase S com portões.
