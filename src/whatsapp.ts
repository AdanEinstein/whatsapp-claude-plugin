// Conexão com o WhatsApp via Baileys: uma conta, um socket, estado em memória + SQLite.
import { appendFile, chmod, mkdir, rm } from 'node:fs/promises'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import makeWASocket, { areJidsSameUser, DisconnectReason, downloadMediaMessage, generateMessageIDV2, getAudioDuration, jidNormalizedUser, useSqliteAuthState, WAMessageStubType, type WAMessage } from 'baileys'
import { config } from './config.ts'
import { logger } from './logger.ts'
import { AGENT_REACTED, DELETED, hideSecrets, messageText, openStore, type ContactInput } from './store.ts'
import { keepPhoto } from './photos.ts'
import { attachedVoice, attachmentContent, loadImage } from './guard.ts'
import type { Attachment } from './agent.ts'
import type { GroupInfo, StatusWire } from './config-chat.ts'
import { makeAudioTranscriber, whisperTranscribe } from './transcribe.ts'
import { nextReconnect, type Causa } from './reconnect.ts'

export type Status = 'desconectado' | 'conectando' | 'aguardando_qr' | 'conectado'

const AUTH_DB = join(config.dataDir, 'auth.db')

let sock: ReturnType<typeof makeWASocket> | undefined
let status: Status = 'desconectado'
let qr: string | undefined
let lastError: string | undefined
let attempts = 0 // reconexões seguidas que falharam; zera quando a conexão abre
let retryTimer: NodeJS.Timeout | undefined
let retryAt: number | undefined // quando é a próxima tentativa (ms)
let halted: string | undefined // parado até o dono agir, com o motivo
let downSince: number | undefined // desde quando está fora (ms)
let connectedSince: number | undefined // desde quando está conectado (ms)
let cause: Causa | undefined // por que a conexão fechou da última vez; some quando ela abre

/** Cancela a tentativa agendada, se houver. */
function cancelRetry(): void {
  clearTimeout(retryTimer)
  retryTimer = undefined
  retryAt = undefined
}

// Credenciais em SQLite (node:sqlite embutido, sem dependência nativa). O arquivo guarda as
// chaves da sessão: quem o lê assume a conta.
async function openAuth() {
  await mkdir(config.dataDir, { recursive: true })
  await chmod(config.dataDir, 0o700) // cobre também os arquivos -wal/-shm do SQLite
  return useSqliteAuthState({ dbPath: AUTH_DB, driver: 'node:sqlite' })
}

let auth = await openAuth()
export const store = openStore(join(config.dataDir, 'messages.db'))

function saveAll(messages: WAMessage[], live: boolean): void {
  for (const m of messages) {
    try {
      store.save(m, live)
    } catch (e) {
      logger.error(e) // uma mensagem estranha não derruba o servidor
    }
  }
}

// Criado sempre; se há modelo de transcrição é decidido a cada lote, em `connect`.
const withTranscript = makeAudioTranscriber({
  download: (m) => downloadMediaMessage(m, 'buffer', {}),
  transcribe: whisperTranscribe,
  get maxSeconds() {
    return config.audioMaxSeconds // lido a cada áudio
  },
  get groups() {
    return config.audioGroups
  },
})

// Conversas com mensagem de cliente ainda em preparo (áudio em transcrição, foto baixando), e quantas.
const arriving = new Map<string, number>()
/** Ainda vem mensagem recebida desta conversa? O agente espera por ela antes de responder. */
export const hasArriving = (chat: string): boolean => arriving.has(chat)

/** `receivedAt`: quando o lote chegou a este servidor (ms), antes de transcrição ou download. */
type UpsertHook = (messages: WAMessage[], live: boolean, receivedAt: number) => void
let upsertHook: UpsertHook | undefined
/** Observador das mensagens que chegam, chamado depois de salvas no store (modo autônomo). */
let sawOwnerTyping = false
let ownerTypingHook: ((chat: string, typing: boolean) => void) | undefined
/** Avisado quando o dono começa ou para de digitar numa conversa, em outro aparelho. */
export const setOwnerTypingHook = (hook: (chat: string, typing: boolean) => void): void => {
  ownerTypingHook = hook
}
export const setUpsertHook = (hook: UpsertHook): void => {
  upsertHook = hook
}
type EditHook = (chat: string, id: string, what: 'editada' | 'apagada') => void
let editHook: EditHook | undefined
/** Avisado quando uma mensagem já guardada é editada ou apagada por quem a mandou. */
export const setEditHook = (hook: EditHook): void => {
  editHook = hook
}

/**
 * A agenda (o nome que o dono salvou em cada contato) vem numa coleção de sincronização que o
 * Baileys só baixa inteira no pareamento. Sessão pareada antes de o servidor guardar contatos
 * nunca a recebeu: aqui a versão guardada dessa coleção é zerada e ela é pedida de novo, o que faz
 * o WhatsApp mandar tudo e disparar `contacts.upsert`. Uma vez por banco; falhou, tenta na próxima
 * conexão.
 */
async function syncContactsOnce(s: ReturnType<typeof makeWASocket>): Promise<void> {
  if (store.setting('contactsSynced')) return
  try {
    await s.authState.keys.set({ 'app-state-sync-version': { critical_unblock_low: null } })
    await s.resyncAppState(['critical_unblock_low'], true)
    store.setSetting('contactsSynced', '1')
    logger.warn('agenda de contatos sincronizada')
  } catch (e) {
    logger.error(e)
  }
}

const reconnect = () => connect().catch((e) => logger.error(e))

export async function connect(): Promise<void> {
  if (status !== 'desconectado') return // já há uma conexão em andamento
  status = 'conectando'
  const s = makeWASocket({ auth: auth.state, logger })
  sock = s
  s.ev.on('creds.update', auth.saveCreds)
  s.ev.on('messages.upsert', async ({ messages: received, type }) => {
    const receivedAt = Date.now() // antes da transcrição: um áudio não "chega" na hora em que acaba de ser transcrito
    // O eco de uma reação ou de um anexo do agente ganha aqui o rótulo certo, antes de tudo: a reação chega com cara de
    // reação do dono, e do anexo nem o conteúdo nem a mídia podem ser guardados.
    const raw = received.map((m) => {
      const own = m.key?.id ? ownLabels.get(m.key.id) : undefined
      return own ? { ...m, message: { conversation: own } } : m
    })
    // Só mensagem recebida conta: a resposta do dono tem de pausar o agente na hora.
    const chats = raw.flatMap((m) => (!m.key?.fromMe && m.key?.remoteJid ? [m.key.remoteJid] : []))
    for (const chat of chats) arriving.set(chat, (arriving.get(chat) ?? 0) + 1)
    try {
      // Áudio vira texto antes de salvar; `withTranscript` nunca rejeita.
      // Áudio meu só interessa no chat comigo mesmo (comando por voz) e em grupo escolhido, onde a conversa sem a minha
      // parte ficaria pela metade; o resto seria CPU jogada fora, inclusive o eco das mensagens de voz que o próprio agente envia.
      const mine = (m: WAMessage) => !!m.key?.fromMe && !isSelfChat(m.key.remoteJid) && !config.audioGroups.includes(m.key.remoteJid ?? '')
      const messages = config.whisperModel
        ? await Promise.all(raw.map((m) => (mine(m) ? m : withTranscript(m))))
        : raw
      // Foto do cliente vai para o disco antes de o agente ser avisado; `keepPhoto` nunca rejeita.
      if (config.agentEnabled) await Promise.all(raw.map((m) => keepPhoto(m, (x) => downloadMediaMessage(x, 'buffer', {}))))
      saveAll(messages, type === 'notify')
      try {
        upsertHook?.(messages, type === 'notify', receivedAt)
      } catch (e) {
        logger.error(e)
      }
    } finally {
      for (const chat of chats) {
        const left = (arriving.get(chat) ?? 1) - 1
        if (left > 0) arriving.set(chat, left)
        else arriving.delete(chat)
      }
    }
  })
  // Edição e apagamento chegam como atualização de uma mensagem já entregue. O histórico passa a dizer o que o
  // contato quis dizer, e o agente não responde ao que foi corrigido ou retirado.
  s.ev.on('messages.update', (updates) => {
    for (const u of updates) {
      try {
        const chat = u.key?.remoteJid
        const id = u.key?.id
        if (!chat || !id) continue
        const edited = u.update.message?.editedMessage?.message
        const revoked = u.update.message === null && u.update.messageStubType === WAMessageStubType.REVOKE
        const text = edited ? messageText({ message: edited }) : revoked ? DELETED : undefined
        if (text === undefined || !store.edit(chat, id, hideSecrets(text))) continue // confirmação de entrega, ou mensagem que não está no banco
        editHook?.(chat, id, edited ? 'editada' : 'apagada')
      } catch (e) {
        logger.error(e) // uma atualização estranha não derruba o servidor
      }
    }
  })
  // A agenda chega no pareamento (histórico) e depois em pedaços, quando um contato muda.
  const saveContacts = (contacts: ContactInput[]) => {
    try {
      for (const c of contacts) store.saveContact(c)
    } catch (e) {
      logger.error(e)
    }
  }
  s.ev.on('messaging-history.set', ({ messages, contacts }) => {
    saveAll(messages, false)
    saveContacts(contacts)
  })
  // "Digitando" do próprio dono em outro aparelho, para o agente esperar. O Baileys só repassa o
  // remetente, então o nó é lido direto: vindo da própria conta, a conversa está em `recipient`.
  // ponytail: não confirmado que o WhatsApp entrega isto a aparelhos conectados; o log abaixo diz se chegou.
  s.ws.on('CB:chatstate', (node: { attrs: Record<string, string>; content?: unknown }) => {
    const { from, participant, recipient } = node.attrs
    const chat = isSelfChat(from) ? recipient : isSelfChat(participant) ? from : undefined
    if (!chat || isSelfChat(chat)) return
    const tag = Array.isArray(node.content) ? (node.content[0] as { tag?: string } | undefined)?.tag : undefined
    if (!sawOwnerTyping) logger.warn('digitando do dono recebido: o agente espera enquanto você digita')
    sawOwnerTyping = true
    ownerTypingHook?.(jidNormalizedUser(chat), tag === 'composing')
  })
  s.ev.on('contacts.upsert', saveContacts)
  s.ev.on('contacts.update', saveContacts)
  s.ev.on('chats.update', (updates) => {
    for (const u of updates) if (u.id && u.unreadCount === 0) store.markRead(u.id) // li no celular
  })
  s.ev.on('connection.update', async (u) => {
    if (s !== sock) return // evento de um socket antigo
    if (u.qr) {
      qr = u.qr
      status = 'aguardando_qr'
    }
    if (u.connection === 'open') {
      qr = undefined
      lastError = undefined
      status = 'conectado'
      attempts = 0
      halted = undefined
      downSince = undefined
      connectedSince = Date.now()
      cause = undefined
      cancelRetry()
      writeFileSync(OWNER_FILE, String(process.pid)) // esta sessão é a ativa agora
      void syncContactsOnce(s)
      void rm(join(config.dataDir, 'qr.png'), { force: true }) // QR já usado não fica em disco
    }
    if (u.connection === 'close') {
      const error = u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
      const code = error?.output?.statusCode
      const paired = !!s.authState.creds.me
      qr = undefined
      sock = undefined
      status = 'desconectado'
      downSince ??= Date.now()
      connectedSince = undefined
      const next = nextReconnect(code, attempts)
      lastError = next.motivo
      cause = next.causa
      // O 440 não para: o laço de `startConnection` retoma quando nenhuma outra sessão estiver com a conexão.
      // Marcado antes dos `await` abaixo, para o laço não entrar no meio com a credencial velha.
      if ('parar' in next && paired && code !== DisconnectReason.connectionReplaced) halted = next.motivo
      if (code === DisconnectReason.loggedOut) {
        // Sessão revogada: apaga as credenciais; o próximo login exige novo QR.
        auth.close()
        for (const suffix of ['', '-wal', '-shm']) await rm(AUTH_DB + suffix, { force: true })
        auth = await openAuth()
      } else if (code === DisconnectReason.restartRequired) {
        void reconnect() // esperado logo após parear
      } else if (paired && 'em' in next) {
        cancelRetry() // um pedido de QR pode ter conectado com uma tentativa ainda agendada
        halted = undefined
        attempts++
        retryAt = Date.now() + next.em
        retryTimer = setTimeout(() => {
          cancelRetry()
          // A espera chega a 5 minutos: outra sessão pode ter assumido nesse meio-tempo.
          if (!otherSessionActive()) void reconnect()
        }, next.em)
      }
      // Não pareado (QR expirou): fica parado até um novo pedido de QR.
    }
  })
}

const OWNER_FILE = join(config.dataDir, 'owner.pid')
/**
 * Outro servidor desta máquina (outra sessão do Claude) está com a conexão? Quem conecta grava o
 * próprio pid em owner.pid; processo morto deixa o arquivo para trás e não conta.
 * ponytail: o sistema pode reusar o pid de um servidor morto; aí a sessão fica quieta até um envio ou whatsapp_take_over.
 */
export function otherSessionActive(): boolean {
  try {
    const pid = Number(readFileSync(OWNER_FILE, 'utf8'))
    if (!pid || pid === process.pid) return false
    process.kill(pid, 0) // sinal 0: só testa se o processo existe
    return true
  } catch {
    return false
  }
}

/**
 * Conexão na subida: só se nenhuma outra sessão estiver ativa, para que abrir o Claude de novo não
 * tome o WhatsApp de quem já estava usando. Depois, de tempos em tempos, a sessão parada assume se
 * a ativa fechou, para o atendente automático não ficar sem ninguém.
 */
export function startConnection(): void {
  // `retryTimer` e `halted`: o laço não fura a espera crescente nem a parada.
  const idle = () => status === 'desconectado' && hasSession() && !otherSessionActive() && !retryTimer && !halted
  if (idle()) connect().catch((e) => logger.error(e))
  setInterval(() => {
    if (idle()) ensureConnected().catch((e) => logger.error(e))
  }, 30_000).unref()
}

/**
 * Garante a conexão antes de um envio pedido pelo usuário. Cada sessão do Claude sobe um servidor
 * e o WhatsApp só aceita uma conexão por conta: quem abriu depois derrubou este. Aqui ele retoma a
 * conexão (e derruba o outro, que não reconecta sozinho, então não há disputa em laço).
 * As credenciais são relidas do disco: o outro processo as atualizou enquanto este esteve parado.
 */
export async function ensureConnected(timeoutMs = 20_000): Promise<boolean> {
  const open = () => status === 'conectado' // função: `connect()` muda `status` por baixo do TypeScript
  if (open()) return true
  if (status === 'desconectado') {
    cancelRetry() // o dono mandou tentar agora; antes de fechar as credenciais
    auth.close()
    auth = await openAuth()
    if (!hasSession()) return false // nunca pareado: só o QR resolve
    halted = undefined
    attempts = 0
    await connect()
  }
  const deadline = Date.now() + timeoutMs
  while (!open() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 300))
  return open()
}

/**
 * Por que está fora do ar, calculado na leitura. Outra sessão dona da conexão vem antes da causa guardada: ela pode
 * ter assumido depois de uma queda, ou já estar ativa quando este servidor subiu, e o que resolve é retomar.
 */
const currentCause = (): Causa | undefined => {
  if (status === 'conectado') return undefined
  if (hasSession() && otherSessionActive()) return 'tomada'
  return cause
}

export const getState = () => ({
  status,
  qr,
  lastError,
  account: sock?.user?.id,
  downSince,
  retryAt,
  halted,
  paired: hasSession(),
  connectedSince,
  cause: currentCause(),
})

// O que as tools desta sessão enviam (send_message, send_image). No chat do dono consigo mesmo isso não é o dono
// digitando: sem esta marca, um envio aprovado para o próprio número seria lido como comando do chat de
// configuração, que agora também libera destinos. O eco é reconhecido pelo id, escolhido antes do envio.
const toolSent = new Set<string>()
/** Esta mensagem saiu de uma tool do servidor, e não do dono num aparelho? */
export const sentByTool = (m: Pick<WAMessage, 'key'>): boolean => !!m.key?.id && toolSent.has(m.key.id)
/**
 * O id de um envio feito por tool, escolhido ANTES de enviar: o eco é reconhecido só pelo id, chegue ele antes
 * ou depois de o envio terminar, e nenhuma mensagem do dono é confundida com ele. Envio do agente ou do chat de
 * configuração (`via` diferente de "mcp") não é marcado.
 */
function toolMessageId(via: string): { messageId?: string } {
  if (via !== 'mcp') return {}
  const messageId = generateMessageIDV2(sock?.user?.id)
  if (toolSent.size > 1000) toolSent.clear() // ponytail: ecos que nunca chegaram
  toolSent.add(messageId)
  return { messageId }
}

let groupsCache: { at: number; list: GroupInfo[] } | undefined
/** Grupos de que a conta participa, com o nome. O WhatsApp limita esta consulta: o resultado vale por um minuto. */
export async function listGroups(): Promise<GroupInfo[]> {
  if (groupsCache && Date.now() - groupsCache.at < 60_000) return groupsCache.list
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  const me = sock.user
  const mine = (jid?: string | null) => !!jid && !!me && (areJidsSameUser(jid, me.id) || areJidsSameUser(jid, me.lid))
  const list = Object.values(await sock.groupFetchAllParticipating())
    .filter((g) => !g.isCommunity) // a comunidade em si não recebe mensagem; os grupos dela, sim
    .map((g) => ({
      jid: g.id,
      // Texto de terceiros: uma linha só, curto, e sem caracteres invisíveis que mudam a ordem ou o aspecto do nome.
      nome: (g.subject ?? '').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80),
      participantes: g.size ?? g.participants.length,
      soAdminsEscrevem: !!g.announce,
      criadoEm: g.creation,
      criadoPorMim: mine(g.owner) || mine(g.ownerPn),
    }))
  groupsCache = { at: Date.now(), list }
  return list
}

/** O JID de telefone da própria conta, quando conectada. */
export const selfJid = (): string | undefined => (sock?.user ? jidNormalizedUser(sock.user.id) : undefined)

// Reações e anexos enviados pelo agente, por id: o texto com que ficam no store.
const ownLabels = new Map<string, string>()
/**
 * O id de um envio, escolhido ANTES de enviar: o eco, chegue quando chegar e por qual endereço for, já é reconhecido
 * e gravado com este rótulo (ver o tratador de `messages.upsert`).
 */
function labelledId(text: string): string {
  const id = generateMessageIDV2(sock?.user?.id)
  if (ownLabels.size > 1000) ownLabels.clear() // ponytail: ecos que nunca chegaram
  ownLabels.set(id, text)
  return id
}
/** Reage a uma mensagem recebida. No store fica `[agente reagiu 👍]`, que não conta como hábito do dono. */
export async function sendReaction(jid: string, messageId: string, emoji: string, via: string): Promise<string | undefined> {
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  const text = `${AGENT_REACTED}${emoji}]`
  const id = labelledId(text)
  const sent = await sock.sendMessage(jid, { react: { text: emoji, key: { remoteJid: jid, id: messageId, fromMe: false } } }, { messageId: id })
  if (sent) saveAll([{ ...sent, message: { conversation: text } }], false)
  const entry = { ts: new Date().toISOString(), chat: jid, text, via, reaction: true }
  await appendFile(join(config.dataDir, 'sent.log'), JSON.stringify(entry) + '\n', { mode: 0o600 })
  return sent?.key.id ?? undefined
}

/** Envia uma imagem com legenda opcional. No store e no log fica `[imagem] legenda`. */
export async function sendImage(jid: string, image: Buffer, mimetype: string, caption = '', via = 'mcp'): Promise<string | undefined> {
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  const sent = await sock.sendMessage(jid, { image, mimetype, caption }, toolMessageId(via))
  const text = `[imagem] ${caption}`.trim()
  if (sent) saveAll([{ ...sent, message: { conversation: text } }], false)
  const entry = { ts: new Date().toISOString(), chat: jid, text, via, image: true }
  await appendFile(join(config.dataDir, 'sent.log'), JSON.stringify(entry) + '\n', { mode: 0o600 })
  return sent?.key.id ?? undefined
}

/** Envia `ogg` como mensagem de voz. `text` é o que foi falado: é ele que vai para o store e o log. */
export async function sendVoice(jid: string, ogg: Buffer, text: string, via: string): Promise<string | undefined> {
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  const sent = await sock.sendMessage(jid, { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true })
  // Guardado como texto: o histórico que o agente relê precisa do que ele disse, não de `[audio]`.
  if (sent) saveAll([{ ...sent, message: { conversation: text } }], false)
  const entry = { ts: new Date().toISOString(), chat: jid, text, via, audio: true }
  await appendFile(join(config.dataDir, 'sent.log'), JSON.stringify(entry) + '\n', { mode: 0o600 })
  return sent?.key.id ?? undefined
}

/**
 * Envia ao contato um arquivo que uma ferramenta devolveu, já conferido por quem chama: documento, imagem, mensagem de
 * texto ou, de um áudio, mensagem de voz. No store e no log fica só `[documento: nome]`, nunca o conteúdo.
 */
// ponytail: áudio de arquivo vai sempre como mensagem de voz, nunca como arquivo de áudio.
export async function sendAttachment(jid: string, a: Attachment, via: string): Promise<string | undefined> {
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  const bytes = a.como === 'audio' ? await attachedVoice(a.bytes, a.mime) : a.bytes
  const seconds = a.como === 'audio' ? await getAudioDuration(bytes) : undefined
  const text = `[${a.como}: ${a.nome}]`
  const sent = await sock.sendMessage(jid, attachmentContent({ ...a, bytes }, seconds), { messageId: labelledId(text) })
  if (sent) saveAll([{ ...sent, message: { conversation: text } }], false)
  const entry = { ts: new Date().toISOString(), chat: jid, text, via, attachment: true }
  await appendFile(join(config.dataDir, 'sent.log'), JSON.stringify(entry) + '\n', { mode: 0o600 })
  return sent?.key.id ?? undefined
}

/** A mensagem com este id chegou como áudio e foi transcrita? */
export const wasAudio = (id: string): boolean => withTranscript.wasAudio(id)

/** O chat é o do dono consigo mesmo? Vale para o JID de telefone e para o LID da conta. */
export const isSelfChat = (jid: string | null | undefined): boolean =>
  !!jid && !!sock?.user && (areJidsSameUser(jid, sock.user.id) || areJidsSameUser(jid, sock.user.lid))

/** Há uma sessão pareada em disco? */
export const hasSession = (): boolean => !!auth.state.creds.me

/** Espera até aparecer um QR ou a conexão abrir; devolve o estado ao fim do prazo. */
export async function waitForQr(timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (!qr && status !== 'conectado' && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500))
  return getState()
}

/** Liga ou desliga o "digitando…" num chat. Enfeite: falha vai para o log e não interrompe nada. */
export const setTyping = (jid: string, on: boolean): void =>
  void sock?.sendPresenceUpdate(on ? 'composing' : 'paused', jid).catch((e) => logger.debug(e))

/** Envia, guarda no store e registra em sent.log. `via`: "mcp" ou o nome do agente. Devolve o id. */
export async function sendText(jid: string, text: string, via = 'mcp'): Promise<string | undefined> {
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  const sent = await sock.sendMessage(jid, { text }, toolMessageId(via))
  if (sent) saveAll([sent], false) // o eco do evento nem sempre vem; o histórico precisa da resposta
  const entry = { ts: new Date().toISOString(), chat: jid, text: hideSecrets(text), via }
  await appendFile(join(config.dataDir, 'sent.log'), JSON.stringify(entry) + '\n', { mode: 0o600 })
  return sent?.key.id ?? undefined
}

const STATUS_JID = 'status@broadcast'
// O Status só chega a quem é listado no envio: a agenda do dono e a própria conta (para aparecer no celular).
// ponytail: contato com linha por número e por LID entra duas vezes; o WhatsApp entrega uma só.
const statusAudience = (s: NonNullable<typeof sock>): string[] => [
  ...new Set([...store.agendaJids(), ...(s.user ? [jidNormalizedUser(s.user.id)] : [])]),
]

/** Publica e apaga o Status (stories) da conta. Imagem, só pelo nome no catálogo. Registra em sent.log. */
export const statusWire: StatusWire = {
  async post(texto, imagem) {
    if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
    let content: Parameters<typeof sock.sendMessage>[1] = { text: texto }
    if (imagem) {
      const file = store.images().find((i) => i.nome === imagem)?.arquivo
      if (!file) throw new Error(`não existe imagem "${imagem}" no catálogo (existem: ${store.images().map((i) => i.nome).join(', ') || 'nenhuma'})`)
      const loaded = await loadImage({ path: file })
      if ('error' in loaded) throw new Error(`imagem "${imagem}": ${loaded.error}`)
      content = { image: loaded.image, mimetype: loaded.mime, caption: texto }
    }
    const sent = await sock.sendMessage(STATUS_JID, content, { statusJidList: statusAudience(sock), backgroundColor: '#075E54' })
    const entry = { ts: new Date().toISOString(), chat: STATUS_JID, text: imagem ? `[imagem: ${imagem}] ${texto}`.trim() : texto, via: 'status' }
    await appendFile(join(config.dataDir, 'sent.log'), JSON.stringify(entry) + '\n', { mode: 0o600 })
    return sent?.key.id ?? undefined
  },
  async remove(id) {
    if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
    await sock.sendMessage(STATUS_JID, { delete: { remoteJid: STATUS_JID, id, fromMe: true } }, { statusJidList: statusAudience(sock) })
  },
}
