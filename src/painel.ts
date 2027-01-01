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
import type { Preview, TestTurn } from './agent.ts'
import { BridgeError, type Bridge } from './bridge.ts'
import { deleteCatalogImage, imageShape, saveCatalogImage, type CatalogDeps } from './catalog.ts'
import { config } from './config.ts'
import { agentInput, agentPatchShape, agentWarnings, approvedTargets, approveTarget, assistantName, assistantNameShape, autonomousOn, avisos, avisosShape, listPauses, loosens, matchGroups, pauseShape, revokeTarget, saveAgent, saveAvisos, serverLimits, setChatPause, updateAgent, type TargetWire } from './config-chat.ts'
import { explainEngineError, PreviewRefused } from './errors.ts'
import { loadImage, makeRateLimit, toJid } from './guard.ts'
import { logger } from './logger.ts'
import type { Causa } from './reconnect.ts'
import { checkSetting, describeSettings, saveSettings, SETTING_KEYS, SETTINGS, voiceServerRefusal, type Setting, type SettingKey } from './settings.ts'
import type { Agent, openStore, Outcome, PanelSession, StoredActivity } from './store.ts'
import { isVoiceFile, MAX_VOICE_BYTES, shownTtsUrl } from './voice.ts'

const CODE_MS = 10 * 60_000
const MAX_CODES = 20
const SESSION_MS = 30 * 24 * 60 * 60_000
const TICK_MS = 1_000
const PING_TICKS = 25
const JSON_BYTES = 64 * 1024
const IMAGE_JSON_BYTES = 8 * 1024 * 1024 // 5 MB de imagem viram quase 7 MB em base64
const ASK_MS = 2 * 60_000 // pedido reentregue depois de uma queda não cria código

/** O link de entrada nunca sai por uma tool: elas só dizem isto. */
export const COMO_ENTRAR = 'No terminal desta máquina, rode o subcomando "painel"; ou escreva "agente, painel" no seu chat com você mesmo.'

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

/** Sem acento e em minúsculas. */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** O dono está pedindo o link do painel? Só o pedido inteiro conta: "agente, pausa o painel solar" é assunto do assistente. */
export function isPanelAsk(text: string, wakeWords: string[]): boolean {
  const said = plain(text).trim()
  return wakeWords.some((w) => {
    const word = plain(w)
    return !!word && said.startsWith(word) && /^[\s,:;.!-]+(abre o )?painel[\s.,;:!?…]*$/.test(said.slice(word.length).replace(/\s+/g, ' '))
  })
}

/**
 * A resposta ao pedido do link no chat do dono consigo mesmo; `undefined`: não era o pedido, ou ele é velho.
 * `ts`: horário da mensagem no WhatsApp (ms). Sem `accessLink` não há painel (modo --stdio).
 */
export function answerPanelAsk(
  text: string,
  ts: number,
  d: { wakeWords: string[]; accessLink?: () => { link: string; local: boolean }; now?: number },
): string | undefined {
  if (!isPanelAsk(text, d.wakeWords) || (d.now ?? Date.now()) - ts >= ASK_MS) return undefined
  if (!d.accessLink) return 'O painel não existe neste modo: o servidor está rodando só para uma sessão do Claude (--stdio).'
  const { link, local } = d.accessLink()
  const note = local ? '\nEste endereço só abre nesta máquina. Para abrir de fora de casa, configure o endereço público do painel.' : ''
  return `Painel: ${link}\nVale por 10 minutos, uma vez só.${note}`
}

export type PainelState = {
  status: string
  qr?: string
  lastError?: string
  account?: string
  /** Em milissegundos, como em `getState()`. */
  downSince?: number
  retryAt?: number
  halted?: string
  /** Há conta pareada? */
  paired: boolean
  /** Por que a conexão está fora; ausente quando conectado ou nunca caiu. */
  cause?: Causa
  connectedSince?: number
}

export type PainelDeps = {
  /** Pasta dos arquivos estáticos (painel/). */
  dir: string
  /** Porta em que o servidor escuta de fato: entra na lista de hosts permitidos. */
  port: () => number
  /** Ajuste painelUrl; vazio = só local. Lido a cada requisição: mudou, vale na seguinte. */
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
  /**
   * O que um agente responderia a uma conversa digitada pelo dono, sem enviar nada. É a única porta do painel que
   * chama o modelo, e já vem com o limite de testes. Ausente, a rota não existe.
   */
  testar?: (agent: Agent, turns: TestTurn[]) => Promise<Preview>
  /** Liga ou pausa o modo autônomo; ligar liga também a permissão. Ausente, a rota responde 404. */
  autonomo?: (ligado: boolean) => { modoAutonomo: boolean; permitido: boolean; ativos: number }
  pair: () => Promise<void>
  resume: () => Promise<boolean>
  version: string
  /** O portão MCP (bridge.ts). Ausente, as rotas de ferramentas respondem 404. */
  bridge?: Pick<Bridge, 'view' | 'setServerOn' | 'allow' | 'setFixed' | 'addHttpServer' | 'removeHttpServer'>
  now?: () => number
  /** Ajustes, agentes, avisos, pausas, destinos e catálogo. Ausente = estas rotas não existem. */
  dados?: PainelDados
  /** Sem ele, as rotas de voz não existem. */
  voz?: PainelVoz
}

export type PainelDados = {
  // De quem espera o dono só a conversa e quem a passou: a última mensagem, que vem junto, não é para esta porta.
  // Nada que leia texto de mensagem chega aqui.
  store: Omit<ReturnType<typeof openStore>, 'peek' | 'peekAll' | 'around' | 'read' | 'unreadChats' | 'waitingChats' | 'close'> & {
    waitingChats: () => { chat: string; passadaPor?: string }[]
  }
  /** Fala com o WhatsApp para listar grupos e liberar destino (manda a mensagem de teste). */
  targets: TargetWire
  catalog: CatalogDeps
}

export type PainelVoz = {
  /** O que está configurado agora, sem a chave. `voz`: nome ou id; com arquivo, o id que o servidor de voz deu a ele. */
  config: () => { ligada: boolean; servidor: string; voz: string; arquivo: string | null; segundos: number }
  up: () => Promise<boolean>
  /** O VoiceStudio está sendo ligado agora? */
  ligando: () => boolean
  voices: () => Promise<{ id: string; nome: string }[]>
  /** Grava o ajuste ttsVoice (id ou nome de uma voz, ou '' para desligar). */
  choose: (voz: string) => void
  /** Guarda o arquivo, grava o ajuste e importa agora; devolve o id no servidor de voz. */
  upload: (nome: string, bytes: Buffer) => Promise<string>
  /** Liga o servidor de voz se preciso e devolve o WAV da frase. */
  sample: (texto: string) => Promise<Buffer>
  guard: { state: () => { pausadaAte: number; ultimoErro: string }; reset: () => void }
  lastFailure: () => { quando: string; erro: string } | null
  hint: (erro: string) => string
}

/** Erro com frase para quem usa o painel; o texto vai na resposta, então nunca leva segredo. */
export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Lê o corpo da requisição, até `maxBytes`. */
export function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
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
    req.once('end', () => resolve(Buffer.concat(parts)))
  })
}

/** Lê o corpo JSON da requisição, até `maxBytes`. */
export async function readJson(req: IncomingMessage, maxBytes = JSON_BYTES): Promise<unknown> {
  const body = await readBody(req, maxBytes)
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    throw new HttpError(400, 'O corpo da requisição não é um JSON válido.')
  }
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

// Corpos de /api/ferramentas. Estritos: campo a mais (um comando, um caminho de arquivo) é recusado, não ignorado.
const toolPatch = z.union([
  z.strictObject({ servidor: z.string(), ligado: z.boolean() }),
  z.strictObject({
    servidor: z.string(),
    ferramenta: z.string(),
    liberada: z.boolean().optional(),
    /** A `impressao` que a tela mostrou: com ela, liberar o que mudou nesse meio-tempo é recusado. */
    impressao: z.string().optional(),
    fixos: z.record(z.string(), z.unknown()).optional(),
  }),
])
const newServer = z.strictObject({ nome: z.string(), url: z.string(), cabecalho: z.string().optional() })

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
// O agente como está na tela, salvo ou não, e a conversa que o dono digitou: nunca a conversa de um contato.
const testBody = z.strictObject({
  agente: agentBody,
  conversa: z.array(z.strictObject({ de: z.enum(['contato', 'agente']), texto: z.string().min(1).max(2000) })).min(1).max(20),
})
const agentPatchBody = z.object(agentPatchShape).omit({ nome: true }).strict()
const avisosBody = z.strictObject({ avisos: avisosShape })
const pauseBody = z.strictObject(pauseShape)
const targetBody = z.strictObject({ destino: z.string().min(1).max(100), agente: z.string().max(60).default('') })
// Sem `path`: vindo do navegador, seria leitura de qualquer arquivo da máquina.
const imageBody = z.strictObject({ nome: imageShape.nome, descricao: imageShape.descricao, base64: z.string().min(1) })
const settingsBody = z.record(z.string(), z.unknown())
const assistantBody = z.strictObject({ nome: z.preprocess((v) => (v === '' ? null : v), assistantNameShape.nullable()) })
const OUTCOMES = Object.keys({ respondida: 1, sem_resposta: 1, calado: 1, em_pausa: 1, fora_do_escopo: 1, avisou_o_dono: 1, passou_ao_dono: 1, dono_assumiu: 1 } satisfies Record<Outcome, 1>) as [Outcome, ...Outcome[]]
const handoffBody = z.strictObject({ chat: z.string().min(1).max(100), aberta: z.literal(false) })
const activityQuery = z.strictObject({
  situacao: z.enum(OUTCOMES).optional(),
  limite: z.coerce.number().int().min(1).max(200).default(50),
  /** O `proximo` da página anterior: horário e id da última linha dela. */
  antes: z.string().regex(/^\d{1,15}\.\d{1,15}$/).optional(),
})
// ponytail: a rota ordena por horário em memória, porque o store ordena por id; ORDER BY ts lá se passar disto.
const MAX_ACTIVITY_ROWS = 20_000
const MAX_SUGGESTED_GROUPS = 8 // o mesmo teto de `matchGroups`
const RECENT_ACTIVITY = 1_000 // onde se procura a última decisão de quem espera
const QUALITY_MS = 7 * 86_400_000 // a janela do sinal de qualidade de cada agente
const WATCHED_ACTIVITY = 100 // linhas em que /api/eventos procura novidade a cada passada

/**
 * Uma decisão do agente como o navegador a recebe: lista fechada de campos, sem texto de mensagem.
 * `enderecos`: os endereços do contato (número e LID), porque a pausa pode estar em qualquer um.
 */
export function activityView(store: Pick<PainelDados['store'], 'contactOf'>, a: StoredActivity) {
  const { nome, jids } = store.contactOf(a.chat)
  return {
    id: a.id,
    ts: a.ts,
    chat: a.chat,
    enderecos: jids,
    nome,
    agente: a.agent,
    situacao: a.outcome,
    motivo: a.reason,
    // O erro que ninguém reconheceu vem cru do motor ou do WhatsApp: pode repetir o que foi enviado, e fica no servidor.
    detalhe: a.detail.replace(/(; )?Erro do motor:[^]*$/, ''),
  }
}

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
 * Confere todas as mudanças e só então grava: um erro em qualquer chave não grava nenhuma. Se alguma afrouxa uma trava e
 * o dono ainda não confirmou, também não grava nada: devolve o risco para a tela mostrar.
 */
function changeSettings(store: PainelDados['store'], changes: Record<string, unknown>, confirmed: boolean): { erro: string; confirmar: SettingKey[] } | undefined {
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
    const text = value === null ? '' : settingText(kindOf(chave), value)
    if (text === undefined) throw new HttpError(400, `${setting(chave).rotulo}: ${KIND_HINT[kindOf(chave)]}.`)
    try {
      texts.set(chave, checkSetting(chave, text))
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : `${setting(chave).rotulo}: valor inválido.`) // frase do registro, sem o valor
    }
  }
  // Antes da pergunta, como no chat: o dono não confirma o que não vai valer.
  const refusal = voiceServerRefusal(store, Object.fromEntries(texts))
  if (refusal) throw new HttpError(400, refusal)
  const risks = confirmed ? [] : [...texts].flatMap(([chave, text]) => {
    const risco = loosens(store, chave, text ?? '')
    return risco ? [{ chave, risco }] : []
  })
  if (risks.length) return { erro: risks.map(({ chave, risco }) => `${setting(chave).rotulo}: ${risco}`).join('\n'), confirmar: risks.map((r) => r.chave) }
  saveSettings(store, texts)
  return undefined
}

/**
 * As conversas que esperam o dono, as mesmas que `pedemODono` conta: quem é e a última decisão do agente nela, e nada do
 * que foi escrito. `passada`: um agente passou a conversa ao dono, e ela espera até ele escrever nela ou dizer que resolveu.
 */
function waitingView(store: PainelDados['store']) {
  const last = new Map<string, StoredActivity>()
  for (const a of store.activity(RECENT_ACTIVITY)) if (a.ts > (last.get(a.chat)?.ts ?? -1)) last.set(a.chat, a)
  return store.waitingChats().map(({ chat, passadaPor }) => {
    const { nome, jids } = store.contactOf(chat)
    const found = jids.flatMap((jid) => last.get(jid) ?? []).sort((a, b) => b.ts - a.ts)[0]
    return { chat, enderecos: jids, nome, ultima: found ? activityView(store, found) : null, passada: !!passadaPor }
  })
}
/** As pausas em curso. `enderecos`: os endereços do contato (número e LID), que podem estar em pausa cada um por si. */
const pausesView = (store: PainelDados['store'], at: number) =>
  listPauses(store, at).map((p) => {
    const { nome, jids } = store.contactOf(p.chat)
    return { ...p, enderecos: jids, nome }
  })

function dataRoutes({ store, targets, catalog }: PainelDados, now: () => number): Route[] {
  const settings = () => {
    const all = describeSettings(store)
    return SETTING_KEYS.map((chave) => {
      const { rotulo, valor, origem, trava, segredo } = all[chave]
      const { padrao, env, risco } = setting(chave)
      const caminho = !segredo && !!setting(chave).caminho?.(String(valor))
      const definido = Array.isArray(valor) ? valor.length > 0 : !!valor
      // Segredo e caminho de arquivo não saem daqui: só se estão definidos. O endereço da voz sai sem usuário e senha.
      const shown = (v: unknown) => (segredo || caminho ? null : chave === 'ttsUrl' ? shownTtsUrl(String(v)) : v)
      return { chave, rotulo, tipo: kindOf(chave), valor: shown(valor), padrao: shown(padrao), definido, origem: ORIGINS[origem], env: env ?? null, trava, risco: risco ?? null, segredo, caminho }
    })
  }
  // Os últimos 7 dias de cada agente, só em números: o painel diz quando vale rever as instruções.
  const quality = (nome: string) => store.agentQuality(now() - QUALITY_MS)[nome] ?? { respostas: 0, assumidas: 0, passadas: 0 }
  const agentView = (a: Agent) => ({ ...a, ativo: !!a.ativo, imagens: !!a.imagens, silencioso: !!a.silencioso, avisos: agentWarnings(a, serverLimits(store)), qualidade: quality(a.nome) })
  const agentNamed = (nome: string) => {
    const agent = store.agents().find((a) => a.nome === nome)
    if (!agent) throw new HttpError(404, 'Não existe agente com esse nome.')
    return agent
  }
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
  const query = (req: IncomingMessage, name: string) => new URLSearchParams(req.url!.split('?')[1]).get(name) ?? ''
  const search = (req: IncomingMessage) => query(req, 'busca')
  const suggesting = (req: IncomingMessage) => query(req, 'sugestoes') === '1'
  const assistant = () => ({ nome: assistantName(store), padrao: config.agentWakeWord })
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
        const ask = changeSettings(store, await body(req, settingsBody), query(req, 'confirma') === '1')
        sendJson(res, ask ? 409 : 200, ask ?? settings())
      },
    },
    { method: 'GET', path: /^\/api\/assistente$/, run: ({ res }) => sendJson(res, 200, assistant()) },
    {
      method: 'PUT',
      path: /^\/api\/assistente$/,
      async run({ req, res }) {
        store.setSetting('assistantName', (await body(req, assistantBody)).nome ?? '') // vazio = a palavra padrão
        sendJson(res, 200, assistant())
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

    {
      method: 'GET',
      path: /^\/api\/atividade$/,
      run({ req, res }) {
        const { situacao, limite, antes } = valid(() => activityQuery.parse(Object.fromEntries(['situacao', 'limite', 'antes'].map((name) => [name, query(req, name) || undefined]))))
        const [ts, id] = antes ? (antes.split('.').map(Number) as [number, number]) : [Infinity, Infinity]
        // Linha repetida ganha horário novo e fica com o id antigo: a ordem que o dono espera é a do horário.
        const all = store.activity(MAX_ACTIVITY_ROWS).sort((a, b) => b.ts - a.ts || b.id - a.id)
        const rest = all.filter((a) => (!situacao || a.outcome === situacao) && (a.ts < ts || (a.ts === ts && a.id < id)))
        const page = rest.slice(0, limite)
        const last = page.at(-1)
        sendJson(res, 200, {
          linhas: page.map((a) => activityView(store, a)),
          proximo: last && rest.length > page.length ? `${last.ts}.${last.id}` : null,
          esperam: waitingView(store),
        })
      },
    },

    {
      // O dono resolveu por fora (ligou, encontrou a pessoa): a conversa que um agente lhe passou deixa de esperar.
      method: 'PUT',
      path: /^\/api\/passagens$/,
      async run({ req, res }) {
        const { chat } = await body(req, handoffBody)
        const jid = toJid(chat)
        if (!/^[^\s@]{1,60}@[a-z.]{1,20}$/.test(jid)) throw new HttpError(400, 'Campo "chat": informe o número com DDI ou o identificador da conversa.')
        // A passagem pode estar em qualquer endereço do contato (número ou LID).
        store.closeHandoffs(store.contactOf(jid).jids)
        sendJson(res, 200, waitingView(store))
      },
    },

    { method: 'GET', path: /^\/api\/pausas$/, run: ({ res }) => sendJson(res, 200, pausesView(store, now())) },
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
        sendJson(res, 200, pausesView(store, now()))
      },
    },

    {
      method: 'GET',
      path: /^\/api\/contatos$/,
      // `sugestoes=1`: o campo ainda está vazio, e a tela mostra as conversas recentes para o dono só tocar.
      run: ({ req, res }) =>
        sendJson(res, 200, (suggesting(req) ? store.recentContacts() : store.findContacts(search(req))).map(({ jid, nome, apelido, alt }) => ({ nome, apelido, jids: alt ? [jid, alt] : [jid] }))),
    },
    {
      method: 'GET',
      path: /^\/api\/grupos$/,
      run: async ({ req, res }) =>
        sendJson(res, 200, suggesting(req) ? [...(await groups())].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, MAX_SUGGESTED_GROUPS) : matchGroups(await groups(), search(req))),
    },

    {
      method: 'GET',
      path: /^\/api\/grupos\/transcritos$/,
      async run({ res }) {
        // Como em /api/destinos: sem conexão a lista continua útil, só fica sem nome.
        const known = config.audioGroups.length ? await targets.groups().catch(() => []) : []
        sendJson(res, 200, config.audioGroups.map((jid) => ({ jid, nome: known.find((g) => g.jid === jid)?.nome ?? null })))
      },
    },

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

// ---- Voz ----

const MAX_VOICES = 500
const MAX_VOICE_TEXT = 200
const SAMPLE_TEXT = 'Oi, este é um teste da voz do atendente.'
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Um campo de texto do corpo JSON, sem espaço nas pontas; `undefined` quando não veio. */
async function textField(req: IncomingMessage, name: string): Promise<string | undefined> {
  const value = ((await readJson(req)) as Record<string, unknown> | null)?.[name]
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new HttpError(400, `O campo "${name}" precisa ser um texto.`)
  if (value.length > MAX_VOICE_TEXT) throw new HttpError(400, `O campo "${name}" passa de ${MAX_VOICE_TEXT} caracteres.`)
  return value.trim()
}

/** O teste de um agente. Não grava nada, e o que volta é a resposta a um texto que o próprio dono digitou. */
function testRoutes(testar: NonNullable<PainelDeps['testar']>): Route[] {
  return [
    {
      method: 'POST',
      path: /^\/api\/agentes\/testar$/,
      async run({ req, res }) {
        const data = await readJson(req)
        const { agente, conversa } = valid(() => testBody.parse(data))
        try {
          sendJson(res, 200, await testar({ ...agente, ativo: +agente.ativo, imagens: +agente.imagens, silencioso: +!!agente.silencioso }, conversa))
        } catch (e) {
          if (e instanceof PreviewRefused) throw new HttpError(e.limite ? 429 : 400, e.message)
          logger.error(e)
          // O erro que ninguém reconheceu vem cru do motor e pode repetir o que foi enviado: fica no servidor.
          throw new HttpError(502, explainEngineError(e).replace(/^Erro do motor:[^]*$/, 'O Claude deu erro antes de responder.'))
        }
      },
    },
  ]
}

/** As rotas de /api/voz. Nenhuma devolve a chave do servidor de voz nem aceita caminho de arquivo. */
function voiceRoutes(v: PainelVoz, now: () => number): Route[] {
  const samples = makeRateLimit(6, 60_000, now)
  // Uma gravação por vez e um envio por vez: a fala pesa na máquina, e dois envios juntos se desfariam um ao outro.
  let sampling = false
  let uploading = false

  /** Só olha: não liga o servidor de voz nem muda nada. */
  async function state() {
    const { ligada, servidor, voz, arquivo } = v.config()
    const alcancavel = await v.up()
    let vozes: { id: string; nome: string }[] | null = null
    let oQueFazer: string | null = null
    if (alcancavel) {
      try {
        vozes = (await v.voices()).slice(0, MAX_VOICES)
      } catch (e) {
        oQueFazer = v.hint(message(e))
      }
    }
    const falha = v.lastFailure()
    return {
      ligada,
      servidor,
      alcancavel,
      ligando: v.ligando(),
      vozes,
      vozAtual: voz,
      arquivo,
      pausadaAte: v.guard.state().pausadaAte,
      ultimaFalha: falha && { quando: falha.quando, erro: falha.erro, oQueFazer: v.hint(falha.erro) },
      oQueFazer,
    }
  }

  return [
    { method: 'GET', path: /^\/api\/voz$/, run: async ({ res }) => sendJson(res, 200, await state()) },
    {
      method: 'PUT',
      path: /^\/api\/voz$/,
      async run({ req, res }) {
        const voz = await textField(req, 'voz')
        if (voz === undefined) throw new HttpError(400, 'Diga qual voz usar.')
        // Um valor com extensão de arquivo de voz seria lido do disco como caminho: arquivo só entra pelo envio.
        if (isVoiceFile(voz)) throw new HttpError(400, 'Para usar um arquivo de voz, envie o arquivo.')
        if (voz && (await v.up())) {
          const list = await v.voices().catch(() => undefined)
          if (list && !list.some((one) => one.id === voz || one.nome === voz)) throw new HttpError(400, 'Essa voz não está no servidor de voz.')
        }
        v.choose(voz)
        sendJson(res, 200, await state())
      },
    },
    {
      method: 'POST',
      path: /^\/api\/voz\/arquivo$/,
      async run({ req, res }) {
        const nome = new URL(req.url!, 'http://painel').searchParams.get('nome') ?? ''
        if (!isVoiceFile(nome)) throw new HttpError(400, 'Envie um arquivo .ovsvoice (ou .omnivoice) exportado do VoiceStudio.')
        if (uploading) throw new HttpError(409, 'Já há um arquivo de voz sendo enviado. Espere terminar.')
        uploading = true
        try {
          const bytes = await readBody(req, MAX_VOICE_BYTES)
          if (!bytes.length) throw new HttpError(400, 'O arquivo de voz está vazio.')
          const voz = await v.upload(nome, bytes).catch((e: unknown) => {
            throw new HttpError(400, v.hint(message(e)))
          })
          sendJson(res, 200, { voz })
        } finally {
          uploading = false
        }
      },
    },
    {
      method: 'POST',
      path: /^\/api\/voz\/amostra$/,
      async run({ req, res }) {
        const texto = (await textField(req, 'texto')) || SAMPLE_TEXT
        // Sem voz escolhida o servidor de voz falaria com a padrão dele, e o dono ouviria a voz errada.
        if (!v.config().ligada) throw new HttpError(400, 'Escolha uma voz antes de ouvir uma amostra.')
        if (sampling) throw new HttpError(409, 'Já há uma amostra sendo gravada. Espere terminar.')
        if (!samples()) throw new HttpError(429, 'Muitas amostras seguidas. Espere um minuto.')
        sampling = true
        try {
          // Fora do `guard` de propósito: amostra que falha não põe os agentes em pausa, e na pausa ela tenta de verdade.
          const wav = await v.sample(texto).catch((e: unknown) => {
            throw new HttpError(502, v.hint(message(e)))
          })
          res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length }).end(wav)
        } finally {
          sampling = false
        }
      },
    },
    {
      method: 'POST',
      path: /^\/api\/voz\/tentar$/,
      async run({ res }) {
        v.guard.reset()
        sendJson(res, 200, await state())
      },
    },
  ]
}

export function makePainel(d: PainelDeps) {
  const now = d.now ?? Date.now
  const codes = new Map<string, number>() // hash do código → quando nasceu, na ordem de criação
  const localEntries = makeRateLimit(30, 60_000, now)
  // Global, não por endereço de origem: atrás da VPN ou do túnel todo pedido chega de 127.0.0.1.
  const publicEntries = makeRateLimit(5, 60_000, now)
  const streams = new Set<ServerResponse>()

  const publicBase = (): URL | undefined => {
    const url = URL.parse(d.publicUrl())
    // Só https: é o que deixa deduzir o esquema pelo Host. E a origem de esquema que não é da web é o texto "null",
    // que um iframe isolado também manda.
    return url?.protocol === 'https:' ? url : undefined
  }
  /** Chegou pelo endereço público? Só o Host responde: cabeçalho de proxy, qualquer programa da máquina forja. */
  const viaPublic = (req: IncomingMessage): boolean => {
    const open = publicBase()
    return !!open && req.headers.host?.toLowerCase() === open.host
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

  const linkOn = (base: URL): string => `${base.origin}/entrar?c=${mint()}`

  /** Link novo para o dono, no endereço público se houver um. `local`: só abre nesta máquina. Nenhuma tool chama. */
  function accessLink(): { link: string; local: boolean } {
    const open = publicBase()
    return { link: linkOn(open ?? localBase('127.0.0.1', d.port())), local: !open }
  }

  function redeem(code: string): boolean {
    const hash = sha256(code)
    const born = codes.get(hash)
    codes.delete(hash)
    return born !== undefined && now() - born <= CODE_MS
  }

  /** O que muda de verdade: é o que decide mandar um evento novo. O texto do QR não entra. */
  const situation = () => {
    const { status, account, lastError, downSince, retryAt, halted, paired, cause, connectedSince } = d.state()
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
        pareado: paired,
        causa: cause,
        conectadoDesde: iso(connectedSince),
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
    let seen: Map<number, number> | undefined // id → horário das últimas decisões; a primeira passada só anota
    let lastLists: string[] | undefined
    /** Decisão nova, ou repetida com horário novo: um evento por linha, da mais antiga para a mais nova. E as pausas e quem espera o dono, quando mudam. */
    const tickData = ({ store }: PainelDados) => {
      const rows = store.activity(WATCHED_ACTIVITY)
      const news = seen ? rows.filter((a) => seen!.get(a.id) !== a.ts && (seen!.has(a.id) || a.id > Math.max(0, ...seen!.keys()))) : []
      seen = new Map(rows.map((a) => [a.id, a.ts]))
      for (const a of news.sort((x, y) => x.ts - y.ts)) res.write(event('atividade', activityView(store, a)))
      const lists = [JSON.stringify(listPauses(store, now())), JSON.stringify(store.waitingChats().map((c) => `${c.chat} ${c.passadaPor ?? ''}`).sort())]
      if (lastLists && lists[0] !== lastLists[0]) res.write(event('pausas', pausesView(store, now())))
      if (lastLists && lists[1] !== lastLists[1]) res.write(event('esperam', waitingView(store)))
      lastLists = lists
    }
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
        if (d.dados && !res.writableEnded) tickData(d.dados)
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

  const cookie = (req: IncomingMessage, value: string, maxAge: number): string =>
    `painel=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${viaPublic(req) ? '; Secure' : ''}`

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
    // ---- Modo autônomo ----
    // Ligar por aqui liga também a permissão, que é uma trava: só o painel faz isso, nenhuma tool. Pausar não a desliga.
    {
      method: 'PUT',
      path: /^\/api\/autonomo$/,
      async run({ req, res }) {
        if (!d.autonomo) throw new HttpError(404, 'Este servidor não muda o modo autônomo pelo painel.')
        const { ligado } = await body(req, z.strictObject({ ligado: z.boolean() }))
        sendJson(res, 200, d.autonomo(ligado))
      },
    },
    // ---- Ferramentas dos agentes (ponte MCP) ----
    // Nenhuma aceita comando nem caminho: servidor por comando só pelo arquivo do dono. O cabeçalho entra e nunca volta.
    // O GET pergunta aos servidores já ligados o que eles oferecem: não liga nem libera nada; o que mudou na origem fica bloqueado.
    { method: 'GET', path: /^\/api\/ferramentas$/, run: async ({ res }) => sendJson(res, 200, await withBridge((b) => b.view())) },
    {
      method: 'PATCH',
      path: /^\/api\/ferramentas$/,
      async run({ req, res }) {
        const p = await body(req, toolPatch)
        await withBridge((b) => {
          if ('ligado' in p) return b.setServerOn(p.servidor, p.ligado)
          if (p.liberada === undefined && !p.fixos) throw new HttpError(400, 'Nada para mudar: mande "liberada" ou "fixos".')
          // Bloquear vem antes dos argumentos fixos e liberar vem depois: a ferramenta nunca fica aberta sem o limite pedido.
          if (p.liberada === false) b.allow(p.servidor, p.ferramenta, false)
          if (p.fixos) b.setFixed(p.servidor, p.ferramenta, p.fixos)
          if (p.liberada) b.allow(p.servidor, p.ferramenta, true, p.impressao)
        })
        sendJson(res, 200, { ok: true })
      },
    },
    {
      method: 'POST',
      path: /^\/api\/ferramentas\/servidores$/,
      async run({ req, res }) {
        const s = await body(req, newServer)
        await withBridge((b) => b.addHttpServer(s))
        sendJson(res, 201, { ok: true })
      },
    },
    {
      method: 'DELETE',
      path: /^\/api\/ferramentas\/servidores\/([\w-]{1,60})$/,
      async run({ res, params }) {
        await withBridge((b) => b.removeHttpServer(params[0]!))
        sendJson(res, 200, { ok: true })
      },
    },
    ...(d.voz ? voiceRoutes(d.voz, now) : []),
    ...(d.testar ? testRoutes(d.testar) : []),
    ...(d.dados ? dataRoutes(d.dados, now) : []),
  ]

  /** Usa a ponte; o erro escrito para o dono vira resposta, qualquer outro segue para o 500 genérico. */
  async function withBridge<T>(use: (b: NonNullable<PainelDeps['bridge']>) => T | Promise<T>): Promise<T> {
    if (!d.bridge) throw new HttpError(404, 'Este servidor não tem a ponte de ferramentas.')
    try {
      return await use(d.bridge)
    } catch (e) {
      throw e instanceof BridgeError ? new HttpError(400, e.message) : e
    }
  }
  /** O corpo conferido. A recusa não diz o que veio: pode haver segredo nele. */
  async function body<T>(req: IncomingMessage, shape: z.ZodType<T>): Promise<T> {
    const parsed = shape.safeParse(await readJson(req))
    if (!parsed.success) throw new HttpError(400, 'Pedido com campo faltando, sobrando ou de tipo errado.')
    return parsed.data
  }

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
    sendJson(res, 200, { link: linkOn(localBase('127.0.0.1', d.port())) })
  }

  /** `GET /entrar`: sem `Origin`, porque o clique vem de fora do site. Protegem o código de uso único, o limite e o `Host`. */
  function enter(req: IncomingMessage, res: ServerResponse, query: string): void {
    if (req.method !== 'GET') return wrongMethod(res, 'GET')
    if (!(viaPublic(req) ? publicEntries : localEntries)()) throw new HttpError(429, 'Muitas tentativas de entrada. Espere um minuto.')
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

    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (isApi || isEntry) res.setHeader('Cache-Control', 'no-store')
    if (viaPublic(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000')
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

  return { handle, mint, accessLink, publish }
}
