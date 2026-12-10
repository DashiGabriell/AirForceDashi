# Gravações de partida

> **Antes de publicar o V04:** as cenas de São Paulo usam a arte do card do mapa, que é
> uma ilustração e não a imagem do jogo. Grave `sao-paulo.mp4` para o vídeo mostrar o que
> o jogador vai ver. O mesmo vale para as artes de modo no V02.

Os vídeos já saem completos com as artes e telas do jogo. Com gameplay real eles ficam
muito mais fortes: salve os clipes em `public/clips/` com **exatamente** estes nomes e
renderize de novo; a cena troca a imagem pelo clipe sozinha.

| Arquivo | O que gravar | Mínimo | Entra em |
|---------|--------------|--------|----------|
| `sao-paulo.mp4` | rasante sobre pontos conhecidos | 5 s | V01, V04 |
| `modo-checkpoint.mp4` | atravessando 2 ou 3 anéis | 5 s | V02 |
| `modo-anti-drone.mp4` | derrubando drones | 5 s | V02 |
| `modo-tiro-ao-alvo.mp4` | trava e disparo | 5 s | V02 |
| `modo-ataque.mp4` | míssil acertando alvo no solo | 5 s | V02 |
| `modo-time-vs-time.mp4` | dogfight com outros jatos | 5 s | V02 |
| `modo-voo-livre.mp4` | passagem bonita, sem pressa | 5 s | V02 |
| `abate.mp4` | já copiado do protótipo `tools/video` (vertical 1080×1920) | 11 s | V05 |

## Como gravar

1. No painel Ops, libere a gravação de partida para o seu piloto.
2. Gráficos em **Ultra**, janela em tela cheia.
3. Prefira **sem HUD**. O vertical corta as laterais: deixe a ação no centro.
4. Comece o clipe já na ação (o primeiro segundo é o que aparece).
5. Se sair em WebM, converta:

```powershell
ffmpeg -i entrada.webm -c:v libx264 -crf 18 -r 30 -an public/clips/sao-paulo.mp4
```

Estes clipes não vão para o Git (são pesados).

## Telas

As telas em `public/shots/` vêm do README do jogo (1600×900). A de HUD foi capturada em
qualidade baixa; uma captura nova em Ultra, salva como `public/shots/hud.jpg` no mesmo
enquadramento, melhora o V01 e o V07. Atenção: `npm run assets` sobrescreve essa pasta.
