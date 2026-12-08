# Prompt: preparar uma imagem como pintura completa

Transforma uma imagem qualquer (arte, foto, desenho) numa **pintura completa sobre o gabarito de vistas**, pronta
para enviar no painel. É o modo que dá mais controle: cada parte do avião recebe exatamente o que estiver
pintado na vista correspondente.

> **Leia antes.** IA de imagem **não respeita tamanho exato nem contorno com precisão de pixel**. Ela serve para
> criar a arte por cima do gabarito. Depois você alinha o resultado ao gabarito num editor (passo 4). Pular esse
> passo faz a pintura "escorregar" do avião.

## O que você precisa

1. **O gabarito da aeronave.** No painel: **+ Nova skin → Baixar gabarito**. O estúdio gera três arquivos:
   - `<aviao>_base_fabrica.png`: as 6 vistas com a pintura atual. **É este que você anexa na IA.**
   - `<aviao>_contorno.png`: só os contornos, com fundo transparente. Serve de guia no editor.
   - `<aviao>_gabarito.png`: guia sombreado (áreas escuras = pintadas por outra vista).

   No F-22 eles também ficam em `assets/skins/f22/`.
2. **A imagem que vai virar skin.**
3. **Um editor de imagem com camadas.** O Photopea (photopea.com) é grátis e roda no navegador.

## Como o gabarito funciona (explique para você mesmo antes de pintar)

São 6 vistas na mesma escala (F-22: 207 px = 1 metro):

```
┌────────────────────────────┬────────────────────────────┐
│ TOPO  (de cima, nariz →)   │ BAIXO (de baixo, nariz →)  │
├────────────────────────────┼──────────────────┬─────────┘
│ LADO ESQUERDO  (← nariz)   │ FRENTE           │
├────────────────────────────┼──────────────────┤
│ LADO DIREITO  (nariz →)    │ TRÁS             │
└────────────────────────────┴──────────────────┘
```

- Cada ponto do avião pega a cor da vista que olha **mais de frente** para ele.
- **As áreas escurecidas no `gabarito.png` são pintadas por outra vista.** Exemplo: a parte de cima da lateral
  da fuselagem do F-22 vem do TOPO, não do LADO. Número ou emblema numa área escura some.
- **Fora das silhuetas é ignorado.**
- **Transparente = pintura de fábrica.** Útil para pintar só uma parte.
- A **cabine** (hachura vermelha) nunca é pintada.
- Faixas que passam de uma vista para outra (do topo para a lateral, por exemplo) precisam aparecer **nas duas
  vistas, na mesma posição**.

## Passo a passo

1. Na IA de imagem, escolha a proporção **3:2 (Foto)**, a mais próxima do gabarito.
2. Anexe **duas imagens**, nesta ordem:
   1. `<aviao>_base_fabrica.png` (o gabarito);
   2. a imagem que vai virar skin.
3. Cole o prompt abaixo, trocando `[AIRCRAFT]` pelo nome do modelo (ex.: `Lockheed Martin F-22 Raptor`).
4. **Alinhar no editor** (obrigatório):
   1. Crie um documento com o tamanho **exato** do gabarito (F-22: **4096 × 2848**), fundo transparente.
   2. Cole o resultado da IA numa camada.
   3. Abra `<aviao>_contorno.png` como camada **por cima** de tudo.
   4. Transforme a camada da IA (escala/mover; Ctrl+T no Photopea) até as silhuetas baterem com o contorno.
      Se uma vista ficou torta ou fora do lugar, recorte e alinhe aquela vista separada.
   5. **Apague ou esconda a camada de contorno** antes de exportar. Se ela for junto, as linhas viram pintura.
   6. Opcional: apague com a borracha o que deve manter a pintura de fábrica. Fica transparente.
   7. Exporte em **PNG, 4096 × 2848**.
5. No painel: **+ Nova skin** → aeronave certa → **Imagem da skin** = este PNG → modelo **Automático**. Ele
   reconhece o gabarito e escolhe "Pintura completa".
6. Confira em 3D girando o avião, principalmente a cauda, as laterais do nariz e a barriga. Se algo saiu do
   lugar, corrija no editor e crie outro projeto com a imagem corrigida.

## Prompt (copie inteiro)

```
The FIRST attached image is a technical paint template of a [AIRCRAFT] fighter jet: six orthographic views of the same aircraft on one sheet (top view, bottom view, left side, front, right side, rear), all at the same scale.
The SECOND attached image is the artwork that must become the aircraft's new livery.

Task: repaint the aircraft in the template using the artwork, and return the SAME template sheet with the new paint.

Strict layout rules (most important):
- Keep the exact same sheet layout, framing and aspect ratio as the first image.
- Do NOT move, resize, rotate, redraw or reshape any of the six aircraft silhouettes. Every outline must stay exactly where it is.
- Paint only INSIDE the aircraft silhouettes. Everything outside the silhouettes must stay plain and empty.
- Do not add any new objects, text, labels, rulers, arrows, frames or backgrounds.

Paint rules:
- Use the artwork's colors and shapes as the livery. Keep the colors faithful; do not invent new colors.
- The livery must be consistent between views: the same part of the aircraft must have the same paint in every view where it appears (e.g. a stripe on the spine appears in the top view and continues on the upper edge of the side views at the same position).
- If the artwork has a logo or emblem, place it large on the vertical tails (side views) and optionally on the upper wings (top view). Do not place logos across the cockpit.
- Keep the cockpit canopy area untouched (gold-tinted glass).
- Flat paint only: no lighting, no shading, no shadows, no reflections, no 3D effects, no perspective. The paint must look like a flat color map on the silhouettes.
- No real air force insignia, national roundels or third-party brand logos.

Output: one image, same layout as the first attached image, high resolution, crisp edges.
```

### Negative prompt (se a IA tiver o campo)

```
perspective, 3D render, shading, shadows, lighting, reflections, moved silhouettes, extra aircraft, missing views, text, labels, watermark, roundel, national insignia, background scenery, blurry edges
```

## Variações úteis (acrescente ao fim do prompt)

| Quero | Acrescente |
| --- | --- |
| Barriga lisa, sem a arte | `Paint the entire bottom view in a flat light grey (#B8BEC4); the artwork goes only on top and side views.` |
| Arte só na cauda, resto em uma cor | `Paint the whole aircraft in the dominant color of the artwork and show the artwork only on the vertical tails in the side views.` |
| Camuflagem a partir da arte | `Turn the artwork into a camouflage pattern of large irregular patches using only its colors, covering all views consistently.` |
| Número de cauda | `Add the number "01" in bold block letters on both side views, on the fuselage near the nose, in a contrasting color.` |

## Erros comuns

| Sintoma no 3D | Causa | Como resolver |
| --- | --- | --- |
| Pintura "escorregada" para fora das asas ou da fuselagem | A IA mexeu nas silhuetas | Alinhar cada vista com o contorno no editor (passo 4) |
| Linhas pretas finas pelo avião | A camada de contorno foi exportada junto | Esconder o contorno antes de exportar |
| Número ou logo sumiu ou ficou lavado | Estava numa área escurecida do gabarito | Mover para uma área clara daquela vista |
| Faixa interrompida na borda da fuselagem | Pintada em uma vista só | Pintar também na vista vizinha, na mesma posição |
| "A imagem não tem a proporção do gabarito" | Exportou em 3:2 ou outro tamanho | Exportar exatamente 4096 × 2848 (F-22) |
| Sombra ou brilho "pintado" no avião | A IA desenhou luz | Pedir de novo reforçando `Flat paint only`, ou apagar no editor |

## Conferência antes de enviar

- [ ] PNG com o tamanho exato do gabarito.
- [ ] Silhuetas alinhadas ao contorno, nas 6 vistas.
- [ ] Camada de contorno escondida na exportação.
- [ ] Logos e números nas áreas claras de cada vista.
- [ ] Faixas contínuas entre vistas vizinhas.
- [ ] Sem insígnia real, bandeira ou marca de terceiros.
