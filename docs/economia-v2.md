# Air Force Dashi — Economia v2

Linha de produto que substitui o modelo de [`economia-v1.md`](economia-v1.md) nas decisões de progressão, moeda, loja e passe. O v1 fica como histórico. Em conflito, vale este arquivo.

A frase do jogador:

> Você voa para liberar o caça que quer. Dashi Coin só veste. O passe acompanha o mesmo XP da carreira.

Isto não é uma cópia do Call of Duty. Do COD fica a clareza: o arsenal abre jogando, a moeda premium só compra visual, e o passe usa o XP da partida. Ficam de fora o passe de 100 níveis, a devolução dos pontos do próximo passe, a venda de níveis e o desbloqueio que deixa a arma mais forte.

Números de XP, tamanho de desafio e preço são baseline. A estrutura abaixo não se reabre para enfiar de volta crédito, maestria com atributo ou um segundo XP.

---

## 1. O que o jogador vê

Quatro coisas, e só estas.

| Coisa | O que é | O que não é |
| --- | --- | --- |
| **Aeronave** | Abre com um desafio daquele caça | Não tem preço, nem faixa “elite” |
| **XP** | Uma barra. A patente é o nome do nível | Não se compra e não se gasta |
| **Passe** | Temporada de 8 semanas, enchida por esse mesmo XP | Não tem barra própria |
| **Dashi Coin** | Única moeda. Compra visual | Não compra caça, XP, nível de passe nem desafio |

No topo da interface aparecem a patente (com o XP até a próxima) e o saldo de Dashi Coins. Não existe saldo de créditos.

---

## 2. Princípios

1. Toda aeronave se conquista voando. Nenhuma é exclusiva de quem paga.
2. Dashi Coin não compra vantagem. Pintura, emblema, efeito e moldura não alteram velocidade, manobra, vida, arma ou munição.
3. Derrota não tira nada. Não há carteira para esvaziar, nem reparo, combustível, munição ou manutenção.
4. Cada caça continua com jeito próprio de voar. Isso é o avião, não um nível de poder.
5. Sempre há um objetivo curto (o desafio ativo, a diária, o próximo nível do passe) e um longo (o hangar, a patente, a temporada).
6. Um item tem um caminho só. O que se ganha voando não está à venda. O que se compra não se ganha no mesmo SKU.
7. O cliente nunca concede XP, desbloqueio ou item. O servidor valida a partida e grava o resultado.

---

## 3. O que sai

Estes sistemas do v1 deixam de existir na cara do jogador e nas regras de recompensa.

| Sai | Motivo |
| --- | --- |
| Créditos | A carteira de grind era o jogo paralelo. O caça deixa de ter preço |
| Preço duplo (crédito ou Dashi Coin no mesmo item) | Obrigava o jogador a escolher carteira |
| Faixas Entrada, Intermediária, Avançada, Especializada, Elite | O nome soava como poder |
| Operações semanais | A temporada já é o motivo de voltar |
| Medalha como trilha de prestígio | Quarta porta para a mesma vaidade |
| Maestria com XP próprio | Terceira barra. Se voltar, só como camuflagem (§10) |
| Bônus empilhados no fim da partida (+20, +30, +10…) | O jogador não sabia quanto a partida valeu |
| Multa por abandono | Sem carteira, não há o que debitar |
| Pacote que pula níveis do passe | Um preço só |
| Passe que devolve Dashi Coins | A frota e a loja não sustentam esse ciclo |
| Conversão de Dashi Coin em qualquer outra moeda | Não há outra moeda |

A pasta de geração no hangar (3ª, 4ª, 4.5, 5ª, especial) pode continuar. É organização de catálogo, não escada de preço.

---

## 4. Aeronaves

### Começo

Na primeira sessão o jogador escolhe **uma** aeronave e voa. A escolha inicial é entre F-22 e F-15. A outra entra na lista como qualquer caça: um desafio curto, sem preço.

Não existe hangar vazio e não existe “segunda aeronave por 8.000”.

### O desafio

Cada aeronave bloqueada tem **um** objetivo, escrito numa frase, num modo solo que já existe.

| Regra | Definição |
| --- | --- |
| Quem voa | Um caça que o jogador já possui. O caça bloqueado não é exigido para se desbloquear |
| Onde | Checkpoint, Anti-Drone, Tiro ao Alvo ou Ataque. Voo Livre não conta. Team vs Time não é obrigatório e não conta para desafio |
| Quantos ativos | Um por vez. O hangar mostra o requisito de todos; só o marcado avança |
| Trocar o alvo | O progresso já feito permanece |
| Partida que conta | Concluída: vitória, derrota ou tempo esgotado. Abandono não avança |
| Teto por partida | Abates, acertos ou alvos de solo avançam no máximo **10** por partida. “Concluir partida” avança **1** |
| Atalho | Dashi Coin, passe e loja não completam desafio e não entregam aeronave |
| Autoridade | O servidor conta, com o id da partida. Reenviar o mesmo resultado não conta de novo |

Quem quer o Gripen faz o desafio do Gripen. Não junta uma bolsa até uma faixa maior.

### Tamanho

Um caça específico cabe em uma a quatro sessões. A frota inteira é a meta longa. Não há desafio de doze semanas.

| Tipo | Forma | Piso real |
| --- | --- | --- |
| Curto | 4 a 8 partidas concluídas | 4 a 8 partidas |
| Médio | 20 a 40 abates ou acertos | 2 a 4 partidas no teto de 10, mais se o desempenho for baixo |

### Baseline da frota

Ajuste fino depois de gente jogando. A estrutura (um objetivo, um modo, um contador) fica.

| Aeronave | Desafio | Meta | Modo |
| --- | --- | --- | --- |
| F-22 ou F-15, a não escolhida | Conclua partidas solo | 4 | qualquer solo |
| F-16 | Conclua checkpoints | 6 | Checkpoint |
| F-4 | Conclua sessões de tiro | 5 | Tiro ao Alvo |
| Gripen | Derrube drones | 20 | Anti-Drone |
| Mirage 2000 | Acerte alvos | 20 | Tiro ao Alvo |
| F-14 | Acerte alvos | 25 | Tiro ao Alvo |
| F/A-18 | Destrua alvos no solo | 25 | Ataque |
| Typhoon | Conclua checkpoints | 8 | Checkpoint |
| Rafale | Derrube drones | 30 | Anti-Drone |
| F-2 | Conclua ataques | 8 | Ataque |
| MiG-29 | Conclua partidas anti-drone | 8 | Anti-Drone |
| Su-35 | Destrua alvos no solo | 30 | Ataque |
| F-35 | Acerte alvos | 40 | Tiro ao Alvo |
| MiG-35 | Derrube drones | 35 | Anti-Drone |
| Su-34 | Destrua alvos no solo | 30 | Ataque |
| A-10 | Destrua alvos no solo | 40 | Ataque |
| U-2 | Conclua checkpoints | 10 | Checkpoint |
| Su-57 | Conclua partidas anti-drone | 10 | Anti-Drone |
| YF-23 | Acerte alvos | 40 | Tiro ao Alvo |
| B-2 | Conclua ataques | 12 | Ataque |

Ao desbloquear, o jogador ganha o caça e uma marca visual daquela conquista (emblema ou pintura simples). Essa marca não é o item da loja.

### Hangar

O cartão do caça bloqueado mostra nome, silhueta, uma linha de identidade de voo e o progresso (`Gripen · 14/30 drones`). Não mostra preço, raridade de poder nem “faltam créditos”.

---

## 5. XP e patente

Uma fonte só. A mesma partida soma na carreira e no passe.

### Quanto a partida paga

Número único, sem bônus de desempenho, de dano zero ou de objetivo secundário. O desafio já é o lugar do desempenho.

| Modo | Concluída | Derrota com participação | Abandono | Voo Livre |
| --- | --- | --- | --- | --- |
| Checkpoint | 100 | 40 | 0 | — |
| Anti-Drone | 120 | 40 | 0 | — |
| Tiro ao Alvo | 100 | 40 | 0 | — |
| Ataque | 120 | 40 | 0 | — |
| Team vs Time | 120 | 50, se ficou até o fim | 0 | — |
| Voo Livre | 0 | 0 | 0 | 0 |

“Ficou até o fim” no TvT é derrota, tempo esgotado ou vitória do outro time. Sair no meio não paga.

### Diária

Uma tarefa, no próprio passe: **conclua 2 partidas** no dia. Feito isso, **+200 XP** uma vez. Esse XP entra na carreira e no passe.

Não há quadro de três desafios, não há recompensa em moeda e não há semanal.

### Carreira

O XP de carreira é vitalício. A curva abaixo é a do v1 e continua valendo para a patente. O passe não usa esta curva: usa a barra plana da temporada (§6).

| Faixa de nível | XP por nível |
| --- | --- |
| 1–10 | 500 |
| 11–20 | 800 |
| 21–30 | 1.200 |
| 31–40 | 1.600 |
| 41–50 | 2.000 |
| 51–60 | 2.500 |
| 61–70 | 3.000 |
| 71–80 | 3.500 |
| 81–90 | 4.000 |
| 91–100 | 5.000 |

A patente é rótulo do nível. Não tem XP separado, não entra no matchmaking e não se compra.

| Patente | Níveis |
| --- | --- |
| Cadete | 1–4 |
| Aspirante | 5–9 |
| Segundo-Tenente | 10–14 |
| Primeiro-Tenente | 15–19 |
| Capitão | 20–29 |
| Major | 30–39 |
| Tenente-Coronel | 40–49 |
| Coronel | 50–59 |
| General | 60–79 |
| General de Elite | 80–100 |

---

## 6. Passe

Temporada de **8 semanas**, **30 níveis**, **400 XP de temporada por nível** (12.000 XP para fechar).

O XP de temporada é o mesmo XP ganho nas partidas e na diária, contado só dentro da janela da temporada. Ao virar a temporada, a barra do passe zera. A carreira não zera.

### Quem fecha

Premissa de ajuste, não obrigação: cerca de 3 partidas em 5 dias por semana, mais a diária, fecha os 30 níveis dentro das 8 semanas. Quem joga só no fim de semana avança e não completa tudo. Não há evento de “XP dobrado” nesta versão.

### Trilhas

| Trilha | Preço | Entrega |
| --- | --- | --- |
| Grátis | — | Visual comum. Seis marcos nos níveis 5, 10, 15, 20, 25 e 30 (título, emblema ou pintura simples). Nos outros níveis, um cosmético pequeno ou nada |
| Paga | Um produto | Visual que a trilha grátis e o desafio de caça não entregam |

O produto pago custa **R$ 24,90** ou **800 Dashi Coins**, a mesma compra, uma vez por temporada. Quem já tem moeda pode usar a moeda. Comprar o passe não dá moeda de volta, não dá nível adiantado e não dá aeronave.

Nenhum nível, grátis ou pago, entrega caça, atributo, munição, XP extra permanente ou moeda.

### Fim de temporada

Itens já recebidos ficam na conta. Nível não comprado se perde. A próxima temporada é outro passe, outro conjunto visual, o mesmo preço cheio.

---

## 7. Dashi Coin e loja

Única moeda. Entra com dinheiro. Sai em visual.

### Pacotes

Tabela sugerida, herdada do v1. Imposto e taxa de plataforma entram na conta antes de publicar preço.

| Pacote | Preço |
| --- | --- |
| 100 DC | R$ 4,90 |
| 250 DC | R$ 9,90 |
| 600 DC | R$ 19,90 |
| 1.500 DC | R$ 39,90 |
| 3.500 DC | R$ 79,90 |

Oferta única de boas-vindas pode continuar, desde que entregue só Dashi Coins.

### O que a loja vende

Pintura, emblema, decalque, efeito, moldura, decoração de hangar, pacote desses itens, e o passe.

Oferta do dia é desconto rotativo em item **desta** loja, pago em Dashi Coin. Não mistura outra moeda.

### O que a loja não vende

- Aeronave, desbloqueio de aeronave ou progresso de desafio
- Arma, munição, vida, velocidade, manobra
- XP, patente, nível de passe
- A pintura ou o emblema que o desafio do caça e a trilha grátis já entregam
- O mesmo item em dois preços

Um skin de loja e um skin de desafio são itens diferentes, com nomes diferentes.

### Abas

Ofertas, catálogo e passe. A aba de créditos some.

---

## 8. Fim da partida

A tela mostra só o que aconteceu naquela partida, cada coisa na própria linha.

```
+120 XP
Gripen · 14/30 drones
Passe · nível 12
Diária · +200 XP
```

Sem crédito, sem “bônus de excelência”, sem maestria. Se o desafio ativo não andou, a linha do caça não aparece. Se o passe não subiu de nível, a linha do passe não aparece.

---

## 9. Anti-farm

- Partida abandonada não dá XP nem progresso.
- Voo Livre não dá XP nem progresso.
- O teto de 10 eventos por partida impede um único voo de fechar um desafio médio.
- O id da partida torna o relatório idempotente.
- Repetição automatizada não acumula. A mesma proteção de resultado validado pelo servidor do v1 continua valendo.
- Diária paga uma vez por dia de calendário (UTC), depois de duas partidas que já tenham qualificado para XP.

---

## 10. Maestria, se um dia voltar

Fora desta versão. Não há barra de maestria, nível de maestria nem recompensa de crédito por usar o mesmo caça.

Se voltar, o modelo é o da camuflagem por desafio: uma escada visual daquele caça, concluída voando, sem efeito em velocidade, míssil, canhão ou vida. Essas camuflagens não entram na loja.

Até lá, a identidade longa de cada caça é o emblema de desbloqueio e o tempo de voo, não um sistema paralelo.

---

## 11. Telas

| Tela | Mostra | Não mostra |
| --- | --- | --- |
| Topo | Patente, XP até a próxima, Dashi Coins | Créditos |
| Hangar | Desafio, progresso, caça já liberado | Preço, faixa de poder |
| Carreira | Uma barra, nome da patente, próxima patente | XP de maestria, medalha, semanal |
| Passe | Barra da temporada, duas trilhas, um botão de compra, a diária | Nível avulso, “devolve 800 DC” |
| Loja | Ofertas em DC, catálogo em DC, passe | Aba de créditos, item com dois preços |
| Resultado | XP, linha do desafio, linha do passe, diária se fechou | Pilha de bônus |

---

## 12. Fora desta linha

- Passe de 100 níveis e passe que financia o próximo
- Venda de nível
- Acessório que muda o combate e se desbloqueia por nível de arma
- Evento com moeda própria. Um evento futuro, se existir, é um desafio temporário de visual ou de caça, com começo e fim, usando as mesmas regras da §4
- Assinatura VIP
- Qualquer pay-to-win, inclusive skin que entregue arma melhor “de brinde”

---

## 13. Baseline

| Parâmetro | Definição |
| --- | --- |
| Moeda | Dashi Coins |
| Progressão de caça | Um desafio por aeronave, um ativo por vez |
| Primeira aeronave | Escolha entre F-22 e F-15 |
| XP de partida | 100 ou 120; derrota com participação 40 ou 50; abandono 0 |
| Diária | 2 partidas, +200 XP, uma vez por dia |
| Semanal, crédito, medalha, maestria | Fora |
| Patente | Nome do nível de carreira |
| Temporada | 8 semanas, 30 níveis, 400 XP por nível |
| Passe pago | R$ 24,90 ou 800 DC, uma compra |
| Pay-to-win | Não |
