---
version: 1
slug: "painel"
primary_target: "painel/index.html"
related_targets: []
---

# Painel de operação (painel/)

Brief do `impeccable shape`, de 2026-12-27. Ainda não há código: o painel é construído pelos planos
de painel em `plans/`. Respostas do dono na rodada do shape: as quatro tarefas abaixo são comuns; a
estrutura escolhida é "Lista de tarefas"; a atividade mostra só situação e motivo.

## 1. Trabalho e público

- **Quem chega:** o dono da conta, já autenticado, quase sempre pelo celular e fora de casa, com
  uma tarefa na cabeça e pouco tempo. Às vezes pelo computador, com o Claude aberto ao lado.
- **Modo:** Operate. A tela some dentro da tarefa.
- **Tarefas mais comuns** (todas confirmadas pelo dono): ver por que o agente não respondeu a uma
  mensagem; pausar ou retomar uma conversa, um agente ou o modo autônomo; guardar um aviso ou uma
  lembrança; editar um agente.

## 2. Resultado e prova

- **Sucesso:** a tarefa comum termina em até três toques a partir da primeira tela, sem reiniciar
  nada e sem abrir o log.
- **Verdade do produto que a tela carrega:** tudo o que o painel faz, o chat do dono consigo mesmo
  também faz. O painel mostra o que antes só o log mostrava: a situação de cada conversa e o motivo.
- **Dados reais:** conexão e QR, agentes, atividade, avisos, ajustes, voz, ferramentas, catálogo.
  Nada de dado de exemplo em produção.

## 3. Direção escolhida

- **Autoridade visual:** o mundo já estabelecido em `DESIGN.md` ("O Painel de Partidas"). Ele
  empresta ao painel só quatro coisas: tipo (Barlow e Barlow Condensed), paleta (azul-petróleo em
  três profundidades, preto de palheta, âmbar, vermelho de risco), densidade e um gesto de
  assinatura. Navegação, organização e controles são os comuns de aplicativo web.
- **Gesto de assinatura:** a situação em palhetas. A faixa de situação do topo e a situação de cada
  linha de atividade ("RESPONDIDA", "SEM RESPOSTA", "EM PAUSA") são linhas de palhetas que viram
  quando o estado muda. Em nenhum outro lugar há palheta.
- **Estrutura (escolhida pelo dono): lista de tarefas.** A primeira tela tem, de cima para baixo:
  faixa de situação (conexão e modo autônomo); a linha que pede o dono, quando existe ("2 conversas
  esperam você"), em âmbar; e a lista "O que você quer fazer?", em que cada item abre um fluxo de
  uma tela só. Os ajustes completos ficam numa segunda área.
- **Navegação:** três áreas, Início, Atividade e Ajustes. No celular, barra embaixo; a partir de
  56rem, trilho lateral. Agentes, Avisos, Voz, Ferramentas e Catálogo são telas alcançadas pela
  lista de tarefas e por Ajustes, não áreas de primeiro nível.
- **Sorteio registrado:** `concept-seed --scope surface --mode operate`, chave
  `c22921755a8023345b2a2cf30b83e50d`, estruturas 5, 4 e 7 da lista; a 5 (lista de tarefas) foi a
  escolhida. O contrato de direção é escrito pelo fluxo de trabalho novo, na hora de construir.

## 4. Escopo e limites

- **Fidelidade:** telas de produção, celular primeiro, do primeiro uso ao acabamento.
- **Amplitude:** conexão e QR; agentes (criar, editar, ligar, desligar, apagar); destinatários
  permitidos; modo autônomo; motor e modelos; assistente de configuração (modelo e esforço);
  limites de envio; destinos de aviso; MCPs e ferramentas por agente; voz; transcrição; catálogo de
  imagens; avisos e lembranças; pausas por conversa; nome do assistente; retenção; atividade; teste
  de um agente (o dono escreve como contato e vê o que o agente responderia, sem enviar nada).
- **Fica de fora:** ler conversas (decisão do dono: a atividade mostra só nome, hora, agente,
  situação e motivo; nenhum texto de mensagem chega ao navegador); escrever a contatos pelo painel;
  publicar Status; várias contas.
- **O que faria a tela parecer errada mesmo bonita:** parecer a página de divulgação (título
  gigante em palhetas, seções em faixas); grade de cartões; palheta usada como enfeite; verde do
  WhatsApp ou laranja do Claude; um ajuste que pede reinício; um erro que manda "ver o log".

## 5. Estados e faixas

- **Conexão:** nunca pareado (primeiro uso, QR); aguardando QR; conectando; conectado; desconectado
  com motivo; conexão tomada por outro processo; sessão revogada no celular.
- **Faixas reais:** de 0 a cerca de 10 agentes; de 0 a 30 avisos; atividade de 0 a algumas centenas
  de linhas por dia; catálogo de 0 a 50 imagens; nomes de contato de 1 a 60 caracteres, às vezes só
  o número; instruções de agente de até 8.000 caracteres.
- **Estados que importam:** primeiro uso; vazio (sem agente, sem aviso, sem atividade); carregando
  (esqueleto, não girador); erro de validação junto do campo; servidor de voz fora do ar; servidor
  do painel inalcançável (a tela diz isso e tenta de novo); sessão do painel vencida; ajuste
  definido pelo ambiente e ainda não mexido; salvo.

## 6. Interação e disposição

- Cada tarefa da lista é um fluxo de uma tela: escolher, confirmar, ver o resultado ali mesmo.
- Salvar vale na hora e a tela diz "salvo"; nenhuma tela pede para reiniciar.
- Ação que afrouxa uma trava (ligar o modo autônomo, liberar ferramenta, esvaziar a lista de
  destinatários, agente aberto a todos) diz o que fica exposto e pede confirmação na própria tela.
- Âmbar marca uma ação ou um pedido de atenção por vez em cada tela. Vermelho, só risco real
  (banimento, ferramenta que lê dados do dono num agente aberto ao público).
- Atualização ao vivo (conexão, QR, atividade) sem recarregar; com movimento reduzido, a palheta
  troca sem girar.
- Tipo em escala fixa em `rem`; Barlow no texto e nos controles; Barlow Condensed em caixa alta só
  em rótulos, cabeçalhos de seção e palhetas. Alvos de toque de pelo menos 44 px.

## 7. Restrições e decisões em aberto

- Sem build e sem framework: HTML, CSS e JavaScript de módulo, servidos pelo próprio servidor.
  Controles nativos (`<dialog>`, `<details>`, `<input type="datetime-local">`, `<select>`).
- Segredo nunca volta ao navegador: chave de API e chave do servidor de voz aparecem como "definida"
  ou "não definida" e só aceitam escrita.
- Acessibilidade: teclado em tudo, foco visível (anel âmbar), contraste de texto de 4,5:1 ou mais,
  `prefers-reduced-motion` respeitado, situação nunca dita só por cor.
- Idioma: só português do Brasil nesta primeira versão. Inglês fica em aberto.
- Em aberto: nome das situações de atividade (lista fechada no plano do registro de atividade); se
  a lista de tarefas é fixa ou aprende a ordem pelo uso (recomendado: fixa).

## Direction contract

- **THESIS:** O painel é uma lista de tarefas com a situação acesa em cima: dois letreiros de palhetas dizem como estão a conexão e o modo autônomo, e o resto é o que o dono pode fazer agora. Recusa o painel de métricas com grade de cartões e gráfico.
- **OWN-WORLD:** Fundo azul-petróleo, trilho escuro na navegação, uma caixa preta só para a situação e para a confirmação de risco. Listas são tabelas de horários com fios de 1 px. Uma lâmpada âmbar por tela: a linha que pede o dono ou o botão principal. Vermelho só no texto de risco, sempre sobre o preto.
- **STORY:** O dono abre no celular, lê em um segundo se está tudo de pé, vê a única coisa que pede atenção, toca na tarefa, resolve na mesma tela e lê "salvo".
- **FIRST VIEWPORT:** Faixa de situação no alto (duas linhas de 18 palhetas, empilhadas no celular e lado a lado no computador), a linha âmbar logo abaixo quando existe, e "O que você quer fazer?" com linhas de pelo menos 4 rem, de ponta a ponta. A ação principal é a primeira linha da lista. No computador, trilho lateral de 14 rem e coluna de até 60 rem.
- **FORM:** Lista de tarefas, posição 5 da lista de estruturas, escolhida pelo dono no shape; seed:301fd6510659d6df. Construído direto em código. Interação de assinatura: a palheta que vira quando a situação muda.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
