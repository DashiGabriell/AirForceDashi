# Dados do mapa São Paulo

Os arquivos desta pasta (e as cópias em `apps/web/public/maps/sao-paulo/`) são derivados de
duas fontes abertas.

## OpenStreetMap

Vias, rios, lagos, parques e prédios:
**© OpenStreetMap contributors**, disponíveis sob a
[Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

`roads.json`, `water.json`, `buildings.json`, `runways.json`, `zones_2049.u8.gz`, `waterlevel_2049.u16.gz`,
`waterflow_2049.u8.gz` e `map.png` são um *Derivative Database* do OpenStreetMap e seguem a
ODbL: quem redistribuir estes arquivos deve manter esta atribuição e oferecer o banco
derivado sob a mesma licença. O jogo exibe a atribuição na tela de briefing do mapa.

Data da extração: campo `osmTimestamp` de `manifest.json`.

## Copernicus DEM

Relevo (`heightmap_2049.u16.gz`):
**Copernicus DEM GLO-30 © DLR e.V. 2010–2014 e © Airbus Defence and Space GmbH 2014–2018,
fornecido no âmbito do programa COPERNICUS pela Comissão Europeia e pela Agência Espacial
Europeia (ESA).** Produzido com dados Copernicus; uso e redistribuição livres conforme a
licença do Copernicus DEM. O relevo foi limpo (abertura morfológica, suavização) e recebeu as
calhas de rios e o leito das vias, então não é o DEM original.
