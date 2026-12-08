# Prompt: imagem de referência (aeronave em 3 poses)

Use numa IA de imagem para gerar uma prévia de como a skin deve ficar. A imagem gerada vai no campo
**Referência (opcional)** da gaveta **Nova skin**.

> O estúdio usa a referência **só para tirar as cores** (paleta). A posição do desenho vem do modelo de
> composição escolhido. A cor que mais aparece vira a cor base, por isso o fundo precisa sair (veja o passo 4).

## Passo a passo

1. Abra a IA de imagem e escolha a proporção **16:9 (Widescreen)**.
2. **Anexe a imagem da skin**, a mesma que você vai enviar no painel.
3. Cole o prompt abaixo, trocando `[AIRCRAFT]` pelo nome do modelo:

   | Aeronave do jogo | Texto para `[AIRCRAFT]` |
   | --- | --- |
   | F-22 Raptor | `Lockheed Martin F-22 Raptor` |
   | F-15 Eagle | `McDonnell Douglas F-15 Eagle` |
   | F-16 Fighting Falcon | `General Dynamics F-16 Fighting Falcon` |
   | F/A-18F Super Hornet | `Boeing F/A-18F Super Hornet` |
   | Eurofighter Typhoon | `Eurofighter Typhoon` |
   | Rafale M | `Dassault Rafale M` |
   | Su-35 | `Sukhoi Su-35` |
   | F-35 Lightning II | `Lockheed Martin F-35 Lightning II` |
   | Outras | o nome completo, com fabricante |

4. Gere, escolha a melhor e **tire o fundo** (remove.bg ou a borracha mágica de qualquer editor). Salve em PNG.
   Sem ferramenta, ao menos recorte bem justo no avião.
5. No painel: **+ Nova skin** → imagem da skin em "Imagem da skin" e este PNG em "Referência (opcional)".

## Prompt (copie inteiro)

```
Use the attached image as the livery/paint scheme for a [AIRCRAFT] fighter jet.
Create a clean aircraft livery reference sheet showing the SAME aircraft with this livery applied, in exactly three views, all at the same scale and evenly spaced:
1) left side profile (pure side view, nose pointing left),
2) top-down planform view (seen directly from above, nose pointing up),
3) three-quarter front view from slightly above.

Livery rules:
- Apply the attached artwork as real paint on the airframe, wrapping around the fuselage, wings, vertical tails and intakes, following the panel lines.
- Keep the colors of the attached image faithful; do not invent new colors.
- The artwork must be continuous and consistent between the three views (same pattern position on the same parts).
- Logos or emblems from the attached image go on the vertical tails and on the fuselage sides near the nose.
- Keep the cockpit canopy as gold-tinted glass, unpainted.

Style and framing:
- Realistic 3D render, soft even studio lighting, no dramatic shadows, no reflections of the environment.
- Landing gear retracted, no weapons, no pilot visible, no smoke or afterburner.
- Plain solid flat white background, no floor, no sky, no gradient, no text, no labels, no watermarks.
- No real air force insignia, national roundels or third-party brand logos.
- The aircraft must fill most of the frame. Wide 16:9 image, high resolution.
```

### Negative prompt (se a IA tiver o campo)

```
sky, clouds, ground, runway, gradient background, text, letters, watermark, roundel, national insignia, weapons, missiles, people, pilot, blurry, cropped aircraft, extra aircraft, distorted wings
```

## Variações úteis (acrescente ao fim do prompt)

| Quero | Acrescente |
| --- | --- |
| Barriga clara, estilo camuflagem real | `Paint the underside in a light neutral grey; the artwork only on the upper surfaces.` |
| Logo grande só na cauda | `Show the emblem large on both vertical tails only; the rest of the aircraft in the dominant color of the image.` |
| Faixa e número de cauda | `Add a bold stripe along the spine and the tail number "01" on the fuselage sides.` |
| Acabamento fosco | `Matte paint finish, no gloss.` |
| Acabamento brilhante | `Glossy paint finish with subtle clear coat highlights.` |

## Conferência antes de usar

- [ ] As três vistas são do **mesmo** avião, com a mesma pintura.
- [ ] As cores batem com a imagem da skin.
- [ ] Sem texto, marca d'água ou insígnia real.
- [ ] Fundo removido ou recorte bem justo.
