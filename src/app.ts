// O programa em si: conexão com o WhatsApp, agentes, chat de configuração e faxina.
// Importar este arquivo já abre auth.db e messages.db: em HTTP, só depois de a porta ser nossa (server.ts).
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { serverInfo } from './brand.ts'
import { bindSettings, config } from './config.ts'
import { logger } from './logger.ts'
import { claudeReply, fitHistory, makeAgentRunner, VOICE_MAX_CHARS } from './agent.ts'
import { bridgeBase, makeBridge, makeConnect, readMcpFile, writeRunConfig } from './bridge.ts'
import { cliConfig, cliReply } from './claude-cli.ts'
import { startCleanup } from './cleanup.ts'
import { answerSetting, answerTarget, autonomousOn, avisos, avisosFor, avisosText, BOT_PREFIX, pauseKey, claudeConfig, fixSpokenWake, makeConfigChat, serverTargets, setAutonomous, wakeWords, type SendWire, type TargetWire } from './config-chat.ts'
import { hideSecrets, innerContent, messageText, timestampSeconds, withoutQuote } from './store.ts'
import { loadImage } from './guard.ts'
import { answerPanelAsk, makePainel } from './painel.ts'
import { hasPhoto } from './photos.ts'
import { resetSetting, seedFromEnv, writeSetting } from './settings.ts'
import { testAgent } from './teste.ts'
import { ensureSpeechServer, guardVoice, isVoiceFile, listVoices, makeVoiceId, savedVoiceId, shownTtsUrl, speak, speechServerStarting, speechServerUp, storeVoiceFile, synthesize, voiceFilePath, voiceHint, voiceOn, type VoiceFailure } from './voice.ts'
import { connect, ensureConnected, getState, isSelfChat, hasArriving, listGroups, selfJid, sendAttachment, sendImage, sendReaction, sendText, sendVoice, sentByTool, setEditHook, setTyping, setOwnerTypingHook, setUpsertHook, startConnection, statusWire, store, wasAudio } from './whatsapp.ts'

import { catalog } from './tools.ts'
export { buildServer } from './tools.ts'

// Liberar um destino manda uma mensagem de teste nele; sai com o prefixo 🤖, como tudo que o chat de configuração envia.
const targetWire: TargetWire = { groups: listGroups, send: (jid, text) => sendText(jid, text, 'config'), self: selfJid }

// O id que o servidor de fala deu à voz do arquivo fica no banco: ela é importada uma vez, não a cada subida.
const voiceMemory = { get: () => store.setting('ttsVoiceImport'), set: (value: string) => store.setSetting('ttsVoiceImport', value) }
const voiceId = makeVoiceId(voiceMemory)
// Uma instância só: os agentes enviam por ela e o painel vê e desfaz a pausa dela.
const sendSpoken = guardVoice(
  async (chat: string, text: string, via: string) => {
    await ensureSpeechServer()
    return sendVoice(chat, await synthesize(text, await voiceId()), text, via)
  },
  (failure) => store.setSetting('ttsLastFailure', JSON.stringify(failure)),
)

/** Guarda o arquivo enviado pelo painel e o importa agora. Não deu: volta o ajuste anterior e apaga o arquivo. */
async function uploadVoice(nome: string, bytes: Buffer): Promise<string> {
  // O VoiceStudio se fecha sozinho quando fica parado: enviar o arquivo é pedido do dono, então liga antes de importar.
  await ensureSpeechServer()
  // O nome no disco é gerado aqui: nada do navegador entra no caminho, e um envio não sobrescreve a voz em uso.
  const extension = nome.slice(nome.lastIndexOf('.')).toLowerCase() // a rota já conferiu a extensão
  const path = await storeVoiceFile(join(config.dataDir, 'voz'), randomUUID() + extension, bytes)
  const before = store.setting('cfg:ttsVoice')
  writeSetting(store, 'ttsVoice', path)
  try {
    return await voiceId()
  } catch (e) {
    // Só desfaz o que este envio gravou: o dono pode ter escolhido outra voz enquanto importava.
    if (store.setting('cfg:ttsVoice') === path) {
      if (before === undefined) resetSetting(store, 'ttsVoice')
      else store.setSetting('cfg:ttsVoice', before)
    }
    await rm(path, { force: true })
    throw e
  }
}

/** Caminho de arquivo de voz não vai para o navegador: do texto de uma falha sobra só o nome do arquivo. */
function withoutPath(text: string): string {
  const own = join(config.dataDir, 'voz', '/')
  return (isVoiceFile() ? text.replaceAll(voiceFilePath(), basename(voiceFilePath())) : text).replaceAll(own, '')
}

function lastVoiceFailure(): VoiceFailure | null {
  try {
    const failure = JSON.parse(store.setting('ttsLastFailure') || 'null') as VoiceFailure | null
    return failure && { quando: failure.quando, erro: withoutPath(String(failure.erro)) }
  } catch {
    return null // registro estragado à mão no banco
  }
}

/**
 * O recado de uma passagem, no chat do dono consigo mesmo. Sai com o prefixo 🤖, como tudo o que o servidor escreve ali:
 * é por ele que o chat de configuração não o lê como comando. `motivo` é texto do modelo, resumindo o que o contato pediu.
 */
async function tellOwner(chat: string, agente: string, motivo: string): Promise<boolean> {
  const me = selfJid()
  if (!me) return false
  const { nome, jids } = store.contactOf(chat)
  const numero = jids.find((jid) => jid.endsWith('@s.whatsapp.net'))?.split('@')[0]
  const quem = nome ? `${nome}${numero ? ` (+${numero})` : ''}` : numero ? `+${numero}` : 'Um contato sem nome na agenda'
  await sendText(me, `${BOT_PREFIX}${agente}: ${quem} precisa de você.${motivo ? ` ${motivo}` : ''}`, agente)
  return true
}

/** O recado de quando o servidor esteve fora e mensagens chegaram velhas demais para os agentes responderem. */
async function tellLate(conversas: number): Promise<void> {
  const me = selfJid()
  if (!me) return
  const [quantas, onde] = conversas === 1 ? ['Uma conversa ficou', 'Ela está'] : [`${conversas} conversas ficaram`, 'Elas estão']
  await sendText(me, `${BOT_PREFIX}${quantas} sem resposta: as mensagens chegaram com mais de 10 minutos de atraso, e os agentes não respondem mensagem antiga. ${onde} entre as que esperam você.`, 'config')
}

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
    summary: () => ({ modoAutonomo: autonomousOn(store), pedemODono: store.waitingChats().length }),
    autonomo: (ligado) => setAutonomous(store, ligado, true),
    pair: connect,
    resume: ensureConnected,
    version: serverInfo.version,
    dados: { store, targets: targetWire, catalog },
    testar: testAgent,
    voz: {
      config: () => ({
        ligada: voiceOn(),
        servidor: shownTtsUrl(),
        voz: isVoiceFile() ? savedVoiceId(voiceMemory) : config.ttsVoice,
        arquivo: isVoiceFile() ? basename(voiceFilePath()) : null,
        segundos: config.ttsTimeoutSeconds,
      }),
      up: speechServerUp,
      ligando: speechServerStarting,
      voices: listVoices,
      choose: (voz) => writeSetting(store, 'ttsVoice', voz),
      upload: uploadVoice,
      sample: async (texto) => {
        await ensureSpeechServer()
        return speak(texto, await voiceId())
      },
      guard: sendSpoken,
      lastFailure: lastVoiceFailure,
      hint: (erro) =>
        voiceHint(withoutPath(erro), {
          url: shownTtsUrl(),
          arquivo: isVoiceFile() ? basename(voiceFilePath()) : undefined,
          segundos: config.ttsTimeoutSeconds,
        }),
    },
    bridge,
  })

type StartOptions = {
  /** De onde sai o link pedido no chat do dono consigo mesmo. Ausente em --stdio, que não tem painel. */
  painel?: Pick<ReturnType<typeof makePainel>, 'accessLink'>
  /** A porta local por onde o chat de configuração oferece as ações ao `claude -p`; sem ela (`--stdio`), ele usa a saída estruturada. */
  assistantPort?: number
}
export async function start({ painel, assistantPort }: StartOptions): Promise<void> {
  // Só o nome da variável: o valor pode ser segredo.
  for (const variavel of seedFromEnv(store, process.env)) logger.error(`${variavel} com valor inválido: ignorada, vale o valor anterior`)
  bindSettings((chave) => store.setting('cfg:' + chave))

  if (config.agentEnabled && config.agentMcpConfig && !existsSync(config.agentMcpConfig))
    logger.warn(`WHATSAPP_AGENT_MCP_CONFIG aponta para ${config.agentMcpConfig}, que não existe: os agentes ficam sem as ferramentas dele`)
  if (config.agentEnabled && isVoiceFile() && !existsSync(voiceFilePath()))
    logger.warn(`WHATSAPP_TTS_VOICE aponta para ${voiceFilePath()}, que não existe: as respostas vão em texto`)
  // Sem porta nossa (--stdio), ou com ela só noutra interface, o `claude -p` não tem como chegar ao portão.
  const base = config.stdio ? undefined : bridgeBase(config.host, config.port)
  const agentBridge = base ? { openRun: bridge.openRun, take: bridge.take, configFile: (run: Parameters<typeof writeRunConfig>[0]) => writeRunConfig(run, base) } : undefined
  if (agentBridge) void bridge.migrate() // sem esperar: a primeira execução espera por ela, a conexão não
  else if (store.agents().some((a) => a.ferramentas))
    logger.warn('há agentes com ferramentas, mas elas só funcionam no servidor único por HTTP em 127.0.0.1 (sem --stdio): por aqui eles respondem sem elas')
  // Montado sempre, com o modo autônomo ligado ou não: quem decide se alguém responde é lido a cada uso.
  const runner = makeAgentRunner({
    // Pausado por set_autonomous_mode: nenhum agente vale, nem para resposta já na fila.
    agents: () => (autonomousOn(store) ? store.agents() : []),
    // ponytail: 40 mensagens e 8000 caracteres, fixos; viram ajuste se algum agente precisar de mais conversa.
    history: (chat) => fitHistory(store.peekAll(store.contactOf(chat).jids, 40), 8000),
    // Os destinos liberados no chat de configuração mudam sem reiniciar: lidos a cada resposta.
    ask: (system, history, agent, at) =>
      config.agentEngine === 'claude' ? cliReply(system, history, agent, serverTargets(store), agentBridge, at) : claudeReply(system, history, agent, at),
    // Só o nome que o dono salvou: `contactOf` deixa o apelido de fora, porque quem o escolhe é o contato.
    contact: (chats) => chats.map((chat) => store.contactOf(chat).nome).find(Boolean),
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
    late: tellLate,
    // A passagem ao dono fica no banco: sobrevive a reinício, e o painel e list_unread_chats a contam.
    handoff: {
      since: (chats) => store.handoffs().find((h) => chats.includes(h.chat))?.ts,
      open: store.openHandoff,
      close: (chats) => void store.closeHandoffs(chats),
      tell: tellOwner,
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
    // Arquivo que uma ferramenta devolveu. O runner já conferiu agente, tipo e limites, e só passa a conversa de origem.
    attachments: { send: sendAttachment },
    voice: {
      on: voiceOn,
      wasAudio,
      send: sendSpoken,
      maxChars: VOICE_MAX_CHARS,
      // Falha ao ligar é engolida aqui de propósito: aparece no envio, pelo `guardVoice`.
      warm: () => void ensureSpeechServer().catch(() => undefined),
    },
  })
  // O dono pede no chat de configuração; quem escreve ao contato é o agente dele, pelo runner (limites, eco, histórico).
  const sendWire: SendWire = { on: () => autonomousOn(store), contact: store.contactOf, write: runner.write, test: testAgent }
  const askCli = cliConfig(store, statusWire, targetWire, sendWire, assistantPort)
  const askApi = claudeConfig(store, statusWire, targetWire, sendWire)
  const configChat = makeConfigChat({
    ask: (turns) => (config.agentEngine === 'claude' ? askCli(turns) : askApi(turns)),
    // O "sim" do dono a uma pergunta do servidor (qual grupo liberar, ou afrouxar uma trava) é conferido aqui, sem o modelo.
    intercept: async (text, token) => (await answerTarget(store, targetWire, text, token)) ?? answerSetting(store, text, token),
    send: (chat, text) => sendText(chat, text, 'config'),
    wakeWords: () => wakeWords(store),
    sessionMs: 10 * 60_000,
  })
  setOwnerTypingHook(runner.onOwnerTyping)
  setEditHook((chat, id, what) => {
    if (config.agentEnabled) runner.onEdit(chat, id, what)
  })
  setUpsertHook((messages, live, receivedAt) => {
    for (const m of messages) {
      const chat = m.key?.remoteJid
      // Mensagem minha no chat comigo mesmo: é o dono configurando, nunca um cliente.
      if (m.key?.fromMe && chat && isSelfChat(chat)) {
        // O que uma tool desta sessão enviou para o próprio número não é o dono falando: não vira comando.
        if (sentByTool(m)) continue
        // Reação no chat consigo mesmo (um 👍 na pergunta do assistente) não é comando nem resposta.
        if (innerContent(m)?.reactionMessage) continue
        // Sem o trecho citado: ele pode ser texto que um agente escreveu, e o assistente de configuração não o lê.
        const own = messageText(m)
        const raw = own && withoutQuote(own)
        const text = raw && wasAudio(m.key.id ?? '') ? fixSpokenWake(raw, wakeWords(store)) : raw
        if (!text) continue
        const ts = timestampSeconds(m.messageTimestamp) * 1000
        // O link do painel não depende do modo autônomo: quem responde é o servidor, sem modelo.
        const link = answerPanelAsk(text, ts, { wakeWords: wakeWords(store), accessLink: painel?.accessLink })
        // No erro, o texto sai com o código oculto: ele não vai para log nenhum.
        if (link) void sendText(chat, BOT_PREFIX + link, 'config').catch((e) => logger.error(`link do painel não enviado: ${hideSecrets(String(e))}`))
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
