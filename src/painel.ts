// O painel web: entrada por link de uso único, sessão por cookie, estado ao vivo e arquivos estáticos.
// Não importa whatsapp.ts (que abre banco e sessão): tudo chega por `PainelDeps`.
// Nem o código de entrada nem o valor do cookie vão para log ou mensagem de erro; guardados, só o hash deles.
import { createHash, randomBytes } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import QRCode from 'qrcode'
import { z } from 'zod'
import { deleteCatalogImage, imageShape, saveCatalogImage, type CatalogDeps } from './catalog.ts'
import { config } from './config.ts'
import { agentInput, agentPatchShape, agentWarnings, approvedTargets, approveTarget, autonomousOn, avisos, avisosShape, listPauses, matchGroups, pauseShape, revokeTarget, saveAgent, saveAvisos, serverLimits, setChatPause, updateAgent, type TargetWire } from './config-chat.ts'
import { loadImage, makeRateLimit, toJid } from './guard.ts'
import { logger } from './logger.ts'
import { describeSettings, readSetting, resetSetting, SETTING_KEYS, SETTINGS, settingValue, writeSetting, type Setting, type SettingKey } from './settings.ts'
import type { Agent, openStore, PanelSession } from './store.ts'

const CODE_MS = 10 * 60_000
const MAX_CODES = 20
const SESSION_MS = 30 * 24 * 60 * 60_000
const TICK_MS = 1_000
const PING_TICKS = 25
const JSON_BYTES = 64 * 1024
const IMAGE_JSON_BYTES = 8 * 1024 * 1024 // 5 MB de imagem viram quase 7 MB em base64

/** O link de entrada nunca sai por uma tool: elas só dizem isto. */
export const COMO_ENTRAR = 'No terminal desta máquina, rode o subcomando "painel".'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const secret = () => randomBytes(32).toString('hex')
/** `host:porta` como o navegador o escreve: a porta padrão do esquema fica de fora. */
const localBase = (name: string, port: number) => new URL(`http://${name}:${port}`)

export type PainelState = {
  status: string
  qr?: string
  lastError?: string
  account?: string
  /** Em milissegundos, como em `getState()`. */
  downSince?: number
  retryAt?: number
  halted?: string
}

export type PainelDeps = {
  /** Pasta dos arquivos estáticos (painel/). */
  dir: string
  /** Porta em que o servidor escuta de fato: entra na lista de hosts permitidos. */
  port: () => number
  /** Ajuste painelUrl; vazio = só local. */
  publicUrl: () => string
  /** Confere o Bearer do MCP (para POST /acesso). */
  bearerOk: (authorization: string) => boolean
  sessions: {
    add: (idHash: string, label: string, now: number) => void
    touch: (idHash: string, now: number, maxAgeMs: number) => boolean
    list: () => PanelSession[]
    drop: (idHash: string) => boolean
  }
  state: () => PainelState
  /** Resumo para a faixa de situação: modo autônomo e quantas conversas pedem o dono. */
  summary: () => { modoAutonomo: boolean; pedemODono: number }
  pair: () => Promise<void>
  resume: () => Promise<boolean>
  version: string
  now?: () => number
  /** Ajustes, agentes, avisos, pausas, destinos e catálogo. Ausente = estas rotas não existem. */
  dados?: PainelDados
}

export type PainelDados = {
  store: Omit<ReturnType<typeof openStore>, 'peek' | 'read' | 'unreadChats' | 'close'>
  /** Fala com o WhatsApp para listar grupos e liberar destino (manda a mensagem de teste). */
  targets: TargetWire
  catalog: CatalogDeps
}

/** Erro com frase para quem usa o painel; o texto vai na resposta, então nunca leva segredo. */
export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Lê o corpo JSON da requisição, até `maxBytes`. */
export function readJson(req: IncomingMessage, maxBytes = JSON_BYTES): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []
    let size = 0
    const onData = (part: Buffer) => {
      size += part.length
      if (size > maxBytes) {
        // Só para de ler: destruir a requisição derrubaria a conexão antes de o 413 sair.
        req.off('data', onData).pause()
        return reject(new HttpError(413, 'Conteúdo grande demais.'))
      }
      parts.push(part)
    }
    req.on('data', onData)
    req.once('error', reject)
    req.once('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))
      } catch {
        reject(new HttpError(400, 'O corpo da requisição não é um JSON válido.'))
      }
    })
  })
}

/** Pede ao servidor no ar um link de entrada. Só o comando `painel` chama. */
export async function requestAccessLink(baseUrl: string, token: string): Promise<string> {
  const response = await fetch(`${baseUrl}/acesso`, {
    method: 'POST',
    redirect: 'manual',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5_000),
  })
  if (response.status === 401) throw new Error('O servidor recusou o token: ele usa outra pasta de dados ou outro token.')
  if (!response.ok) throw new Error(`O servidor não entregou o link (HTTP ${response.status}).`)
  return ((await response.json()) as { link: string }).link
}

type Context = { req: IncomingMessage; res: ServerResponse; idHash: string; params: string[] }
type Route = { method: string; path: RegExp; run: (c: Context) => void | Promise<void> }

const sendJson = (res: ServerResponse, status: number, data: unknown): void =>
  void res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data))
const event = (type: string, data: unknown): string => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`

// ---- Rotas de dados (plano 021): invólucros das mesmas funções e dos mesmos esquemas das tools MCP e do chat ----

/** A primeira falha do zod em português, com o campo e o motivo. Nunca repete o valor que veio. */
function invalid(error: z.ZodError): HttpError {
  const issue = error.issues[0]!
  const where = issue.path.length ? `Campo "${issue.path.join('.')}"` : 'O pedido'
  const size = (n: unknown, origin: string) => (origin === 'string' ? `${n} caractere(s)` : origin === 'array' ? `${n} item(ns)` : String(n))
  const why = (): string => {
    switch (issue.code) {
      case 'invalid_type':
        return issue.path.length ? 'falta ou é do tipo errado' : 'precisa ser um objeto JSON'
      case 'too_small':
        return `precisa de no mínimo ${size(issue.minimum, issue.origin)}`
      case 'too_big':
        return `passa do máximo de ${size(issue.maximum, issue.origin)}`
      case 'unrecognized_keys':
        return 'tem um campo que esta rota não aceita'
      case 'invalid_value':
        return `só aceita: ${issue.values.map((v) => (v === '' ? 'vazio' : String(v))).join(', ')}`
      default:
        // A mensagem do esquema é texto fixo nosso; a que o zod escreve sozinho vem em inglês e fica de fora.
        return `está num formato que não vale${/^Invalid/.test(issue.message) ? '' : ` (${issue.message})`}`
    }
  }
  return new HttpError(400, `${where}: ${why()}.`)
}
/** Roda `work`; erro de validação do zod vira 400 com frase. */
function valid<T>(work: () => T): T {
  try {
    return work()
  } catch (e) {
    throw e instanceof z.ZodError ? invalid(e) : e
  }
}
const agentBody = agentInput.strict()
const agentPatchBody = z.object(agentPatchShape).omit({ nome: true }).strict()
const avisosBody = z.strictObject({ avisos: avisosShape })
const pauseBody = z.strictObject(pauseShape)
const targetBody = z.strictObject({ destino: z.string().min(1).max(100), agente: z.string().max(60).default('') })
// Sem `path`: vindo do navegador, seria leitura de qualquer arquivo da máquina.
const imageBody = z.strictObject({ nome: imageShape.nome, descricao: imageShape.descricao, base64: z.string().min(1) })
const settingsBody = z.record(z.string(), z.unknown())

const setting = (chave: SettingKey): Setting<unknown> => SETTINGS[chave]
const ORIGINS = { padrão: 'padrao', ambiente: 'ambiente', alterado: 'painel' } as const
type Kind = 'texto' | 'numero' | 'booleano' | 'lista'
const kindOf = (chave: SettingKey): Kind => {
  const { padrao } = setting(chave)
  return Array.isArray(padrao) ? 'lista' : typeof padrao === 'number' ? 'numero' : typeof padrao === 'boolean' ? 'booleano' : 'texto'
}

/** O valor que veio no JSON como o texto que o registro lê. `undefined` = tipo errado. */
function settingText(kind: Kind, value: unknown): string | undefined {
  if (kind === 'numero') return typeof value === 'number' ? String(value) : undefined
  if (kind === 'booleano') return typeof value === 'boolean' ? (value ? 'on' : 'off') : undefined
  if (kind === 'texto') return typeof value === 'string' ? value : undefined
  // O registro separa por vírgula: um item com vírgula viraria dois.
  return Array.isArray(value) && value.every((v) => typeof v === 'string' && !v.includes(',')) ? value.join(',') : undefined
}
const KIND_HINT: Record<Kind, string> = { texto: 'precisa ser um texto', numero: 'precisa ser um número', booleano: 'precisa ser verdadeiro ou falso', lista: 'precisa ser uma lista de textos, sem vírgula dentro de um item' }

/**
 * A chave do servidor de voz vai no cabeçalho para `ttsUrl`: trocar só o endereço a entregaria a outro servidor.
 * Devolve o motivo da recusa, ou `undefined` se pode. `url`: o texto novo (vazio = padrão); `key`: a chave que veio
 * no mesmo pedido, `null` para apagar, `undefined` se não veio. Toda rota que muda `ttsUrl` passa por aqui.
 */
export function voiceServerRefusal(store: Pick<PainelDados['store'], 'setting'>, url: string, key: string | null | undefined): string | undefined {
  if (key !== undefined || !readSetting(store, 'ttsApiKey')) return undefined
  const place = (text: string) => {
    const u = URL.parse(text)
    return u ? `${u.protocol}//${u.host}` : undefined // `origin` seria "null" fora de http e https
  }
  const next = place(settingValue('ttsUrl', url))
  if (next !== undefined && next === place(readSetting(store, 'ttsUrl'))) return undefined
  return 'Este é outro servidor de voz, e a chave guardada seria enviada a ele. Informe a chave de novo, ou apague-a, junto com o endereço.'
}

/** Confere todas as mudanças e só então grava: um erro em qualquer chave não grava nenhuma. */
function changeSettings(store: PainelDados['store'], changes: Record<string, unknown>): void {
  const texts = new Map<SettingKey, string | null>() // null = volta ao padrão
  for (const [name, value] of Object.entries(changes)) {
    if (!Object.hasOwn(SETTINGS, name))
      throw new HttpError(
        400,
        Object.hasOwn(config, name)
          ? `"${name}" só vale na subida do servidor: muda no ambiente (configuração do plugin ou .env), e não pelo painel.`
          : 'O pedido tem um ajuste que não existe.',
      )
    const chave = name as SettingKey
    const { ler, caminho, rotulo } = setting(chave)
    const text = value === null ? '' : settingText(kindOf(chave), value)
    if (text === undefined) throw new HttpError(400, `${rotulo}: ${KIND_HINT[kindOf(chave)]}.`)
    let read: unknown
    try {
      read = ler(text)
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : `${rotulo}: valor inválido.`) // frase do registro, sem o valor
    }
    // Vazio é o padrão: apagar a linha faz a origem dizer isso.
    const empty = text.trim() === ''
    if (!empty && caminho?.(String(read))) throw new HttpError(400, `${rotulo}: isto é um caminho de arquivo: muda no ambiente ou pelo comando \`ajuste\`.`)
    texts.set(chave, empty ? null : text)
  }
  const url = texts.get('ttsUrl')
  const refusal = url === undefined ? undefined : voiceServerRefusal(store, url ?? '', texts.get('ttsApiKey'))
  if (refusal) throw new HttpError(400, refusal)
  // Segredos primeiro: se a gravação parar no meio, a chave antiga não fica valendo com o endereço novo.
  for (const [chave, text] of [...texts].sort(([a], [b]) => +!!setting(b).segredo - +!!setting(a).segredo))
    if (text === null) resetSetting(store, chave)
    else writeSetting(store, chave, text)
}

function dataRoutes({ store, targets, catalog }: PainelDados, now: () => number): Route[] {
  const settings = () => {
    const all = describeSettings(store)
    return SETTING_KEYS.map((chave) => {
      const { rotulo, valor, origem, trava, segredo } = all[chave]
      const caminho = !segredo && !!setting(chave).caminho?.(String(valor))
      const definido = Array.isArray(valor) ? valor.length > 0 : !!valor
      // Segredo e caminho de arquivo não saem daqui: só se estão definidos.
      return { chave, rotulo, tipo: kindOf(chave), valor: segredo || caminho ? null : valor, definido, origem: ORIGINS[origem], trava, segredo, caminho }
    })
  }
  const agentView = (a: Agent) => ({ ...a, ativo: !!a.ativo, imagens: !!a.imagens, silencioso: !!a.silencioso, avisos: agentWarnings(a, serverLimits(store)) })
  const agentNamed = (nome: string) => {
    const agent = store.agents().find((a) => a.nome === nome)
    if (!agent) throw new HttpError(404, 'Não existe agente com esse nome.')
    return agent
  }
  const pauses = () => listPauses(store, now()).map((p) => ({ ...p, nome: store.contactOf(p.chat).nome }))
  const images = () => store.images().map(({ nome, descricao }) => ({ nome, descricao }))
  const imageNamed = (nome: string) => {
    const image = store.images().find((i) => i.nome === nome)
    if (!image) throw new HttpError(404, 'Não existe imagem com esse nome no catálogo.')
    return image
  }
  const groups = () =>
    targets.groups().catch((e: unknown) => {
      logger.warn(e)
      throw new HttpError(503, 'Não consegui falar com o WhatsApp agora. Confira a conexão e tente de novo.')
    })
  const search = (req: IncomingMessage) => new URLSearchParams(req.url!.split('?')[1]).get('busca') ?? ''
  const param = (params: string[]): string => {
    try {
      return decodeURIComponent(params[0]!)
    } catch {
      throw new HttpError(400, 'O endereço do pedido está malformado.')
    }
  }
  const body = async <T extends z.ZodType>(req: IncomingMessage, schema: T, maxBytes?: number): Promise<z.output<T>> => {
    const data = await readJson(req, maxBytes)
    return valid(() => schema.parse(data))
  }

  return [
    { method: 'GET', path: /^\/api\/ajustes$/, run: ({ res }) => sendJson(res, 200, settings()) },
    {
      method: 'PATCH',
      path: /^\/api\/ajustes$/,
      async run({ req, res }) {
        changeSettings(store, await body(req, settingsBody))
        sendJson(res, 200, settings())
      },
    },

    { method: 'GET', path: /^\/api\/agentes$/, run: ({ res }) => sendJson(res, 200, { modoAutonomo: autonomousOn(store), agentes: store.agents().map(agentView) }) },
    {
      method: 'POST',
      path: /^\/api\/agentes$/,
      async run({ req, res }) {
        const agent = await body(req, agentBody)
        if (store.agents().some((a) => a.nome === agent.nome)) throw new HttpError(409, 'Já existe um agente com esse nome. Mude o que existe ou escolha outro nome.')
        saveAgent(store, agent)
        sendJson(res, 200, agentView(agentNamed(agent.nome)))
      },
    },
    {
      method: 'PATCH',
      path: /^\/api\/agentes\/([^/]+)$/,
      async run({ req, res, params }) {
        const nome = param(params)
        const patch = await body(req, agentPatchBody)
        agentNamed(nome)
        valid(() => updateAgent(store, { ...patch, nome }))
        sendJson(res, 200, agentView(agentNamed(nome)))
      },
    },
    {
      method: 'DELETE',
      path: /^\/api\/agentes\/([^/]+)$/,
      run({ res, params }) {
        store.deleteAgent(agentNamed(param(params)).nome)
        sendJson(res, 200, { ok: true })
      },
    },

    { method: 'GET', path: /^\/api\/avisos$/, run: ({ res }) => sendJson(res, 200, { avisos: avisos(store, now()) }) },
    {
      method: 'PUT',
      path: /^\/api\/avisos$/,
      async run({ req, res }) {
        const list = (await body(req, avisosBody)).avisos
        const saved = avisos(store, now())
        // Item que não mudou passa como está: conferir o escopo dele de novo apagaria o aviso de um agente que já não existe.
        const same = (item: (typeof list)[number]) => saved.some((s) => isDeepStrictEqual(s, item))
        let text = ''
        // A lista só é gravada se todos os itens entrarem.
        const said = saveAvisos({ agents: store.agents, setSetting: (_key, value) => void (text = value) }, list.filter((a) => !same(a)), store.contactOf, list.filter(same))
        const refused = said.indexOf('Não guardei:')
        if (refused >= 0) throw new HttpError(400, `${said.slice(refused)} Nada mudou nos avisos.`)
        store.setSetting('avisos', text)
        sendJson(res, 200, { avisos: avisos(store, now()) })
      },
    },

    { method: 'GET', path: /^\/api\/pausas$/, run: ({ res }) => sendJson(res, 200, pauses()) },
    {
      method: 'PUT',
      path: /^\/api\/pausas$/,
      async run({ req, res }) {
        const { chat, pausado, minutos } = await body(req, pauseBody)
        const jid = toJid(chat)
        if (!/^[^\s@]{1,60}@[a-z.]{1,20}$/.test(jid)) throw new HttpError(400, 'Campo "chat": informe o número com DDI ou o identificador da conversa.')
        setChatPause(store, jid, pausado, minutos, now())
        // O agente olha os dois endereços do contato (número e LID): retomar um só deixaria a conversa em pausa pelo outro.
        const twins = new Set(store.contactOf(jid).jids)
        if (!pausado) for (const p of listPauses(store, now())) if (twins.has(p.chat)) setChatPause(store, p.chat, false)
        sendJson(res, 200, pauses())
      },
    },

    {
      method: 'GET',
      path: /^\/api\/contatos$/,
      run: ({ req, res }) =>
        sendJson(res, 200, store.findContacts(search(req)).map(({ jid, nome, apelido, alt }) => ({ nome, apelido, jids: alt ? [jid, alt] : [jid] }))),
    },
    { method: 'GET', path: /^\/api\/grupos$/, run: async ({ req, res }) => sendJson(res, 200, matchGroups(await groups(), search(req))) },

    {
      method: 'GET',
      path: /^\/api\/destinos$/,
      async run({ res }) {
        const approved = approvedTargets(store)
        const configured = [...new Set(config.agentTargets.map(toJid))]
        // Sem conexão a lista continua útil: os grupos só ficam sem nome.
        const known = [...approved, ...configured].some((jid) => jid.endsWith('@g.us')) ? await targets.groups().catch(() => []) : []
        const named = (jid: string) => ({ jid, nome: known.find((g) => g.jid === jid)?.nome ?? store.contactOf(jid).nome })
        sendJson(res, 200, { liberadosNoChat: approved.map(named), daConfiguracao: configured.map(named) })
      },
    },
    {
      method: 'POST',
      path: /^\/api\/destinos$/,
      async run({ req, res }) {
        const { destino, agente } = await body(req, targetBody)
        // `approveTarget` devolve frase dando certo ou não; ela só grava depois de a mensagem de teste sair.
        let liberado = false
        const wrote = (key: string, value: string) => {
          store.setSetting(key, value)
          liberado = true
        }
        const mensagem = await approveTarget({ ...store, setSetting: wrote }, { ...targets, groups }, destino, agente)
        sendJson(res, 200, { liberado, mensagem })
      },
    },
    {
      method: 'DELETE',
      path: /^\/api\/destinos\/([^/]+)$/,
      run({ res, params }) {
        const mensagem = revokeTarget(store, param(params))
        if (mensagem.includes('não estava liberado')) throw new HttpError(404, 'Este destino não estava liberado por aqui.')
        sendJson(res, 200, { ok: true, mensagem })
      },
    },

    { method: 'GET', path: /^\/api\/imagens$/, run: ({ res }) => sendJson(res, 200, images()) },
    {
      method: 'GET',
      path: /^\/api\/imagens\/([^/]+)\/arquivo$/,
      async run({ res, params }) {
        const loaded = await loadImage({ path: imageNamed(param(params)).arquivo })
        // A frase de `loadImage` traz o caminho do arquivo: fica no log.
        if ('error' in loaded) {
          logger.warn(loaded.error)
          throw new HttpError(404, 'O arquivo desta imagem não está mais no servidor. Guarde a imagem de novo.')
        }
        res.writeHead(200, { 'Content-Type': loaded.mime, 'Content-Length': loaded.image.length }).end(loaded.image)
      },
    },
    {
      method: 'POST',
      path: /^\/api\/imagens$/,
      async run({ req, res }) {
        const image = await body(req, imageBody, IMAGE_JSON_BYTES)
        const saved = await saveCatalogImage(catalog, image)
        if ('erro' in saved) throw new HttpError(400, saved.erro)
        sendJson(res, 200, { nome: image.nome, descricao: image.descricao })
      },
    },
    {
      method: 'DELETE',
      path: /^\/api\/imagens\/([^/]+)$/,
      async run({ res, params }) {
        await deleteCatalogImage(catalog, imageNamed(param(params)).nome)
        sendJson(res, 200, { ok: true })
      },
    },
  ]
}

export function makePainel(d: PainelDeps) {
  const now = d.now ?? Date.now
  const codes = new Map<string, number>() // hash do código → quando nasceu, na ordem de criação
  const entries = makeRateLimit(30, 60_000, now)
  const streams = new Set<ServerResponse>()

  const publicBase = (): URL | undefined => {
    const url = URL.parse(d.publicUrl())
    // Só http e https: a origem de qualquer outro esquema é o texto "null", que um iframe isolado também manda.
    return url && /^https?:$/.test(url.protocol) ? url : undefined
  }
  const bases = (): URL[] => {
    const open = publicBase()
    return [...['127.0.0.1', 'localhost', '[::1]'].map((name) => localBase(name, d.port())), ...(open ? [open] : [])]
  }
  const originOk = (origin: string | undefined) => bases().some((base) => base.origin === origin)

  /** Cunha um código de entrada: 10 minutos, uma vez só. */
  function mint(): string {
    for (const [hash, born] of codes) if (now() - born > CODE_MS) codes.delete(hash)
    // Map guarda a ordem de criação: com o teto cheio, sai o mais antigo.
    if (codes.size >= MAX_CODES) codes.delete(codes.keys().next().value!)
    const code = secret()
    codes.set(sha256(code), now())
    return code
  }

  function redeem(code: string): boolean {
    const hash = sha256(code)
    const born = codes.get(hash)
    codes.delete(hash)
    return born !== undefined && now() - born <= CODE_MS
  }

  /** O que muda de verdade: é o que decide mandar um evento novo. O texto do QR não entra. */
  const situation = () => {
    const { status, account, lastError, downSince, retryAt, halted } = d.state()
    const iso = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString())
    const { modoAutonomo, pedemODono } = d.summary()
    return {
      versao: d.version,
      conexao: {
        status,
        conta: account,
        ultimoErro: halted ?? lastError, // parado: o motivo que pede ação do dono
        foraDesde: iso(downSince),
        proximaTentativa: iso(retryAt),
        parado: halted !== undefined,
      },
      modoAutonomo,
      pedemODono,
    }
  }
  /** Com a hora de parede do servidor: horários de agente e avisos valem por ela, não pela do navegador. */
  const withClock = (s: ReturnType<typeof situation>) => {
    const at = now()
    const agora = new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
    return { ...s, agora, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone }
  }

  async function stream({ res, idHash }: Context): Promise<void> {
    let lastState = ''
    let lastQr: string | undefined
    let ticks = 0
    let busy = false
    const tick = async () => {
      if (busy) return
      busy = true
      try {
        // A sessão pode ter sido revogada ou vencido com a aba aberta.
        if (!d.sessions.touch(idHash, now(), SESSION_MS)) return void res.end()
        const s = situation()
        const text = JSON.stringify(s)
        if (text !== lastState) res.write(event('estado', withClock(s)))
        lastState = text
        const { qr } = d.state()
        if (qr !== lastQr) {
          const svg = qr ? await QRCode.toString(qr, { type: 'svg' }) : null
          if (!res.writableEnded) res.write(event('qr', { svg }))
          lastQr = qr
        }
        if (++ticks % PING_TICKS === 0 && !res.writableEnded) res.write(': ping\n\n')
      } catch (e) {
        logger.error(e)
        res.end() // o EventSource reconecta sozinho
      } finally {
        busy = false
      }
    }
    // ponytail: consulta de 1 s por aba aberta; trocar por evento de whatsapp.ts se pesar.
    const timer = setInterval(tick, TICK_MS)
    res.on('close', () => {
      clearInterval(timer)
      streams.delete(res)
    })
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
    await tick()
    if (!res.writableEnded && !res.destroyed) streams.add(res)
  }

  /** Escreve um evento em todas as abas abertas. */
  function publish(type: string, data: unknown): void {
    for (const res of streams) if (!res.writableEnded) res.write(event(type, data))
  }

  const cookie = (req: IncomingMessage, value: string, maxAge: number): string => {
    const open = publicBase()
    const secure = open?.protocol === 'https:' && req.headers.host?.toLowerCase() === open.host
    return `painel=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
  }

  // Rota nova de /api/* entra nesta lista. Host, origem e sessão já foram conferidos quando `run` é chamada.
  // Rota GET nunca muda estado: `Origin` e `x-painel` só são conferidos fora de GET e HEAD, e o SameSite do cookie
  // não separa portas da mesma máquina (uma página em localhost:3000 consegue mandar um GET com o cookie).
  const routes: Route[] = [
    { method: 'GET', path: /^\/api\/estado$/, run: ({ res }) => sendJson(res, 200, withClock(situation())) },
    { method: 'GET', path: /^\/api\/eventos$/, run: stream },
    {
      method: 'POST',
      path: /^\/api\/sair$/,
      run({ req, res, idHash }) {
        d.sessions.drop(idHash)
        res.setHeader('Set-Cookie', cookie(req, '', 0))
        sendJson(res, 200, { ok: true })
      },
    },
    {
      method: 'POST',
      path: /^\/api\/conexao\/parear$/,
      async run({ res }) {
        await d.pair()
        sendJson(res, 202, { ok: true })
      },
    },
    { method: 'POST', path: /^\/api\/conexao\/retomar$/, run: async ({ res }) => sendJson(res, 200, { conectado: await d.resume() }) },
    {
      method: 'GET',
      path: /^\/api\/acessos$/,
      run: ({ res, idHash }) =>
        sendJson(
          res,
          200,
          d.sessions.list().map((s) => ({ id: s.idHash, criado: s.created, visto: s.seen, rotulo: s.label, atual: s.idHash === idHash })),
        ),
    },
    {
      method: 'DELETE',
      path: /^\/api\/acessos\/([0-9a-f]{64})$/,
      run({ res, params }) {
        if (!d.sessions.drop(params[0]!)) throw new HttpError(404, 'Este acesso não existe mais.')
        sendJson(res, 200, { ok: true })
      },
    },
    ...(d.dados ? dataRoutes(d.dados, now) : []),
  ]

  const wrongMethod = (res: ServerResponse, allow: string) => {
    res.setHeader('Allow', allow)
    throw new HttpError(405, 'Método não aceito nesta rota.')
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !(originOk(req.headers.origin) && req.headers['x-painel'] === '1'))
      throw new HttpError(403, 'Pedido recusado: não veio do painel.')
    const id = /(?:^|;\s*)painel=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1]
    const idHash = id ? sha256(id) : ''
    if (!id || !d.sessions.touch(idHash, now(), SESSION_MS)) throw new HttpError(401, 'Sessão do painel vencida. Peça um link novo.')
    const found = routes.filter((r) => r.path.test(path))
    if (!found.length) throw new HttpError(404, 'Rota não encontrada.')
    const route = found.find((r) => r.method === req.method)
    if (!route) return wrongMethod(res, found.map((r) => r.method).join(', '))
    await route.run({ req, res, idHash, params: route.path.exec(path)!.slice(1) })
  }

  /** `POST /acesso`: o comando do terminal troca o token do MCP por um link. */
  function access(req: IncomingMessage, res: ServerResponse): void {
    if (req.method !== 'POST') return wrongMethod(res, 'POST')
    if (req.headers.origin !== undefined && !originOk(req.headers.origin)) throw new HttpError(403, 'Origem não permitida.')
    if (!d.bearerOk(req.headers.authorization ?? '')) {
      res.setHeader('WWW-Authenticate', 'Bearer')
      throw new HttpError(401, 'Token ausente ou inválido.')
    }
    sendJson(res, 200, { link: `${localBase('127.0.0.1', d.port()).origin}/entrar?c=${mint()}` })
  }

  /** `GET /entrar`: sem `Origin`, porque o clique vem de fora do site. Protegem o código de uso único, o limite e o `Host`. */
  function enter(req: IncomingMessage, res: ServerResponse, query: string): void {
    if (req.method !== 'GET') return wrongMethod(res, 'GET')
    if (!entries()) throw new HttpError(429, 'Muitas tentativas de entrada. Espere um minuto.')
    if (!redeem(new URLSearchParams(query).get('c') ?? '')) return void res.writeHead(302, { Location: '/?entrada=invalida' }).end()
    const id = secret()
    // Texto de quem pede: uma linha só e curto. Só é mostrado, nunca interpretado.
    const label = (req.headers['user-agent'] ?? '').replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, 80)
    d.sessions.add(sha256(id), label, now())
    res.writeHead(302, { Location: '/', 'Set-Cookie': cookie(req, id, SESSION_MS / 1000) }).end()
  }

  /**
   * Arquivos de painel/, públicos e servidos byte a byte: não carregam dado do dono nem segredo. Exigir sessão aqui
   * quebraria a entrada: com SameSite=Strict o cookie não acompanha o redirecionamento que vem de fora.
   */
  async function serveFile(req: IncomingMessage, res: ServerResponse, name: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') return wrongMethod(res, 'GET, HEAD')
    const type = Object.hasOwn(TYPES, extname(name)) ? TYPES[extname(name)]! : undefined
    const body = type && (await readInside(name).catch(() => undefined))
    if (!body) throw new HttpError(404, 'Arquivo não encontrado.')
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length }).end(body)
  }

  /** Links simbólicos resolvidos dos dois lados: nada fora de `dir` é lido. */
  async function readInside(name: string): Promise<Buffer | undefined> {
    const real = await realpath(join(d.dir, decodeURIComponent(name)))
    return real.startsWith((await realpath(d.dir)) + sep) ? readFile(real) : undefined
  }

  /** Trata as rotas do painel. `false`: não é dele, e a resposta não foi tocada. */
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = req.url ?? ''
    const cut = url.indexOf('?')
    const path = cut < 0 ? url : url.slice(0, cut)
    const isApi = path.startsWith('/api/')
    const isEntry = path === '/entrar' || path === '/acesso'
    if (path !== '/' && !path.startsWith('/painel/') && !isApi && !isEntry) return false

    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (isApi || isEntry) res.setHeader('Cache-Control', 'no-store')
    try {
      // Contra DNS rebinding: um nome de fora apontado para esta máquina chega com o nome de fora no Host.
      const host = req.headers.host?.toLowerCase()
      if (!bases().some((base) => base.host === host)) throw new HttpError(421, 'Endereço não reconhecido por este servidor.')
      if (isApi) await api(req, res, path)
      else if (path === '/acesso') access(req, res)
      else if (path === '/entrar') enter(req, res, url.slice(path.length + 1))
      else await serveFile(req, res, path === '/' ? 'index.html' : path.slice('/painel/'.length))
    } catch (e) {
      const known = e instanceof HttpError
      if (!known) logger.error(e)
      if (res.headersSent) res.end()
      else {
        // O corpo ficou pela metade: a conexão não serve para outra requisição.
        if (known && e.status === 413) res.setHeader('Connection', 'close')
        sendJson(res, known ? e.status : 500, { erro: known ? e.message : 'Erro interno do painel.' })
      }
    }
    return true
  }

  return { handle, mint, publish }
}
