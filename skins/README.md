# Estúdio de skins

Pinta aeronaves do Air Force Dashi a partir de uma imagem, sem Blender e sem IA. A interface fica no painel de
operações, na aba **Skins** (`/ops.html#skins`). Este diretório é a parte em Python que faz a pintura.

## Rodar

```powershell
python skins/server.py
```

- Endereço: `http://127.0.0.1:8790`. Para outra porta, use `SKINS_PORT`. No painel, use `VITE_SKINS_URL`.
- Requer Python 3.10+ com `numpy` e `Pillow`.
- Os modelos vêm de `apps/web/public/models/*_game.glb`.

## Fluxo

1. Aeronave + imagem (+ referência opcional, usada só para a paleta).
2. O estúdio escolhe a composição e pinta a primeira versão:
   - **Estampa**: a imagem cobre o avião todo.
   - **Dividida**: estampa em cima, barriga lisa.
   - **Cor + logo**: cor lisa e a imagem como logo.
   - **Faixa**: cor, faixa dorsal, logo e número.
   - **Gabarito**: pintura completa feita sobre as vistas.
3. No painel, para cada versão: ver em 3D, aprovar, reprovar, gerar variação ou ajustar.
4. Confirmar uma versão aprovada, definir nome, raridade e preço, e publicar.
5. A publicação envia a textura para a API, que grava no Storage e na tabela `afd_skins`.

## Pastas

| Caminho | O quê |
| --- | --- |
| `engine/skin_tool.py` | Projeção das vistas, gabarito e prévias (também funciona por linha de comando). |
| `engine/compose.py` | Compositor das camadas e cache da geometria por aeronave. |
| `server.py` | API HTTP local usada pelo painel. |
| `data/` | Projetos, cache e gabaritos. Fica fora do git. |

Arquivar um projeto no painel só o esconde da lista; os arquivos continuam em `data/projects/<id>/`.
