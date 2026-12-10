---
name: aeronave-meshy
description: Troca o modelo 3D de uma aeronave do jogo por um GLB gerado no Meshy AI — orienta, escala, gera LODs, comprime, mede os bocais, ajusta NOZZLES/EXHAUST_NOZZLES e testa em voo (inclusive chamas). Use quando o usuário entregar um GLB do Meshy (ou de outra fonte) para substituir uma aeronave, ou pedir para "aplicar o próximo modelo".
---

# Aeronave do Meshy → jogo

Pipeline validado no F-22 (commit `56b83ff`). Responda em pt-BR.

**Blender:** `C:\Program Files\Blender Foundation\Blender 5.2\blender.exe` (fora do PATH; roda em
`--background`, ninguém precisa abrir a janela).
**Scripts:** `.claude/skills/aeronave-meshy/scripts/` → `prepare.py` (Blender) e `measure.js` (Node).
**Trabalho temporário:** sempre no scratchpad da sessão, nunca no repositório.

## 0. Antes de gerar no Meshy (orientar o usuário)

- **Image to 3D** com várias vistas (frente, lado e topo), **simetria ligada**, topologia em **triângulos**.
- **Remesh no Meshy para cerca de 3.000 triângulos.** Esse é o LOD0. O F-22 ficou ótimo com 3 mil.
- Texturas PBR (cor, normal, metal/rugosidade). Peça **sem marcações** (números de cauda, insígnias),
  porque elas ficam por baixo de qualquer skin e copiam marcas reais.
- Exportar **GLB**. Lembrar: no plano gratuito do Meshy os modelos saem como CC BY 4.0; no pago o direito é do usuário.

## 1. Inspecionar

Copie o GLB para uma pasta própria no scratchpad (`in/`). Rode `prepare.py` (passo 2): ele já imprime
triângulos e orientação. Sinais de alerta: mais de uma malha (o script junta), textura de 8192
(normal no Meshy, o script reduz), triângulos muito acima de 3 mil (pedir um novo remesh).

## 2. Preparar (orientar, escalar, gerar LODs e exportar)

```bash
BL="/c/Program Files/Blender Foundation/Blender 5.2/blender.exe"
K="C:/Users/Gabriell/Documents/AirForceDashi/.claude/skills/aeronave-meshy/scripts"
"$BL" --background --python "$K/prepare.py" -- "<scratch>/in/x.glb" "<scratch>/out/x" <nome> 2>&1 | grep -E "ORIENT|^LOD|PRONTO|AVISO|Error"
```

Opções: `--nose auto|+x|-x|+y|-y` (eixo do Blender, padrão `auto`), `--lod1 1200`, `--lod2 400`, `--tex 2048`.

O script faz o seguinte:
- **Orientação:** detecta o nariz (a ponta mais estreita) e gira para o padrão do jogo: fuselagem em Z,
  nariz em +Z no glTF, comprimento 9. **O Meshy exporta com a fuselagem em X.** Sem esse giro, o avião
  voa de lado (foi o primeiro bug do F-22).
- **LODs:** LOD0 sem alteração, LOD1 e LOD2 reduzidos com Decimate. Texturas de 2048/1024/512 em JPEG.
- **Vistas:** renderiza `preview/` (tres_quartos, topo, traseira, lado). **Abra as imagens com Read e
  confira** o nariz, a cabine para cima e se há partes derretidas ou assimétricas.

Armadilha conhecida: o importador glTF do Blender usa quatérnio, então `rotation_euler` só funciona
depois de `rotation_mode = "XYZ"`. O script já trata isso.

Se o `auto` errar (comum no A-10, B-2 e U-2, em que a envergadura é maior que o comprimento), refaça com `--nose`.

## 3. Medir no referencial do jogo

```bash
node "$K/measure.js" "<scratch>/out/x/<nome>_lod0.glb"
```

- Precisa imprimir **`OK: nariz em -Z`**. Se aparecer `ERRO`, inverta o `--nose` e repita o passo 2.
  O jogo (`alignAirframe` em `JetModel.ts`) decide o giro de 180° pela média de Z dos vértices, e o
  measure.js imita exatamente essa regra.
- A tabela por fatia de X mostra a traseira. Os **"vales" de z_traseiro** perto do centro são as saídas
  dos bocais. No F-22: x = ±0,3, z = 3,43, y ≈ -0,48. Bocal único: vale em x = 0.

## 4. Instalar no jogo

1. Copie `<nome>_lod0.glb` para `apps/web/public/models/<arquivo>_game.glb`. O nome sai da tabela
   `*_MODEL_URL` em `packages/game-render/src/jet/JetModel.ts`. O original fica no git.
2. Em `JetModel.ts`, na tabela **`NOZZLES`**: use as coordenadas do passo 3 e coloque **`builtIn: true`**
   (o modelo do Meshy já tem bocais; sem isso o jogo desenha cilindros pretos por cima).
   Exemplo: `[Aircraft.F22_RAPTOR]: { twin: true, x: 0.3, y: -0.48, z: 3.45, builtIn: true }`
3. Em `packages/game-render/src/jet/ExhaustFx.ts`, na tabela **`EXHAUST_NOZZLES`**: as mesmas coordenadas.
   Use z um pouco atrás da saída (+0,02). Sem esse ajuste, as chamas ficam soltas atrás do avião ou
   escondidas dentro da fuselagem.

## 5. Verificar

```bash
cd packages/game-render && npx tsc --noEmit -p . && npx vitest run
```

No jogo (painel do navegador, `preview_start` com os nomes `api`, `game-server` e `web` do launch.json):
1. **Recarregue a página.** O GLB e o código não se atualizam sozinhos.
2. Abra **Hangar → Equipar** e confira o modelo girando, sem cilindros na traseira.
3. Abra **Jogar → PLAY → Decolar** e confira o avião de costas para a câmera, com as asas niveladas.
4. Ligue o **pós-combustor** por script e tire um screenshot. A chama precisa sair dos bocais:
   ```js
   for (const t of [window, document, document.body]) t.dispatchEvent(new KeyboardEvent('keydown',{key:'Shift',code:'ShiftLeft',bubbles:true}))
   ```
   Depois envie o `keyup` e pressione Escape para pausar.
5. Se o usuário não estiver logado no painel, **peça para ele logar**. Não crie conta nem entre como convidado.
6. **Aeronave bloqueada na conta** (quase todas): não mexa no progresso. Crie uma página temporária
   `apps/web/_jettest.html` + `_jettest.ts` que use `attachFlightJet` e `ExhaustFx` com uma câmera própria
   (de trás e de 3/4, hash `#ab` para o pós-combustor), confira e **apague os dois arquivos**.

## 6. Commit

Faça commit só dos arquivos deste trabalho (o GLB, `JetModel.ts` e `ExhaustFx.ts`); o repositório costuma ter
outras alterações em andamento. Padrão de emoji do projeto: `✨ feat:` para modelo novo, `🐛 fix:` para correção.
Mensagem em pt-BR. Exemplo: `✨ feat: <Aeronave> nova gerada no Meshy — 3k tris, bocais próprios`.

## Ainda fora do pipeline (não prometa como pronto)

- **LOD1/LOD2:** são gerados, mas o jogo ainda não troca de LOD por distância. Guarde os arquivos; quando o
  sistema de LOD existir, eles entram.
- **Superfícies de controle** (ailerons, profundor, leme, flaps, canards, airbrake): o Meshy entrega uma
  peça só. Recortar, colocar o pivô na dobradiça e criar ossos rígidos com nomes padronizados
  (`aileron_L`, `rudder`...) exige trabalho visual no Blender.
- **Skins:** as de textura inteira usam a skill `skin-textura`, que trabalha sobre o UV do Meshy como ele vem.
  **Ao trocar o modelo de uma aeronave, refaça o gabarito, apague o cache do estúdio (`skins/data/cache/<id>/`) e
  repinte as skins dela no painel Ops (aba Skins)**: a textura publicada só serve no UV do modelo antigo.
- **Marcações pintadas na textura** (ex.: "FF" no F-22 atual): precisam ser apagadas ou o modelo gerado de novo sem elas.
