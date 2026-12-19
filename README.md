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

## Tools

| Tool | Função |
|---|---|
| `whatsapp_status` | Estado da conexão. |
| `whatsapp_login_qr` | Devolve o QR de pareamento como PNG. |
| `list_unread_chats` | Conversas com mensagens não lidas. |
| `read_messages` | Últimas mensagens de uma conversa. |
| `send_message` | Envia texto; só para a allowlist, com limite por minuto e log. |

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
test/          unit.test.ts, smoke.test.ts
skills/        skill whatsapp-reply
assets/logo/   logo, ícone e guia de uso (assets/logo/README.md)
docs/          plano e histórico de decisões
```
