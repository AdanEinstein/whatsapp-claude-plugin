// Ponto de entrada. Roda direto, sem build: `node src/server.ts` (Node >= 23.6).
// Sem PORT: MCP por stdio (plugin local). Com PORT: MCP por HTTP (nuvem).
import { existsSync } from 'node:fs'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { config } from './config.ts'
import { startHttp } from './http.ts'
import { logger } from './logger.ts'
import { buildServer } from './tools.ts'
import { claudeReply, makeAgentRunner } from './agent.ts'
import { cliConfig, cliReply } from './claude-cli.ts'
import { startCleanup } from './cleanup.ts'
import { autonomousOn, avisos, avisosText, pauseKey, claudeConfig, fixSpokenWake, makeConfigChat, wakeWords } from './config-chat.ts'
import { messageText, timestampSeconds } from './store.ts'
import { loadImage } from './guard.ts'
import { hasPhoto } from './photos.ts'
import { synthesize } from './voice.ts'
import { isSelfChat, hasArriving, startConnection, sendImage, sendText, sendVoice, setTyping, setOwnerTypingHook, setUpsertHook, statusWire, store, wasAudio } from './whatsapp.ts'

process.on('SIGTERM', () => process.exit(0)) // como PID 1 no contêiner, o Node não encerra sozinho

if (config.port === undefined) {
  await buildServer().connect(new StdioServerTransport())
} else {
  startHttp({ port: config.port, host: config.host, token: config.httpToken, buildServer })
}

if (config.agentEnabled) {
  const viaCli = config.agentEngine === 'claude'
  if (config.agentMcpConfig && !existsSync(config.agentMcpConfig))
    logger.warn(`WHATSAPP_AGENT_MCP_CONFIG aponta para ${config.agentMcpConfig}, que não existe: agentes com ferramentas vão falhar`)
  const runner = makeAgentRunner({
    // Pausado por set_autonomous_mode: nenhum agente vale, nem para resposta já na fila.
    agents: () => (autonomousOn(store) ? store.agents() : []),
    history: (chat) => store.peek(chat, 20),
    ask: viaCli ? cliReply : claudeReply,
    send: sendText,
    debounceMs: 8_000,
    pauseMs: config.agentPauseMinutes * 60_000,
    perChatHour: config.agentPerChatHour,
    perMinute: config.maxPerMinute,
    perDay: config.agentPerDay,
    allowlist: config.allowlist,
    targets: config.agentTargets,
    typing: setTyping,
    hasPhoto,
    incoming: hasArriving,
    // No banco: a pausa sobrevive a reinício e set_chat_pause alcança.
    // ponytail: uma linha de settings por conversa pausada, nunca apagada; limpar se o banco crescer.
    pauses: {
      get: (chat) => Number(store.setting(pauseKey(chat)) ?? 0),
      set: (chat, until) => store.setSetting(pauseKey(chat), String(until)),
    },
    notes: () => avisosText(avisos(store)),
    images: {
      list: store.images,
      send: async (chat, nome, caption, via) => {
        const loaded = await loadImage({ path: store.images().find((i) => i.nome === nome)?.arquivo })
        if ('error' in loaded) throw new Error(`imagem "${nome}": ${loaded.error}`)
        return sendImage(chat, loaded.image, loaded.mime, caption, via)
      },
    },
    voice:
      config.ttsUrl && config.ttsVoice
        ? {
            wasAudio,
            send: async (chat, text, via) => sendVoice(chat, await synthesize(text), text, via),
            maxChars: 500,
          }
        : undefined,
  })
  const configChat = makeConfigChat({
    ask: viaCli ? cliConfig(store, statusWire) : claudeConfig(store, statusWire),
    send: (chat, text) => sendText(chat, text, 'config'),
    wakeWords: () => wakeWords(store),
    sessionMs: 10 * 60_000,
  })
  setOwnerTypingHook(runner.onOwnerTyping)
  setUpsertHook((messages, live) => {
    for (const m of messages) {
      const chat = m.key?.remoteJid
      // Mensagem minha no chat comigo mesmo: é o dono configurando, nunca um cliente.
      if (m.key?.fromMe && chat && isSelfChat(chat)) {
        const raw = messageText(m)
        const text = raw && wasAudio(m.key.id ?? '') ? fixSpokenWake(raw, wakeWords(store)) : raw
        if (text) configChat.onMessage(chat, text, timestampSeconds(m.messageTimestamp) * 1000)
      } else runner.onMessage(m, live)
    }
  })
  logger.warn(`modo autônomo ligado (motor ${viaCli ? 'claude -p' : 'Claude API'}, modelo ${config.agentModel})`)
}

// Sessão já pareada: reconecta sozinho ao subir. Sem sessão, espera o pedido de QR.
startCleanup({
  dataDir: config.dataDir,
  retentionDays: config.retentionDays,
  pruneMessages: store.prune,
  catalogFiles: () => store.images().map((i) => i.arquivo),
})

startConnection()
