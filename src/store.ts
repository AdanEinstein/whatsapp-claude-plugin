// Store local das mensagens. Baileys só entrega mensagens por evento, então guardamos o que chega.
import { DatabaseSync } from 'node:sqlite'
import type { WAMessage } from 'baileys'

export type UnreadChat = { chat: string; naoLidas: number; ts: number; nome: string | null; ultima: string }
export type StoredMessage = {
  id: string
  deMim: number
  remetente: string
  nome: string | null
  ts: number
  texto: string
}

/** Texto legível de uma mensagem; mídia sem legenda vira `[tipo]`; sem conteúdo útil, undefined. */
/** Conteúdo da mensagem sem os invólucros de mensagem temporária e de visualização única. */
export function innerContent(m: Pick<WAMessage, 'message'>) {
  const content = m.message
  if (!content) return undefined
  return (
    content.ephemeralMessage?.message ??
    content.viewOnceMessage?.message ??
    content.viewOnceMessageV2?.message ??
    content
  )
}

export function messageText(m: Pick<WAMessage, 'message'>): string | undefined {
  const inner = innerContent(m)
  if (!inner) return undefined
  const text =
    inner.conversation ??
    inner.extendedTextMessage?.text ??
    inner.imageMessage?.caption ??
    inner.videoMessage?.caption ??
    inner.documentMessage?.caption
  if (text) return text
  const kind = Object.keys(inner).find((k) => k.endsWith('Message') && k !== 'protocolMessage')
  return kind ? `[${kind.replace(/Message$/, '')}]` : undefined
}

/** Perfil de agente autônomo. `contatos` vazio = todos; `horario` vazio = sempre, senão "8-18". */
export type Agent = {
  nome: string
  instrucoes: string
  ativo: number
  contatos: string
  horario: string
  /** 1 = pode enviar imagens do catálogo. */
  imagens?: number
}

export function timestampSeconds(t: WAMessage['messageTimestamp']): number {
  if (t === null || t === undefined) return 0
  return typeof t === 'number' ? t : Number(t.toString()) // Long do protobuf
}

/** `nome`: como o dono salvou na agenda. `apelido`: o nome que o próprio contato escolheu. */
export type StoredContact = { jid: string; nome: string | null; apelido: string | null; alt: string | null }
/** O que o Baileys entrega em `contacts.upsert`, `contacts.update` e no histórico. */
export type ContactInput = { id?: string; lid?: string; phoneNumber?: string; name?: string; notify?: string }

const INDIVIDUAL = /@(s\.whatsapp\.net|lid)$/
/** Sem acento e em minúsculas: "vó" acha "Vo Ana". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export type CatalogImage = { nome: string; descricao: string; arquivo: string }

export function openStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE IF NOT EXISTS messages(
    chat TEXT NOT NULL, id TEXT NOT NULL, from_me INTEGER NOT NULL, sender TEXT, name TEXT,
    ts INTEGER NOT NULL, text TEXT NOT NULL, unread INTEGER NOT NULL, PRIMARY KEY(chat, id))`)
  const insert = db.prepare('INSERT OR IGNORE INTO messages VALUES (?,?,?,?,?,?,?,?)')
  const markRead = db.prepare('UPDATE messages SET unread = 0 WHERE chat = ? AND unread = 1')
  // Colunas soltas com MAX(): o SQLite devolve as da linha mais recente.
  const unread = db.prepare(
    `SELECT chat, COUNT(*) AS naoLidas, MAX(ts) AS ts, name AS nome, text AS ultima
     FROM messages WHERE unread = 1 GROUP BY chat ORDER BY ts DESC`,
  )
  db.exec(`CREATE TABLE IF NOT EXISTS agents(
    name TEXT PRIMARY KEY, instructions TEXT NOT NULL, enabled INTEGER NOT NULL,
    contacts TEXT NOT NULL, hours TEXT NOT NULL)`)
  try {
    db.exec('ALTER TABLE agents ADD COLUMN images INTEGER NOT NULL DEFAULT 0') // bancos de antes do catálogo
  } catch {
    // coluna já existe
  }
  const upsertAgent = db.prepare(
    `INSERT INTO agents VALUES (?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET
     instructions = excluded.instructions, enabled = excluded.enabled,
     contacts = excluded.contacts, hours = excluded.hours, images = excluded.images`,
  )
  db.exec('CREATE TABLE IF NOT EXISTS images(name TEXT PRIMARY KEY, description TEXT NOT NULL, file TEXT NOT NULL)')
  const putImage = db.prepare(
    'INSERT INTO images VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET description = excluded.description, file = excluded.file',
  )
  const allImages = db.prepare('SELECT name AS nome, description AS descricao, file AS arquivo FROM images ORDER BY name')
  const dropImage = db.prepare('DELETE FROM images WHERE name = ?')
  db.exec('CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?')
  const putSetting = db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  // `alt`: a outra identidade do mesmo contato (LID de um número, ou número de um LID).
  db.exec('CREATE TABLE IF NOT EXISTS contacts(jid TEXT PRIMARY KEY, name TEXT, notify TEXT, alt TEXT)')
  const putContact = db.prepare(
    `INSERT INTO contacts VALUES (?,?,?,?) ON CONFLICT(jid) DO UPDATE SET
     name = COALESCE(excluded.name, name), notify = COALESCE(excluded.notify, notify), alt = COALESCE(excluded.alt, alt)`,
  )
  const allContacts = db.prepare('SELECT jid, name AS nome, notify AS apelido, alt FROM contacts ORDER BY name, notify')
  const pruneOld = db.prepare('DELETE FROM messages WHERE ts < ?')
  const dropAgent = db.prepare('DELETE FROM agents WHERE name = ?')
  // Ordem de criação: quando dois agentes casam com o mesmo contato, vence o mais antigo.
  const allAgents = db.prepare(
    `SELECT name AS nome, instructions AS instrucoes, enabled AS ativo, contacts AS contatos, hours AS horario,
     images AS imagens FROM agents ORDER BY rowid`,
  )
  const latest = db.prepare(
    `SELECT id, from_me AS deMim, sender AS remetente, name AS nome, ts, text AS texto
     FROM messages WHERE chat = ? ORDER BY ts DESC, rowid DESC LIMIT ?`,
  )

  return {
    /** `live`: mensagem recebida em tempo real (conta como não lida); histórico entra como lida. */
    save(m: WAMessage, live: boolean): void {
      const chat = m.key?.remoteJid
      const id = m.key?.id
      const text = messageText(m)
      if (!chat || !id || chat === 'status@broadcast' || text === undefined) return
      const fromMe = !!m.key.fromMe
      const sender = m.key.participant ?? chat
      insert.run(chat, id, +fromMe, sender, m.pushName ?? null, timestampSeconds(m.messageTimestamp), text, +(live && !fromMe))
      // Quem escreveu e não está na agenda ainda pode ser achado pelo nome que se deu.
      if (!fromMe && m.pushName && INDIVIDUAL.test(chat)) putContact.run(chat, null, m.pushName, m.key.remoteJidAlt ?? null)
      if (fromMe) markRead.run(chat) // respondi pelo celular: conversa deixa de estar pendente
    },
    markRead(chat: string): void {
      markRead.run(chat)
    },
    // node:sqlite devolve linhas sem protótipo; o spread as torna objetos comuns.
    unreadChats: (): UnreadChat[] => unread.all().map((r) => ({ ...r }) as UnreadChat),
    /** Últimas `limit` mensagens da conversa, da mais antiga para a mais nova; marca como lidas aqui. */
    read(chat: string, limit: number): StoredMessage[] {
      const rows = latest.all(chat, limit).map((r) => ({ ...r }) as StoredMessage).reverse()
      markRead.run(chat)
      return rows
    },
    /** Guarda ou completa um contato individual; campo ausente não apaga o que já havia. */
    saveContact(c: ContactInput): void {
      if (!c.id || !INDIVIDUAL.test(c.id) || !(c.name || c.notify)) return
      putContact.run(c.id, c.name ?? null, c.notify ?? null, (c.id.endsWith('@lid') ? c.phoneNumber : c.lid) ?? null)
    },
    /** Contatos cujo nome, apelido ou número contém `busca`, sem diferenciar acento nem maiúscula. */
    findContacts(busca: string, limit = 20): StoredContact[] {
      const q = fold(busca.trim())
      const digits = busca.replace(/\D/g, '')
      // ponytail: varre a agenda inteira em memória; trocar por FTS se passar de dezenas de milhares.
      return allContacts
        .all()
        .map((r) => ({ ...r }) as StoredContact)
        .filter(
          (c) =>
            fold(`${c.nome ?? ''} ${c.apelido ?? ''}`).includes(q) ||
            (digits.length >= 4 && `${c.jid} ${c.alt ?? ''}`.includes(digits)),
        )
        .slice(0, limit)
    },
    agents: (): Agent[] => allAgents.all().map((r) => ({ ...r }) as Agent),
    setAgent(a: Agent): void {
      upsertAgent.run(a.nome, a.instrucoes, +!!a.ativo, a.contatos, a.horario, +!!a.imagens)
    },
    deleteAgent: (nome: string): boolean => Number(dropAgent.run(nome).changes) > 0,
    /** Apaga mensagens anteriores a `beforeSeconds`. O arquivo não encolhe, mas o espaço é reusado. */
    prune: (beforeSeconds: number): number => Number(pruneOld.run(beforeSeconds).changes),
    /** Catálogo de imagens que os agentes podem enviar. */
    images: (): CatalogImage[] => allImages.all().map((r) => ({ ...r }) as CatalogImage),
    setImage: (i: CatalogImage): void => void putImage.run(i.nome, i.descricao, i.arquivo),
    deleteImage: (nome: string): boolean => Number(dropImage.run(nome).changes) > 0,
    /** Preferências que sobrevivem a reinício (ex.: nome do assistente). */
    setting: (key: string): string | undefined => (getSetting.get(key) as { value: string } | undefined)?.value,
    setSetting: (key: string, value: string): void => void putSetting.run(key, value),
    close: (): void => db.close(),
  }
}
