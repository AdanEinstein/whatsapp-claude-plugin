// Conexão com o WhatsApp via Baileys: uma conta, um socket, estado em memória + SQLite.
import { chmod, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import makeWASocket, { DisconnectReason, useSqliteAuthState, type WAMessage } from 'baileys'
import { config } from './config.ts'
import { logger } from './logger.ts'
import { openStore } from './store.ts'

export type Status = 'desconectado' | 'conectando' | 'aguardando_qr' | 'conectado'

const AUTH_DB = join(config.dataDir, 'auth.db')
const RECONNECT_DELAY_MS = 3_000

let sock: ReturnType<typeof makeWASocket> | undefined
let status: Status = 'desconectado'
let qr: string | undefined
let lastError: string | undefined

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

const reconnect = () => connect().catch((e) => logger.error(e))

export async function connect(): Promise<void> {
  if (status !== 'desconectado') return // já há uma conexão em andamento
  status = 'conectando'
  const s = makeWASocket({ auth: auth.state, logger })
  sock = s
  s.ev.on('creds.update', auth.saveCreds)
  s.ev.on('messages.upsert', ({ messages, type }) => saveAll(messages, type === 'notify'))
  s.ev.on('messaging-history.set', ({ messages }) => saveAll(messages, false))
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
    }
    if (u.connection === 'close') {
      const error = u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined
      const code = error?.output?.statusCode
      const paired = !!s.authState.creds.me
      qr = undefined
      sock = undefined
      status = 'desconectado'
      lastError = `conexão fechada (código ${code})`
      if (code === DisconnectReason.loggedOut) {
        // Sessão revogada: apaga as credenciais; o próximo login exige novo QR.
        auth.close()
        for (const suffix of ['', '-wal', '-shm']) await rm(AUTH_DB + suffix, { force: true })
        auth = await openAuth()
      } else if (code === DisconnectReason.restartRequired) {
        void reconnect() // esperado logo após parear
      } else if (paired && code !== DisconnectReason.connectionReplaced) {
        setTimeout(reconnect, RECONNECT_DELAY_MS)
      }
      // Não pareado (QR expirou): fica parado até um novo pedido de QR.
    }
  })
}

export const getState = () => ({ status, qr, lastError, account: sock?.user?.id })

/** Há uma sessão pareada em disco? */
export const hasSession = (): boolean => !!auth.state.creds.me

/** Espera até aparecer um QR ou a conexão abrir; devolve o estado ao fim do prazo. */
export async function waitForQr(timeoutMs: number) {
  const deadline = Date.now() + timeoutMs
  while (!qr && status !== 'conectado' && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500))
  return getState()
}

export async function sendText(jid: string, text: string): Promise<void> {
  if (status !== 'conectado' || !sock) throw new Error('WhatsApp não conectado')
  await sock.sendMessage(jid, { text })
}
