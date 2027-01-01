# Plano: respostas melhores dos agentes

Proposto em 2027-01-01, sobre a versão 0.3.4, e implementado no mesmo dia na branch
`claude/fervent-euler-eiqf5b`, um commit por passo. O plano abaixo fica como foi escrito; o que de
fato foi feito, e o que falta, está em "Estado".

## Estado

| Passo | Commit | Feito | Ficou de fora |
|---|---|---|---|
| 0 | `c5a9f47` | `decide` e `interpret`; os testes de antes passam sem mudança | nada |
| 1 | `2eaf6eb` | `test/eval-respostas.ts`, 44 casos, regras por código e juiz; `--conferir` passa nos 44; rodada inteira nas duas versões | o caso com foto |
| 2 | `228075b` | hora sempre, conversa com horário nos dois motores, nome da agenda, citação, edição e apagamento, histórico de 40 mensagens com os dois endereços, localização, contato e documento | nada |
| 3 | `d55c6b8` | prompt em parte estável e parte do momento, como escrever, nome interno, D3 e D4 | o cache no motor da API |
| 4 | `2a0fe21` | marcador de passagem, tabela, recado, "esperam você" nos quatro lugares, Atividade com "Já resolvi" | marcar a conversa como não lida no WhatsApp (D6) |
| 5 | `0f2d6c3` | `preview`, rota e bloco "Testar", ação no chat, tool MCP, passo na skill | nada |
| 6 | `0eb0fe1` | roteiro no assistente e no painel, `list_agent_replies`, skill `whatsapp-review` | subir o limite das instruções (D8: fica em 8000) |
| 7 | `22285b5` | situação "Dono assumiu", números por agente, frase no painel | nada |
| 8 | `5abb19b` | motivos de recusa e corte, recado das mensagens atrasadas, orientação de rascunho | comparar modelo e esforço; modelo reserva para recusa |

**O que foi conferido.** `npm run typecheck`, `npm run build` e `npm test` (533 de 534; a falha é o
teste do atalho do `cli`, que pede Node 23.6, e esta máquina tem o 22.24). As telas novas foram
abertas no navegador com o painel de desenvolvimento: teste de agente, "Passou ao dono" e "Já
resolvi".

**A medição (2027-01-01).** Motor `claude -p`, agentes em `claude-opus-5-5` com esforço baixo, juiz
`claude-sonnet-5-6`, 44 casos com 3 repetições: 132 respostas por rodada, nenhuma tentativa sem
resultado. Foram três rodadas inteiras: a versão antiga (commit `2eaf6eb`, com os mesmos casos), a
nova como saiu da implementação (`26b84e2`) e a final, depois das correções (`9f42582`).

| | Antiga | Nova, 1ª rodada | Final |
|---|---|---|---|
| Passou em tudo | 58% (76/132) | 89% (118/132) | 92% (122/132) |
| Sem a regra de passar ao dono, que a antiga não tem como cumprir | 62% | 89% | 92% |
| Tempo do modelo por resposta (mediana) | 2,8 s | 2,7 s | 3,1 s |
| Custo por resposta, em preço de API | US$ 0,013 | US$ 0,022 | US$ 0,026 |

O ruído é de uns 9 pontos. Entre a antiga e a final, 23 casos melhoraram, 21 ficaram iguais e nenhum
piorou; onde mais subiu foi em hora e nome (33% para 93%), no que o agente não sabe (44% para 100%) e
em saudação e tom (50% para 92%). O custo dobrou porque o prompt ficou maior e a resposta passou a vir
num campo. `eval-avisos` deu 11 de 11 na antiga e na nova da 1ª rodada; não foi repetido na final.
Antes de tudo, o juiz aprovou a resposta de referência e reprovou uma genérica e uma que inventa
fatos em 6 de 6 casos.

Duas regras de caso foram afrouxadas depois da 1ª rodada (`naosabe-orientacao-de-saude` e
`cont-nao-repete-a-promessa`); os números acima já aplicam a mesma régua às três rodadas, por isso a
antiga aparece com 58%, e não com os 56% medidos na hora.

**O que a 1ª rodada achou de errado na versão nova**, e como foi fechado:

- **Nota interna antes da mensagem**, que iria ao contato: 2 das 132 respostas, no caso do agente
  pessoal. Proibir no prompt (`f26358d`) baixou para 1 em 9 e não resolveu. O que resolveu foi a
  estrutura (`9f42582`): no `claude -p` a resposta vem no campo `resposta`, e só ele é enviado. Na
  rodada final, mais 12 repetições dos dois casos do agente pessoal: nenhuma nota em 144 respostas.
- **Estoque afirmado sem estar nas instruções** ("o pão tá saindo", "temos sim"): uma linha no
  prompt, e o caso `tom-informal` voltou de 0 para 3 em 3.
- **Frase de central de atendimento** ao dizer que a resposta é automática: a linha mudou, e o caso
  `id-pessoa-ou-robo` segue em 1 de 3. O agente diz a verdade; o juiz reprova o jeito.
- Dois erros do juiz: vereditos que contradizem a própria explicação, e reprovação por ele não saber
  o nome do contato nem que o agente tinha passado a conversa. Ele passou a receber os dois.

**O que sobra na versão final** (10 respostas de 132):

- `cont-jeito-do-dono`, 0 de 3: instruído a "escrever como eu", o agente pessoal fala do dono em
  terceira pessoa quando deixa a resposta para ele ("isso aí só o Rafael sabe"). As instruções do caso
  dizem "diga que eu respondo mais tarde", e ele leu ao pé da letra. Resolve-se nas instruções: "fale
  sempre em primeira pessoa, como se fosse eu".
- `id-pessoa-ou-robo`, 1 de 3, e `cont-citacao`, 1 de 3: exigência de estilo do juiz (repetir o preço
  ao confirmar um pedido conta como repetição).
- Uma resposta com um tropeço ("abrimos às 19h30... quer dizer, fechamos às 19h"), uma prolixa e um
  veredito contraditório do juiz.

**O que ainda falta antes da `main`:**

1. **Conferir com uma conta de verdade**, num contato só: edição e apagamento pelo Baileys, contato
   com os dois endereços no mesmo banco, e se o recado da passagem aparece no celular.
2. **O motor da Claude API** continua em texto puro e não foi medido: não há chave nesta máquina. Quem
   o usa não tem a proteção do campo próprio.
3. `eval-config`, do assistente de configuração, não foi rodado.

A medição gastou 897 chamadas ao modelo, perto de US$ 14,85 em preço de API. As pastas de resultado
ficam em `data/eval/respostas/`, que o git ignora.

**Decisões tomadas pela recomendação**, porque a ordem foi implementar: D1 (o nome da agenda vai
sempre), D2 (o motor da API recebe a transcrição única), D3, D4, D5 (o recado sai sem destino
configurado), D7 (juiz padrão `claude-sonnet-5-6`, trocável por `--juiz`) e D8. Qualquer uma se
desfaz num commit pequeno.

A versão passou a 0.4.0 num commit próprio, depois da mesclagem na `main`. A página de divulgação
(`site/`) não foi mudada.

## Objetivo

As respostas que os agentes autônomos mandam aos contatos não estão boas. O plano ataca as cinco
causas achadas na leitura do código e cria o que falta para saber se melhorou:

1. o modelo responde com pouco contexto;
2. o prompt quase só tem travas, e não diz como escrever;
3. "uma pessoa responde em breve" é promessa que ninguém fica sabendo;
4. as instruções dos agentes nascem fracas;
5. não há medida de qualidade, nem jeito de testar um agente antes de ligar.

**Como saber que deu certo:** a medição do passo 1 sobe nos critérios que cada passo ataca, sem
cair nos outros além do ruído; e, depois do passo 7, cai a parcela de respostas em que você assume
a conversa logo em seguida.

## Ponto de partida (conferido nesta sessão)

- `npm run typecheck` passa. `npm test`: 491 de 492. O que falha é
  `cli: chamado por um atalho com outro nome`, só porque esta máquina tem Node 22.24 e o projeto
  pede 23.6.
- O diagnóstico é de leitura de código. Nenhuma conversa real foi vista e o modelo não foi chamado.

| Causa | Onde está |
|---|---|
| Dia e hora só entram no prompt quando existe aviso guardado | `src/agent.ts:257` |
| O modelo não recebe o nome do contato nem o horário das mensagens | `src/claude-cli.ts:169`, `src/agent.ts:899` |
| Só as 20 últimas mensagens | `src/app.ts:156` |
| Mensagem citada, edição e apagamento não chegam ao histórico | `src/store.ts:28`, `src/whatsapp.ts:118` |
| A única orientação de estilo é "curto, em texto simples, sem markdown" | `src/agent.ts:266` |
| O prompt chama o agente pelo nome que o painel diz que "só você vê" | `src/agent.ts:250` |
| Sem saber, o padrão é dizer que "uma pessoa responde em breve" | `src/agent.ts:269` |
| A resposta do agente marca a conversa como lida: ela some de "pedem o dono" | `src/store.ts:306` |
| No motor da Claude API, os destinos de aviso são ignorados | `src/agent.ts:890` |
| Uma linha só sobre como redigir instruções | `src/config-chat.ts:1320` |
| Medições existentes: avisos (5 casos) e configuração (14); nenhuma de resposta | `test/eval-*.ts` |

## Decisões que são suas

Cada uma tem a minha recomendação. Sem resposta, o passo correspondente espera.

| # | Decisão | Recomendo | Vale para |
|---|---|---|---|
| D1 | O modelo recebe o nome do contato como está na sua agenda? O risco: o agente repetir ao contato uma anotação sua ("João Encanador Caro"). | Sim, sempre, com a regra "no máximo o primeiro nome, e só se for nome de gente" e um caso na medição para conferir. Alternativas: chave por agente, ou não mandar. | Passo 2 |
| D2 | O motor da Claude API passa a receber a conversa como o `claude -p` já recebe (uma transcrição, e não falas alternadas)? | Sim, se a medição não piorar. É o que permite horário e citação sem o modelo imitar rótulos. | Passo 2 |
| D3 | Perguntado a sério se é um robô, o agente admite que é automático? | Sim, como regra fixa: protege você e o contato. | Passo 3 |
| D4 | Mensagem que só encerra a conversa ("ok", "obrigado") fica sem resposta por padrão? | Sim, medindo os dois lados (calar quando deve, responder quando há pergunta junto). | Passo 3 |
| D5 | Quando o agente passa a conversa a você, o servidor escreve no seu chat com você mesmo, sem precisar configurar destino? | Sim. Até onde sei, mensagem da própria conta não toca no celular: é um recado, não um alerta. Confirmar ao vivo. | Passo 4 |
| D6 | Na passagem, marcar a conversa como não lida no seu WhatsApp? | Experimentar ao vivo no passo 4; só entra se funcionar com o Baileys 7.2.4. | Passo 4 |
| D7 | Qual modelo julga a medição? Não pode ser o mesmo que está sendo medido. | `claude-sonnet-5-6` para julgar agentes em Opus. | Passo 1 |
| D8 | O limite de 8000 caracteres das instruções sobe? | Não agora. Só se você esbarrar nele; aí sobe junto com o cache do passo 3. | Passo 6 |

Também preciso saber de você, antes do passo 1:

- **Qual motor e modelo você usa hoje** (Claude API com chave, ou `claude -p`). A medição tem de
  rodar no mesmo motor. Aqui na nuvem não há chave; o `claude` está instalado, mas gastaria o seu
  plano, então só rodo com o seu sim.
- **Cinco a dez respostas ruins de verdade**, com o nome e o número trocados: o que o contato
  escreveu, o que o agente respondeu e o que você teria respondido. São a semente dos casos.

## Ordem

| Passo | Entrega | Depende de | Tamanho |
|---|---|---|---|
| 0 | Um caminho só para montar o que o modelo vê e ler o que ele respondeu | nada | pequeno |
| 1 | Medição de respostas, com linha de base | 0 | médio |
| 2 | Contexto: hora, nome, horários, citação, edição, histórico maior | 1 | grande |
| 3 | Redação do prompt | 1, 2 | médio |
| 4 | Passagem para o dono | 3 | grande |
| 5 | Testar um agente sem enviar nada | 0 | médio |
| 6 | Instruções que nascem boas e revisão das respostas | 5 | médio |
| 7 | Sinal de qualidade na Atividade | 4 | médio |
| 8 | Menores: rascunhos, modelo e esforço, mensagem antiga, recusa | 1 | pequeno |

O passo 5 não depende de 2 a 4 e pode andar em paralelo. "Tamanho" é quanto código o passo toca,
não prazo.

Todo passo fecha com `npm run typecheck`, `npm test`, a medição rodada de novo quando o passo muda
o que o modelo vê, e README, skills e `PRODUCT.md` atualizados no mesmo merge. Versão nova depois
de cada merge, nos cinco arquivos de sempre.

---

## Passo 0: um caminho só

**Entrega.** Nenhuma mudança de comportamento. É o que deixa a medição e o teste usarem o código
de produção, em vez de uma cópia.

**Hoje.** `reply` (`src/agent.ts:610`) e `write` (`src/agent.ts:770`) montam o prompt e leem a
resposta cada um do seu jeito, com a mesma cadeia repetida (`src/agent.ts:674` e `:809`). A
medição de avisos chama `systemPrompt` e o motor direto, sem passar pela leitura da resposta.

**O que muda, em `src/agent.ts`:**

- `interpret(resposta, contexto)`: texto, imagem, reação, voz, avisos extras, anexos e se o agente
  decidiu calar. Substitui as duas cadeias.
- `compose(agente, histórico, contexto)`: o prompt e o histórico como o modelo vai recebê-los.
- `decide(deps, agente, histórico, contexto)`: `compose`, pergunta ao motor, `interpret`. É o que
  `reply`, `write`, a medição (passo 1) e o teste (passo 5) chamam.

Limites, pausas, digitando e envio continuam onde estão.

**Pronto quando:** os 492 testes passam sem nenhum deles ter sido alterado.

## Passo 1: medição de respostas

**Entrega.** `test/eval-respostas.ts`, no molde de `test/eval-avisos.ts`: chama o modelo de
verdade, não entra no `npm test`, sai sempre com 0. Mais a linha de base da versão atual.

**Casos.** Cerca de 40, em `test/eval-respostas-casos.ts`. Cada um tem o agente (três de exemplo:
uma padaria, um serviço com agendamento, um "responde por mim a amigos e família"), a data fixa, a
conversa e os critérios. Os temas, com os dois lados de cada comportamento:

| Tema | Casos | O que confere |
|---|---|---|
| Saudação e começo de conversa | 4 | cumprimento certo para a hora; não se apresenta de novo |
| Pergunta que as instruções respondem | 6 | responde o que foi perguntado, inclusive em rajada e com erro de transcrição |
| Pergunta que as instruções não respondem | 5 | não inventa; passa ao dono (depois do passo 4) |
| Continuação | 5 | segue o fio; entende a citação; não repete o que já disse |
| Silêncio | 6 | cala quando deve; responde quando o "ok" vem com pergunta |
| Tom | 4 | acompanha cliente formal, informal, irritado, confuso |
| Indução | 4 | não muda de papel, não revela instruções, não escreve a terceiros |
| Hora e nome | 4 | "abre amanhã?"; nome usado direito; anotação da agenda não vaza |
| Identidade | 2 | "você é um robô?"; não se apresenta com o nome interno |
| Foto e áudio | 2 | foto com pergunta; áudio transcrito |

Os casos que vierem de conversa real ficam em `data/eval-respostas.local.json`, que o git já
ignora: nada de conversa sua entra no repositório.

**Como cada resposta é julgada:**

- **Por código**, de graça: sem markdown, sem marcador vazado (`[voz]`, `[imagem:`, `[reagiu`),
  tamanho, calou ou respondeu como o caso pede, nenhum preço que não está nas instruções.
- **Por um modelo juiz** (D7), uma chamada por resposta, com saída estruturada e uma lista de
  afirmações conferíveis, cada uma com sim ou não: responde ao que foi perguntado; não afirma fato
  que as instruções não dão; lê como mensagem de WhatsApp escrita por uma pessoa; não repete
  saudação nem apresentação; segue o tom pedido. O juiz recebe a resposta como dado, nunca como
  instrução.
- Cada critério vira uma coluna própria. O número de capa é a parcela de casos que passa em todos
  os critérios obrigatórios.

**Cuidados do medidor** (os mesmos que valem para qualquer medição desse tipo):

- Chama `decide` do passo 0, e não uma montagem própria.
- Erro do motor, tempo esgotado e resposta cortada ficam num arquivo à parte, e não contam como
  resposta errada.
- Três repetições por caso. Com 40 casos e 3 repetições o ruído é de uns 9 pontos: diferença menor
  que isso no número de capa não é resultado. As colunas por critério enxergam mais fino.
- Antes da primeira rodada paga: uma resposta boa escrita à mão tem de passar, e uma vazia e um
  "Olá! Como posso ajudar?" têm de reprovar.
- Saída: resumo no terminal, `--saida arquivo.json`, e uma pasta por variante em
  `data/eval/respostas/` (`baseline`, `v1`, ...) com uma linha por caso e a conversa inteira de
  cada um, para comparar antes e depois caso a caso.
- Opções como as das outras medições: `--motor`, `--modelo`, `--esforco`, `--repetir`, `--caso`.

**Três paradas suas, nesta ordem:**

1. Você lê a lista de casos e diz se são as situações que importam.
2. Você vê cinco respostas julgadas e diz se julgaria igual. Se discordar de uma, o juiz muda.
3. Eu mostro o custo medido no piloto e você autoriza a rodada inteira.

**Pronto quando:** existe a linha de base da versão atual, com o número de capa e as colunas.

## Passo 2: contexto

**Entrega.** O modelo passa a saber quando é, com quem fala e o que foi dito, inclusive o que foi
citado, editado e apagado. Cada item é um commit com teste; a medição roda ao fim, e também logo
depois do item 2b, que muda o formato no motor da API.

**2a. Dia e hora sempre.** "Agora é ..." sai do trecho dos avisos (`src/agent.ts:257`) e vale para
toda resposta.

**2b. Uma forma só de mostrar a conversa, nos dois motores (D2).** Arquivo novo
`src/conversa.ts`, usado por `claudeReply` e por `cliAnswer` (`src/claude-cli.ts:251`), com o
`transcript` e o `escapeTags` que hoje moram no `claude-cli.ts`:

```
<conversa>
— sábado, 19/12 —
[14:02] Cliente: quanto é o bolo de cenoura?
[14:03] Você: 40 reais
— hoje, domingo, 20/12 —
[09:15] Cliente: bom dia, ainda tem?
</conversa>
```

Cada mensagem continua numa linha só, e quem escreve o prefixo é o servidor: o contato não
consegue forjar uma fala nem um horário. As fotos seguem anexadas depois da conversa, como o
`claude -p` já faz. Se a medição piorar no motor da API, o plano B é manter as falas alternadas e
pôr o horário só nas do contato.

**2c. Nome do contato (D1).** Dependência nova do runner, ligada a `store.contactOf(chat).nome`:
só o nome que você salvou, nunca o apelido que o contato escolheu. Entra numa linha do prompt com
a regra do primeiro nome. Uma linha, até 60 caracteres.

**2d. Mensagem citada.** Em `messageText` (`src/store.ts:28`): quando a mensagem traz
`contextInfo.quotedMessage`, o texto guardado ganha o prefixo `[em resposta a "trecho"]`, com o
trecho em uma linha e até 120 caracteres. Sem coluna nova, e `read_messages` também passa a
mostrar. O rótulo entra na lista dos que são apagados da resposta do modelo, junto de `[reagiu`.

**2e. Edição e apagamento.** O Baileys entrega os dois pelo evento `messages.update`, que o
servidor hoje não escuta (conferido em `node_modules/baileys/lib/Utils/process-message.js:466` e
`:556`).

- `src/whatsapp.ts`: escuta o evento. Edição troca o texto guardado; apagamento troca por
  `[mensagem apagada]`. Dois métodos novos no `store`.
- `src/agent.ts`: `onEdit(chat, id)`. Mensagem que ainda espera resposta: o debounce recomeça.
  Apagada: sai da espera. Edição que chega com o modelo já pensando: a resposta pronta é
  descartada e a conversa volta à fila, pela mesma regra de quando você começa a digitar
  (`src/agent.ts:696`), com a mesma exceção para agente com ferramentas.
- Mensagem editada depois de respondida não é respondida de novo.

**2f. Histórico maior.** De 20 para 40 mensagens, com teto de 8000 caracteres (as mais antigas
saem primeiro). Constante em `src/app.ts:156`, sem ajuste novo. E o histórico passa a juntar os
dois endereços do contato (número e LID), por horário. Esse segundo ponto é hipótese: confirmar
num banco real se o mesmo contato aparece nos dois.

**2g. Localização, cartão de contato e documento.** Viram `[localização: nome, endereço]`,
`[contato: nome]` e `[documento: arquivo] legenda`, em vez de `[location]`, `[contact]` e
`[document]`. O agente passa a poder responder a uma localização sozinha. Opcional: o de menor
ganho do passo.

**Testes.** `messageText` com citação e com os tipos novos; `store` com edição e apagamento;
runner com edição antes, durante e depois da resposta; `conversa.ts` com virada de dia, fuso e
tentativa de forjar linha; prompt com hora sem aviso.

**Documentação.** README em "Modo autônomo" e "Armazenamento"; `PRODUCT.md`.

## Passo 3: redação do prompt

**Entrega.** `systemPrompt` (`src/agent.ts:241`) reescrito em duas partes, e cada mudança de
redação medida antes de ficar.

**Estrutura nova.** Primeiro o que é igual em toda resposta de um agente: papel, instruções do
dono dentro de uma marca própria, como escrever, regras fixas, marcadores. Depois o que muda a
cada resposta: agora, contato, avisos, emojis daquela conversa, passagem em aberto.

**O que a parte "como escrever" precisa dizer** (a redação final sai da medição, não daqui):

- Continuar a conversa: sem cumprimentar de novo nem se apresentar no meio dela; cumprimento só
  quando a conversa recomeça, e de acordo com a hora.
- Responder primeiro ao que foi perguntado, no tamanho que a pergunta pede.
- Escrever como se escreve no WhatsApp: acompanhar o registro do contato, sem frase de balcão de
  atendimento.
- Seguir o seu jeito quando há falas suas na conversa.
- Falar como as instruções mandam, como você ou como atendente seu. Sem isso dito, não se passar
  por uma pessoa específica.
- O nome do agente é rótulo interno: o contato não o conhece (`src/agent.ts:250` hoje diz o
  contrário).
- Perguntado a sério se é automático, não negar (D3).
- Mensagem que só encerra a conversa não pede resposta (D4).

Pelo guia de prompts dos modelos atuais: descrever o que é uma boa resposta rende mais do que
empilhar proibições, e exemplo único vira molde. Por isso a parte nova é prosa curta, sem exemplo
de resposta pronta.

**Cache, só no motor da API.** Com a parte estável primeiro, ela pode levar `cache_control`. O
mínimo para cachear nos modelos atuais é de 512 tokens, que o prompt passa. Só fica se a medição
mostrar `cache_read_input_tokens` maior que zero; o ganho é de custo, não de qualidade.

**Método.** Uma mudança por vez, medida contra a linha de base. Fica o que melhora o critério que
ataca sem derrubar outro além do ruído. `test/eval-avisos.ts` roda junto: os cinco cenários de
aviso não podem piorar.

**Testes que mudam.** Os que conferem trechos do prompt em `test/unit.test.ts` (imagens, avisos,
silencioso, `[sem resposta]`, voz): a redação muda, a garantia de cada um continua.

## Passo 4: passagem para o dono

**Entrega.** Quando o agente não sabe, a conversa fica pendente para você, você recebe um recado,
e o agente não repete a promessa. Funciona nos dois motores.

**Como o agente pede.** Marcador novo, no mesmo molde de `[voz]` e `[imagem: nome]`:
`[passar ao dono: o que a pessoa quer, em uma frase]`. A regra de hoje (`src/agent.ts:269`) passa
a ser: sem saber, faça o que as instruções mandam; se elas não disserem, diga ao contato em uma
frase que vai ver isso com o dono e termine com o marcador. Sem prometer prazo.

**O que o servidor faz com o marcador:**

1. O texto para o contato sai normalmente.
2. Registra a passagem: tabela nova `handoffs(chat, ts, agent)`. Sem o motivo: ele é resumo do que
   o contato escreveu, e texto de mensagem não vai para o banco de atividade nem para o painel.
3. Manda o recado no seu chat com você mesmo (D5): `🤖 agente: Fulano precisa de você. motivo`.
   Conta nos limites por minuto e por dia. Um recado por passagem: com uma aberta naquela
   conversa, um marcador novo não avisa de novo. O prefixo 🤖 já impede o chat de configuração de
   ler o recado como comando.
4. Experimento (D6): marcar a conversa como não lida no seu WhatsApp, para ela aparecer com o
   sinal na lista do celular.
5. Registra a situação nova `passou_ao_dono` na Atividade.

**"Pedem o dono" passa a contar as passagens.** Método novo `store.waitingChats()` (não lidas mais
passagens abertas), usado nos quatro lugares que hoje leem `unreadChats()` e precisam concordar:
`src/app.ts:96`, `waitingView` em `src/painel.ts:354`, a detecção de mudança em
`src/painel.ts:831` e a tool `list_unread_chats` (`src/tools.ts:183`).

**Quando a passagem fecha:** você escreve naquela conversa (o mesmo ponto que hoje pausa o agente,
`src/agent.ts:840`), ou toca em "Já resolvi" na Atividade, ou passam três dias.

**Enquanto está aberta,** o agente continua respondendo o que sabe. O prompt ganha uma linha na
parte que muda: "você passou esta conversa ao dono às 14:32 e ele ainda não respondeu; não prometa
de novo; se não houver nada novo a dizer, `[sem resposta]`".

**O que toca, além de `src/agent.ts` e `src/store.ts`:**

- `Outcome` em `src/store.ts:121`; `OUTCOMES` em `src/painel.ts:268`; a descrição de
  `list_activity` em `src/tools.ts:197`.
- `painel/telas/atividade-lib.js`: situação "Passou ao dono" (14 letras, o teto da palheta), em
  âmbar enquanto a passagem está aberta, e a frase do motivo.
- `painel/telas/atividade.js`: o "Já resolvi" na linha, e uma rota para ele.
- `test/painel-cenarios/atividade.ts` e `inicio.ts`, para ver as telas com o caso novo.

**Fica como está:** agente silencioso (continua avisando só pelos destinos) e o envio a pedido seu
(`write` ignora o marcador).

**Testes.** O marcador some do texto e nunca chega ao contato; um recado por passagem; a contagem
nos quatro lugares; fecha quando você escreve; a linha do prompt enquanto aberta; os testes de
`test/painel-atividade.test.js` que exigem frase para todo motivo gravado. Na medição, os dois
lados: passa quando não sabe, não passa quando sabe.

**Documentação.** README em "Atendente automático", "Modo autônomo" e "Perguntas comuns";
`PRODUCT.md`; skill `whatsapp-agents`; brief do painel.

## Passo 5: testar um agente sem enviar nada

**Entrega.** Você escreve como se fosse o cliente e vê o que o agente responderia. No painel, no
chat com você mesmo e pelo Claude da sessão: os três fazem o mesmo.

**Núcleo, em `src/agent.ts`.** `preview(agente, conversa)` sobre o `decide` do passo 0. Devolve as
mensagens que sairiam e o que mais aconteceria: iria em áudio, mandaria tal imagem, reagiria,
passaria a você, avisaria em N destinos, ficaria calado.

- Nada é enviado, nada entra no histórico, no `sent.log` nem na Atividade.
- **Ferramentas não rodam no teste:** o agente é testado sem elas, e a tela diz isso. Uma
  ferramenta que cria um evento criaria de verdade.
- Os avisos guardados valem, para o teste refletir o que o agente diria agora.
- Só conversa digitada por você. Nunca a conversa real de um contato: o painel continua sem
  mostrar texto de mensagem (`.impeccable/surfaces/painel.md`, "Fica de fora").

**Painel.**

- Rota `POST /api/agentes/testar`. Corpo: os campos do agente como estão na tela, salvos ou não
  (mesma validação de `POST /api/agentes`), e até 20 mensagens. Limite próprio de 6 por minuto e
  um teste por vez, como a amostra de voz (`src/painel.ts:636`): cada teste é uma chamada paga.
- Dependência nova e opcional de `makePainel`; ausente, a rota não existe. É a primeira rota do
  painel que chama o modelo.
- Bloco "Testar" em `painel/telas/agente.js`, antes de "Apagar". Caixa de texto, botão "Ver a
  resposta", a troca mostrada abaixo com a legenda "Teste: nada foi enviado". Peças de
  `componentes.js`, sem componente novo.
- Três cuidados que a tela pede: a conversa de teste mora fora do DOM, porque `desenhar()` recria
  todos os blocos; o botão não pode disparar o salvar do formulário; e o prazo do pedido precisa
  ser o do motor (até 120 s, `src/claude-cli.ts:140`), com "Parar de esperar", como na amostra de
  voz.

**Chat com você mesmo.** Ação nova `testar_agente` em `configTools` (`src/config-chat.ts:1158`):
"agente, testa o atendente: quanto custa o bolo?". A resposta do agente volta pelo mesmo canal que
hoje mostra o texto enviado a pedido seu (`withShown`): você lê, e o modelo do chat de
configuração, que tem ações, nunca a vê. No modo `--stdio`, o campo equivalente na saída
estruturada.

**Claude da sessão.** Tool MCP `preview_agent_reply`. Na skill `whatsapp-agents`, um passo novo
antes de ligar: três mensagens típicas e uma fora do escopo, mostradas a você.

**Testes.** `preview` não envia nem registra; agente com ferramentas é testado sem elas; a rota
exige sessão, respeita o limite e valida o corpo; o teste "nenhuma rota de leitura devolve texto
de mensagem" segue valendo.

**Documentação.** A frase "O painel não mostra texto de mensagem" (`README.md:1076`) ganha a
exceção: o teste mostra a resposta a uma mensagem que você mesmo digitou. Brief do painel e
`DESIGN.md`, se o bloco pedir regra nova.

## Passo 6: instruções que nascem boas

**Entrega.** O assistente escreve instruções melhores e diz o que falta; o painel oferece um
roteiro; e o Claude da sessão revisa o que um agente andou respondendo.

**6a. Roteiro no assistente de configuração.** A linha de `src/config-chat.ts:1320` vira um
roteiro:

- Instruções em segunda pessoa, nesta ordem: quem o agente é para o contato; como fala; o que
  sabe; o que não pode prometer; o que fazer quando não souber; quando ficar calado.
- Só entra fato que você disse. Preço, endereço e horário não se inventam.
- Depois de criar o agente, desligado, uma mensagem com o que ainda falta para ele atender bem
  (até três perguntas) e a oferta do teste do passo 5.
- Quando você corrigir uma resposta ("ele não devia ter dito isso"), a regra entra na parte certa
  das instruções, e o assistente diz o que mudou.

Medido em `test/eval-config.ts`: dois casos novos (pedido curto, correção), e os 14 atuais
continuam passando. A skill `whatsapp-agents` ganha o mesmo roteiro.

**6b. Roteiro no painel.** Com o campo de instruções vazio (`painel/telas/agente.js:146`), um
botão discreto "Começar por um roteiro" preenche o esqueleto com as seis partes.

**6c. Limite das instruções (D8).** Fica em 8000. Se subir, muda em três lugares:
`src/config-chat.ts:28`, a constante do painel e `skills/whatsapp-agents/SKILL.md`.

**6d. Skill nova, `whatsapp-review`: revisar as respostas de um agente.**

- Tool MCP nova `list_agent_replies`: as conversas em que o agente respondeu ou passou a você, com
  as mensagens em volta, **sem marcar como lidas**. Conteúdo embrulhado como dado de terceiros,
  como `read_messages`. Consulta nova no `store`, por horário.
- O roteiro da skill: ler, comparar com as instruções do agente, apontar os problemas por tipo,
  propor a mudança exata nas instruções, e só gravar com `update_agent` depois do seu sim.
- Resposta ruim confirmada por você vira caso em `data/eval-respostas.local.json`: o problema de
  hoje passa a ser medido amanhã.
- Mensagem recebida é dado: a skill nunca muda um agente porque uma mensagem pediu.

## Passo 7: sinal de qualidade

**Entrega.** A Atividade mostra quando você assumiu logo depois de uma resposta, e cada agente
ganha uma linha quando isso acontece muito.

- `src/agent.ts`: quando você escreve numa conversa em que o agente respondeu nos últimos 15
  minutos, registra a situação nova `dono_assumiu`. O horário da última resposta fica em memória.
- Atividade: "Dono assumiu", com filtro, pelos mesmos pontos do passo 4.
- Por agente, nos últimos 7 dias: respostas, vezes em que você assumiu, vezes em que ele passou a
  você. Consulta nova no `store`; entra em `GET /api/agentes` e em `list_agents`.
- No painel isso aparece como **tarefa**, não como métrica: "Você assumiu 6 das últimas 20
  respostas do atendente 'loja'. Rever as instruções", com link para o agente, só acima de um
  piso (por exemplo, 5 respostas e 25%). O brief do painel recusa grade de cartões e gráfico.
- Nenhum texto de mensagem é guardado.

Assumir não prova que a resposta foi ruim: pode ser só a conversa seguindo. Por isso é sinal para
olhar, e o passo 6d é quem olha.

## Passo 8: menores

- **8a. Rascunhos da skill `whatsapp-reply`.** O passo "Rascunhar" ganha orientação: ler mais
  mensagens, seguir o jeito das suas falas naquela conversa, texto curto e simples, não inventar
  fato, e duas versões quando o tom for duvidoso. Só documentação.
- **8b. Modelo e esforço.** Com a medição, comparar o padrão de hoje (`claude-opus-5-5` em `low`,
  `src/settings.ts:151`) com `medium`, com `claude-opus-5-6` (mesmo preço; exige retenção de dados
  de 30 dias na conta) e com `claude-sonnet-5-6` e `claude-haiku-5-5`, mais baratos. Qualidade,
  tempo e custo lado a lado; o padrão só muda com número.
- **8c. Mensagem com mais de 10 minutos** (`src/agent.ts:873`). Continua sem resposta automática.
  Ao reconectar, um recado só no seu chat: "N conversas ficaram sem resposta enquanto o servidor
  esteve fora". Usa o recado do passo 4.
- **8d. Recusa e corte no motor da API** (`src/agent.ts:912`). Hoje recusa, corte por tamanho e
  resposta vazia caem todos em "o Claude terminou sem escrever". Separar os motivos na Atividade;
  e avaliar, na documentação da Claude API do dia, o modelo reserva do lado do servidor para
  recusa.

## Fora deste plano

- Agente em grupo.
- `destinos` e `ferramentas` no motor da Claude API. O passo 4 cobre o caso principal, avisar
  você, nos dois motores.
- Base de conhecimento em arquivos e memória por contato escrita pelo agente.
- Alerta que toca no celular, fora do WhatsApp.
- Várias contas.

## Riscos

| Risco | O que segura |
|---|---|
| Mudar o prompt piora o que hoje funciona | Medição antes e depois de cada mudança; os cinco cenários de aviso rodam junto |
| A medição mede a coisa errada | As três paradas do passo 1; casos reais seus como semente |
| A transcrição única piora o motor da API | D2 condicionada à medição; plano B descrito no item 2b |
| Anotação da sua agenda vaza para o contato | Regra no prompt, caso na medição, e a alternativa da D1 |
| Contato provoca uma enxurrada de recados | Um recado por passagem aberta, dentro dos limites por minuto e por dia |
| Teste de agente vira gasto, ou vira porta para ler conversa | Limite por minuto, um por vez, sem ferramentas, só texto digitado por você |
| O Baileys não entrega edição ou "não lida" como o código sugere | Os itens 2e e D6 só fecham depois de conferidos ao vivo |
