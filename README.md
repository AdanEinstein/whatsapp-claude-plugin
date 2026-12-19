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

```bash
npm ci
claude --plugin-dir .
```

Na sessão, chame `/whatsapp:whatsapp-reply`. No primeiro uso o Claude mostra um QR; escaneie em
WhatsApp > Dispositivos conectados > Conectar dispositivo.

## Uso em nuvem (HTTP)

```bash
WHATSAPP_MCP_TOKEN=$(openssl rand -hex 32) docker compose up -d --build
```

O endpoint MCP fica em `POST /mcp` com `Authorization: Bearer <token>`; `GET /health` é aberto.
A porta só abre em `127.0.0.1`: publique por um proxy com TLS, nunca direto, pois o token
trafega em texto. Quem tem o token lê as mensagens e envia para a allowlist.

## Configuração

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_ALLOWLIST` | vazia | Números com DDI ou JIDs que podem receber envios, separados por vírgula. Vazia = nenhum envio. |
| `WHATSAPP_MAX_PER_MINUTE` | `5` | Limite de envios por minuto. |
| `WHATSAPP_DATA_DIR` | `./data` | Pasta da sessão e das mensagens. No plugin: `${CLAUDE_PLUGIN_DATA}`. |
| `PORT` | ausente | Definida = modo HTTP; ausente = stdio. |
| `HOST` | `127.0.0.1` | Interface do modo HTTP. |
| `WHATSAPP_MCP_TOKEN` | — | Obrigatório no modo HTTP, mínimo 32 caracteres. |
| `LOG_LEVEL` | `warn` | Nível do log (stderr). |

No plugin, a allowlist é preenchida na configuração `allowlist` do próprio plugin.

## Modo autônomo

Um agente responde sozinho às mensagens que chegam, sem sessão do Claude aberta e sem aprovação
por envio. Só faz sentido no modo nuvem, que fica ligado o tempo todo. Desligado por padrão.

> **Risco maior**: resposta automática a desconhecidos é o padrão de uso que o WhatsApp pune com
> banimento. Os limites abaixo reduzem o risco, não eliminam. Comece com `contatos` restrito.

1. Suba com `WHATSAPP_AGENT=on` e `ANTHROPIC_API_KEY` (chave da Claude API, cobrada por uso).
2. Numa sessão do Claude, peça para criar o agente: a tool `set_agent` recebe nome, instruções,
   contatos (vazio = todos), horário (ex. `8-18`, no fuso do servidor: defina `TZ`) e `ativo`.

| Variável | Padrão | Função |
|---|---|---|
| `WHATSAPP_AGENT` | ausente | `on` liga o modo autônomo; qualquer outro valor desliga tudo. |
| `ANTHROPIC_API_KEY` | — | Credencial da Claude API usada pelo agente. |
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
Claude nem respondido. A palavra muda em `WHATSAPP_AGENT_WAKE_WORD`.

- Só mensagem enviada pela própria conta, no chat dela consigo mesma, é aceita. Quem tem um
  aparelho vinculado à conta configura os agentes.
- O Claude desse chat só tem três ações: listar, salvar e apagar agente. Não lê conversas nem envia
  mensagem a terceiros.
- Cada mensagem ali é uma chamada à Claude API.

## Tools

| Tool | Função |
|---|---|
| `whatsapp_status` | Estado da conexão. |
| `whatsapp_login_qr` | Devolve o QR de pareamento como PNG. |
| `list_unread_chats` | Conversas com mensagens não lidas. |
| `read_messages` | Últimas mensagens de uma conversa. |
| `send_message` | Envia texto; só para a allowlist, com limite por minuto e log. |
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
- Uma conta por instância; só texto (mídia aparece como `[tipo]`).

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
test/          unit.test.ts, smoke.test.ts
skills/        skill whatsapp-reply
assets/logo/   logo, ícone e guia de uso (assets/logo/README.md)
docs/          plano e histórico de decisões
```
