# Motion pack — Air Force Dashi

Vídeos para redes sociais no visual do jogo, feitos em [Remotion](https://www.remotion.dev).

## Os vídeos

| Id | Assunto | Duração | Formato |
|----|---------|---------|---------|
| V01-Trailer | O que é o jogo | 24 s | 9:16 e 16:9 |
| V02-Modos | Os 6 modos | 25 s | 9:16 e 4:5 |
| V03-Frota | As 21 aeronaves | 24 s | 9:16 |
| V04-SaoPaulo | Voe sobre São Paulo | 17 s | 9:16 |
| V05-Combate | Trava, míssil, abate | 24 s | 9:16 |
| V06-Carreira | Patentes, medalhas, missões | 21 s | 9:16 |
| V07-HUD | Como ler a HUD | 19 s | 9:16 |
| V08-Controles | Aprenda a voar | 21 s | 9:16 |

Cada um tem uma capa em `out/capas/`.

## Usar

```powershell
npm install
```

```powershell
npm run studio
```

```powershell
npm run render
```

`npm run render -- V03` renderiza um só. `npm run render:capas` gera as capas.

## Onde mexer

| Quero… | Arquivo |
|--------|---------|
| Mudar link, @, nomes, textos de modos | `src/dados.ts` |
| Reordenar cenas, trocar trilha ou duração | `src/videos.tsx` |
| Mudar uma cena | `src/cenas.tsx` |
| Cores, fontes, margens | `src/tema.ts` |
| Colocar gravações reais | `public/clips/` (ver `docs/GRAVACOES.md`) |

## O que tem na pasta

```
public/
  audio/music/        6 trilhas (2 do jogo + 4 CC0), já niveladas em -16 LUFS
  audio/sfx/          transições, UI, combate e sons do jato
  svg/                marca, HUD, molduras, fundos, ícones e teclas
  jets/               21 caças em PNG transparente (render 3D dos modelos do jogo)
  fonts/              Bebas Neue e Barlow (OFL)
  art/ maps/ shots/   artes e telas do jogo
  medals/ ranks/      medalhas e patentes
docs/                 identidade, roteiros, legendas, calendário, créditos, gravações
```

Os SVGs e PNGs também servem no CapCut, Premiere ou Canva.

## Regerar assets

```powershell
npm run assets
```

```powershell
npm run render:jatos
```

SVGs: `python scripts/gerar_svgs.py` (precisa de `pip install fonttools`).
Transições sonoras: `python scripts/preparar_audio.py`.

## Licença do Remotion

Gratuito para pessoa física e empresas de até 3 pessoas. Acima disso exige licença
paga: <https://www.remotion.dev/license>.
