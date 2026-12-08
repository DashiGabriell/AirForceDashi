# Orientações para criar skins

Guias para preparar as imagens que vão para o estúdio de skins: painel Ops → aba **Skins** → **+ Nova skin**.

| Arquivo | Quando usar |
| --- | --- |
| [01-tamanhos-e-formatos.md](01-tamanhos-e-formatos.md) | Antes de qualquer skin: tamanho, formato e fundo de cada tipo de imagem. |
| [02-prompt-referencia.md](02-prompt-referencia.md) | Gerar numa IA de imagem a **referência** (a aeronave em 3 poses com a skin). |
| [03-prompt-pintura-completa.md](03-prompt-pintura-completa.md) | Transformar uma imagem em **pintura completa** sobre o gabarito de vistas. |
| [04-fluxo-no-painel.md](04-fluxo-no-painel.md) | Passo a passo no painel: enviar, aprovar, ajustar, confirmar e publicar. |

## Resumo rápido

- **Estampa ou padrão:** quadrada, 2048 × 2048, PNG ou JPG.
- **Logo ou emblema:** PNG com fundo transparente, de 1024 a 2048 px no lado maior.
- **Pintura completa:** exatamente o tamanho do gabarito da aeronave (F-22: 4096 × 2848), em PNG.
- **Referência:** opcional. O estúdio usa só as cores dela, então recorte justo no avião ou tire o fundo.
- **Formatos aceitos:** PNG, JPG ou WebP, até 24 MB.

Antes de começar, rode o estúdio com `python skins/server.py`. O painel avisa se ele estiver desligado.
