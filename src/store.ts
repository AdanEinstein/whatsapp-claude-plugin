// Store local das mensagens. Baileys só entrega mensagens por evento, então guardamos o que chega.
import { DatabaseSync } from 'node:sqlite'
import type { WAMessage } from 'baileys'

export type UnreadChat = { chat: string; naoLidas: number; ts: number; nome: string | null; ultima: string }
/** Uma conversa que espera o dono. `passadaPor`: o agente que a passou a ele, quando foi isso. */
export type WaitingChat = UnreadChat & { passadaPor?: string }
/** Uma passagem de conversa ao dono vale até ele escrever nela, dizer que resolveu, ou passar este tempo. */
export const HANDOFF_MS = 3 * 86_400_000
export type StoredMessage = {
  id: string
  deMim: number
  remetente: string
  nome: string | null
  ts: number
  texto: string
}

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

/** Texto de terceiros dentro de um rótulo: uma linha só e curto. */
const oneLine = (s: string, max: number): string => {
  const flat = s.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}
/** Num rótulo `[tipo: texto]`, o texto não pode fechar o colchete; no trecho citado, não pode fechar as aspas. */
const inLabel = (s: string, max: number): string => oneLine(s.replaceAll(']', ')'), max)
const inQuotes = (s: string, max: number): string => oneLine(s.replaceAll('"', "'"), max)

const QUOTE = / ?\[em resposta a "[^"\n]*"\]$/
/**
 * O texto sem o rótulo da mensagem citada. Para quem decide pelo texto inteiro (é só uma mídia?) e para o chat de
 * configuração, em que o trecho citado pode ser texto que um agente escreveu e que o modelo de lá não deve ler.
 */
export const withoutQuote = (text: string): string => text.replace(QUOTE, '')
/** Como uma mensagem apagada pelo remetente fica guardada. */
export const DELETED = '[mensagem apagada]'
/**
 * O texto é só o rótulo de uma mídia que o agente não consegue ler (figurinha, áudio sem transcrição, documento,
 * cartão de contato)? Localização com nome ou endereço não conta: há o que ler.
 */
export function mediaOnly(text: string): boolean {
  const plain = withoutQuote(text)
  return /^\[[\p{L}\p{N}_]+(?:: [^\]\n]*)?\]$/u.test(plain) && !plain.startsWith('[localização: ')
}

/** O conteúdo da própria mensagem, sem o que ela cita. */
function ownText(inner: NonNullable<ReturnType<typeof innerContent>>): string | undefined {
  // Foto leva o marcador mesmo com legenda: é por ele que o agente sabe que veio uma imagem.
  if (inner.imageMessage) return `[imagem] ${inner.imageMessage.caption ?? ''}`.trim()
  // Reação leva o emoji: é por ele que o agente aprende o hábito do dono. Reação retirada (sem emoji) não é mensagem.
  if (inner.reactionMessage) return inner.reactionMessage.text ? `[reagiu ${inner.reactionMessage.text}]` : undefined
  // Documento leva o nome do arquivo: o agente não o abre, mas sabe o que chegou.
  const doc = inner.documentMessage ?? inner.documentWithCaptionMessage?.message?.documentMessage
  if (doc) return `[documento${doc.fileName ? `: ${inLabel(doc.fileName, 80)}` : ''}] ${doc.caption ?? ''}`.trim()
  const text = inner.conversation ?? inner.extendedTextMessage?.text ?? inner.videoMessage?.caption
  if (text) return text
  if (inner.locationMessage) {
    const where = [inner.locationMessage.name, inner.locationMessage.address].filter(Boolean).join(', ')
    return where ? `[localização: ${inLabel(where, 120)}]` : '[localização]'
  }
  if (inner.liveLocationMessage) return '[localização]'
  if (inner.contactMessage) return `[contato${inner.contactMessage.displayName ? `: ${inLabel(inner.contactMessage.displayName, 60)}` : ''}]`
  // Em grupo, a chave de criptografia do remetente vem junto da mensagem, e antes dela: não é o conteúdo.
  const kind = Object.keys(inner).find((k) => k.endsWith('Message') && k !== 'protocolMessage' && !/senderKeyDistributionMessage$/i.test(k))
  return kind ? `[${kind.replace(/Message$/, '')}]` : undefined
}

/**
 * Texto legível de uma mensagem; mídia sem legenda vira `[tipo]`; sem conteúdo útil, undefined. Resposta a uma
 * mensagem específica termina com `[em resposta a "trecho"]`: no fim, para quem lê o começo do texto (o marcador de
 * foto, a palavra que chama o assistente) continuar lendo o mesmo.
 */
export function messageText(m: Pick<WAMessage, 'message'>): string | undefined {
  const inner = innerContent(m)
  if (!inner) return undefined
  const own = ownText(inner)
  if (own === undefined || inner.reactionMessage) return own
  const holder = inner.extendedTextMessage ?? inner.imageMessage ?? inner.videoMessage ?? inner.documentMessage ?? inner.audioMessage ?? inner.stickerMessage ?? inner.locationMessage ?? inner.contactMessage
  const quoted = holder?.contextInfo?.quotedMessage
  const cited = quoted ? ownText(innerContent({ message: quoted }) ?? {}) : undefined
  return cited ? `${own} [em resposta a "${inQuotes(cited, 120)}"]` : own
}

/** Chave da Claude API colada num texto. O chat de configuração usa o mesmo padrão para não a entregar ao modelo. */
export const API_KEY = /sk-ant-[A-Za-z0-9_-]{20,}/g
export const HIDDEN_KEY = '[chave oculta]'
/**
 * O código do link de entrada do painel e a chave da Claude API saem do texto antes de ele ser guardado: quem lê o
 * banco ou o sent.log (as tools de leitura, por exemplo) não os recebe. Vale para mensagem de qualquer remetente.
 */
export const hideSecrets = (text: string): string => text.replace(/(\/entrar\?c=)[A-Za-z0-9_-]+/g, '$1[oculto]').replace(API_KEY, HIDDEN_KEY)

/** Perfil de agente autônomo. `contatos` vazio = todos; `horario` vazio = sempre, senão "8-18". */
export type Agent = {
  nome: string
  instrucoes: string
  ativo: number
  contatos: string
  horario: string
  /** 1 = pode enviar imagens do catálogo. */
  imagens?: number
  /** Tools MCP liberadas (nomes exatos, separados por vírgula). Vazio = nenhuma. Só no motor `claude -p`. */
  ferramentas?: string
  /** Para onde pode escrever além da conversa do cliente (números ou JIDs, grupos inclusive). Vazio = lugar nenhum. */
  destinos?: string
  /** Modelo que escreve as respostas deste agente. Vazio = WHATSAPP_AGENT_MODEL. */
  modelo?: string
  /** low, medium, high, xhigh ou max. Vazio = low. */
  esforco?: string
  /** 1 = só observa: nunca envia nada ao contato; o que ele pode fazer é avisar nos `destinos`. */
  silencioso?: number
  /** Jeitos de entregar ao contato um arquivo vindo de ferramenta: texto, documento, imagem, audio, separados por vírgula. Vazio = nenhum. */
  entregas?: string
}

/** Como uma reação fica guardada: `[reagiu 👍]`. A do agente leva outro rótulo, para não contar como hábito do dono. */
const REACTED = '[reagiu '
export const AGENT_REACTED = '[agente reagiu '
// Um emoji, com tom de pele ou sequência (família, bandeira não): nada de letra, número, espaço ou quebra de linha.
const EMOJI = /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200D\uFE0F]{0,11}$/u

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
/** Apelido vem de terceiros: uma linha só e curto, para não carregar texto no lugar de nome. */
const nick = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60)
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export type CatalogImage = { nome: string; descricao: string; arquivo: string }

/** Um servidor MCP do dono. `arquivo`: vem do arquivo de MCPs, e nada do que ele roda fica no banco; `http`: cadastrado pelo painel. */
export type McpServerRow = { nome: string; tipo: 'arquivo' | 'http'; url: string; ligado: number }
/** `impressao`: hash da descrição e do esquema na hora da liberação. `descricao` e `esquema`: os últimos vistos (texto de terceiro). */
export type McpToolRow = {
  servidor: string
  ferramenta: string
  liberada: number
  impressao: string
  descricao: string
  esquema: string
  /** JSON dos argumentos que o portão impõe. */
  fixos: string
  /** 1 = estava liberada, mudou no servidor de origem e voltou para não liberada. */
  mudou: number
}
/** O nome que o Claude Code dá a uma tool MCP, com a mesma troca de caracteres que ele faz. */
export const mcpToolName = (servidor: string, ferramenta: string): string =>
  `mcp__${servidor.replace(/[^\w-]/g, '_')}__${ferramenta.replace(/[^\w-]/g, '_')}`

export type Outcome = 'respondida' | 'sem_resposta' | 'calado' | 'em_pausa' | 'fora_do_escopo' | 'avisou_o_dono' | 'passou_ao_dono' | 'dono_assumiu'
/** Como um agente anda: quantas vezes respondeu, em quantas o dono assumiu logo depois, e quantas conversas passou a ele. */
export type AgentQuality = { respostas: number; assumidas: number; passadas: number }
/** Uma decisão do agente sobre uma conversa. `ts` em milissegundos. */
/** Quanto cada etapa de uma resposta demorou, em ms. Ausente ou nulo = a etapa não aconteceu ou não foi medida. */
export type ActivityTimes = { msWait?: number | null; msModel?: number | null; msVoice?: number | null; msSend?: number | null }
export type ActivityEntry = { ts: number; chat: string; agent: string; outcome: Outcome; reason: string; detail: string } & ActivityTimes
/** Mediana de cada etapa nas respostas medidas; nula a etapa que nenhuma delas teve. */
export type ActivitySummary = { respostas: number; esperaMs: number | null; modeloMs: number | null; vozMs: number | null; envioMs: number | null }
export type StoredActivity = ActivityEntry & { id: number }
/** Um aparelho que entrou no painel. Datas em milissegundos; `label` é o User-Agent, texto de quem pediu. */
export type PanelSession = { idHash: string; created: number; seen: number; label: string }
const SAME_ACTIVITY_MS = 10 * 60_000

export function openStore(path: string) {
  const db = new DatabaseSync(path)
  // `ajuste` e `ligar` escrevem neste arquivo enquanto o servidor o lê a cada uso: sem espera, a leitura lançaria "database is locked".
  db.exec('PRAGMA busy_timeout = 3000')
  db.exec(`CREATE TABLE IF NOT EXISTS messages(
    chat TEXT NOT NULL, id TEXT NOT NULL, from_me INTEGER NOT NULL, sender TEXT, name TEXT,
    ts INTEGER NOT NULL, text TEXT NOT NULL, unread INTEGER NOT NULL, PRIMARY KEY(chat, id))`)
  // Quais mensagens são reações de verdade (vieram como reação do WhatsApp). O texto `[reagiu …]` sozinho não prova
  // nada: qualquer mensagem pode trazê-lo, inclusive uma que o agente foi induzido a escrever. Tabela à parte, e não
  // coluna em `messages`: uma sessão antiga do Claude ainda aberta grava nessa tabela com o formato antigo.
  db.exec('CREATE TABLE IF NOT EXISTS reactions(chat TEXT NOT NULL, id TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY(chat, id))')
  const markReaction = db.prepare('INSERT OR IGNORE INTO reactions VALUES (?,?,?)')
  const pruneReactions = db.prepare('DELETE FROM reactions WHERE ts < ?')
  const insert = db.prepare('INSERT OR IGNORE INTO messages VALUES (?,?,?,?,?,?,?,?)')
  const setText = db.prepare('UPDATE messages SET text = ? WHERE chat = ? AND id = ?')
  const upTo = db.prepare(
    `SELECT id, from_me AS deMim, sender AS remetente, name AS nome, ts, text AS texto
     FROM messages WHERE chat = ? AND ts <= ? ORDER BY ts DESC, rowid DESC LIMIT ?`,
  )
  const after = db.prepare(
    `SELECT id, from_me AS deMim, sender AS remetente, name AS nome, ts, text AS texto
     FROM messages WHERE chat = ? AND ts > ? ORDER BY ts, rowid LIMIT ?`,
  )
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
  for (const column of ['tools', 'targets', 'model', 'effort'])
    try {
      db.exec(`ALTER TABLE agents ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`) // bancos de antes do agente aberto
    } catch {
      // coluna já existe
    }
  try {
    db.exec('ALTER TABLE agents ADD COLUMN silent INTEGER NOT NULL DEFAULT 0') // bancos de antes do agente silencioso
  } catch {
    // coluna já existe
  }
  try {
    db.exec("ALTER TABLE agents ADD COLUMN deliveries TEXT NOT NULL DEFAULT ''") // bancos de antes da entrega de anexo
  } catch {
    // coluna já existe
  }
  // Com o nome de cada coluna: a ordem delas no arquivo depende da versão que o criou.
  const upsertAgent = db.prepare(
    `INSERT INTO agents (name, instructions, enabled, contacts, hours, images, tools, targets, model, effort, silent, deliveries)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET
     instructions = excluded.instructions, enabled = excluded.enabled,
     contacts = excluded.contacts, hours = excluded.hours, images = excluded.images,
     tools = excluded.tools, targets = excluded.targets, model = excluded.model, effort = excluded.effort,
     silent = excluded.silent, deliveries = excluded.deliveries`,
  )
  const myReactions = db.prepare(
    `SELECT m.text AS text FROM messages m JOIN reactions r ON r.chat = m.chat AND r.id = m.id
     WHERE m.chat = ? AND m.from_me = 1 AND m.text LIKE '${REACTED}%' ORDER BY m.ts, m.rowid`,
  )
  // Conversas que um agente passou ao dono e que ele ainda não pegou. Sem o motivo: ele resume o que o contato escreveu,
  // e texto de mensagem não mora aqui; vai só no recado do WhatsApp.
  db.exec('CREATE TABLE IF NOT EXISTS handoffs(chat TEXT PRIMARY KEY, ts INTEGER NOT NULL, agent TEXT NOT NULL)')
  const putHandoff = db.prepare('INSERT INTO handoffs VALUES (?,?,?) ON CONFLICT(chat) DO UPDATE SET ts = excluded.ts, agent = excluded.agent')
  const dropHandoff = db.prepare('DELETE FROM handoffs WHERE chat = ?')
  const openHandoffs = db.prepare('SELECT chat, ts, agent FROM handoffs WHERE ts > ? ORDER BY ts DESC')
  const pruneHandoffs = db.prepare('DELETE FROM handoffs WHERE ts <= ?')
  db.exec('CREATE TABLE IF NOT EXISTS images(name TEXT PRIMARY KEY, description TEXT NOT NULL, file TEXT NOT NULL)')
  const putImage = db.prepare(
    'INSERT INTO images VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET description = excluded.description, file = excluded.file',
  )
  const allImages = db.prepare('SELECT name AS nome, description AS descricao, file AS arquivo FROM images ORDER BY name')
  const dropImage = db.prepare('DELETE FROM images WHERE name = ?')
  db.exec('CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const getSetting = db.prepare('SELECT value FROM settings WHERE key = ?')
  const putSetting = db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  const likeSetting = db.prepare("SELECT key, value FROM settings WHERE key LIKE ? || '%'")
  const dropSetting = db.prepare('DELETE FROM settings WHERE key = ?')
  // `alt`: a outra identidade do mesmo contato (LID de um número, ou número de um LID).
  db.exec('CREATE TABLE IF NOT EXISTS contacts(jid TEXT PRIMARY KEY, name TEXT, notify TEXT, alt TEXT)')
  const putContact = db.prepare(
    `INSERT INTO contacts VALUES (?,?,?,?) ON CONFLICT(jid) DO UPDATE SET
     name = COALESCE(excluded.name, name), notify = COALESCE(excluded.notify, notify), alt = COALESCE(excluded.alt, alt)`,
  )
  const allContacts = db.prepare('SELECT jid, name AS nome, notify AS apelido, alt FROM contacts ORDER BY name IS NULL, name, notify')
  const agenda = db.prepare('SELECT jid FROM contacts WHERE name IS NOT NULL')
  const recentChats = db.prepare(
    "SELECT chat FROM messages WHERE chat LIKE '%@s.whatsapp.net' OR chat LIKE '%@lid' GROUP BY chat ORDER BY MAX(ts) DESC LIMIT ?",
  )
  const contactRows = db.prepare('SELECT jid, name AS nome, alt FROM contacts WHERE jid = ?1 OR alt = ?1')
  const pruneOld = db.prepare('DELETE FROM messages WHERE ts < ?')
  const dropAgent = db.prepare('DELETE FROM agents WHERE name = ?')
  // Ordem de criação: quando dois agentes casam com o mesmo contato, vence o mais antigo.
  const allAgents = db.prepare(
    `SELECT name AS nome, instructions AS instrucoes, enabled AS ativo, contacts AS contatos, hours AS horario,
     images AS imagens, tools AS ferramentas, targets AS destinos,
     model AS modelo, effort AS esforco, silent AS silencioso, deliveries AS entregas FROM agents ORDER BY rowid`,
  )
  // Uma linha por decisão do agente sobre uma conversa. Nunca guarda texto de mensagem: só situação e motivo.
  db.exec(`CREATE TABLE IF NOT EXISTS activity(
    id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, chat TEXT NOT NULL, agent TEXT NOT NULL,
    outcome TEXT NOT NULL, reason TEXT NOT NULL, detail TEXT NOT NULL,
    ms_model INTEGER, ms_voice INTEGER, ms_send INTEGER)`)
  for (const column of ['ms_wait', 'ms_model', 'ms_voice', 'ms_send'])
    try {
      db.exec(`ALTER TABLE activity ADD COLUMN ${column} INTEGER`) // bancos de antes dos tempos por etapa
    } catch {
      // coluna já existe
    }
  const lastActivity = db.prepare('SELECT id, ts, outcome, reason FROM activity WHERE chat = ? ORDER BY id DESC LIMIT 1')
  const addActivity = db.prepare(
    'INSERT INTO activity (ts, chat, agent, outcome, reason, detail, ms_wait, ms_model, ms_voice, ms_send) VALUES (?,?,?,?,?,?,?,?,?,?)',
  )
  const repeatActivity = db.prepare('UPDATE activity SET ts = ?, detail = ? WHERE id = ?')
  const listActivity = db.prepare(
    `SELECT id, ts, chat, agent, outcome, reason, detail,
       ms_wait AS msWait, ms_model AS msModel, ms_voice AS msVoice, ms_send AS msSend FROM activity
     WHERE (?1 IS NULL OR id < ?1) AND (?2 IS NULL OR chat IN (SELECT value FROM json_each(?2)))
     ORDER BY id DESC LIMIT ?3`,
  )
  const pruneActivity = db.prepare('DELETE FROM activity WHERE ts < ?')
  const qualityRows = db.prepare(
    `SELECT agent, outcome, COUNT(*) AS n FROM activity
     WHERE ts >= ? AND outcome IN ('respondida', 'passou_ao_dono', 'dono_assumiu') GROUP BY agent, outcome`,
  )
  // Ponte MCP: os dois níveis do lado do servidor (servidor ligado, ferramenta liberada). O terceiro é a lista do agente.
  db.exec(`CREATE TABLE IF NOT EXISTS mcp_servers(
    name TEXT PRIMARY KEY, kind TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 0)`)
  db.exec(`CREATE TABLE IF NOT EXISTS mcp_tools(
    server TEXT NOT NULL, tool TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
    fingerprint TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', schema TEXT NOT NULL DEFAULT '{}',
    fixed TEXT NOT NULL DEFAULT '{}', changed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(server, tool))`)
  const allMcpServers = db.prepare('SELECT name AS nome, kind AS tipo, url, enabled AS ligado FROM mcp_servers ORDER BY name')
  const putMcpServer = db.prepare(
    `INSERT INTO mcp_servers VALUES (?,?,?,?) ON CONFLICT(name) DO UPDATE SET
     kind = excluded.kind, url = excluded.url, enabled = excluded.enabled`,
  )
  const dropMcpServer = db.prepare('DELETE FROM mcp_servers WHERE name = ?')
  const dropMcpToolsOf = db.prepare('DELETE FROM mcp_tools WHERE server = ?')
  const dropMcpTool = db.prepare('DELETE FROM mcp_tools WHERE server = ? AND tool = ?')
  const allMcpTools = db.prepare(
    `SELECT server AS servidor, tool AS ferramenta, enabled AS liberada, fingerprint AS impressao,
     description AS descricao, schema AS esquema, fixed AS fixos, changed AS mudou
     FROM mcp_tools WHERE ?1 IS NULL OR server = ?1 ORDER BY server, tool`,
  )
  const putMcpTool = db.prepare(
    `INSERT INTO mcp_tools VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(server, tool) DO UPDATE SET
     enabled = excluded.enabled, fingerprint = excluded.fingerprint, description = excluded.description,
     schema = excluded.schema, fixed = excluded.fixed, changed = excluded.changed`,
  )
  const allowedMcp = db.prepare(
    `SELECT t.server AS servidor, t.tool AS ferramenta FROM mcp_tools t JOIN mcp_servers s ON s.name = t.server
     WHERE t.enabled = 1 AND s.enabled = 1 ORDER BY t.server, t.tool`,
  )
  // Sessões do painel. Só o SHA-256 do identificador: quem lê o banco não entra no painel com o que achou aqui.
  db.exec('CREATE TABLE IF NOT EXISTS painel_sessoes(id_hash TEXT PRIMARY KEY, created INTEGER NOT NULL, seen INTEGER NOT NULL, label TEXT NOT NULL)')
  const addPanel = db.prepare('INSERT INTO painel_sessoes VALUES (?,?,?,?)')
  // ponytail: teto de 20 aparelhos; subir se alguém precisar.
  const capPanel = db.prepare('DELETE FROM painel_sessoes WHERE rowid NOT IN (SELECT rowid FROM painel_sessoes ORDER BY seen DESC, rowid DESC LIMIT 20)')
  const panelSeen = db.prepare('SELECT seen FROM painel_sessoes WHERE id_hash = ?')
  const seePanel = db.prepare('UPDATE painel_sessoes SET seen = ? WHERE id_hash = ?')
  const allPanel = db.prepare('SELECT id_hash AS idHash, created, seen, label FROM painel_sessoes ORDER BY seen DESC, rowid DESC')
  const dropPanel = db.prepare('DELETE FROM painel_sessoes WHERE id_hash = ?')
  // `ms_model` só existe em resposta a mensagem: ficam de fora as linhas antigas e os envios a pedido do dono.
  const timedActivity = db.prepare(
    `SELECT ms_wait AS esperaMs, ms_model AS modeloMs, ms_voice AS vozMs, ms_send AS envioMs FROM activity
     WHERE ts >= ? AND outcome = 'respondida' AND ms_model IS NOT NULL`,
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
      const ts = timestampSeconds(m.messageTimestamp)
      insert.run(chat, id, +fromMe, sender, m.pushName ?? null, ts, hideSecrets(text), +(live && !fromMe))
      if (innerContent(m)?.reactionMessage) markReaction.run(chat, id, ts)
      // Quem escreveu e não está na agenda ainda pode ser achado pelo nome que se deu.
      if (!fromMe && m.pushName && INDIVIDUAL.test(chat)) putContact.run(chat, null, nick(m.pushName), m.key.remoteJidAlt ?? null)
      if (fromMe) markRead.run(chat) // respondi pelo celular: conversa deixa de estar pendente
    },
    markRead(chat: string): void {
      markRead.run(chat)
    },
    // node:sqlite devolve linhas sem protótipo; o spread as torna objetos comuns.
    unreadChats: (): UnreadChat[] => unread.all().map((r) => ({ ...r }) as UnreadChat),
    /** Um agente passou esta conversa ao dono. `ts` em milissegundos. */
    openHandoff: (chat: string, agent: string, ts: number): void => void putHandoff.run(chat, ts, agent),
    /** O dono pegou a conversa (passe os endereços do contato). Devolve quantas passagens fecharam. */
    closeHandoffs: (chats: string[]): number => [...new Set(chats)].reduce((n, chat) => n + Number(dropHandoff.run(chat).changes), 0),
    /** As passagens que ainda valem, da mais nova para a mais antiga. */
    handoffs: (now = Date.now()): { chat: string; ts: number; agent: string }[] =>
      openHandoffs.all(now - HANDOFF_MS).map((r) => ({ ...r }) as { chat: string; ts: number; agent: string }),
    /**
     * As conversas que esperam o dono: as que têm mensagem não lida e as que um agente passou a ele. É a lista que o
     * painel conta em "pedem o dono" e que `list_unread_chats` devolve.
     */
    waitingChats(now = Date.now()): WaitingChat[] {
      const passed = new Map(openHandoffs.all(now - HANDOFF_MS).map((r) => [String(r.chat), { ts: Number(r.ts), agent: String(r.agent) }]))
      const unreadNow = unread.all().map((r) => ({ ...r }) as UnreadChat)
      const both = unreadNow.map((c): WaitingChat => (passed.has(c.chat) ? { ...c, passadaPor: passed.get(c.chat)!.agent } : c))
      const known = new Set(unreadNow.map((c) => c.chat))
      const only = [...passed].filter(([chat]) => !known.has(chat)).map(([chat, h]): WaitingChat => ({ chat, naoLidas: 0, ts: Math.floor(h.ts / 1000), nome: null, ultima: '', passadaPor: h.agent }))
      return [...both, ...only].sort((a, b) => b.ts - a.ts)
    },
    /** Troca o texto de uma mensagem já guardada (o remetente a editou ou apagou). Devolve se ela existia. */
    edit: (chat: string, id: string, text: string): boolean => Number(setText.run(text, chat, id).changes) > 0,
    /** Como `read`, sem marcar como lida: quem só consulta (o agente) não tira a conversa das pendentes. */
    peek: (chat: string, limit: number): StoredMessage[] =>
      latest.all(chat, limit).map((r) => ({ ...r }) as StoredMessage).reverse(),
    /**
     * A conversa em volta de um instante (`ts`, em segundos): as `before` mensagens até ele e as `later` seguintes, da
     * mais antiga para a mais nova. Para rever o que um agente respondeu e o que veio depois. Não marca como lida.
     */
    around(chat: string, ts: number, before: number, later: number): StoredMessage[] {
      const past = upTo.all(chat, ts, before).map((r) => ({ ...r }) as StoredMessage).reverse()
      return [...past, ...after.all(chat, ts, later).map((r) => ({ ...r }) as StoredMessage)]
    },
    /**
     * As últimas `limit` mensagens da conversa com um contato, juntando os endereços dele (número e LID): o WhatsApp
     * entrega a mesma conversa por qualquer um. Da mais antiga para a mais nova, sem marcar como lida.
     */
    peekAll(chats: string[], limit: number): StoredMessage[] {
      const seen = new Set<string>()
      return [...new Set(chats)]
        .flatMap((chat) => latest.all(chat, limit).map((r) => ({ ...r }) as StoredMessage).reverse())
        .filter((m) => !seen.has(m.id) && seen.add(m.id))
        .sort((a, b) => a.ts - b.ts) // estável: no mesmo segundo, vale a ordem de chegada de cada endereço
        .slice(-limit)
    },
    /** Últimas `limit` mensagens da conversa, da mais antiga para a mais nova; marca como lidas aqui. */
    read(chat: string, limit: number): StoredMessage[] {
      const rows = latest.all(chat, limit).map((r) => ({ ...r }) as StoredMessage).reverse()
      markRead.run(chat)
      return rows
    },
    /** Guarda ou completa um contato individual; campo ausente não apaga o que já havia. */
    saveContact(c: ContactInput): void {
      if (!c.id || !INDIVIDUAL.test(c.id) || !(c.name || c.notify)) return
      putContact.run(c.id, c.name ?? null, c.notify ? nick(c.notify) : null, (c.id.endsWith('@lid') ? c.phoneNumber : c.lid) ?? null)
    },
    /** Contatos cujo nome, apelido ou número contém `busca`, sem diferenciar acento nem maiúscula. */
    findContacts(busca: string, limit = 20): StoredContact[] {
      const q = fold(busca.trim())
      const digits = busca.replace(/\D/g, '')
      if (q.length < 2 && digits.length < 4) return [] // busca vazia casaria com a agenda inteira
      // ponytail: varre a agenda inteira em memória; trocar por FTS se passar de dezenas de milhares.
      const found = allContacts
        .all()
        .map((r) => ({ ...r }) as StoredContact)
        .filter(
          (c) =>
            (q.length >= 2 && fold(`${c.nome ?? ''} ${c.apelido ?? ''}`).includes(q)) ||
            (digits.length >= 4 && `${c.jid} ${c.alt ?? ''}`.includes(digits)),
        )
      // O mesmo contato pode ter duas linhas, uma por endereço (número e LID): vira uma só.
      const byJid = new Map<string, StoredContact>()
      const out: StoredContact[] = []
      for (const c of found) {
        const twin = byJid.get(c.jid) ?? (c.alt ? byJid.get(c.alt) : undefined)
        if (twin) {
          twin.nome ??= c.nome
          twin.apelido ??= c.apelido
          twin.alt ??= c.jid === twin.jid ? c.alt : c.jid
          continue
        }
        out.push(c)
        byJid.set(c.jid, c)
        if (c.alt) byJid.set(c.alt, c)
      }
      return out.slice(0, limit)
    },
    /**
     * Para uma busca ainda vazia: as pessoas das conversas mais recentes que estão no banco e, se sobrar lugar,
     * o começo da agenda. Cada pessoa uma vez só, mesmo com dois endereços.
     */
    recentContacts(limit = 8): StoredContact[] {
      const all = allContacts.all().map((r) => ({ ...r }) as StoredContact)
      const out: StoredContact[] = []
      const seen = new Set<string>()
      const add = (jid: string): void => {
        if (seen.has(jid) || out.length >= limit) return
        const rows = all.filter((c) => c.jid === jid || c.alt === jid)
        const jids = [...new Set([jid, ...rows.flatMap((r) => [r.jid, ...(r.alt ? [r.alt] : [])])])]
        if (jids.some((j) => seen.has(j))) return
        for (const j of jids) seen.add(j)
        const main = jids.find((j) => j.endsWith('@s.whatsapp.net')) ?? jid
        out.push({ jid: main, nome: rows.find((r) => r.nome)?.nome ?? null, apelido: rows.find((r) => r.apelido)?.apelido ?? null, alt: jids.find((j) => j !== main) ?? null })
      }
      for (const row of recentChats.all(limit * 4)) add(String(row.chat))
      for (const c of all) if (c.nome) add(c.jid)
      return out
    },
    /**
     * O contato dono deste endereço: o nome que o dono salvou na agenda e os endereços dele (número e LID).
     * O apelido fica de fora: quem o escolhe é o próprio contato.
     */
    contactOf(jid: string): { nome: string | null; jids: string[] } {
      const rows = contactRows.all(jid).map((r) => ({ ...r }) as { jid: string; nome: string | null; alt: string | null })
      return { nome: rows.find((r) => r.nome)?.nome ?? null, jids: [...new Set([jid, ...rows.flatMap((r) => [r.jid, ...(r.alt ? [r.alt] : [])])])] }
    },
    /** Quem o dono salvou na agenda: é quem recebe o Status. Quem só escreveu e não foi salvo fica de fora. */
    agendaJids: (): string[] => agenda.all().map((r) => String(r.jid)),
    agents: (): Agent[] => allAgents.all().map((r) => ({ ...r }) as Agent),
    setAgent(a: Agent): void {
      upsertAgent.run(a.nome, a.instrucoes, +!!a.ativo, a.contatos, a.horario, +!!a.imagens, a.ferramentas ?? '', a.destinos ?? '', a.modelo ?? '', a.esforco ?? '', +!!a.silencioso, a.entregas ?? '')
    },
    /**
     * O hábito do dono de reagir nesta conversa (passe os dois endereços do contato): quantas vezes reagiu
     * e os emojis que usa, do mais frequente para o menos. Só vê o que está no banco, isto é, a retenção.
     */
    ownerReactions(chats: string[]): { vezes: number; emojis: string[] } {
      const count = new Map<string, number>()
      for (const chat of new Set(chats))
        for (const row of myReactions.all(chat)) {
          const emoji = String(row.text).slice(REACTED.length, -1)
          // Este texto vai para as instruções do agente: só entra o que é mesmo um emoji.
          if (EMOJI.test(emoji)) count.set(emoji, (count.get(emoji) ?? 0) + 1)
        }
      const sorted = [...count].sort((a, b) => b[1] - a[1])
      return { vezes: sorted.reduce((sum, [, n]) => sum + n, 0), emojis: sorted.slice(0, 5).map(([emoji]) => emoji) }
    },
    deleteAgent: (nome: string): boolean => Number(dropAgent.run(nome).changes) > 0,
    /** Apaga mensagens anteriores a `beforeSeconds`. O arquivo não encolhe, mas o espaço é reusado. */
    prune(beforeSeconds: number): number {
      pruneReactions.run(beforeSeconds)
      pruneActivity.run(beforeSeconds * 1000)
      pruneHandoffs.run(Date.now() - HANDOFF_MS)
      return Number(pruneOld.run(beforeSeconds).changes)
    },
    recordActivity(e: ActivityEntry): void {
      // ponytail: junta repetições por 10 min; contador de repetições se o dono pedir.
      // Resposta e aviso são fatos distintos: cada um fica na própria linha.
      if (e.outcome !== 'respondida' && e.outcome !== 'avisou_o_dono' && e.outcome !== 'passou_ao_dono') {
        const last = lastActivity.get(e.chat) as { id: number; ts: number; outcome: string; reason: string } | undefined
        if (last && last.outcome === e.outcome && last.reason === e.reason && e.ts - last.ts < SAME_ACTIVITY_MS)
          return void repeatActivity.run(e.ts, e.detail, last.id)
      }
      addActivity.run(e.ts, e.chat, e.agent, e.outcome, e.reason, e.detail, e.msWait ?? null, e.msModel ?? null, e.msVoice ?? null, e.msSend ?? null)
    },
    /**
     * Por agente, desde `sinceMs`: as respostas (inclusive as que passaram a conversa ao dono), quantas o dono assumiu
     * logo em seguida e quantas conversas o agente passou. Só contagem: nenhum texto de mensagem mora no registro.
     */
    agentQuality(sinceMs: number): Record<string, AgentQuality> {
      const out: Record<string, AgentQuality> = {}
      for (const row of qualityRows.all(sinceMs)) {
        const q = (out[String(row.agent)] ??= { respostas: 0, assumidas: 0, passadas: 0 })
        const n = Number(row.n)
        if (row.outcome === 'dono_assumiu') q.assumidas += n
        else q.respostas += n
        if (row.outcome === 'passou_ao_dono') q.passadas += n
      }
      return out
    },
    /** As mais recentes primeiro. `before`: só linhas com `id` menor (paginação); `chats`: só esses endereços. */
    activity: (limit = 50, before?: number, chats?: string[]): StoredActivity[] =>
      listActivity.all(before ?? null, chats ? JSON.stringify(chats) : null, limit).map((r) => ({ ...r }) as StoredActivity),
    /** Mediana dos tempos de cada etapa nas respostas desde `sinceSeconds`; nulo = nenhuma resposta medida. */
    activityTimes(sinceSeconds: number): ActivitySummary | null {
      // ponytail: mediana em memória sobre os últimos 7 dias; milhares de linhas no máximo
      const rows = timedActivity.all(sinceSeconds * 1000)
      if (!rows.length) return null
      const median = (column: string): number | null => {
        const v = rows.flatMap((r) => (r[column] === null ? [] : [Number(r[column])])).sort((a, b) => a - b)
        const half = v.length >> 1
        return v.length ? Math.round(v.length % 2 ? v[half]! : (v[half - 1]! + v[half]!) / 2) : null
      }
      return { respostas: rows.length, esperaMs: median('esperaMs'), modeloMs: median('modeloMs'), vozMs: median('vozMs'), envioMs: median('envioMs') }
    },
    /** Catálogo de imagens que os agentes podem enviar. */
    images: (): CatalogImage[] => allImages.all().map((r) => ({ ...r }) as CatalogImage),
    setImage: (i: CatalogImage): void => void putImage.run(i.nome, i.descricao, i.arquivo),
    deleteImage: (nome: string): boolean => Number(dropImage.run(nome).changes) > 0,
    mcpServers: (): McpServerRow[] => allMcpServers.all().map((r) => ({ ...r }) as McpServerRow),
    setMcpServer: (s: McpServerRow): void => void putMcpServer.run(s.nome, s.tipo, s.url, +!!s.ligado),
    /** Apaga também as ferramentas dele: outro servidor com o mesmo nome não herda liberação. */
    deleteMcpServer(nome: string): boolean {
      dropMcpToolsOf.run(nome)
      return Number(dropMcpServer.run(nome).changes) > 0
    },
    mcpTools: (servidor?: string): McpToolRow[] => allMcpTools.all(servidor ?? null).map((r) => ({ ...r }) as McpToolRow),
    setMcpTool: (t: McpToolRow): void =>
      void putMcpTool.run(t.servidor, t.ferramenta, +!!t.liberada, t.impressao, t.descricao, t.esquema, t.fixos, +!!t.mudou),
    deleteMcpTool: (servidor: string, ferramenta: string): void => void dropMcpTool.run(servidor, ferramenta),
    /** O que o dono liberou no servidor: servidor ligado e ferramenta liberada. É só metade da trava; a outra é a lista do agente. */
    allowedMcpTools: (): { servidor: string; ferramenta: string }[] =>
      allowedMcp.all().map((r) => ({ ...r }) as { servidor: string; ferramenta: string }),
    /** Preferências que sobrevivem a reinício (ex.: nome do assistente). */
    setting: (key: string): string | undefined => (getSetting.get(key) as { value: string } | undefined)?.value,
    setSetting: (key: string, value: string): void => void putSetting.run(key, value),
    /** Por prefixo. `prefix` é sempre fixo no código, nunca vem de uma requisição. */
    settingsLike: (prefix: string): { key: string; value: string }[] => likeSetting.all(prefix).map((r) => ({ ...r }) as { key: string; value: string }),
    deleteSetting: (key: string): void => void dropSetting.run(key),
    addPanelSession(idHash: string, label: string, now: number): void {
      addPanel.run(idHash, now, now, label)
      capPanel.run()
    },
    /** A sessão ainda vale? Conta o uso; a vencida (sem uso há mais de `maxAgeMs`) é apagada. */
    touchPanelSession(idHash: string, now: number, maxAgeMs: number): boolean {
      const row = panelSeen.get(idHash) as { seen: number } | undefined
      if (!row) return false
      if (now - row.seen > maxAgeMs) {
        dropPanel.run(idHash)
        return false
      }
      if (now - row.seen > 60 * 60_000) seePanel.run(now, idHash) // de hora em hora: não é uma escrita por requisição
      return true
    },
    /** Da usada há menos tempo para a mais antiga. */
    panelSessions: (): PanelSession[] => allPanel.all().map((r) => ({ ...r }) as PanelSession),
    dropPanelSession: (idHash: string): boolean => Number(dropPanel.run(idHash).changes) > 0,
    close: (): void => db.close(),
  }
}
