# Ponte MCP: desenho, modelo de ameaça e medidas

Investigação do plano 030, de 2026-12-27. Nada de `src/` mudou. O protótipo está em
`prototipos/ponte-mcp/` e é descartável.

**Atenção ao ler as medidas:** todas vieram de um servidor MCP **falso**, escrito para este
protótipo (`servidor-falso.ts`). Nenhum servidor MCP do dono foi chamado, a configuração de MCP
dele não foi lida e os servidores de referência do projeto MCP não foram baixados. O que o
`claude -p` faz com o portão está medido; como os conectores reais devolvem arquivo **não** está.

## Fontes

- Claude Code 2.1.323, `claude --help` e <https://code.claude.com/docs/en/mcp> (formato de servidor
  HTTP com `headers`, limite de resultado de tool, imagens em resultado).
- `@modelcontextprotocol/sdk` 1.32.3: documentação do repositório `typescript-sdk` (pelo Context7)
  e o código instalado (`client/stdio.js`, `shared/protocol.js`).
- Node 26.13.1. Modelo dos experimentos: `claude-haiku-5-5`, esforço `low`.

Importações usadas pelo protótipo (todas com o prefixo `@modelcontextprotocol/sdk/`):

| Para | Importação |
|---|---|
| Cliente | `client/index.js` (`Client`) |
| Cliente por stdio e por HTTP | `client/stdio.js`, `client/streamableHttp.js` |
| Servidor de baixo nível | `server/index.js` (`Server`) |
| Transportes do servidor | `server/stdio.js`, `server/streamableHttp.js` (sem sessão: `sessionIdGenerator: undefined`) |
| Esquemas das requisições | `types.js` (`ListToolsRequestSchema`, `CallToolRequestSchema`, `ReadResourceRequestSchema`) |

## O que a ponte faz

O servidor do plugin passa a ser o único que fala com os servidores MCP do dono. O agente fala
com o plugin, num endereço local que só vale enquanto a resposta é gerada. O caminho de uma
resposta:

1. **Mensagem do contato.** O runner decide que o agente vai responder.
2. **Execução aberta.** O portão gera um token de 32 bytes, anota quais ferramentas aquele agente
   pode usar e escreve um arquivo de configuração temporário, que só o usuário do processo lê.
3. **Ferramenta chamada pelo portão.** O `claude -p` chama `mcp__servidor__tool` como hoje. O
   portão recusa o que não está liberado, impõe os argumentos fixos e chama o servidor de origem,
   que já está ligado.
4. **Anexo na bandeja.** Arquivo devolvido fica na memória do servidor. O modelo vê só
   `[anexo a1: application/pdf, 90 KB, contrato.pdf]`.
5. **Pedido de entrega.** O modelo responde com o texto e, no campo `anexos`, a etiqueta e o
   jeito de entregar.
6. **Conferência.** O runner confere agente, tipo pelos bytes, tamanho, quantidade, pausa do dono
   e limites.
7. **Envio**, só para a conversa que escreveu.
8. **Execução fechada.** O token deixa de valer, o arquivo é apagado e a bandeja é esvaziada.

## Decisões

**Nome das tools pelo portão: um caminho por servidor (`/ponte/<servidor>`), com o nome original,
e o nome continua `mcp__servidor__tool`** (E1); o campo `ferramentas` não muda. Perdeu: um
servidor só chamado `ponte`, que mudaria o nome de toda tool já gravada.

**Entrega: campo `anexos` na saída estruturada, e não a tool `entregar`,** com o formato da
etiqueta dito no esquema. O E4 mostrou que sem o formato o modelo acha o arquivo certo, mas
devolve o nome dele em 6 de 10; com `pattern` e descrição, 10 de 10, igual à tool. O campo ganha
porque a entrega continua sendo decisão do runner: pausa do dono, limites e descarte de resposta
velha valem para o anexo. A tool entregou 10 de 10, mas de 1,7 a 2,3 s antes de o `claude -p`
terminar, e o que já saiu não se desfaz.

**Token: no cabeçalho `Authorization`, dentro do arquivo de `--mcp-config` de modo 0600, nunca na
linha de comando** (E5). Perderam: a linha de comando (aparece em `ps`) e o caminho da URL
(aparece em log e em mensagem de erro).

Alternativas descartadas no resto do desenho:

- **Bytes em base64 pelo modelo:** caro, lento, e o modelo corrompe base64 longo. Além disso, um
  texto de 120 mil caracteres já estoura o limite de resultado do Claude Code (E3).
- **Hook de pós-tool para capturar o binário:** o agente roda sem settings de propósito.
- **Código por conector:** o dono pediu o contrário.
- **`--mcp-config` direto nos servidores do dono, só com o campo de anexos:** sem o portão não há
  bandeja, argumentos fixos nem corte de resultado grande; e o `structuredContent` chega ao modelo
  no lugar do texto (E3).
- **Entrega para qualquer destino liberado:** abriria saída para terceiros a um modelo que acabou
  de ler conteúdo não confiável.

O que o portão precisa fazer, além do que o desenho já previa:

- descartar `structuredContent` e `outputSchema`, que passariam por fora da bandeja;
- cortar o texto para o resultado inteiro ficar abaixo de 50.000 caracteres;
- trocar a mensagem de erro da origem por uma frase fixa;
- limpar o nome do anexo antes de pôr na etiqueta (é dado de terceiro).

## Modelo de ameaça

Quem ataca: (a) o contato que escreve para o agente; (b) o autor de um conteúdo que uma tool lê;
(c) um servidor MCP malicioso ou comprometido; (d) outro processo ou usuário da mesma máquina;
(e) uma sessão do Claude induzida por uma mensagem que ela leu. O que se protege: os dados do dono
que as tools alcançam, a conta de WhatsApp e os segredos dos servidores MCP.

| # | Ameaça | Contramedidas | Risco que sobra |
|---|---|---|---|
| T1 | O contato induz o agente a buscar e mandar um arquivo que não devia | Lista de tools por agente; argumentos fixos; entrega desligada por padrão e ligada por tipo; teto de anexos e de tamanho; chamadas e entregas no registro de atividade, sem conteúdo | Dentro da pasta e das tools liberadas, pode sair o arquivo errado. O argumento fixo só limita se a ferramenta respeitar aquele argumento |
| T2 | O conteúdo de um arquivo ou o resultado de uma tool traz instruções | Resultado rotulado como dado, com `<` trocado; nome do anexo limpo; `structuredContent` descartado; regra fixa no prompt; anexo só para a conversa de origem; a entrega não aceita destinatário; `destinos` com a trava dupla | O modelo pode obedecer dentro do que já podia fazer. Descrição e esquema de tool também são texto de terceiro |
| T3 | Uma ferramenta que altera dados é usada a mando do contato | Liberação ferramenta por ferramenta, conferida no portão e no `--allowedTools` (E1); argumentos fixos; `readOnlyHint` e `destructiveHint` só como informação não confiável | Ferramenta de escrita liberada num agente aberto pode ser acionada por quem escrever |
| T4 | Servidor MCP malicioso, ou que muda a descrição de uma tool depois de liberada | Descrição e esquema mostrados ao liberar; impressão digital guardada; mudou, volta para "não liberada" (não prototipado) | O servidor devolve o que quiser e roda como processo do usuário do plugin. O dono precisa confiar em quem cadastra |
| T5 | Outro processo ou usuário da máquina chama o portão | Token por execução, que morre com ela; só `127.0.0.1`; arquivo 0600; token fora de `ps` (E5) | Processo do mesmo usuário lê a pasta de dados inteira. Outro usuário vê em `ps` o system prompt, com as instruções do agente, o que já acontece hoje |
| T6 | O segredo de um servidor MCP vaza para o navegador, o modelo ou o log | No painel o segredo só entra; erro da origem vira frase fixa (conferido no autoteste) | Fica em texto no disco. A saída de erro de um servidor stdio vai para a do plugin, se o portão não a tratar |
| T7 | Sessão do Claude induzida grava `ferramentas` num agente | Só vale o liberado no servidor, e liberar é só pelo painel | A sessão pode apontar um agente para uma tool já liberada para outro |
| T8 | Agente aberto a todos com tool de leitura | Confirmação explícita, em vermelho, no painel | Depois de confirmado, é T1 com o público inteiro |
| T9 | Volume e custo: arquivo enorme, laço de tools, bandeja cheia | Teto por anexo, por bandeja e de anexos por resposta; corte do texto; tempo limite do `claude -p` e do cliente MCP; limites por conversa, minuto e dia | O cliente do SDK lê o recurso inteiro na memória antes de o teto valer |

**O que nenhuma trava cobre:** as listas limitam *o que* o agente alcança. *Quando* ele usa o que
foi liberado depende do modelo, e quem escreve para o agente pode tentar induzi-lo. A ponte não
muda isso; ela dá ao dono listas mais estreitas (argumentos fixos, entrega por tipo) e deixa tudo
à vista.

## Medidas

2026-12-27, Claude Code 2.1.323, servidor falso. Cada comando roda com
`node prototipos/ponte-mcp/<arquivo>`.

| Exp. | Comando | Resultado |
|---|---|---|
| E1 | `e1-portao-aceito.ts` | Funcionou: servidor HTTP em `127.0.0.1` conectado com `--strict-mcp-config`; tool aparece como `mcp__falso__buscar_texto`; argumento fixo venceu o do modelo; tool fora de `--allowedTools` negada pelo `claude` (entra em `permission_denials`, não chega à origem). No início da sessão só o servidor da configuração e plugins embutidos (`@builtin`) |
| E2 | `e2-tempo.ts` | 5 vezes cada, alternadas. Direto por stdio: mediana 3708 ms, pior 4243 ms. Portão: mediana 3772 ms, pior 4516 ms. Subida do servidor falso sozinho: mediana 263 ms, pior 369 ms. **Sem diferença mensurável** |
| E3 | `e3-tipos.ts` | Tabela abaixo |
| E4 | `e4-etiqueta.ts` | 10 vezes cada. Campo `anexos` sem formato: etiqueta certa 4/10 (nas outras 6 veio o nome do arquivo certo). Campo com formato: 10/10. Tool `entregar`: 10/10, sempre antes de o `claude -p` terminar (1653 a 2255 ms antes) |
| E5 | `e5-token.ts` | Token não aparece em `ps` (6 amostras); arquivo modo 600. Aparecem o caminho do arquivo, o system prompt e a lista de `--allowedTools` |

E3, o que o servidor falso devolveu (tamanho do campo no protocolo; binário vai em base64). Os
tipos foram escolhidos por quem escreveu o servidor: isto prova que o portão trata cada um, não
que os conectores reais os usam.

| Tool | Blocos | Pelo portão |
|---|---|---|
| `buscar_texto` | `text` 44 B | texto rotulado |
| `buscar_imagem` | `image` 320 KB | etiqueta |
| `buscar_audio` | `audio` 40 KB | etiqueta |
| `buscar_recurso` | `resource` com `blob` 120 KB | etiqueta |
| `buscar_link` | `resource_link` | lido com `resources/read`, etiqueta |
| `base64_em_texto` | `text` 120 KB | passa como texto (não vira anexo) |
| `estruturado` | `text` 13 B + `structuredContent` | só o texto |
| `falhar` | `text` 65 B, `isError` | frase fixa |
| `resposta_grande` | `text` 215 KB | o protótipo não corta |

O que o `claude -p` fez, chamando o modelo:

- `resposta_grande`, direto e pelo portão: o modelo recebeu cerca de 1 KB de aviso ("exceeds
  maximum allowed tokens", com o caminho de um arquivo) e **não achou** o código da última linha.
  Sem tools nativas ele não tem como ler o arquivo. Depois da execução o arquivo citado não
  existia.
- `estruturado` direto: o modelo recebeu o `structuredContent` (122.894 caracteres, que também
  estourou o limite) **no lugar** do texto de 13 B. Pelo portão: só o texto.

## Limites conhecidos

- Conector que devolve base64 dentro de um bloco de texto não é reconhecido como anexo. Melhoria:
  reconhecer um bloco de texto grande que é base64 válido e conferir o tipo pelos bytes, **antes**
  de cortar o texto.
- Ferramentas só no motor `claude -p`.
- Blocos `image` e `audio` do protocolo não têm nome de arquivo. O servidor falso mandou o nome
  num `_meta` inventado. Com servidor real, o portão precisa criar o nome, e várias imagens na
  mesma resposta só se distinguem pelo texto que vier junto.
- Pelo portão o modelo deixa de ver imagem devolvida por tool. Hoje ele a vê (documentação do
  Claude Code), então um agente que usa isso muda de comportamento.
- O cliente por stdio do SDK passa ao servidor só um ambiente mínimo (`HOME`, `PATH` e poucos
  mais) e o `env` declarado. A expansão `${VAR}` do arquivo de configuração é recurso do Claude
  Code e o portão teria de fazê-la.
- Tempo limite padrão do cliente do SDK: 60 s por requisição.
- Não verificado: servidor que exige OAuth, inclusive os conectores do claude.ai (o do Google
  Drive, por exemplo). No E1 só o servidor passado em `--mcp-config` foi carregado. O portão só
  alcança o que tiver comando ou URL com credencial própria.

Só um servidor real confirma:

1. como cada conector devolve arquivo (a condição de parada do E3 não pôde ser avaliada);
2. se a ligação mantida aberta poupa tempo (servidor que sobe por `npx` demora mais que o falso);
3. se o `resource_link` dele é legível por `resources/read`;
4. se os argumentos fixos de busca realmente prendem o alcance;
5. de que variáveis de ambiente e de que autenticação ele precisa;
6. se algum devolve só `structuredContent`, sem texto (o portão entregaria resultado vazio);
7. quanto tempo as chamadas levam.

## O que muda nos planos 031 e 032

Plano 031:

- Passo 2, filtro: o corte de 20.000 caracteres é necessário; somar um teto para o resultado
  inteiro (vários blocos), abaixo de 50.000.
- Passo 2, `call`: erro da origem (`isError` ou exceção) vira frase fixa; `structuredContent` e
  `outputSchema` nunca são repassados. Acrescentar testes.
- Passo 4: passar ao servidor stdio o ambiente de que ele precisa, expandir `${VAR}`, definir o
  tempo limite do cliente e não repassar a saída de erro dele sem tratamento.
- Passo 8: avisar que o modelo deixa de ver imagens devolvidas por tool.

Plano 032:

- Passo 4: a etiqueta no esquema precisa de `pattern` `^a[0-9]+$` e descrição ("nunca o nome do
  arquivo"). Medido com o campo chamado `etiqueta`; o plano usa `id`, que não foi medido. Usar o
  padrão só no esquema enviado ao `claude`: na validação da resposta, item com etiqueta inválida é
  descartado sozinho, sem derrubar o texto.
- Passo 2: criar nome para `image` e `audio`, que chegam sem nome.
- Passo 2: se a heurística de base64 entrar, roda antes do corte de texto.
- Decisão entre campo e tool: campo `anexos`, como o plano já assume.
