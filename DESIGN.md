---
name: "WhatsApp + Claude"
description: "Painel de partidas de palhetas: palhetas pretas numa moldura pintada de azul-petróleo, com lâmpada âmbar."
colors:
  teal: "#0e5a63"
  teal-deep: "#0a434a"
  rail: "#072f35"
  flap: "#0c0c0e"
  flap-top: "#1c1d21"
  flap-bottom: "#111215"
  ink: "#f3f4f2"
  ink-2: "#c4e0e3"
  label: "#a9b8ba"
  amber: "#ffb000"
  risk: "#f0625a"
typography:
  display:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "calc(var(--cw) * 1.3)"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0"
  headline:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "clamp(2.1rem, 4.6vw, 3.6rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "0.03em"
  title:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "clamp(1.35rem, 2.2vw, 1.75rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "0.04em"
  body:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0.12em"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace"
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: 1.7
rounded:
  tag: "2px"
  control: "3px"
  box: "4px"
  board: "8px"
spacing:
  pad: "clamp(1rem, 3.4vw, 3rem)"
  in: "clamp(0.7rem, 1.6cqw, 1.4rem)"
components:
  flap-cell:
    backgroundColor: "{colors.flap-top}"
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    width: "var(--cw)"
    height: "calc(var(--cw) * 1.62)"
  board:
    backgroundColor: "{colors.flap}"
    textColor: "{colors.ink}"
    rounded: "{rounded.board}"
    padding: "{spacing.in}"
  button-primary:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.flap}"
    rounded: "{rounded.control}"
    padding: "0 1.35rem"
    height: "2.9rem"
  button-primary-hover:
    backgroundColor: "#ffc233"
  button-primary-done:
    backgroundColor: "{colors.ink}"
  button-secondary:
    backgroundColor: "#17181b"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 1.35rem"
    height: "2.9rem"
  button-secondary-hover:
    backgroundColor: "#202226"
  command-box:
    backgroundColor: "{colors.flap}"
    textColor: "{colors.ink}"
    typography: "{typography.mono}"
    rounded: "{rounded.box}"
    padding: "0.9rem 1rem"
  step-number:
    backgroundColor: "{colors.flap-top}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    width: "2.1rem"
    height: "3.1rem"
  speaker-tag:
    backgroundColor: "{colors.flap-top}"
    textColor: "{colors.ink}"
    rounded: "{rounded.tag}"
    padding: "0.28rem 0.5rem 0.22rem"
  nav-link:
    textColor: "{colors.ink}"
    padding: "0.6rem 0"
---

# Design System: WhatsApp + Claude

## Overview

**Creative North Star: "O Painel de Partidas"**

A página é um painel de palhetas de saguão ferroviário. Cada mensagem que chega é uma linha do painel, e a linha vira, letra por letra, até mostrar a situação. O material é concreto: palhetas pretas foscas, letra branca condensada em caixa alta, células de largura fixa com o corte horizontal no meio. O que não é palheta é moldura, e a moldura é pintada no azul-petróleo da marca.

A luz do painel é uma só, a lâmpada âmbar, e ela marca o que pede ação ou atenção: o comando de instalação, o botão principal, o foco do teclado, a linha que avisou o dono. O vermelho é apagado e raro, e só aparece quando o assunto é risco. O resto é preto, branco e azul-petróleo em três profundidades.

O sistema recusa a página de ferramenta para desenvolvedor com título centrado e grade de cartões. Listas são tabelas de horários com fios, e as únicas superfícies emolduradas são painéis.

**Key Characteristics:**
- Palhetas em células fixas, com o corte do meio passando por cima da letra.
- Moldura em azul-petróleo em três profundidades: `teal`, `teal-deep`, `rail`.
- Uma família em duas larguras: Barlow Condensed em caixa alta, Barlow no texto corrido.
- Âmbar como única luz; vermelho só para risco.
- Movimento só de palheta virando, e nenhum quando o visitante pede movimento reduzido.

## Colors

Um painel preto dentro de uma moldura de azul-petróleo, com uma lâmpada âmbar e um vermelho de risco.

### Primary
- **Azul-petróleo da moldura** (`teal`): fundo da página e das seções claras. É a cor da marca.
- **Azul-petróleo fundo** (`teal-deep`): fundo das seções alternadas (`.band.deep`) e o polegar da barra de rolagem.
- **Trilho** (`rail`): a peça mais escura da moldura. Faixa do topo, rodapé e a borda grossa de todo painel.

### Secondary
- **Lâmpada âmbar** (`amber`): botão principal, rótulo do comando de instalação, anel de foco, seleção de texto, sublinhado dos links e da navegação ao passar o ponteiro, a etiqueta "Você" na conversa e as situações que pedem o dono (`data-tone="amber"`).

### Tertiary
- **Vermelho de risco** (`risk`): o aviso em palhetas "seu número pode ser banido" e o link de risco ao lado do comando. Nenhum outro uso.

### Neutral
- **Preto do painel** (`flap`): o fundo de `.board`, `.well` e `.box`, e o texto sobre o botão âmbar.
- **Palheta, metade de cima** (`flap-top`) e **metade de baixo** (`flap-bottom`): as duas faces da palheta. São literais no CSS, sem propriedade personalizada.
- **Branco da letra** (`ink`): texto principal e as letras das palhetas.
- **Texto secundário** (`ink-2`): branco tingido de azul-petróleo, para parágrafos de apoio sobre a moldura.
- **Rótulo** (`label`): legendas e cabeçalhos de coluna sobre o preto do painel.
- **Fio** (`--rule`, `rgb(243 244 242 / 0.18)`): as linhas das tabelas de horários sobre a moldura.

### Named Rules
**A Regra da Lâmpada.** O âmbar é a única cor acesa. Marca ação, foco e atenção, e nunca decora.

**A Regra do Risco.** O vermelho só aparece onde o texto fala de um risco real para o visitante.

**A Regra da Moldura Pintada.** Tudo o que não é painel é azul-petróleo. Não há verde do WhatsApp nem laranja do Claude em lugar nenhum.

## Typography

**Display Font:** Barlow Condensed (com Arial Narrow, sans-serif), pesos 500 e 700, hospedada no próprio site.
**Body Font:** Barlow (com system-ui, sans-serif), peso 400, hospedada no próprio site.
**Label/Mono Font:** pilha monoespaçada do sistema (`ui-monospace`, SFMono-Regular, Menlo, Consolas), só para comandos de terminal.

**Character:** uma família em duas larguras. A condensada em caixa alta é a voz do painel; a irmã de largura normal é a voz de quem explica.

### Hierarchy
- **Display** (700, `calc(var(--cw) * 1.3)`, altura de linha 1, sem espaçamento): a letra dentro da palheta. O tamanho vem da largura da célula, nunca de uma escala de fonte. Sem o script, o título cai para `clamp(2.4rem, 6.4vw, 5.5rem)` em caixa alta.
- **Headline** (700, `clamp(2.1rem, 4.6vw, 3.6rem)`, 1.02, 0.03em, caixa alta): título de seção (`h2`).
- **Title** (700, `clamp(1.35rem, 2.2vw, 1.75rem)`, 0.04em, caixa alta): `h3` e os termos das tabelas de horários (`.sched dt`).
- **Body** (400, 1.0625rem, 1.55): texto corrido, com medida máxima de 66ch. O parágrafo de abertura de cada seção sobe para `clamp(1.1rem, 1.4vw, 1.25rem)` em `ink-2`.
- **Label** (500, 0.85rem a 1rem, 0.1em a 0.14em, caixa alta): legendas de painel, cabeçalhos de coluna, navegação, rótulo do comando. Os rótulos de botão usam o peso 700 em 1.05rem e 0.14em.
- **Mono** (400, 0.9rem, 1.7): comandos de instalação. A linha que quebra continua recuada em 2ch.

### Named Rules
**A Regra da Caixa Alta.** Barlow Condensed aparece sempre em caixa alta e com espaçamento positivo; Barlow aparece sempre em caixa normal. As duas nunca trocam de papel.

## Layout

A página é uma coluna de até 90rem (`.wrap`), com margem lateral `pad`. Abaixo da faixa do topo, as seções (`.band`) alternam `teal` e `teal-deep`, separadas por um fio escuro de 1px, com respiro de `clamp(4rem, 9vw, 7.5rem)` em cima e `clamp(3rem, 7vw, 6rem)` embaixo.

O painel tem a sua própria grade, medida em unidades de palheta. Cada tabela declara quantas unidades tem a linha (`--s` no celular, `--l` a partir de 46rem) e cada coluna declara quantas ocupa (`--n`). A unidade é a largura interna do painel dividida pelo total, e a célula é a unidade menos 2px. Assim o painel enche a largura em qualquer tela sem que a palheta mude de proporção. No título, o script divide a largura em 14 células (abaixo de 560px) ou 22, e deixa vazias as que sobram.

Pontos de quebra observados: 46rem (o painel ganha as colunas escondidas e o cabeçalho), 50rem (tabela de horários em duas colunas), 56rem (links de seção na navegação), 62rem (divisões 5/7 e 7/5), 78rem (comando, rótulo e botões numa linha só). A altura da tela decide quantas linhas o painel do topo mostra, para o comando de instalação continuar à vista.

Listas de recursos e de avisos são tabelas de horários (`.sched`): termo à esquerda, descrição à direita, fio em cima de cada linha.

## Elevation & Depth

A profundidade vem de camadas de tom, do trilho mais escuro até a palheta, e não de sombras empilhadas. O painel é a única peça que se destaca do fundo: tem borda grossa na cor do trilho e uma sombra de queda, macia e curta, como uma caixa pendurada na parede.

**Shadow Vocabulary**
- **Painel** (`0 0 0 1px rgb(255 255 255 / 0.1), 0 28px 50px -28px rgb(0 0 0 / 0.75)`): `.board` e `.well`. Um fio claro de 1px por fora da moldura e a queda embaixo.
- **Fio de caixa** (`0 0 0 1px rgb(255 255 255 / 0.1)`): `.box`, a caixa de comando dentro de uma seção. Sem queda.

A palheta não tem sombra. O relevo dela é o degrau de cor entre as duas metades e a linha preta do corte.

## Shapes

Cantos quase retos. Peças pequenas levam 2px a 4px (etiqueta, botão, número de passo, caixa de comando) e o painel leva 8px. A palheta tem canto proporcional, 9% da largura da célula, e altura de 1,62 vez a largura.

O corte do meio é a forma que identifica o sistema: uma linha preta de 1px a 50% da altura, por cima da letra, com as metades em `flap-top` e `flap-bottom`. Nas palhetas grandes do título, dois pinos cinza (`#34363c`, 3px por 8px) marcam o eixo nas laterais. O número de cada passo de instalação repete o mesmo corte.

Bordas: a moldura do painel tem `clamp(6px, 0.8vw, 12px)` na cor do trilho. Dentro do painel os divisores são fios de 1px quase pretos (`#26282c`, `#222428`); sobre a moldura, fios de 1px em `--rule`.

## Components

### Palheta e linha de palhetas
A peça que dá nome ao sistema. `.cells` é uma linha de `.cell` com 2px de intervalo (4px no título em telas largas). O texto real fica num `span.sr` para leitor de tela e as células ficam com `aria-hidden`. Tons por `data-tone` no elemento pai: `amber` para o que pede o dono, `risk` para risco. Existe ainda um tom apagado (`dim`, literal `#8e9799`) para a situação "desligado".

Ao entrar, cada célula passa por 2 a 4 letras ao acaso antes de parar na certa: giro de `rotateX(-88deg)` até o plano em 90ms, 70ms entre letras, e um atraso de 16ms a 26ms por célula que faz a linha virar da esquerda para a direita. No painel do topo, a cada 5,2s uma conversa passa de novo pelas situações, com 1,2s em cada uma. Com `prefers-reduced-motion` as letras aparecem paradas e nada gira.

### Painel
Fundo `flap`, moldura na cor do trilho, canto de 8px, sombra de painel, respiro interno `in`. Leva uma legenda em rótulo (`caption`), cabeçalhos de coluna em rótulo menor e linhas de palhetas. `.well` é o mesmo painel sem a grade de palhetas, usado para a conversa de exemplo e para o aviso de risco.

### Linha de embarque
A última linha do painel: rótulo âmbar, o comando em monoespaçada e os botões, separados do painel por um fio. A partir de 78rem fica numa linha só. O link de risco, em vermelho, ocupa a linha de baixo. O comando é focável por teclado.

### Botões
- **Principal** (`.btn`): fundo âmbar, texto no preto do painel, Barlow Condensed 700 em caixa alta, altura mínima de 2.9rem, canto de 3px. Ao passar o ponteiro clareia para `#ffc233`; ao pressionar desce 1px; depois de copiar fica branco (`ink`) por 1,8s com o rótulo trocado para "Copiado".
- **Secundário** (`.btn-2`): fundo `#17181b`, texto `ink`, borda `#33363b`. Ao passar o ponteiro, fundo `#202226` e borda `#50545a`.
- **Foco**: anel âmbar de 2px a 3px de distância, igual para todo elemento focável.

### Navegação
Faixa do topo na cor do trilho, com 3.75rem de altura mínima: símbolo e nome à esquerda, links em rótulo à direita. O link ganha uma linha âmbar de 2px embaixo ao passar o ponteiro. Os links de seção só aparecem a partir de 56rem; idioma e GitHub ficam sempre.

### Tabela de horários
Lista de definição sem caixas: termo em Title, descrição em `ink-2` com medida de 62ch, fio em cima de cada linha e embaixo da última.

### Conversa de exemplo
Lista dentro de um `.well`. Cada fala tem uma etiqueta de quem fala (fundo `flap-top`, canto de 2px, rótulo 700) numa coluna de 4.6rem, e o texto ao lado. A etiqueta do dono é âmbar e o texto dele fica em `ink-2`. A legenda embaixo diz que é exemplo.

### Passos e caixa de comando
Passos numerados com o número numa palheta (2.1rem por 3.1rem, com o corte do meio). A caixa de comando (`.box`) é preta, com canto de 4px e fio de caixa, e põe o botão ao lado do comando quando a coluna passa de 52rem.

## Do's and Don'ts

### Do:
- **Faça** a moldura sempre em azul-petróleo: `teal` para o fundo, `teal-deep` para a seção alternada, `rail` para topo, rodapé e borda de painel.
- **Faça** a palheta com largura fixa `--cw`, altura de 1,62 vez a largura e a letra em 1,3 vez a largura, com o corte de 1px no meio.
- **Faça** o painel caber na largura mudando o tamanho da célula, nunca a quantidade de letras por linha dentro de um mesmo ponto de quebra.
- **Faça** o texto real existir no HTML e num `span.sr`; as células são desenho e levam `aria-hidden`.
- **Faça** as listas como tabela de horários, com fios de 1px, e reserve a moldura grossa para painéis.
- **Faça** o âmbar marcar uma ação ou um pedido de atenção por vez em cada painel.
- **Faça** toda demonstração levar uma legenda dizendo que é exemplo.
- **Faça** o movimento parar por completo com `prefers-reduced-motion`.

### Don't:
- **Não faça** uso do verde do WhatsApp nem do laranja do Claude, em nenhuma peça.
- **Não faça** uso do vermelho `risk` fora de um aviso de risco.
- **Não faça** grade de cartões para listar recursos.
- **Não faça** Barlow Condensed em caixa normal nem Barlow em caixa alta.
- **Não faça** o símbolo receber sombra, gradiente, contorno ou giro; ele entra branco sobre o trilho.
- **Não faça** movimento que não seja palheta virando: nada de entrada por rolagem, paralaxe ou brilho.
- **Não faça** sombra em palheta, botão ou texto; a sombra de queda é só do painel.
