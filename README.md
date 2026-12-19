<p align="center">
  <img src="assets/logo/symbol-app-icon.svg" width="128" height="128" alt="Logo do whatsapp-claude-plugin: balão de fala em forma de localizador de QR code">
</p>

# whatsapp-claude-plugin

Plugin do Claude Code que lê e responde mensagens do WhatsApp do usuário. Um servidor MCP
conecta na conta via [Baileys](https://github.com/WhiskeySockets/Baileys) (sem navegador), com
login por QR code; uma skill conduz o fluxo ler → rascunhar → enviar com aprovação.

> **Risco**: Baileys é automação não oficial e viola os termos do WhatsApp. O número pode ser
> banido sem aviso. A via oficial é a WhatsApp Cloud API.

## Requisitos

- Node.js >= 23.6 (roda TypeScript direto, sem build)
- Docker, só para o modo nuvem

## Uso local (plugin)

Três formas de conectar; em todas, rode `npm ci` na pasta do plugin antes.

**Claude Code no terminal, instalação permanente:**

```bash
claude plugin marketplace add /caminho/para/whatsapp-claude-plugin
claude plugin install whatsapp@whatsapp-claude-plugin
```

**Claude Code no terminal, só nesta sessão:**

```bash
claude --plugin-dir .
```

**Claude Desktop:** na aba Code, numa sessão local, use o botão **+** para instalar plugins e
escolha `whatsapp`. Para conectar o Desktop a um servidor que já roda em nuvem, veja a seção
seguinte.

Ao instalar, o Claude pede a allowlist, se o modo autônomo fica ligado e, opcionalmente, a chave
da Claude API. Na sessão, chame `/whatsapp:whatsapp-reply`. No primeiro uso o Claude mostra um QR;
escaneie em WhatsApp > Dispositivos conectados > Conectar dispositivo.

Instalado assim, o servidor só existe enquanto houver uma sessão do Claude aberta. Para o agente
ficar ativo o dia todo, use o modo nuvem.

## Uso em nuvem (HTTP)

```bash
WHATSAPP_MCP_TOKEN=$(openssl rand -hex 32) docker compose up -d --build
```

O endpoint MCP fica em `POST /mcp` com `Authorization: Bearer <token>`; `GET /health` é aberto.
A porta só abre em `127.0.0.1`: publique por um proxy com TLS, nunca direto, pois o token
trafega em texto. Quem tem o token lê as mensagens e envia para a allowlist.

Roda em qualquer máquina com Docker que fique ligada (um VPS, por exemplo). Para dar TLS sem
abrir porta, um túnel resolve (Cloudflare Tunnel, Tailscale Funnel) ou um proxy reverso (Caddy).
Depois, conecte o Claude Code ou o Claude Desktop (aba Code) a esse servidor:

```bash
claude mcp add --transport http --scope user whatsapp https://seu-endereco/mcp --header "Authorization: Bearer SEU_TOKEN"
```

O pareamento por QR funciona igual pelo servidor remoto: peça ao Claude para conectar o WhatsApp.

### Publicar a imagem

A imagem leva o código empacotado e minificado num arquivo só (`npm run build`, com esbuild), sem
o fonte TypeScript. Isso dificulta a leitura por quem baixar a imagem, não impede: nomes de
funções somem, mas os textos (prompts, mensagens) continuam legíveis e a lógica pode ser
reconstruída. Não trate como proteção de código.

O workflow `.github/workflows/docker.yml` roda os testes e publica em `ghcr.io/<dono>/<repo>`:

```bash
git tag v0.1.0
```

```bash
git push origin v0.1.0
```

Também dá para disparar à mão na aba Actions. O repositório pode ficar privado: a imagem nasce
privada e você a torna pública em Packages > o pacote > Package settings > Change visibility.
`.env`, `data/` e `.git` nunca entram na imagem (`.dockerignore`).

## Configuração

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_ALLOWLIST` | vazia | Números com DDI ou JIDs que podem receber envios, separados por vírgula. Vazia = nenhum envio. |
| `WHATSAPP_MAX_PER_MINUTE` | `5` | Limite de envios por minuto. |
| `WHATSAPP_DATA_DIR` | `./data` | Pasta da sessão e das mensagens. No plugin: `${CLAUDE_PLUGIN_DATA}`. |
| `PORT` | ausente | Definida = modo HTTP; ausente = stdio. |
| `HOST` | `127.0.0.1` | Interface do modo HTTP. |
| `WHATSAPP_MCP_TOKEN` | — | Obrigatório no modo HTTP, mínimo 32 caracteres. |
| `WHATSAPP_MEDIA_DIR` | ver abaixo | Pasta de onde `send_image` pode ler arquivos. |
| `WHATSAPP_RETENTION_DAYS` | `30` | Dias que uma mensagem fica no banco. |
| `WHATSAPP_MAX_IMAGES` | `50` | Teto do catálogo de imagens. |
| `LOG_LEVEL` | `warn` | Nível do log (stderr). |

No plugin, a allowlist é preenchida na configuração `allowlist` do próprio plugin.

### Imagens

`send_image` envia JPEG, PNG ou WebP de até 5 MB, de um arquivo no servidor (`path`) ou do conteúdo
em base64. O tipo é conferido pelo conteúdo do arquivo, não pela extensão: outro arquivo renomeado
para `.png` é recusado.

- Como plugin local, `path` aceita qualquer arquivo da sua máquina.
- No modo nuvem, só arquivos dentro de `WHATSAPP_MEDIA_DIR` (padrão: `media/` na pasta de dados),
  com links simbólicos resolvidos. Coloque ali as imagens que podem ser enviadas.

### Catálogo de imagens para os agentes

O agente autônomo pode mandar imagens, mas só as que você pôs no catálogo. Numa sessão do Claude:

1. Peça para guardar a imagem: o Claude olha, escreve uma descrição e chama `save_image`.
2. Ligue as imagens no agente: campo `imagens` em `set_agent`, ou pelo chat de configuração
   ("liga as imagens do atendente"). Desligado por padrão.

Na hora de responder, o agente recebe a lista "nome: descrição" e pode pedir uma imagem por
resposta. O texto vai como legenda.

**Do Google Drive.** Com o conector do Drive ligado no Claude e o plugin instalado localmente,
peça "guarda no catálogo as imagens da pasta Cardápio do meu Drive". O Claude baixa cada uma pelo
conector, olha e guarda. Só funciona com o plugin local: o conector grava o arquivo no seu
computador, onde um servidor em nuvem não alcança. Para a nuvem, copie as imagens para a pasta
`media/` do servidor e peça ao Claude para guardá-las de lá.

- O agente escolhe pelo nome, entre os nomes do catálogo. Não tem como mandar outro arquivo.
- Ele decide pela descrição, não vê a imagem. Descrição errada, imagem errada: revise com
  `list_images` e tire o que estiver velho com `delete_image`.
- Tudo que entra no catálogo pode sair para qualquer cliente no escopo do agente, sem aprovação.
  Não guarde documento nem foto pessoal.

## Modo autônomo

Um agente responde sozinho às mensagens que chegam, sem aprovação por envio. No modo nuvem fica
ativo o tempo todo; como plugin local, só enquanto houver sessão do Claude aberta. Desligado por
padrão.

> **Risco maior**: resposta automática a desconhecidos é o padrão de uso que o WhatsApp pune com
> banimento. Os limites abaixo reduzem o risco, não eliminam. Comece com `contatos` restrito.

1. Suba com `WHATSAPP_AGENT=on` e escolha o motor (abaixo).
2. Numa sessão do Claude, peça para criar o agente: a tool `set_agent` recebe nome, instruções,
   contatos (vazio = todos), horário (ex. `8-18`, no fuso do servidor: defina `TZ`) e `ativo`.

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_AGENT` | ausente | `on` liga o modo autônomo; qualquer outro valor desliga tudo. |
| `ANTHROPIC_API_KEY` | — | Credencial da Claude API. Definida = motor `api`. |
| `WHATSAPP_AGENT_ENGINE` | automático | `api` ou `claude`. Sem valor: `api` se houver chave, senão `claude`. |
| `WHATSAPP_CLAUDE_BIN` | `claude` | Caminho do Claude Code usado pelo motor `claude`. |
| `WHATSAPP_AGENT_MODEL` | `claude-opus-5-5` | Modelo que escreve as respostas. |
| `WHATSAPP_AGENT_MAX_PER_CHAT_HOUR` | `10` | Respostas por conversa, por hora. |
| `WHATSAPP_AGENT_MAX_PER_DAY` | `200` | Teto de respostas por dia (e de custo). |
| `WHATSAPP_AGENT_PAUSE_HOURS` | `2` | Silêncio numa conversa depois que você responde nela. |
| `WHATSAPP_AGENT_WAKE_WORD` | `agente` | Palavra que acorda o chat de configuração. |

`WHATSAPP_MAX_PER_MINUTE` também vale para o agente. O que protege no lugar da aprovação:

- A resposta vai só para a conversa que escreveu; o modelo não escolhe destinatário e não tem tools.
- Só conversa individual, mensagem de texto, recebida há menos de 10 minutos. Grupos ficam de fora.
- Você respondeu pelo celular: o agente sai daquela conversa pelo tempo de pausa.
- Várias mensagens seguidas viram uma resposta só (espera 8 s de silêncio).
- O agente pode errar ou ser induzido a dizer bobagem. Escreva nas instruções o que ele **não**
  pode prometer; nenhuma trava técnica cobre isso.

### Motores

Quem escreve as respostas do agente e do chat de configuração:

| Motor | Credencial | Observações |
|---|---|---|
| `api` | `ANTHROPIC_API_KEY`, cobrada por uso | Caminho que a Anthropic documenta para serviços automáticos. |
| `claude` | Login do Claude Code instalado (`claude -p`) | Sem chave. Consome o limite do seu plano. |

> **Antes de usar o motor `claude` com clientes**: a documentação do Claude Code diz que os planos
> por assinatura cobrem uso individual e pede chave de API para produtos e serviços automáticos.
> Um agente respondendo terceiros o dia todo com a sua assinatura fica fora do que ela cobre
> explicitamente. Leia os termos do seu plano; na dúvida, use o motor `api`.

No motor `claude`, cada resposta é um processo `claude -p` novo, sem tools, sem servidores MCP,
sem settings e sem sessão gravada. Por isso ele não enxerga conectores do claude.ai.

Em nuvem, o motor `claude` precisa do Claude Code dentro da imagem e de um token:

```bash
claude setup-token
```

Rode isso numa máquina com navegador, copie o token (vale um ano) e suba com:

```bash
CLAUDE_CLI=1 CLAUDE_CODE_OAUTH_TOKEN=o-token WHATSAPP_AGENT=on WHATSAPP_MCP_TOKEN=$(openssl rand -hex 32) docker compose up -d --build
```

### Chat de configuração

Com o modo autônomo ligado, você configura os agentes pelo próprio WhatsApp, sem abrir o Claude:
escreva no chat **com você mesmo** começando por `agente`.

```
agente, cria um atendente para a padaria: horário 7h às 19h, não fecha encomenda nem dá desconto
agente lista o que tem
agente desliga todos
```

O servidor responde ali, com o prefixo 🤖. Depois da primeira mensagem a conversa segue por 10
minutos sem repetir a palavra. O que não começa por `agente` é anotação sua: não é lido pelo
Claude nem respondido.

**Dê um nome ao assistente.** Peça `agente, quero te chamar de Bia` e ele passa a atender por
`Bia` e a se apresentar assim. O nome tem de ser uma palavra só, fica guardado entre reinícios e
pode ser trocado de novo do mesmo jeito. `agente` continua valendo, para quem esquecer o nome; essa
palavra padrão muda em `WHATSAPP_AGENT_WAKE_WORD`.

Em áudio, o começo da transcrição é comparado ao nome com tolerância de uma letra ("Via" vale por
"Bia"), porque o transcritor erra nomes próprios. Nomes curtos e incomuns funcionam melhor.

- Só mensagem enviada pela própria conta, no chat dela consigo mesma, é aceita. Quem tem um
  aparelho vinculado à conta configura os agentes.
- O Claude desse chat só tem quatro ações: listar, salvar e apagar agente, e trocar o próprio nome.
  Não lê conversas nem envia mensagem a terceiros.
- Cada mensagem ali é uma chamada ao motor configurado (Claude API ou `claude -p`).

## Áudios

Áudio recebido é transcrito na própria máquina pelo [whisper.cpp](https://github.com/ggml-org/whisper.cpp)
e entra como mensagem de texto: o agente responde a ele, o chat de configuração aceita comando
por voz ("agente, ...") e `read_messages` mostra a transcrição. O áudio não vai para terceiros.

- **Docker**: já vem pronto, com o modelo `small`. Outro modelo:
  `docker compose build --build-arg WHISPER_MODEL=base` (mais rápido, erra mais) ou `medium`.
- **Local**: instale `ffmpeg` e o `whisper-cli`, baixe um modelo ggml e aponte
  `WHATSAPP_WHISPER_MODEL` para o arquivo. Sem essa variável, áudio segue aparecendo como `[audio]`.

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_WHISPER_MODEL` | ausente | Caminho do modelo ggml. Ausente = sem transcrição. |
| `WHATSAPP_WHISPER_BIN` | `whisper-cli` | Executável do whisper.cpp. |
| `WHATSAPP_WHISPER_LANG` | `pt` | Idioma falado nos áudios. |
| `WHATSAPP_AUDIO_MAX_SECONDS` | `120` | Áudio mais longo não é transcrito. |

Só áudio de conversa individual, recebido há menos de 10 minutos. Uma transcrição por vez, na CPU:
um áudio de 1 minuto pode levar dezenas de segundos. A transcrição erra, sobretudo nomes e números;
o agente responde ao que foi entendido.

### Respostas em voz

Quando o cliente manda áudio, o agente pode responder com mensagem de voz, na voz que você
escolher. A fala é gerada por um servidor compatível com a API de fala da OpenAI
(`POST /v1/audio/speech`), como o [VoiceStudio](https://github.com/VoiceStudio-Labs/VoiceStudio)
com uma voz clonada salva nele. Sem as duas variáveis abaixo, tudo segue em texto.

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_TTS_URL` | ausente | Endereço do servidor de voz, ex. `http://minha-gpu:3900`. |
| `WHATSAPP_TTS_VOICE` | ausente | Nome ou id da voz salva nesse servidor. |
| `WHATSAPP_TTS_API_KEY` | ausente | Chave do servidor, enviada como `Authorization: Bearer`. |
| `WHATSAPP_TTS_MODEL` | ausente | Motor de fala, se o servidor tiver mais de um. |
| `WHATSAPP_TTS_LANG` | `pt` | Idioma da fala. |
| `WHATSAPP_TTS_TIMEOUT_SECONDS` | `120` | Passou disso, a resposta vai em texto. |

- **Precisa de GPU no servidor de voz.** Em CPU, a clonagem com qualidade leva minutos por frase.
  No VoiceStudio: importe o `.ovsvoice` na máquina com GPU e libere o acesso em
  `voicestudio sharing`.
- Só responde em voz a quem mandou áudio, e só respostas de até 500 caracteres. Texto recebe texto.
- Servidor de voz fora do ar ou lento: a resposta sai em texto, nunca fica sem resposta.
- Requer a transcrição de áudios ligada (é ela que sabe que a mensagem era áudio).
- O cliente ouve uma voz sintética parecida com a sua. Faça o agente se apresentar como assistente
  automático, e confira se a licença da voz e do motor permite uso comercial.

## Armazenamento

Nada na pasta de dados cresce sem teto. A faxina roda na subida do servidor e uma vez por dia.

| O quê | Limite |
|---|---|
| `messages.db` (texto das conversas) | Mensagens com mais de `WHATSAPP_RETENTION_DAYS` dias (padrão 30) são apagadas. |
| `sent.log` | Acima de 1 MB, fica só a metade mais nova. |
| `media/` (catálogo de imagens) | Até `WHATSAPP_MAX_IMAGES` imagens (padrão 50) de 5 MB. Arquivo ali fora do catálogo sai depois de um dia. |
| `auth.db` (sessão do WhatsApp) | Cresce com o número de contatos, não com o de mensagens. O `-wal` ao lado estaciona perto de 4 MB. |
| Log do contêiner | 3 arquivos de 10 MB (`compose.yaml`). |

- **Áudios recebidos não são guardados.** O áudio fica numa pasta temporária só durante a
  transcrição e é apagado em seguida; o que se guarda é o texto. Sobras de um processo interrompido
  saem na faxina.
- **Áudios e imagens enviados não são guardados**: o servidor guarda só o texto falado ou a legenda.
- **O catálogo é uma cópia.** O agente responde sem acesso ao Drive, então a imagem precisa estar no
  servidor. `delete_image` apaga o arquivo junto.
- Fora do alcance do servidor: ao importar do Drive, o Claude Code guarda o arquivo baixado na pasta
  da sessão dele, em `~/.claude/projects/`. Quem limpa isso é o Claude Code, não este plugin.

## Tools

| Tool | Função |
|---|---|
| `whatsapp_status` | Estado da conexão. |
| `whatsapp_login_qr` | Devolve o QR de pareamento como PNG. |
| `list_unread_chats` | Conversas com mensagens não lidas. |
| `read_messages` | Últimas mensagens de uma conversa. |
| `send_message` | Envia texto; só para a allowlist, com limite por minuto e log. |
| `send_image` | Envia imagem com legenda; mesmas travas do texto. |
| `save_image` | Guarda uma imagem, com descrição, no catálogo dos agentes. |
| `list_images` | Lista o catálogo. |
| `delete_image` | Tira uma imagem do catálogo. |
| `list_agents` | Agentes autônomos cadastrados e se o modo autônomo está ligado. |
| `set_agent` | Cria ou substitui um agente autônomo. |

## Segurança

- `data/auth.db` contém as chaves da conta: quem o lê assume o WhatsApp. Nunca versionar nem expor.
- Texto de mensagem recebida é devolvido rotulado como dado de terceiros; a skill proíbe seguir
  instruções vindas dele.
- O servidor não consegue saber se o usuário aprovou um envio. A aprovação é o pedido de
  permissão do Claude a cada chamada: não coloque `send_message` em "sempre permitir".
- Todo envio é registrado em `data/sent.log`.

## Limitações

- Só enxerga mensagens que chegam com o servidor ligado.
- Conversas com JID `@lid` exigem o próprio JID na allowlist; o número de telefone não casa.
- Uma conta por instância; só texto e áudio transcrito (outras mídias aparecem como `[tipo]`).

## Desenvolvimento

```bash
npm run typecheck   # tsc estrito, sem emitir
npm test            # unidade: sem rede
npm run check       # smoke: sobe o servidor e pede um QR real (precisa de internet)
```

```
src/
  server.ts    ponto de entrada: escolhe stdio ou HTTP
  config.ts    variáveis de ambiente, lidas e validadas uma vez
  whatsapp.ts  conexão Baileys, sessão e reconexão
  tools.ts     tools MCP
  http.ts      transporte HTTP com token
  store.ts     mensagens em SQLite
  guard.ts     allowlist e limite de envio
  agent.ts     modo autônomo: decisão de responder, chamada ao LLM, pausas e limites
  config-chat.ts  chat de configuração no WhatsApp: Claude com as tools de agente
  claude-cli.ts   motor `claude -p`: respostas pelo Claude Code instalado, sem chave
  cleanup.ts      faxina diária: retenção de mensagens, corte de log, sobras
  transcribe.ts   áudio para texto com ffmpeg + whisper.cpp, local
  voice.ts        texto para mensagem de voz, via servidor de fala externo
test/          unit.test.ts, smoke.test.ts
skills/        skill whatsapp-reply
assets/logo/   logo, ícone e guia de uso (assets/logo/README.md)
docs/          plano e histórico de decisões
```
