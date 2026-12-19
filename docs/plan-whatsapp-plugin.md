# Plano: plugin Claude para WhatsApp Web

Objetivo: plugin do Claude Code (servidor MCP + skill) que controla o WhatsApp Web
por um navegador (Obscure browser), autentica por QR code e lê/responde mensagens,
rodando em contêiner na nuvem.

Premissas (confirmar no passo 1):
- "Obscure browser" expõe CDP; o servidor conecta via Playwright `connectOverCDP`.
- Uma conta, um contêiner, uma sessão. Sem multi-conta.
- Automação não oficial do WhatsApp Web viola os termos do WhatsApp: risco de banimento
  do número. Alternativa oficial: WhatsApp Cloud API (sem navegador, sem QR).

## Resultado do passo 1 (2026-12-19)

"Obscure browser" = Obscura (github.com/h4ckf0r0day/obscura): motor headless em Rust + V8,
não é Chromium. Achados na documentação do próprio projeto (nenhum teste ao vivo feito):

- CDP: sim. `obscura serve --port 9222 [--stealth]`, Playwright `connectOverCDP`. Imagem Docker existe.
- Renderização e screenshot: sim (dá para capturar o QR).
- IndexedDB: só em memória. `--storage-dir` persiste cookies e localStorage, não IndexedDB;
  cada conexão CDP recebe um IndexedDB novo. O WhatsApp Web guarda as chaves da sessão em
  IndexedDB, então o pareamento se perderia a cada restart ou reconexão: QR de novo toda vez.
- Service Workers incompletos, Web Workers emulados; WebSocket de página e SubtleCrypto
  não documentados. WhatsApp Web depende de todos.
- Nenhuma fonte mostra o Obscura rodando WhatsApp Web.

Conclusão: Obscura não atende o requisito "sessão sobrevive a restart" conforme documentado.

| Opção | QR | Sessão persiste | Peso | Risco de banimento |
|---|---|---|---|---|
| Obscura | sim | não (IndexedDB em memória) | ~30 MB | sim |
| Chromium + Playwright (perfil persistente) | sim | sim | 300+ MB | sim |
| Baileys (sem navegador) | sim | sim (arquivo de auth) | leve | sim; atenção a forks maliciosos no npm |
| WhatsApp Cloud API (oficial) | não | n/a | leve | não; exige número Business, janela de 24h, custo por mensagem |

### Teste ao vivo do Obscura (2026-12-19)

Imagem `h4ckf0r0day/obscura:latest` (sha256:75d13c94…, build de 2026-12-10), Playwright
`connectOverCDP`, `web.whatsapp.com`, com e sem `--stealth`, espera de até 120 s.

- Página de login carrega e renderiza; screenshot funciona.
- QR nunca aparece: o quadro fica no spinner. Console: `Worker error: Unexpected token '<'`
  (repetido) e `storage bucket persistence denied`.
- `indexedDB`, `WebSocket`, `crypto.subtle`, `serviceWorker` e `Worker` existem como objetos,
  mas o worker do WhatsApp não sobe, então o pareamento não inicia.
- Persistência após restart: não testável, sem QR não há sessão.

Decisão (dono do projeto, 2026-12-19): Obscura descartado; usar **Baileys** (`baileys@7.2.4`,
repositório WhiskeySockets/Baileys), sem navegador. Login continua por QR. Os passos abaixo
já refletem isso. Risco de banimento do número permanece.

## Step 1 — Design: validar navegador e arquitetura

Avaliar se o Obscure browser expõe CDP, roda headless em Linux/contêiner e mantém perfil
persistente. Comparar com WhatsApp Cloud API oficial e com Baileys/whatsapp-web.js
(sem navegador). Decidir e registrar: navegador, persistência de sessão, risco de banimento.

## Step 2 — Implementar servidor MCP com sessão Baileys e login por QR (feito)

`src/server.ts`: servidor MCP por stdio (TypeScript rodando direto no Node, sem build), sessão
Baileys com credenciais em `data/auth.db` (`useSqliteAuthState` + `node:sqlite`), tools `whatsapp_status` e `whatsapp_login_qr`
(devolve o QR como PNG e grava `data/qr.png`; o login é confirmado por `whatsapp_status`).
`npm run check` valida tools e QR. Transporte HTTP fica para o passo 6.
Verificado em 2026-12-19: pareamento real por QR e sessão restaurada após restart do
servidor, sem novo QR. `data/auth.db` contém as chaves da conta: nunca versionar nem expor.

## Step 3 — Implementar tools de leitura (feito)

Tools `list_unread_chats` e `read_messages(chat, limit)`. Baileys só entrega mensagens por
evento (`messages.upsert`), então `src/store.ts` guarda as recebidas em `data/messages.db`.
Conteúdo das mensagens é devolvido rotulado como dado não confiável, nunca como instrução.

- "Não lida" = recebida em tempo real e ainda não devolvida por `read_messages`; limpa também
  quando respondo ou leio pelo celular. Ler aqui não envia confirmação de leitura.
- Só enxerga mensagens que chegam com o servidor ligado; o histórico do pareamento de
  2026-12-19 não foi guardado (o store ainda não existia).
- Conversas são identificadas pelo JID; nome de grupo não é resolvido.
- Não verificado: recepção ao vivo com a sessão real (nenhuma mensagem chegou em 60 s de teste).

## Step 4 — Implementar envio de mensagem com travas de segurança (feito)

Tool `send_message(chat, text)`, travas em `src/guard.ts`:

- Allowlist: `WHATSAPP_ALLOWLIST` (números com DDI ou JIDs, separados por vírgula). Vazia ou
  ausente = todo envio recusado. Conversas que chegam com JID `@lid` precisam do próprio
  JID `@lid` na allowlist; o número de telefone não casa com elas.
- Limite: `WHATSAPP_MAX_PER_MINUTE` (padrão 5), janela em memória.
- Log: uma linha JSON por envio em `data/sent.log` (`ts`, `chat`, `text`).
- Aprovação: o servidor não tem como saber se o usuário aprovou. A aprovação é o pedido de
  permissão do cliente MCP a cada chamada da tool, mais a instrução na descrição da tool e
  na skill (passo 5). Não liberar `send_message` em "sempre permitir".
- Não verificado: envio real (nenhuma mensagem foi enviada nos testes).

## Step 5 — Criar o pacote do plugin Claude (feito)

- `.claude-plugin/plugin.json`: plugin `whatsapp`, servidor MCP declarado inline (sem
  `.mcp.json` separado) e configuração `allowlist` (`userConfig`).
- `skills/whatsapp-reply/SKILL.md`: fluxo status, login QR, listar não lidas, ler, rascunhar,
  enviar após aprovação; mensagens recebidas tratadas como dado.
- Carregar em desenvolvimento: `claude --plugin-dir .` (aparece como `whatsapp@inline`).
- Dados do plugin ficam em `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/whatsapp-inline/`),
  não em `data/` do projeto: a sessão pareada em 2026-12-19 está em `data/` e o plugin
  carregado pede novo QR.
- Verificado: `claude plugin validate .` passa (avisos só de catálogo público: README, licença,
  ícone, autor) e `claude --plugin-dir . mcp list` mostra o servidor conectado.
- Não verificado: uso da skill numa sessão real e a tela de configuração da `allowlist`.

## Step 6 — Criar imagem Docker para nuvem (feito)

- `src/server.ts` + `src/http.ts`: com `PORT` definido, serve MCP por HTTP stateless em `POST /mcp`, exigindo
  `Authorization: Bearer $WHATSAPP_MCP_TOKEN` (mínimo 32 caracteres; sem ele o servidor não
  sobe). `GET /health` é aberto e não revela nada. Sem `PORT`, continua em stdio.
- `Dockerfile` (node:26-slim, usuário `node`, healthcheck) e `compose.yaml` (volume
  `whatsapp-data` em `/data`, porta só em `127.0.0.1:8080`).
- Subir: `WHATSAPP_MCP_TOKEN=$(openssl rand -hex 32) docker compose up -d --build`.
- O token trafega em texto: expor à internet só atrás de proxy com TLS. Quem tem o token lê
  as mensagens e envia para a allowlist.
- Verificado em contêiner (2026-12-19): healthcheck `healthy`, 401 sem token e com token
  errado, `tools/list` com token devolve as 5 tools, arquivos de `/data` permanecem após restart.
- Não verificado: pareamento por QR dentro do contêiner, sessão pareada sobrevivendo a restart
  do contêiner, deploy em um provedor de nuvem real e conexão de um cliente Claude remoto.

## Organização do projeto (2026-12-19)

Código dividido por responsabilidade em `src/` (`server`, `config`, `whatsapp`, `tools`, `http`,
`store`, `guard`), testes em `test/` com `node:test` (`npm test` sem rede, `npm run check` com
rede), `tsconfig.json` estrito com `npm run typecheck`, e `README.md` com uso e configuração.
Os arquivos `server.ts` e `check.ts` da raiz foram substituídos.
