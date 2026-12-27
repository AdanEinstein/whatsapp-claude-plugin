// O programa em si: conexão com o WhatsApp, agentes, chat de configuração e faxina.
// Importar este arquivo já abre auth.db e messages.db: em HTTP, só depois de a porta ser nossa (server.ts).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { serverInfo } from './brand.ts'
import { bindSettings, config } from './config.ts'
import { logger } from './logger.ts'
import { claudeReply, makeAgentRunner } from './agent.ts'
import { bridgeBase, makeBridge, makeConnect, readMcpFile, writeRunConfig } from './bridge.ts'
import { cliConfig, cliReply } from './claude-cli.ts'
import { startCleanup } from './cleanup.ts'
import { answerTarget, autonomousOn, avisos, avisosFor, avisosText, BOT_PREFIX, pauseKey, claudeConfig, fixSpokenWake, makeConfigChat, serverTargets, wakeWords, type SendWire, type TargetWire } from './config-chat.ts'
import { hideAccessCode, innerContent, messageText, timestampSeconds } from './store.ts'
import { loadImage } from './guard.ts'
import { answerPanelAsk, makePainel } from './painel.ts'
import { hasPhoto } from './photos.ts'
import { seedFromEnv } from './settings.ts'
import { ensureSpeechServer, guardVoice, isVoiceFile, makeVoiceId, synthesize, voiceFilePath, voiceOn } from './voice.ts'
import { connect, ensureConnected, getState, isSelfChat, hasArriving, listGroups, selfJid, sendImage, sendReaction, sendText, sendVoice, sentByTool, setTyping, setOwnerTypingHook, setUpsertHook, startConnection, statusWire, store, wasAudio } from './whatsapp.ts'

export { buildServer } from './tools.ts'

const fileServers = () => readMcpFile(config.agentMcpConfig)
/** O portão MCP, um por processo. Só atende depois que server.ts o liga à porta. */
export const bridge = makeBridge({ fileServers, store, connect: makeConnect({ fileServers, store }) })

/** O painel web com as dependências de produção. Só existe em HTTP. */
export const buildPainel = (port: () => number, bearerOk: (authorization: string) => boolean) =>
  makePainel({
    dir: join(import.meta.dirname, '..', 'painel'), // vale para src/ e para dist/
    port,
    publicUrl: () => config.painelUrl,
    bearerOk,
    sessions: {
      add: store.addPanelSession,
      touch: store.touchPanelSession,
      list: store.panelSessions,
      drop: store.dropPanelSession,
    },
    state: getState,
    summary: () => ({ modoAutonomo: autonomousOn(store), pedemODono: store.unreadChats().length }),
    pair: connect,
    resume: ensureConnected,
    version: serverInfo.version,
    bridge,
  })

/** `painel`: de onde sai o link pedido no chat do dono consigo mesmo. Ausente em --stdio, que não tem painel. */
export async function start(painel?: Pick<ReturnType<typeof makePainel>, 'accessLink'>): Promise<void> {
  // Só o nome da variável: o valor pode ser segredo.
  for (const variavel of seedFromEnv(store, process.env)) logger.error(`${variavel} com valor inválido: ignorada, vale o valor anterior`)
  bindSettings((chave) => store.setting('cfg:' + chave))

  if (config.agentEnabled && config.agentMcpConfig && !existsSync(config.agentMcpConfig))
    logger.warn(`WHATSAPP_AGENT_MCP_CONFIG aponta para ${config.agentMcpConfig}, que não existe: os agentes ficam sem as ferramentas dele`)
  if (config.agentEnabled && isVoiceFile() && !existsSync(voiceFilePath()))
    logger.warn(`WHATSAPP_TTS_VOICE aponta para ${voiceFilePath()}, que não existe: as respostas vão em texto`)
  // Sem porta nossa (--stdio), ou com ela só noutra interface, o `claude -p` não tem como chegar ao portão.
  const base = config.stdio ? undefined : bridgeBase(config.host, config.port)
  const agentBridge = base ? { openRun: bridge.openRun, configFile: (run: Parameters<typeof writeRunConfig>[0]) => writeRunConfig(run, base) } : undefined
  if (agentBridge) void bridge.migrate() // sem esperar: a primeira execução espera por ela, a conexão não
  else if (store.agents().some((a) => a.ferramentas))
    logger.warn('há agentes com ferramentas, mas elas só funcionam no servidor único por HTTP em 127.0.0.1 (sem --stdio): por aqui eles respondem sem elas')
  // O id que o servidor de fala deu à voz do arquivo fica no banco: ela é importada uma vez, não a cada subida.
  const voiceId = makeVoiceId({ get: () => store.setting('ttsVoiceImport'), set: (value) => store.setSetting('ttsVoiceImport', value) })
  // Montado sempre, com o modo autônomo ligado ou não: quem decide se alguém responde é lido a cada uso.
  const runner = makeAgentRunner({
    // Pausado por set_autonomous_mode: nenhum agente vale, nem para resposta já na fila.
    agents: () => (autonomousOn(store) ? store.agents() : []),
    history: (chat) => store.peek(chat, 20),
    // Os destinos liberados no chat de configuração mudam sem reiniciar: lidos a cada resposta.
    ask: (system, history, agent) =>
      config.agentEngine === 'claude' ? cliReply(system, history, agent, serverTargets(store), agentBridge) : claudeReply(system, history, agent),
    send: sendText,
    debounceMs: () => config.agentDebounceSeconds * 1000,
    pauseMs: () => config.agentPauseMinutes * 60_000,
    perChatHour: () => config.agentPerChatHour,
    perMinute: () => config.maxPerMinute,
    perDay: () => config.agentPerDay,
    allowlist: () => config.allowlist,
    targets: () => serverTargets(store),
    reactions: { habit: store.ownerReactions, send: sendReaction },
    typing: setTyping,
    hasPhoto,
    incoming: hasArriving,
    // No banco: a pausa sobrevive a reinício e set_chat_pause alcança.
    // ponytail: uma linha de settings por conversa pausada, nunca apagada; limpar se o banco crescer.
    pauses: {
      get: (chat) => Number(store.setting(pauseKey(chat)) ?? 0),
      set: (chat, until) => store.setSetting(pauseKey(chat), String(until)),
    },
    // Só os itens que valem para este agente e este contato; os dois endereços do contato vêm da agenda.
    notes: (agent, chats) => avisosText(avisosFor(avisos(store), agent.nome, chats.flatMap((c) => store.contactOf(c).jids))),
    // O motivo de cada decisão fica no banco: é o que o painel e list_activity mostram.
    journal: (e) => store.recordActivity(e),
    enabled: () => autonomousOn(store),
    images: {
      list: store.images,
      send: async (chat, nome, caption, via) => {
        const loaded = await loadImage({ path: store.images().find((i) => i.nome === nome)?.arquivo })
        if ('error' in loaded) throw new Error(`imagem "${nome}": ${loaded.error}`)
        return sendImage(chat, loaded.image, loaded.mime, caption, via)
      },
    },
    voice: {
      on: voiceOn,
      wasAudio,
      send: guardVoice(
        async (chat: string, text: string, via: string) => {
          await ensureSpeechServer()
          return sendVoice(chat, await synthesize(text, await voiceId()), text, via)
        },
        (failure) => store.setSetting('ttsLastFailure', JSON.stringify(failure)),
      ),
      maxChars: 500,
      // Falha ao ligar é engolida aqui de propósito: aparece no envio, pelo `guardVoice`.
      warm: () => void ensureSpeechServer().catch(() => undefined),
    },
  })
  // Liberar um destino manda uma mensagem de teste nele; sai com o prefixo 🤖, como tudo que o chat de configuração envia.
  const targetWire: TargetWire = { groups: listGroups, send: (jid, text) => sendText(jid, text, 'config'), self: selfJid }
  // O dono pede no chat de configuração; quem escreve ao contato é o agente dele, pelo runner (limites, eco, histórico).
  const sendWire: SendWire = { on: () => autonomousOn(store), contact: store.contactOf, write: runner.write }
  const askCli = cliConfig(store, statusWire, targetWire, sendWire)
  const askApi = claudeConfig(store, statusWire, targetWire, sendWire)
  const configChat = makeConfigChat({
    ask: (turns) => (config.agentEngine === 'claude' ? askCli(turns) : askApi(turns)),
    // O "sim" do dono à pergunta de qual grupo liberar é conferido pelo servidor, sem passar pelo modelo.
    intercept: (text, token) => answerTarget(store, targetWire, text, token),
    send: (chat, text) => sendText(chat, text, 'config'),
    wakeWords: () => wakeWords(store),
    sessionMs: 10 * 60_000,
  })
  setOwnerTypingHook(runner.onOwnerTyping)
  setUpsertHook((messages, live, receivedAt) => {
    for (const m of messages) {
      const chat = m.key?.remoteJid
      // Mensagem minha no chat comigo mesmo: é o dono configurando, nunca um cliente.
      if (m.key?.fromMe && chat && isSelfChat(chat)) {
        // O que uma tool desta sessão enviou para o próprio número não é o dono falando: não vira comando.
        if (sentByTool(m)) continue
        // Reação no chat consigo mesmo (um 👍 na pergunta do assistente) não é comando nem resposta.
        if (innerContent(m)?.reactionMessage) continue
        const raw = messageText(m)
        const text = raw && wasAudio(m.key.id ?? '') ? fixSpokenWake(raw, wakeWords(store)) : raw
        if (!text) continue
        const ts = timestampSeconds(m.messageTimestamp) * 1000
        // O link do painel não depende do modo autônomo: quem responde é o servidor, sem modelo.
        const link = answerPanelAsk(text, ts, { wakeWords: wakeWords(store), accessLink: painel?.accessLink })
        // No erro, o texto sai com o código oculto: ele não vai para log nenhum.
        if (link) void sendText(chat, BOT_PREFIX + link, 'config').catch((e) => logger.error(`link do painel não enviado: ${hideAccessCode(String(e))}`))
        else if (config.agentEnabled) configChat.onMessage(chat, text, ts, receivedAt)
      } else if (config.agentEnabled) runner.onMessage(m, live) // proibido no servidor: nem agente nem chat de configuração
    }
  })

  // Sessão já pareada: reconecta sozinho ao subir. Sem sessão, espera o pedido de QR.
  startCleanup({
    dataDir: config.dataDir,
    retentionDays: () => config.retentionDays,
    pruneMessages: store.prune,
    catalogFiles: () => store.images().map((i) => i.arquivo),
  })

  startConnection()
}
