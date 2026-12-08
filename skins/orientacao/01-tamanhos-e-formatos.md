# Tamanhos e formatos

O estúdio decide sozinho como pintar pela imagem que recebe:

| A imagem que você envia | O estúdio usa o modelo |
| --- | --- |
| Tem a proporção exata do gabarito da aeronave | **Pintura completa** |
| PNG com fundo transparente | **Cor + logo** |
| Qualquer outra imagem | **Estampa** |

Você pode trocar o modelo depois, no painel **Ajustar**.

---

## 1. Estampa / padrão

Modelos **Estampa** (cobre o avião todo) e **Dividida** (estampa em cima, barriga lisa).

- **Tamanho:** 2048 × 2048 px, quadrada. Mínimo recomendado: 1024 × 1024.
- **Formato:** PNG ou JPG.
- **Fundo:** a imagem inteira vira a estampa; não existe fundo.
- **Na IA de imagem:** proporção **1:1**.
- **Funciona melhor:**
  - padrão contínuo, que repete sem emenda: camuflagem, textura, grafismo, fibra de carbono, manchas, listras;
  - cores fortes e áreas grandes, porque o avião é visto de longe.
- **Evite:**
  - texto, rostos e personagens: a estampa é repetida, girada e cortada, então eles aparecem pela metade e duplicados;
  - detalhes muito finos (menos de 4 px), que somem.
- **No ajuste:** tamanho da estampa em metros, rotação, opacidade, deslocamento, "recolorir com a paleta" e
  "espelhar emendas" (deixa ligado para esconder a emenda).

## 2. Logo / emblema

Modelos **Cor + logo** e **Faixa** (cor, faixa dorsal, logo e número).

- **Tamanho:** 1024 a 2048 px no lado maior, com margem pequena (~5%) em volta do desenho.
- **Formato:** **PNG com fundo transparente** (o melhor caso).
- **Sem transparência:** use **um fundo liso de uma única cor**, bem diferente das cores do logo, sem degradê,
  sombra ou textura. O estúdio remove o fundo pela cor dos cantos, com a opção "Tirar o fundo da imagem".
- **Na IA de imagem:** proporção **1:1**.
- **Funciona melhor:** silhueta forte, poucas cores, traço grosso.
- **Onde aparece:** deriva (cauda), laterais do nariz, asas por cima e barriga. Você escolhe os locais no painel.
- **A cor do avião** sai das cores do próprio logo. Para escolher outra, mande uma referência ou troque no ajuste.
- **Logo diferente da skin:** envie a estampa em "Imagem da skin" e o logo em "Logo (opcional)" (ou depois, em
  Ajustar → Logo → **+ Outra imagem**). Cada um segue as regras da sua seção.

## 3. Pintura completa (gabarito de vistas)

O avião inteiro pintado à mão, vista por vista. Detalhes em
[03-prompt-pintura-completa.md](03-prompt-pintura-completa.md).

- **Tamanho:** **exatamente** o do gabarito da aeronave. F-22: **4096 × 2848 px**. Outro tamanho só é aceito
  se a proporção for idêntica; a tolerância é de 1%, e um 3:2 (1,5) não passa no F-22 (1,438).
- **Formato:** **PNG**. JPG perde nitidez nas bordas.
- **Transparência:** pixel transparente = **mantém a pintura de fábrica** naquele ponto.
- **Arquivo base:** no painel, **+ Nova skin → Baixar gabarito**. Pinte sobre o `base_fabrica` (as vistas com a
  pintura atual) e use o `contorno` como camada guia por cima.
- **Nenhuma proporção da IA serve direto.** Gere em **3:2** e ajuste para o tamanho exato num editor (passo a
  passo no guia 03).

### Layout do gabarito do F-22 (4096 × 2848, 207 px por metro)

| Vista | Posição (x, y) | Tamanho (L × A) | Nariz para |
| --- | --- | --- | --- |
| TOPO (visto de cima) | 124, 211 | 1862 × 1282 | direita → |
| BAIXO (visto de baixo) | 2110, 211 | 1862 × 1282 | direita → |
| LADO ESQUERDO | 124, 1704 | 1862 × 401 | ← esquerda |
| FRENTE | 2110, 1704 | 1282 × 401 | (de frente) |
| LADO DIREITO | 124, 2316 | 1862 × 401 | direita → |
| TRÁS | 2110, 2316 | 1282 × 401 | (de trás) |

Para outras aeronaves, o tamanho e as posições vêm no `<aviao>_layout.json` que acompanha o gabarito.

## 4. Referência (opcional)

A imagem "como eu quero que fique", gerada com [02-prompt-referencia.md](02-prompt-referencia.md).

- **Tamanho:** qualquer um. O estúdio reduz para até 2048 px.
- **Na IA de imagem:** proporção **16:9**.
- **Importante:** o estúdio usa a referência **só para as cores**, e a **cor que mais aparece vira a cor base do
  avião**. Ele ainda não tira o fundo da referência. Então:
  - recorte bem justo no avião, ou tire o fundo (ex.: remove.bg) e salve em PNG;
  - fundo de céu ou de chão vira a cor da skin. Evite.

## Limites gerais

| Item | Limite |
| --- | --- |
| Formatos | PNG, JPG, WebP |
| Arquivo no painel | até 24 MB |
| Maior lado usado | 2048 px (o gabarito é usado no tamanho original) |
| Textura final no jogo | 2048 × 2048 (WebP) |
| Proibido | insígnias reais de forças aéreas, bandeiras nacionais como cocar, logos de marcas de terceiros |
