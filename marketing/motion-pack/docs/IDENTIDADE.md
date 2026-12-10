# Identidade para vídeo

## Cores (as mesmas do jogo)

| Uso | Hex |
|-----|-----|
| Fundo | `#0e0e10` |
| Painel | `#1a1a1e` |
| Linha | `#3a3a3e` |
| Texto | `#f5f5f7` |
| Texto secundário | `#8c8c93` |
| Vermelho da marca | `#d11e24` |
| Vermelho de destaque | `#f22e29` |
| Verde de HUD | `#7dffa0` (só em elementos de HUD) |
| Alerta | `#ff8c1e` |

## Tipografia

- **Bebas Neue**: títulos, números, botões. Sempre em caixa alta.
- **Barlow** 500/600/700: textos e chapéus (chapéu em caixa alta com espaçamento largo).

## Formas

Canto cortado em diagonal (superior direito + inferior esquerdo), barra vermelha curta
antes do chapéu, "cauda" vermelha sob o wordmark. Nada de canto arredondado.

## Movimento

- Entrada com a curva `cubic-bezier(0.22, 1, 0.36, 1)`, 12 a 16 quadros.
- Título sobe por trás de máscara, linha a linha.
- Corte entre cenas: varredura vermelha inclinada + whoosh.
- Arte parada sempre com aproximação lenta.

## Som

- Trilha em volume 0,35–0,55; efeitos por cima.
- Corte: `whoosh-rapido`. Título grande: `impacto`. Item de lista: `select`/`confirmation`.
- Fim: `impacto-pesado` + clique.

## Voz

Frases curtas, de comando: "Pilote um caça no navegador", "Travou. Disparou.",
"Não se compra. Se conquista." Fale com um piloto, não com um "usuário".

## Área segura (9:16, 1080×1920)

Texto entre y=230 e y=1490, fora dos 140 px da direita. Guia em
`public/svg/molduras/guia-area-segura.svg`.

## Cuidados

- Não use insígnia, logotipo ou nome de força aérea real. O jogo é um arcade e não tem
  vínculo com nenhum fabricante ou governo.
- Cena com o mapa de São Paulo leva o crédito "© OpenStreetMap contributors · Copernicus DEM".
- Não prometa o que ainda não existe (o mapa Metropolitan está em construção).
