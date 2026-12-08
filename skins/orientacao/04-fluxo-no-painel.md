# Fluxo no painel Ops (aba Skins)

## 0. Ligar o estúdio

No terminal, na pasta do projeto:

```powershell
python skins/server.py
```

Abra o painel (`/ops.html#skins`) com a conta de administrador. Com o estúdio desligado, a aba mostra
"Estúdio desligado" e o comando acima.

## 1. Nova skin

**+ Nova skin** e preencha:

| Campo | O que colocar |
| --- | --- |
| Aeronave | O avião que vai receber a skin. A skin só funciona nele. |
| Nome da skin | O nome que aparece na loja (dá para mudar depois). |
| Modelo de composição | **Automático** (recomendado) ou um modelo fixo. |
| Imagem da skin | A arte (ver [01-tamanhos-e-formatos.md](01-tamanhos-e-formatos.md)). |
| Referência (opcional) | A imagem gerada com [02-prompt-referencia.md](02-prompt-referencia.md), sem fundo. |
| Logo (opcional) | Outra imagem só para o logo. Sem ela, o logo usa a imagem da skin. Com ela, o logo já vem ligado. |

Clique em **Pintar**. Na primeira skin de cada aeronave o estúdio mapeia o modelo, o que leva até 1 minuto. As
seguintes levam de 4 a 11 segundos.

**Baixar gabarito** gera as vistas da aeronave para a pintura completa
([03-prompt-pintura-completa.md](03-prompt-pintura-completa.md)).

## 2. Avaliar em 3D

- **Arraste** a prévia para girar o avião.
- **Comparar com fábrica** alterna entre a skin e a pintura original.
- Cada versão aparece embaixo da prévia, com o status: Em análise, Aprovada ou Reprovada.

| Botão | O que faz |
| --- | --- |
| **Aprovar** | Marca a versão como boa. Só uma versão aprovada pode ser confirmada. |
| **Reprovar** | Marca como ruim (fica acinzentada). |
| **Gerar variação** | Nova versão com outra combinação de cores, giro e escala da estampa. |
| **Observação** | Nota que fica registrada na versão (ex.: "logo maior na deriva"). |

## 3. Ajustar

O painel **Ajustar** parte da versão selecionada. Mude o que quiser e clique em **Gerar com ajustes**. Isso cria
uma nova versão; a anterior não muda.

| Controle | Para quê |
| --- | --- |
| Modelo de composição | Trocar entre Estampa, Dividida, Cor + logo, Faixa e Pintura completa |
| Acabamento da pintura | **Fosco**, **Acetinado** (padrão), **Brilhante** ou **Metálico**: como a tinta reflete a luz no jogo. Muda a prévia na hora, sem repintar. |
| Cor base | Cor principal do avião (os quadradinhos são a paleta da imagem) |
| Linhas de painel | Força das linhas de painel da fábrica sobre a pintura |
| Manter o vidro da cabine | Não pinta o vidro |
| Estampa | Tamanho (m), rotação, opacidade, deslocamento, recolorir, espelhar emendas |
| Barriga | Liga e escolhe a cor da parte de baixo |
| Faixa dorsal | Cor e largura da faixa no dorso |
| Logo | Imagem do logo, locais (deriva, laterais do nariz, asas, barriga), tamanho, rotação, posição, tirar o fundo |

**Cores:** todo campo de cor aceita **qualquer cor** (botão "Qualquer cor" ou código `#rrggbb`), além dos atalhos
"Da imagem" (paleta da skin) e "Básicas". A faixa, por exemplo, pode ter uma cor que não existe na skin.

**Imagem do logo:** em **Logo → Imagem do logo**, escolha "Imagem da skin" ou uma imagem enviada à parte. Use
**+ Outra imagem** para enviar mais uma (até 12 por projeto) e clique em **Gerar com ajustes**.
| Número | Texto (até 4 caracteres), cor, locais e tamanho |

**Desfazer** volta os controles para a versão selecionada.

## 4. Confirmar e publicar

1. Selecione a versão aprovada → **Confirmar versão N**.
2. A gaveta **Publicar na loja** abre:

   | Campo | Regra |
   | --- | --- |
   | Identificador | `skin_` + letras minúsculas, números e `_` (ex.: `skin_f22_selva`). **Não muda depois.** |
   | Nome na loja | De 2 a 40 caracteres |
   | Raridade | Comum, Rara, Épica ou Lendária |
   | Preço (Dashi Coin) | De 0 a 100.000 (0 = grátis) |
   | Na loja | À venda ou fora da loja |

3. **Publicar.** A textura vai para o servidor e a skin entra na loja. Jogadores com o jogo aberto passam a vê-la
   em até 5 minutos.

## 5. Depois de publicada

- **Publicadas na loja:** **Editar** (nome, raridade, preço e acabamento) e **Ligar/Desligar** (tira da loja sem apagar).
- O acabamento publicado é o da versão confirmada; em **Editar** dá para trocar depois (ou voltar ao "Original do modelo").
- **Itens da loja** (menu do painel) lista todos os itens à venda, inclusive as skins publicadas.
- **Trocar a pintura:** abra o projeto, confirme outra versão aprovada e use **Atualizar na loja**. Quem já
  comprou recebe a pintura nova.
- **Projetos no estúdio:** **Abrir** volta ao projeto; **Arquivar** esconde da lista. Os arquivos ficam em
  `skins/data/projects/`.

## No jogo

- **Loja:** a skin aparece com a miniatura e a aeronave dela.
- **Hangar → Pintura:** só depois da compra. Antes disso aparece trancada, com "Na loja"; o clique leva à Loja.
- Em outra aeronave, a skin não aparece.
