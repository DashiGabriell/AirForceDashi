# Ferramentas do mapa São Paulo

Geram os dados do mapa **São Paulo** (40 × 40 km centrados na Praça da Sé) a partir de
dados abertos. O plano completo está em [docs/SaoPaulo/todo-sao-paulo.md](../../docs/SaoPaulo/todo-sao-paulo.md).

## Pipeline

Rode da raiz do repositório, nesta ordem:

```powershell
npx tsx tools/sao-paulo/fetch-dem.mts
npx tsx tools/sao-paulo/fetch-osm.mts
npx tsx tools/sao-paulo/build-terrain.mts
npx tsx tools/sao-paulo/build-streets.mts
python tools/sao-paulo/export-pause-map.py
npx tsx tools/sao-paulo/publish.mts
```

| Script | O que faz |
| --- | --- |
| `fetch-dem.mts` | Baixa o tile Copernicus GLO-30 (`S24_W047`) do bucket público da AWS para `assets/maps/sao-paulo/source/`. |
| `fetch-osm.mts` | Baixa do Overpass vias (`roads`), água (`water`), parques e matas (`areas`), pistas dos aeroportos (`runways`), prédios ≥ 18 m (`buildings`) e ruas (`streets-major`, `streets-minor`, só a geometria). `--only=roads,water` baixa só alguns; `--refresh` ignora o cache. Tenta vários servidores e divide a área em 4 (até 2 níveis) quando a resposta é grande demais. |
| `build-terrain.mts` | Limpa o DEM (abertura morfológica r = 4 nós + gauss σ = 1), cava a calha de rios e lagos, calcula o `lift` das vias elevadas, aplaina o chão sob as pistas, rasteriza zonas e gera prédios. `--sem-predios` e `--sem-pistas` aceitam a falta dos dumps correspondentes. |
| `build-streets.mts` | Gera `streets_4096.u8.gz`: campo de distância das ruas, pintado no chão pelo material do terreno. |
| `export-pause-map.py` | Gera `map.png` (1024², norte para cima) para o mapa da pausa: relevo sombreado, zonas, ruas, vias e água. Precisa de `numpy` e `Pillow`. |
| `publish.mts` | Confere tamanhos (orçamento §9), manifest, grades e índices e copia tudo para `apps/web/public/maps/sao-paulo/`. Não copia nada se algo falhar. |
| `probe.mts` | Diagnóstico: `--dem` mede o relevo em pontos conhecidos; `--osm` conta vias, pontes, rios e lagos. |

## Arquivos gerados (`assets/maps/sao-paulo/`)

| Arquivo | Conteúdo |
| --- | --- |
| `heightmap_2049.u16.gz` | Superfície desenhada (já com calhas e leitos), u16 LE, 0..1400 m. |
| `zones_2049.u8.gz` | 0 água, 1 parque/mata, 2 cidade, 3 aeroporto. |
| `waterlevel_2049.u16.gz` | Nível da água por nó (0 = seco). |
| `waterflow_2049.u8.gz` | 0 = lago, 1..255 = ângulo da correnteza. |
| `roads.json` | Nós e vias com faixas, largura, ponte e `lift` (altura da pista elevada). |
| `water.json` | Muros de contenção, eixos dos rios e metadados dos lagos. |
| `buildings.json` | Prédios ≥ 18 m como caixas orientadas. |
| `runways.json` | Pistas de Congonhas, Guarulhos e Campo de Marte: cabeceiras, largura e perfil. |
| `manifest.json` | Versão, origem, contagens e data dos dados. |
| `map.png` | Mapa da pausa. |

`source/` (DEM e dumps do Overpass) fica fora do git.

## Servidores Overpass

`overpass-api.de` costuma responder 502/504 em horário de pico; `maps.mail.ru` funciona na
maior parte do tempo. Se todos falharem, espere e rode de novo só a camada que faltou
(`--only=buildings`): as outras ficam em cache.

## Licença dos dados

Veja [assets/maps/sao-paulo/LICENSE-DATA.md](../../assets/maps/sao-paulo/LICENSE-DATA.md).
