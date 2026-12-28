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
  flap-dim: "#8e9799"
  control: "#17181b"
  control-hover: "#202226"
  control-border: "#50545a"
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
  op-title:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.04em"
  op-section:
    fontFamily: "Barlow Condensed, Arial Narrow, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "0.04em"
  op-row:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 1.3
  op-note:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  tag: "2px"
  control: "3px"
  box: "4px"
  board: "8px"
spacing:
  pad: "clamp(1rem, 3.4vw, 3rem)"
  in: "clamp(0.7rem, 1.6cqw, 1.4rem)"
  op-1: "0.25rem"
  op-2: "0.5rem"
  op-3: "0.75rem"
  op-4: "1rem"
  op-5: "1.5rem"
  op-6: "2rem"
  op-7: "3rem"
  op-touch: "2.75rem"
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
  op-button:
    backgroundColor: "{colors.control}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.5rem 1.5rem"
    height: "3rem"
  op-button-hover:
    backgroundColor: "{colors.control-hover}"
  op-button-primary:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.flap}"
  op-button-waiting:
    backgroundColor: "{colors.teal-deep}"
    textColor: "{colors.ink-2}"
  op-row:
    textColor: "{colors.ink}"
    typography: "{typography.op-row}"
    padding: "0.75rem"
    height: "4.5rem"
  op-row-hover:
    backgroundColor: "{colors.teal-deep}"
  op-row-asking:
    backgroundColor: "{colors.amber}"
    textColor: "{colors.flap}"
    rounded: "{rounded.control}"
  op-field:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.75rem"
    height: "3rem"
  op-switch:
    backgroundColor: "{colors.rail}"
    rounded: "{rounded.control}"
    width: "3.5rem"
    height: "2rem"
  op-switch-on:
    backgroundColor: "{colors.ink}"
  op-choice:
    backgroundColor: "{colors.rail}"
    rounded: "{rounded.control}"
    size: "1.5rem"
  op-choice-checked:
    backgroundColor: "{colors.ink}"
  op-contact-row:
    textColor: "{colors.ink}"
    typography: "{typography.op-row}"
    padding: "0.5rem 0"
    height: "3.5rem"
  op-box:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.ink}"
    rounded: "{rounded.box}"
    padding: "1rem"
  op-box-risk:
    backgroundColor: "{colors.flap}"
    textColor: "{colors.risk}"
  op-skeleton:
    backgroundColor: "{colors.teal-deep}"
    height: "4.5rem"
---

# Design System: WhatsApp + Claude

## Overview

**Creative North Star: "O Painel de Partidas"**

A página é um painel de palhetas de saguão ferroviário. Cada mensagem que chega é uma linha do painel, e a linha vira, letra por letra, até mostrar a situação. O material é concreto: palhetas pretas foscas, letra branca condensada em caixa alta, células de largura fixa com o corte horizontal no meio. O que não é palheta é moldura, e a moldura é pintada no azul-petróleo da marca.

A luz do painel é uma só, a lâmpada âmbar, e ela marca o que pede ação ou atenção: o comando de instalação, o botão principal, o foco do teclado, a linha que avisou o dono. O vermelho é apagado e raro, e só aparece quando o assunto é risco. O resto é preto, branco e azul-petróleo em três profundidades.

O sistema recusa a página de ferramenta para desenvolvedor com título centrado e grade de cartões. Listas são tabelas de horários com fios, e as únicas superfícies emolduradas são painéis.

São duas superfícies no mesmo mundo. A **página de divulgação** (`site/`) é o painel de partidas por inteiro, e é dela que este documento fala quando não diz o contrário. O **painel de operação** (`painel/`) é onde o dono cumpre uma tarefa, quase sempre no celular: usa a mesma tinta, as mesmas letras e a mesma palheta, em dose menor. Ali a palheta só diz a situação, e navegação, listas e controles são os comuns de um aplicativo. O que é só dele leva "do painel de operação" no título, e os tokens começam por `op-`.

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

### No painel de operação
As mesmas cores, com os mesmos valores (`:root` de `painel/estilo.css`). Mudam as funções, porque quase tudo é controle:
- **Azul-petróleo da moldura** (`teal`): o fundo de toda tela.
- **Azul-petróleo fundo** (`teal-deep`): linha sob o ponteiro, área atual da navegação, botão em espera, esqueleto.
- **Trilho** (`rail`): navegação, campo, quadro e recado de erro.
- **Preto do painel** (`flap`): só a faixa de situação e a caixa de risco.
- **Lâmpada apagada** (`flap-dim`): a letra da palheta quando a situação é "desligado" ou o que o agente deixou passar por regra.
- **Botão** (`control`, `control-hover`, `control-border`): o botão comum.
- **Branco puro** (`#fff`): só o fundo do QR code, porque a câmera precisa dele.

### Named Rules
**A Regra da Lâmpada.** O âmbar é a única cor acesa. Marca ação, foco e atenção, e nunca decora.

**A Regra do Risco.** O vermelho só aparece onde o texto fala de um risco real para o visitante.

**A Regra de Uma Lâmpada por Tela.** No painel de operação há um âmbar por vez: a linha que pede o dono ou o botão principal. Com uma pergunta aberta, a lâmpada é do botão dela, e o anterior apaga.

**A Regra do Marcado em Tinta.** Chave ligada, caixa marcada e filtro escolhido ficam em `ink`, nunca em âmbar: âmbar é ação, e o que já foi escolhido não pede nada.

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

### Escala do painel de operação
Tamanhos fixos em `rem`, sem `clamp`: a tela é de trabalho e respeita a letra que o dono escolheu no aparelho.
- **Op-title** (700, 1.75rem, 1.1, 0.04em, caixa alta): o título da tela (`h1`), um por tela.
- **Op-section** (700, 1.375rem, 1.1, 0.04em, caixa alta): seção, quadro e pergunta (`h2`).
- **Op-row** (400, 1.1875rem, 1.3): o título de uma linha de lista, de uma chave e de um contato.
- **Body** (400, 1.0625rem, 1.5): texto e controles.
- **Op-note** (400, 0.9375rem, em `ink-2`): ajuda de campo, apoio de linha e nota. É o menor texto corrido.
- **Navegação** (500, 0.875rem no celular e 1.0625rem no trilho, 0.1em, caixa alta).

Aqui o rótulo de botão é Barlow em caixa normal, e não a condensada da página: num formulário ele é frase, não letreiro.

### Named Rules
**A Regra da Caixa Alta.** Barlow Condensed aparece sempre em caixa alta e com espaçamento positivo; Barlow aparece sempre em caixa normal. As duas nunca trocam de papel.

## Layout

A página é uma coluna de até 90rem (`.wrap`), com margem lateral `pad`. Abaixo da faixa do topo, as seções (`.band`) alternam `teal` e `teal-deep`, separadas por um fio escuro de 1px, com respiro de `clamp(4rem, 9vw, 7.5rem)` em cima e `clamp(3rem, 7vw, 6rem)` embaixo.

O painel tem a sua própria grade, medida em unidades de palheta. Cada tabela declara quantas unidades tem a linha (`--s` no celular, `--l` a partir de 46rem) e cada coluna declara quantas ocupa (`--n`). A unidade é a largura interna do painel dividida pelo total, e a célula é a unidade menos 2px. Assim o painel enche a largura em qualquer tela sem que a palheta mude de proporção. No título, o script divide a largura em 14 células (abaixo de 560px) ou 22, e deixa vazias as que sobram.

Pontos de quebra observados: 46rem (o painel ganha as colunas escondidas e o cabeçalho), 50rem (tabela de horários em duas colunas), 56rem (links de seção na navegação), 62rem (divisões 5/7 e 7/5), 78rem (comando, rótulo e botões numa linha só). A altura da tela decide quantas linhas o painel do topo mostra, para o comando de instalação continuar à vista.

Listas de recursos e de avisos são tabelas de horários (`.sched`): termo à esquerda, descrição à direita, fio em cima de cada linha.

### No painel de operação
Celular primeiro, uma coluna. De cima para baixo: marca, faixa de situação, tela. A navegação tem três áreas (Início, Atividade, Ajustes) numa barra fixa embaixo; a partir de 56rem vira trilho lateral de 14rem. A tela tem até 60rem, com margem de 1rem no celular (nunca mais de 5% da largura) e 3rem no trilho. O espaço sai de uma escala só, `op-1` a `op-7`. Todo alvo de toque tem pelo menos `op-touch` (44px) de lado.

Cada tarefa se resolve na própria tela: formulário, pergunta e resposta abrem no lugar onde o dono tocou, sem janela por cima (a única é a imagem inteira do catálogo). A partir de 56rem a linha de lista põe o texto de apoio ao lado do título, em 5 para 6. Com a letra muito ampliada, consultas de contêiner descem a ação para baixo do nome.

## Elevation & Depth

A profundidade vem de camadas de tom, do trilho mais escuro até a palheta, e não de sombras empilhadas. O painel é a única peça que se destaca do fundo: tem borda grossa na cor do trilho e uma sombra de queda, macia e curta, como uma caixa pendurada na parede.

**Shadow Vocabulary**
- **Painel** (`0 0 0 1px rgb(255 255 255 / 0.1), 0 28px 50px -28px rgb(0 0 0 / 0.75)`): `.board` e `.well`. Um fio claro de 1px por fora da moldura e a queda embaixo.
- **Fio de caixa** (`0 0 0 1px rgb(255 255 255 / 0.1)`): `.box`, a caixa de comando dentro de uma seção. Sem queda.

A palheta não tem sombra. O relevo dela é o degrau de cor entre as duas metades e a linha preta do corte.

O painel de operação não tem sombra nenhuma: `teal` no fundo, `rail` no que se abre, `flap` no que é situação ou risco.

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

### Faixa de situação do painel de operação
Dois letreiros de 18 palhetas no alto de toda tela, sobre `flap`: a conexão e o modo autônomo. Cada um é um link para a tela que resolve. A palheta vem de `linhaDePalhetas` (`painel/palheta.js`), a mesma peça que dá a situação de cada linha da Atividade, com 14 células. Tons: `ambar` para o que pede o dono, `apagado` para "desligado". Vira só quando a situação muda, e só se estiver à vista; com movimento reduzido, troca sem girar. Quando a letra ampliada não cabe, a situação sai em texto comum.

### Linha de tarefa e lista do painel de operação
`linha` e `lista` (`painel/componentes.js`). A tabela de horários virada lista de tarefas: título em Op-row, apoio em Op-note, seta à direita, fio de 1px em cima, 4.5rem de altura mínima, a linha inteira é o alvo. Sob o ponteiro o fundo vai a `teal-deep`. A linha que **pede** o dono é âmbar cheia, a única da tela; sem destino, fica só a moldura âmbar, para não parecer botão. `dados` é a irmã de rótulo e valor.

### Botões do painel de operação
`botao`. Altura de 3rem, canto de 3px, Barlow em caixa normal.
- **Comum:** fundo `control`, borda `control-border`.
- **Principal:** âmbar com texto em `flap`. Um por tela.
- **Discreto:** só texto sublinhado em `ink-2`, para o raro ("Tirar", "Editar").
- **Em espera:** fundo `teal-deep`, com o rótulo no gerúndio ("Salvando…"). Continua focável.

### Chave do painel de operação
`chave`. Liga e desliga na hora, sem salvar. Retângulo de 3.5rem por 2rem com o pino de um lado, e a palavra "Ligado" ou "Desligado" ao lado: a cor nunca diz sozinha. Ligada, fica em `ink` com o pino em `rail`. Só muda quando o servidor confirma; até lá diz "Ligando…".

### Caixa e bolinha do painel de operação
`opcao`. Para escolher entre opções. Nos formulários vale ao salvar; na lista de vozes, na hora, com "Salvo" na linha. Quadrado (canto de 3px) ou círculo de 1.5rem, fundo `rail`, borda de 2px em `ink-2`, com o texto ao lado e uma linha de apoio embaixo. Caixa marcada fica cheia de `ink` com o risco em `rail`; bolinha escolhida tem o ponto em `ink`. Desligada, a borda é tracejada e o motivo vem escrito. O texto também marca.

### Campo do painel de operação
`campo`. Rótulo em cima, ajuda em Op-note, controle nativo de 3rem sobre `rail` com borda em `ink-2`. O erro sai embaixo com o ícone de atenção e a borda engrossa para 2px em `ink`: erro de campo não é risco, então não é vermelho. Segredo é campo de senha sempre vazio; a tela só diz "Definida" ou "Não definida".

### Linha de contato do painel de operação
Classe `achado`, em `painel/estilo.css`. Quem a busca achou e quem já foi escolhido têm a mesma cara em Avisos, Agentes e Atividade: nome em Op-row, número em Op-note e, à direita, o que dá para fazer ali.

### Quadro, aviso e risco do painel de operação
- **Quadro:** caixa em `rail`, canto de 4px, para o que se abre dentro da tela.
- **Aviso em linha** (`aviso`): ícone de atenção e frase em Op-note, sem caixa. O dono precisa saber; não impede nada.
- **Risco à vista** (`avisoDeRisco`): caixa em `flap` com ícone e frase em `risk`. Fica enquanto o risco existir e não tem botão de dispensar.

### Pergunta antes de confirmar do painel de operação
`confirmacao`. Um quadro logo abaixo do que foi tocado, com o foco no título; Esc cancela. O título é a pergunta, e o botão repete o verbo ("Ligar assim mesmo"), nunca "OK". Se há risco, o quadro é preto e a frase do que fica exposto sai em `risk`. O que não volta, mas não expõe, pergunta sem vermelho e sem âmbar. Afrouxar uma trava de Ajustes passa sempre por `mudarAjustes` (`painel/api.js`): o servidor recusa, diz o risco, e só o sim do dono repete o pedido. Na Voz, a frase da troca de servidor sai sem vermelho: ela diz para onde o texto vai, e não ameaça o número.

### Recado, vazio, falha e esqueleto do painel de operação
- **`recado`:** a resposta fica junto do que o dono tocou, com ícone de certo ou de atenção e uma frase ("Salvo. Já está valendo."). O de erro ganha fundo `rail`.
- **`vazio`:** diz o que vai aparecer ali e o próximo passo.
- **`falha`:** diz o que houve e tem "Tentar de novo". Nunca manda ver o log.
- **`esqueleto`:** barras em `teal-deep` do tamanho das linhas que vêm. Não há girador.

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
- **Faça**, no painel de operação, a tela nova com as peças de `painel/componentes.js`; peça própria só se nenhuma servir, com classe da própria tela.
- **Faça**, no painel de operação, a situação dita sempre em palavra, além da cor.

### Don't:
- **Não faça** uso do verde do WhatsApp nem do laranja do Claude, em nenhuma peça.
- **Não faça** uso do vermelho `risk` fora de um aviso de risco.
- **Não faça** grade de cartões para listar recursos.
- **Não faça** Barlow Condensed em caixa normal nem Barlow em caixa alta.
- **Não faça** o símbolo receber sombra, gradiente, contorno ou giro; ele entra branco sobre o trilho.
- **Não faça** movimento que não seja palheta virando: nada de entrada por rolagem, paralaxe ou brilho.
- **Não faça** sombra em palheta, botão ou texto; a sombra de queda é só do painel.
- **Não faça**, no painel de operação, palheta fora da situação, título em palhetas nem seções em faixas: isso é da página.
- **Não faça**, no painel de operação, janela por cima da tela, girador ou aviso que some sozinho.

No painel de operação o movimento vai um pouco além da palheta, e sempre como resposta ao toque: a chave desliza, o recado e o que se abre surgem em 0,2s, a seta de um bloco gira. Nada se mexe sozinho além do esqueleto e das esperas.
