// O portão da ponte MCP: único cliente dos servidores MCP do dono, reexposto ao agente num endereço local que só
// vale enquanto a resposta é gerada. O desenho e as ameaças (T1 a T9) estão em docs/ponte-mcp.md.
//
// O que ele garante:
//  - nada nasce liberado: a ferramenta precisa estar liberada no servidor (servidor ligado E ferramenta liberada) e na
//    lista do agente; faltando um, a recusa vem antes de chamar a origem;
//  - os argumentos fixos são impostos aqui: o modelo não os vê nem os troca;
//  - ferramenta liberada que muda de descrição ou de esquema volta a pedir liberação;
//  - tudo que vem da origem é dado de terceiro: resultado vai cortado e rotulado, erro vira frase fixa;
//  - arquivo devolvido fica na bandeja da execução, só em memória: o modelo recebe uma etiqueta, nunca os bytes. Entregar
//    ou não é decisão do runner (agent.ts), e só para a conversa que escreveu.
// O que ele NÃO garante: dentro do que foi liberado, quando o agente usa depende do modelo, e quem escreve para o
// agente pode tentar induzi-lo.
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, CallToolResultSchema, ErrorCode, ListToolsRequestSchema, ListToolsResultSchema, McpError, ReadResourceResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { serverInfo } from './brand.ts'
import { cleanName, fileKind, MAX_ATTACH_BYTES, MAX_IMAGE_BYTES, sizeText } from './guard.ts'
import { logger } from './logger.ts'
import { getSecret, hasSecret, setSecret } from './settings.ts'
import { mcpToolName, type McpServerRow, type McpToolRow, type openStore } from './store.ts'

/** Uma execução vence sozinha: o tempo limite do `claude -p` com tools é de 5 minutos. */
const RUN_MS = 6 * 60_000
const MAX_TEXT = 20_000
/** Resultado inteiro. Acima de uns 50.000 o Claude Code troca o resultado por um caminho de arquivo que o agente não lê. */
const MAX_RESULT = 45_000
/** O que cada bloco custa além do texto, quando vira JSON. */
const BLOCK_OVERHEAD = 40
/** Descrição de ferramenta: o dono vê e o modelo recebe o mesmo trecho. O que passa daqui ninguém aprovou, e não segue. */
const MAX_DESCRIPTION = 4_000
const MAX_TOOLS = 500
const MAX_PAGES = 20
/** Chamadas por resposta: um agente induzido não fica em laço até o tempo do `claude -p` acabar. */
const MAX_CALLS = 30
/** Tetos da bandeja de anexos de uma resposta: bytes somados e arquivos que a origem mandou, aceitos ou não. */
export const MAX_TRAY_BYTES = 25 * 1024 * 1024
export const MAX_TRAY_FILES = 10
/** Uma etiqueta de anexo nunca passa disto. */
const LABEL_ROOM = 250
const CONNECT_TIMEOUT_MS = 30_000
const CALL_TIMEOUT_MS = 60_000
/** Quanto a resposta ao cliente espera pelos servidores de origem; o que não ficou pronto serve para a próxima. */
const OPEN_WAIT_MS = 15_000
const MAX_STDERR_LINE = 500

/** Frase escrita aqui, para o dono: pode ir para a tela. Qualquer outro erro é texto de terceiro e não sai do portão. */
export class BridgeError extends Error {}

type Schema = { properties?: Record<string, unknown>; required?: string[]; [key: string]: unknown }
/** O que o portão precisa saber de um servidor MCP de origem, já ligado. */
export type Upstream = {
  tools: () => Promise<{ name: string; description?: string; inputSchema: object; annotations?: object }[]>
  call: (tool: string, args: Record<string, unknown>) => Promise<{ content: unknown[]; isError?: boolean }>
  /** Lê um recurso que a própria origem citou num resultado (`resources/read`). */
  read: (uri: string) => Promise<{ contents: unknown[] }>
  close: () => Promise<void>
}
/** Um arquivo que uma ferramenta devolveu nesta execução. `nome` já limpo; `origem` = `mcp__servidor__tool`. */
export type TrayItem = { bytes: Buffer; nome: string; origem: string }
/** Um servidor do arquivo de MCPs, no formato do `--mcp-config`: por comando ou por URL. */
export type FileServer = { command?: string; args?: string[]; env?: Record<string, string>; type?: string; url?: string; headers?: Record<string, string> }
type Store = ReturnType<typeof openStore>
export type BridgeDeps = {
  /**
   * Os servidores do arquivo de MCPs do dono, lidos a cada chamada. O comando nunca vem do banco, de tool nem do
   * painel: quem pudesse mudá-lo executaria programa na máquina. Lança `BridgeError` se o arquivo não puder ser lido.
   */
  fileServers: () => Record<string, FileServer>
  store: Pick<
    Store,
    | 'agents' | 'setting' | 'setSetting' | 'deleteSetting'
    | 'mcpServers' | 'setMcpServer' | 'deleteMcpServer' | 'mcpTools' | 'setMcpTool' | 'deleteMcpTool' | 'allowedMcpTools'
  >
  /** Abre a ligação com um servidor de origem. Em produção usa o SDK do MCP (`makeConnect`); nos testes, um falso. */
  connect: (name: string) => Promise<Upstream>
  now?: () => number
  openWaitMs?: number
}

/** `chat` é opcional: quem gera a resposta (`cliReply`) não sabe de que conversa ela é. */
/** `anexos`: o agente pode entregar arquivo. Sem isso não há bandeja, e o arquivo devolvido é descartado na chegada. */
export type RunRequest = { agente: string; chat?: string; ferramentas: string[]; anexos?: boolean }
export type BridgeRun = {
  token: string
  /** Nomes `mcp__servidor__tool` que valem nesta execução. */
  tools: string[]
  /** Nome original dos servidores dessas ferramentas. */
  servidores: string[]
  /** O que o agente lista e não vale agora, com o motivo. */
  fora: { ferramenta: string; motivo: string }[]
  close: () => void
}
export type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }
export type ServerView = {
  nome: string
  tipo: McpServerRow['tipo']
  ligado: boolean
  alcancavel: boolean
  erro: string | null
  /** O valor do cabeçalho nunca sai: só se está definido. */
  cabecalhoDefinido: boolean
  ferramentas: {
    nome: string
    nomeCompleto: string
    /** Texto de terceiro, cortado; `descricaoCortada` = a origem mandou mais, que nem o dono nem o modelo veem. */
    descricao: string
    descricaoCortada: boolean
    /** O esquema dos argumentos como a origem o descreve: texto de terceiro. */
    esquema: Record<string, unknown>
    /** Da descrição e do esquema mostrados: devolvida a `allow`, garante que se libera o que foi visto. */
    impressao: string
    liberada: boolean
    mudou: boolean
    fixos: Record<string, unknown>
    /** O que o servidor de origem diz de si mesmo: informação para o dono, nunca base de decisão. */
    dicas: Hints
    agentes: string[]
  }[]
}
type Hints = { soLeitura?: boolean; destrutiva?: boolean }
type Pair = { servidor: string; ferramenta: string }

const secretName = (servidor: string) => `mcp:${servidor}`
const pairKey = (servidor: string, ferramenta: string) => JSON.stringify([servidor, ferramenta])
const fullName = (p: Pair) => mcpToolName(p.servidor, p.ferramenta)
const names = (list = '') => list.split(',').map((s) => s.trim()).filter(Boolean)
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
/** Impressão digital do que o dono viu ao liberar: descrição e esquema. */
const fingerprint = (descricao: string, esquema: string) => hash(JSON.stringify([descricao, esquema]))
const fail = (text: string): ToolResult => ({ isError: true, content: [{ type: 'text', text }] })
const FAILED = 'A ferramenta falhou.'
const NOT_ALLOWED = 'Ferramenta não liberada.'

/** O que deu errado com um servidor de origem, em frase fixa: a mensagem original pode trazer segredo ou instrução. */
function explain(e: unknown): string {
  if (e instanceof BridgeError) return e.message
  const code = (e as { code?: unknown } | undefined)?.code
  if (code === 'ENOENT') return 'O comando deste servidor não foi encontrado nesta máquina. Confira o arquivo de MCPs.'
  if (code === 'EACCES') return 'Sem permissão para executar o comando deste servidor.'
  if (code === 401 || code === 403) return 'O servidor recusou a credencial.'
  if (code === ErrorCode.RequestTimeout) return 'O servidor demorou demais para responder.'
  return 'O servidor não respondeu. Confira se ele sobe sozinho, fora do plugin.'
}

/** Tipo de mídia e de bloco são texto de terceiro: só passa o que tem cara de tipo. */
const cleanType = (s: unknown) => (typeof s === 'string' && /^[\w.+-]{1,60}(\/[\w.+-]{1,60})?$/.test(s) ? s : 'desconhecido')
const base64Size = (data: string) => Buffer.byteLength(data, 'base64') // conta, sem decodificar

/** Um bloco de resultado como a origem o manda: nada aqui é confiável, nem o formato. */
export type Block = {
  type?: unknown
  text?: unknown
  data?: unknown
  mimeType?: unknown
  name?: unknown
  uri?: unknown
  resource?: { uri?: unknown; mimeType?: unknown; blob?: unknown; text?: unknown }
}

/** Sem bandeja: o arquivo não é guardado, e o modelo sabe só que ele existia. */
const discard = async (b: Block): Promise<string> => {
  const data = b.data ?? b.resource?.blob
  return `[arquivo que não pode ser entregue: ${cleanType(b.mimeType ?? b.resource?.mimeType ?? b.type)}${typeof data === 'string' ? `, ${sizeText(base64Size(data))}` : ''}]`
}

/**
 * O resultado da origem como o modelo o recebe: só texto, rotulado como dado, cortado por bloco e no total. Arquivo vira
 * a etiqueta que `stow` devolver. `structuredContent` fica de fora: o `claude` o entregaria no lugar do texto, por fora
 * deste filtro.
 */
// ponytail: arquivo que a origem manda em base64 dentro de um bloco de texto não é reconhecido como anexo; o caminho é
// reconhecer aqui, antes do corte, um texto grande que é base64 válido e conferir o tipo pelos bytes.
export async function filterResult(content: unknown[], stow: (b: Block) => Promise<string> = discard): Promise<ToolResult> {
  const open = '<resultado_ferramenta>\n'
  const close = '\n</resultado_ferramenta>'
  const cut = '\n[cortado]'
  const out: ToolResult['content'] = []
  let left = MAX_RESULT
  for (const raw of content) {
    const b = (raw ?? {}) as Block
    const said = b.type === 'text' ? b.text : b.type === 'resource' && b.resource?.blob === undefined ? b.resource?.text : undefined
    let text: string
    if (typeof said === 'string') {
      if (!said) continue
      const room = Math.min(MAX_TEXT, left - BLOCK_OVERHEAD - open.length - close.length)
      if (room <= cut.length) break
      // Só o `<`: ninguém fecha o rótulo de dentro. As quebras de linha ficam. O `[anexo a1:` escrito pela origem também
      // não vira etiqueta: só vale a que está na bandeja, e ela só tem o que a origem mandou.
      const safe = said.replaceAll('<', '‹')
      text = open + (safe.length > room ? safe.slice(0, room - cut.length) + cut : safe) + close
    } else {
      if (left < LABEL_ROOM + BLOCK_OVERHEAD) break // sem espaço para a etiqueta, o arquivo nem é guardado
      text = await stow(b)
    }
    out.push({ type: 'text', text })
    left -= text.length + BLOCK_OVERHEAD
  }
  return { content: out.length ? out : [{ type: 'text', text: 'a ferramenta não devolveu texto' }] }
}

/** O esquema que o modelo vê: sem os argumentos fixos. */
function visibleSchema(esquema: string, fixos: Record<string, unknown>): Schema & { type: 'object' } {
  const schema = JSON.parse(esquema) as Schema
  const keep = (name: string) => !Object.hasOwn(fixos, name)
  return {
    ...schema,
    type: 'object',
    ...(schema.properties ? { properties: Object.fromEntries(Object.entries(schema.properties).filter(([name]) => keep(name))) } : {}),
    ...(schema.required ? { required: schema.required.filter(keep) } : {}),
  }
}

/** Nome e valor de um cabeçalho escrito como "Nome: valor". O erro nunca repete o que foi digitado. */
function parseHeader(cabecalho: string): [string, string] {
  const at = cabecalho.indexOf(':')
  const nome = cabecalho.slice(0, at).trim()
  const valor = cabecalho.slice(at + 1).trim()
  if (at < 1 || !/^[\w!#$%&'*+.^`|~-]+$/.test(nome) || !/^[\x20-\x7e]+$/.test(valor))
    throw new BridgeError('Cabeçalho inválido: escreva "Nome: valor", sem acento nem quebra de linha. Ex.: "Authorization: Bearer ...".')
  return [nome, valor]
}

const isLoopback = (address = '') => /^(::ffff:)?127\./.test(address) || address === '::1'

export type Bridge = ReturnType<typeof makeBridge>

export function makeBridge(deps: BridgeDeps) {
  const { store } = deps
  const now = deps.now ?? Date.now
  type Link = { source: string; up: Promise<Upstream> }
  // ponytail: ligações ficam abertas sem tempo de ociosidade; fechar depois de um tempo parado se a memória pesar.
  const links = new Map<string, Link>()
  const errors = new Map<string, string>()
  const hints = new Map<string, Map<string, Hints>>()
  // A chave é o hash do token: o token em si não fica guardado.
  type Run = { pairs: Set<string>; expires: number; calls: number; tray?: { items: Map<string, TrayItem>; files: number; bytes: number } }
  const runs = new Map<string, Run>()
  /** A liberação única de quem já usava ferramentas; a primeira execução espera por ela. */
  let ready: Promise<void> = Promise.resolve()

  function readFile(): { servers: Record<string, FileServer>; erro?: string } {
    try {
      return { servers: deps.fileServers() }
    } catch (e) {
      return { servers: {}, erro: explain(e) }
    }
  }

  const serverRow = (nome: string): McpServerRow => {
    const row = store.mcpServers().find((s) => s.nome === nome)
    if (!row) throw new BridgeError(`Não existe o servidor "${nome}".`)
    return row
  }
  const toolRow = (servidor: string, ferramenta: string): McpToolRow => {
    const row = store.mcpTools(servidor).find((t) => t.ferramenta === ferramenta)
    if (!row) throw new BridgeError(`O servidor "${servidor}" não tem a ferramenta "${ferramenta}".`)
    return row
  }

  /** De onde a ligação veio. Mudou (arquivo editado, URL trocada), a ligação antiga não serve mais. */
  function sourceOf(nome: string): string {
    const row = serverRow(nome)
    if (row.tipo === 'http') return row.url
    const { servers, erro } = readFile()
    if (erro) throw new BridgeError(erro)
    if (!Object.hasOwn(servers, nome)) throw new BridgeError('Este servidor não está mais no arquivo de MCPs.')
    return JSON.stringify(servers[nome])
  }

  function drop(nome: string, only = links.get(nome)): void {
    if (!only) return
    if (links.get(nome) === only) links.delete(nome)
    only.up.then((up) => up.close()).catch(() => {})
  }

  /** A ligação aberta com o servidor, ou uma nova. Guarda a promessa: duas chamadas juntas não sobem dois processos. */
  function link(nome: string): Link {
    const source = sourceOf(nome)
    const current = links.get(nome)
    if (current?.source === source) return current
    drop(nome, current)
    const fresh: Link = { source, up: deps.connect(nome) }
    links.set(nome, fresh)
    return fresh
  }
  const linked = (nome: string) => links.get(nome)?.source === sourceOf(nome)

  /** Guarda o que o servidor oferece hoje. Ferramenta nova entra bloqueada; liberada que mudou volta a ser bloqueada. */
  function record(nome: string, tools: Awaited<ReturnType<Upstream['tools']>>): void {
    if (!store.mcpServers().some((s) => s.nome === nome)) return // tirado enquanto respondia
    const saved = new Map(store.mcpTools(nome).map((t) => [t.ferramenta, t]))
    const seen = new Map<string, Hints>()
    for (const t of tools.slice(0, MAX_TOOLS)) {
      if (seen.has(t.name) || t.name.length > 128) continue
      const { readOnlyHint, destructiveHint } = (t.annotations ?? {}) as { readOnlyHint?: unknown; destructiveHint?: unknown }
      seen.set(t.name, {
        ...(typeof readOnlyHint === 'boolean' ? { soLeitura: readOnlyHint } : {}),
        ...(typeof destructiveHint === 'boolean' ? { destrutiva: destructiveHint } : {}),
      })
      const descricao = t.description ?? ''
      const esquema = JSON.stringify(t.inputSchema)
      const old = saved.get(t.name)
      if (old && old.descricao === descricao && old.esquema === esquema && (!old.liberada || old.impressao === fingerprint(descricao, esquema))) continue
      const changed = !!old?.liberada && old.impressao !== fingerprint(descricao, esquema)
      if (changed) logger.warn({ servidor: nome, ferramenta: t.name }, 'ponte: a ferramenta mudou no servidor de origem e foi bloqueada até o dono liberar de novo')
      store.setMcpTool({
        servidor: nome,
        ferramenta: t.name,
        impressao: '',
        fixos: '{}',
        ...old,
        descricao,
        esquema,
        liberada: changed ? 0 : (old?.liberada ?? 0),
        mudou: changed ? 1 : (old?.mudou ?? 0),
      })
    }
    // Sumiu da origem sem o dono ter mexido nela: sai. Com liberação ou argumento fixo, fica: ele decidiu algo ali.
    for (const [ferramenta, t] of saved)
      if (!seen.has(ferramenta) && !t.liberada && !t.mudou && t.fixos === '{}') store.deleteMcpTool(nome, ferramenta)
    hints.set(nome, seen)
  }

  /** Pergunta ao servidor o que ele oferece agora. `false` = não respondeu; o motivo fica para a tela. */
  async function sync(nome: string): Promise<boolean> {
    for (let retried = false; ; retried = true) {
      const reused = links.has(nome)
      try {
        const current = link(nome)
        try {
          record(nome, await (await current.up).tools())
        } catch (e) {
          drop(nome, current)
          throw e
        }
        errors.delete(nome)
        return true
      } catch (e) {
        // Ligação que ficou aberta pode ter caído sem aviso: uma tentativa com outra, nova. Só vale para a lista.
        if (reused && !retried && !(e instanceof BridgeError)) continue
        errors.set(nome, explain(e))
        logger.warn({ servidor: nome, motivo: explain(e) }, 'ponte: servidor MCP fora do ar')
        return false
      }
    }
  }

  /** Cadastra, desligados, os servidores do arquivo que ainda não estão no banco. */
  function syncFile(): string | undefined {
    const { servers, erro } = readFile()
    const known = new Map(store.mcpServers().map((s) => [s.nome, s]))
    const taken: string[] = []
    for (const nome of Object.keys(servers)) {
      const row = known.get(nome)
      if (!row) store.setMcpServer({ nome, tipo: 'arquivo', url: '', ligado: 0 })
      else if (row.tipo === 'http') taken.push(nome)
    }
    return erro ?? (taken.length ? `No arquivo de MCPs há servidor com nome já usado por um cadastrado aqui: ${taken.join(', ')}. O do arquivo é ignorado.` : undefined)
  }

  /** A trava dupla: o que o agente lista cruzado com o que o dono liberou num servidor ligado e que ainda existe. */
  function pairsFor(ferramentas: readonly string[]): Pair[] {
    const wanted = new Set(ferramentas)
    const { servers } = readFile()
    const alive = new Set(store.mcpServers().filter((s) => s.tipo === 'http' || Object.hasOwn(servers, s.nome)).map((s) => s.nome))
    // Compara pelo nome montado, sem partir o texto: "mcp__a__b__c" pode ser de "a" ou de "a__b".
    return store.allowedMcpTools().filter((p) => alive.has(p.servidor) && wanted.has(fullName(p)))
  }
  const toNames = (pairs: Pair[]) => [...new Set(pairs.map(fullName))]

  function runOf(token: string) {
    const id = hash(token)
    const run = runs.get(id)
    if (run && run.expires > now()) return run
    runs.delete(id)
    throw new BridgeError('Execução encerrada ou desconhecida.')
  }
  /** A ferramenta, se a execução a tem e ela continua liberada agora: bloquear vale no meio de uma resposta. */
  function granted(token: string, servidor: string, ferramenta: string): McpToolRow | undefined {
    if (!runOf(token).pairs.has(pairKey(servidor, ferramenta))) return undefined
    const row = store.mcpTools(servidor).find((t) => t.ferramenta === ferramenta)
    return row && pairsFor([fullName(row)]).some((p) => p.servidor === servidor && p.ferramenta === ferramenta) ? row : undefined
  }

  /** Pergunta a cada servidor ligado o que ele oferece. Um que não responde não derruba os outros. */
  // ponytail: refeito a cada leitura da tela; guardar por um minuto se algum servidor for lento.
  async function catalog(): Promise<void> {
    syncFile()
    await Promise.all(store.mcpServers().filter((s) => s.ligado).map((s) => sync(s.nome)))
  }

  const allowedFor = (ferramentas: readonly string[]): string[] => toNames(pairsFor(ferramentas))

  /**
   * Libera ou bloqueia uma ferramenta. `impressao`, quando vem da tela, é a do que o dono estava vendo: se o servidor
   * de origem trocou a descrição nesse meio-tempo, a liberação é recusada.
   */
  function allow(servidor: string, ferramenta: string, liberada: boolean, impressao?: string): void {
    setAllowed(servidor, ferramenta, liberada, impressao)
    settle(servidor)
  }
  function setAllowed(servidor: string, ferramenta: string, liberada: boolean, impressao?: string): void {
    const row = toolRow(servidor, ferramenta)
    if (!liberada) return store.setMcpTool({ ...row, liberada: 0 })
    const current = fingerprint(row.descricao, row.esquema)
    if (impressao !== undefined && impressao !== current)
      throw new BridgeError(`A ferramenta "${ferramenta}" mudou enquanto você olhava. Confira de novo antes de liberar.`)
    // Argumento fixo que o esquema não tem mais não limita nada: liberar assim abriria a ferramenta sem aviso.
    checkFixed(row, JSON.parse(row.fixos))
    store.setMcpTool({ ...row, liberada: 1, impressao: current, mudou: 0 })
  }

  function checkFixed(row: McpToolRow, fixos: Record<string, unknown>): void {
    const properties = (JSON.parse(row.esquema) as Schema).properties ?? {}
    const unknown = Object.keys(fixos).filter((k) => !Object.hasOwn(properties, k))
    if (unknown.length) throw new BridgeError(`A ferramenta "${row.ferramenta}" não tem o argumento ${unknown.map((k) => `"${k}"`).join(', ')}.`)
  }

  /** Argumentos que o portão impõe. Limitam só o que a ferramenta respeitar: é ela que interpreta o valor. */
  function setFixed(servidor: string, ferramenta: string, fixos: unknown): void {
    const row = toolRow(servidor, ferramenta)
    if (typeof fixos !== 'object' || fixos === null || Array.isArray(fixos))
      throw new BridgeError('Argumentos fixos: precisa ser um objeto JSON, ex.: {"pasta": "Público"}.')
    checkFixed(row, fixos as Record<string, unknown>)
    store.setMcpTool({ ...row, fixos: JSON.stringify(fixos) })
  }

  /** Liga ou desliga um servidor inteiro. Ligar não libera nenhuma ferramenta. */
  function setServerOn(nome: string, ligado: boolean): void {
    syncFile()
    store.setMcpServer({ ...serverRow(nome), ligado: +ligado })
    settle(nome)
    if (!ligado) {
      drop(nome)
      errors.delete(nome)
    }
  }

  /** Cadastra um servidor por HTTP, desligado. Nunca aceita comando: servidor por comando só pelo arquivo do dono. */
  function addHttpServer(s: { nome: string; url: string; cabecalho?: string }): void {
    if (!/^[\w-]{1,60}$/.test(s.nome)) throw new BridgeError('Nome do servidor: só letras sem acento, números, "_" e "-", até 60.')
    const prefix = mcpToolName(s.nome, '')
    if ([...Object.keys(readFile().servers), ...store.mcpServers().map((x) => x.nome)].some((nome) => mcpToolName(nome, '') === prefix))
      throw new BridgeError(`Já existe um servidor "${s.nome}". Tire o antigo antes, ou use outro nome.`)
    const url = URL.canParse(s.url) ? new URL(s.url) : undefined
    if (!url || !/^https?:$/.test(url.protocol)) throw new BridgeError('Endereço inválido: precisa começar por http:// ou https://.')
    if (url.username || url.password) throw new BridgeError('O endereço não pode trazer usuário e senha: use o cabeçalho.')
    if (s.cabecalho) parseHeader(s.cabecalho)
    setSecret(store, secretName(s.nome), s.cabecalho ?? '')
    store.setMcpServer({ nome: s.nome, tipo: 'http', url: url.href, ligado: 0 })
  }

  /** Tira um servidor por HTTP, com as liberações e o segredo dele: outro com o mesmo nome começa do zero. */
  function removeHttpServer(nome: string): void {
    if (serverRow(nome).tipo !== 'http') throw new BridgeError('Este servidor vem do arquivo de MCPs: tire-o de lá.')
    drop(nome)
    store.deleteMcpServer(nome)
    setSecret(store, secretName(nome), '')
    errors.delete(nome)
    hints.delete(nome)
  }

  /** Tudo que a tela de Ferramentas mostra, com o catálogo refeito. Nenhum segredo, comando nem endereço sai daqui. */
  async function view(): Promise<{ servidores: ServerView[]; erroDoArquivo: string | null }> {
    await ready
    await catalog()
    const agents = store.agents().map((a) => ({ nome: a.nome, tools: new Set(names(a.ferramentas)) }))
    const servidores = store.mcpServers().map((s): ServerView => {
      const erro = errors.get(s.nome) ?? null
      return {
        nome: s.nome,
        tipo: s.tipo,
        ligado: !!s.ligado,
        alcancavel: !!s.ligado && !erro,
        erro,
        cabecalhoDefinido: hasSecret(store, secretName(s.nome)),
        ferramentas: store.mcpTools(s.nome).map((t) => ({
          nome: t.ferramenta,
          nomeCompleto: fullName(t),
          descricao: t.descricao.slice(0, MAX_DESCRIPTION),
          descricaoCortada: t.descricao.length > MAX_DESCRIPTION,
          esquema: JSON.parse(t.esquema) as Record<string, unknown>,
          impressao: fingerprint(t.descricao, t.esquema),
          liberada: !!t.liberada,
          mudou: !!t.mudou,
          fixos: JSON.parse(t.fixos) as Record<string, unknown>,
          dicas: hints.get(s.nome)?.get(t.ferramenta) ?? {},
          agentes: agents.filter((a) => a.tools.has(fullName(t))).map((a) => a.nome),
        })),
      }
    })
    return { servidores, erroDoArquivo: syncFile() ?? null }
  }

  /**
   * Abre uma execução: um token que só alcança as ferramentas deste agente, e só até `close`. Antes, confere com os
   * servidores de origem se o que está liberado continua igual; servidor fora do ar fica sem as ferramentas dele.
   */
  async function openRun({ ferramentas, anexos }: RunRequest): Promise<BridgeRun> {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<false>((resolve) => (timer = setTimeout(resolve, deps.openWaitMs ?? OPEN_WAIT_MS, false)))
    await Promise.race([ready, late])
    const before = pairsFor(ferramentas)
    const up = new Set<string>()
    await Promise.all([...new Set(before.map((p) => p.servidor))].map(async (nome) => void ((await Promise.race([sync(nome), late])) && up.add(nome))))
    clearTimeout(timer)
    const pairs = pairsFor(ferramentas).filter((p) => up.has(p.servidor))
    const tools = toNames(pairs)
    const changed = new Set(toNames(store.mcpTools().filter((t) => t.mudou)))
    const offline = new Set(toNames(before.filter((p) => !up.has(p.servidor))))
    const why = (nome: string) =>
      offline.has(nome) ? 'o servidor de origem não respondeu' : changed.has(nome) ? 'mudou no servidor de origem; falta liberar de novo' : 'não liberada no servidor'

    for (const [id, run] of runs) if (run.expires <= now()) runs.delete(id)
    const token = randomBytes(32).toString('hex')
    const id = hash(token)
    runs.set(id, { pairs: new Set(pairs.map((p) => pairKey(p.servidor, p.ferramenta))), expires: now() + RUN_MS, calls: 0, ...(anexos ? { tray: { items: new Map(), files: 0, bytes: 0 } } : {}) })
    return {
      token,
      tools,
      servidores: [...new Set(pairs.map((p) => p.servidor))],
      fora: ferramentas.filter((f) => !tools.includes(f)).map((ferramenta) => ({ ferramenta, motivo: why(ferramenta) })),
      close: () => void runs.delete(id),
    }
  }

  /** As ferramentas desta execução num servidor, como o dono as liberou e sem os argumentos fixos. */
  async function list(token: string, servidor: string) {
    runOf(token)
    return store.mcpTools(servidor).filter((t) => granted(token, servidor, t.ferramenta)).map((t) => ({
      name: t.ferramenta,
      description: t.descricao.slice(0, MAX_DESCRIPTION),
      inputSchema: visibleSchema(t.esquema, JSON.parse(t.fixos)),
    }))
  }

  /** O arquivo que esta execução guardou com esta etiqueta. De outra execução, fechada ou vencida: nada. */
  function take(token: string, etiqueta: string): TrayItem | undefined {
    const run = runs.get(hash(token))
    return run && run.expires > now() ? run.tray?.items.get(etiqueta) : undefined
  }

  /** Guarda na bandeja o arquivo de um bloco e devolve o que o modelo vê no lugar dele. Nunca lança. */
  async function stow(run: Run, up: Upstream, origem: string, b: Block): Promise<string> {
    const { tray } = run
    if (!tray) return discard(b)
    if (++tray.files > MAX_TRAY_FILES) return '[anexo recusado: limite de arquivos desta resposta atingido]'
    let data: unknown = b.data ?? b.resource?.blob
    let uri = b.resource?.uri
    if (b.type === 'resource_link' && typeof b.uri === 'string') {
      uri = b.uri
      try {
        // Só pela origem que citou o recurso: o endereço é texto de terceiro, e nunca é aberto daqui.
        const { contents } = await up.read(uri as string)
        const c = (contents[0] ?? {}) as { blob?: unknown; text?: unknown }
        data = c.blob ?? (typeof c.text === 'string' ? Buffer.from(c.text).toString('base64') : undefined)
      } catch (e) {
        logger.warn({ origem, motivo: explain(e) }, 'ponte: recurso citado pela ferramenta não pôde ser lido')
        return '[anexo indisponível: não consegui ler o arquivo na origem]'
      }
    }
    if (typeof data !== 'string') return '[anexo indisponível: a origem não mandou o conteúdo]'
    // Pelo tamanho do texto, antes de decodificar.
    const tooBig = `[anexo grande demais: ${sizeText(base64Size(data))}]`
    if (base64Size(data) > MAX_ATTACH_BYTES || tray.bytes + base64Size(data) > MAX_TRAY_BYTES) return tooBig
    const bytes = Buffer.from(data, 'base64')
    const nome = (typeof b.name === 'string' && b.name ? b.name : typeof uri === 'string' ? uri.replace(/[?#].*$/, '') : '').slice(-300)
    const kind = fileKind(bytes, nome)
    if (!kind) return '[anexo de tipo não aceito]'
    if (kind.mime.startsWith('image/') && bytes.length > MAX_IMAGE_BYTES) return tooBig
    tray.bytes += bytes.length
    const etiqueta = `a${tray.items.size + 1}`
    // Imagem e áudio chegam sem nome: vale a ordem entre os do mesmo tipo.
    const what = kind.como.includes('imagem') ? 'imagem' : kind.como.includes('audio') ? 'audio' : 'arquivo'
    const same = [...tray.items.values()].filter((i) => i.nome.startsWith(`${what}-`)).length
    const item = { bytes, nome: cleanName(nome || `${what}-${same + 1}`, kind.ext), origem }
    tray.items.set(etiqueta, item)
    return `[anexo ${etiqueta}: ${kind.mime}, ${sizeText(bytes.length)}, ${item.nome}]`
  }

  /** Chama uma ferramenta. A recusa vem sempre antes de falar com a origem. Falha não é repetida: a ferramenta pode ter agido. */
  async function call(token: string, servidor: string, ferramenta: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    if (!granted(token, servidor, ferramenta)) return fail(NOT_ALLOWED)
    const run = runOf(token)
    if (++run.calls > MAX_CALLS) return fail('Limite de chamadas desta resposta atingido.')
    // A ligação caiu ou o arquivo mudou desde a abertura: o servidor que volta pode ser outro, e é conferido de novo.
    if (!linked(servidor) && !(await sync(servidor))) return fail(FAILED)
    const row = granted(token, servidor, ferramenta)
    if (!row) return fail(NOT_ALLOWED)
    let used: Link | undefined
    try {
      used = link(servidor)
      const up = await used.up
      const out = await up.call(ferramenta, { ...args, ...(JSON.parse(row.fixos) as Record<string, unknown>) })
      // A mensagem da origem é texto de terceiro e pode trazer segredo: não é repassada.
      return out.isError ? fail(FAILED) : await filterResult(out.content, (b) => stow(run, up, fullName(row), b))
    } catch (e) {
      // ponytail: derruba a ligação para todos que a usam; separar por execução se conversas simultâneas sofrerem com isso.
      drop(servidor, used)
      logger.warn({ servidor, ferramenta, motivo: explain(e) }, 'ponte: chamada falhou')
      return fail(FAILED)
    }
  }

  /** O que falta da liberação inicial. */
  const pending = (): string[] => JSON.parse(store.setting('bridgeSnapshot') ?? '[]') as string[]
  /** O dono decidiu sobre este servidor: a liberação inicial que ainda faltava não passa por cima dele. */
  function settle(servidor: string): void {
    if (store.setting('bridgeSnapshot') === undefined) return
    store.setSetting('bridgeSnapshot', JSON.stringify(pending().filter((f) => !f.startsWith(mcpToolName(servidor, '')))))
  }

  /**
   * Quem já usava ferramentas não as perde ao atualizar: libera o que os agentes listavam na primeira subida e existe
   * no arquivo do dono. O retrato desses nomes é gravado antes de qualquer espera e depois só encolhe. Se um servidor do
   * arquivo não respondeu, a próxima subida tenta de novo só com o que sobrou do retrato; o que os agentes passaram a
   * listar depois nunca entra, senão um agente alterado por uma sessão induzida ganharia ferramenta no reinício.
   */
  function migrate(): Promise<void> {
    if (store.setting('bridgeMigrated')) return ready
    if (store.setting('bridgeSnapshot') === undefined)
      store.setSetting('bridgeSnapshot', JSON.stringify([...new Set(store.agents().flatMap((a) => names(a.ferramentas)))]))
    const wanted = pending()
    const run = async () => {
      const offline: string[] = []
      if (wanted.length) {
        const erro = syncFile()
        if (erro) logger.warn({ motivo: erro }, 'ponte: problema no arquivo de MCPs')
        const released: string[] = []
        const { servers } = readFile()
        const cited = store.mcpServers().filter(
          (s) => s.tipo === 'arquivo' && Object.hasOwn(servers, s.nome) && wanted.some((w) => w.startsWith(mcpToolName(s.nome, ''))),
        )
        await Promise.all(
          cited.map(async (s) => {
            if (!(await sync(s.nome))) return void offline.push(...wanted.filter((w) => w.startsWith(mcpToolName(s.nome, ''))))
            const left = new Set(pending()) // relido: o dono pode ter decidido durante a espera
            const mine = store.mcpTools(s.nome).filter((t) => left.has(fullName(t)))
            if (!mine.length) return serverRow(s.nome).ligado ? undefined : drop(s.nome)
            for (const t of mine) setAllowed(s.nome, t.ferramenta, true)
            store.setMcpServer({ ...s, ligado: 1 })
            released.push(...mine.map(fullName))
          }),
        )
        const later = new Set(pending().filter((w) => offline.includes(w) && !released.includes(w)))
        const missing = wanted.filter((w) => !released.includes(w) && !later.has(w))
        if (released.length)
          logger.warn({ ferramentas: released }, 'ponte: liberadas, só desta vez, as ferramentas que os agentes já usavam; imagem devolvida por ferramenta não chega mais ao agente')
        if (missing.length) logger.warn({ ferramentas: missing }, 'ponte: ferramentas de agentes que não foram achadas e ficaram bloqueadas')
        if (later.size) {
          store.setSetting('bridgeSnapshot', JSON.stringify([...later]))
          return logger.warn({ ferramentas: [...later] }, 'ponte: o servidor destas ferramentas não respondeu; a próxima subida tenta liberá-las de novo')
        }
      }
      store.setSetting('bridgeMigrated', '1')
      store.deleteSetting('bridgeSnapshot')
    }
    return (ready = run().catch((e) => logger.error({ motivo: explain(e) }, 'ponte: a liberação inicial falhou')))
  }

  /** `POST /ponte/<servidor>`: MCP sem sessão, com o token da execução. Não usa o token do /mcp nem a sessão do painel. */
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      // O servidor pode estar aberto para a rede (HOST=0.0.0.0); a ponte, nunca.
      if (!isLoopback(req.socket.remoteAddress)) return void res.writeHead(404).end()
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
      try {
        runOf(token)
      } catch {
        return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
      }
      if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()
      const path = /^\/ponte\/([^/?]+)$/.exec(req.url ?? '')?.[1]
      if (!path) return void res.writeHead(404).end()
      const servidor = decodeURIComponent(path)
      const mcp = new Server({ name: servidor, version: serverInfo.version }, { capabilities: { tools: {} } })
      mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await list(token, servidor) }))
      mcp.setRequestHandler(CallToolRequestSchema, async ({ params }) => call(token, servidor, params.name, params.arguments))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      res.on('close', () => {
        void transport.close()
        void mcp.close()
      })
      await mcp.connect(transport)
      await transport.handleRequest(req, res)
    } catch (e) {
      logger.error({ motivo: explain(e) }, 'ponte: requisição falhou')
      if (!res.headersSent) res.writeHead(500).end()
    }
  }

  /** Encerra execuções e ligações. */
  function close(): void {
    runs.clear()
    for (const nome of [...links.keys()]) drop(nome)
  }

  return { catalog, allowedFor, allow, setFixed, setServerOn, addHttpServer, removeHttpServer, view, openRun, list, call, take, migrate, handle, close }
}

/** O endereço do portão visto desta máquina; ausente = o servidor só escuta noutra interface, e a ponte recusa quem não é local. */
export function bridgeBase(host: string, port: number): string | undefined {
  const local = { '127.0.0.1': '127.0.0.1', '0.0.0.0': '127.0.0.1', '::': '127.0.0.1', localhost: 'localhost', '::1': '[::1]' }[host]
  return local && `http://${local}:${port}`
}

/**
 * A configuração do `claude -p` para uma execução: um servidor por nome original, apontando para o portão, com o
 * token no cabeçalho. Arquivo 0600 em pasta própria: na linha de comando o token apareceria em `ps`.
 */
// ponytail: se o processo morrer no meio, o arquivo fica em /tmp; o token dele já não vale nada.
export async function writeRunConfig(run: Pick<BridgeRun, 'token' | 'servidores'>, baseUrl: string): Promise<{ path: string; remove: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'wa-ponte-'))
  const path = join(dir, 'mcp.json')
  const headers = { Authorization: `Bearer ${run.token}` }
  const mcpServers = Object.fromEntries(run.servidores.map((s) => [s, { type: 'http', url: `${baseUrl}/ponte/${encodeURIComponent(s)}`, headers }]))
  await writeFile(path, JSON.stringify({ mcpServers }), { mode: 0o600 })
  return { path, remove: () => rm(dir, { recursive: true, force: true }) }
}

// Daqui para baixo, o mundo de verdade: o arquivo do dono e o cliente do SDK.

/** Os servidores do arquivo de MCPs. O caminho vem só do ambiente. As mensagens não repetem o conteúdo: há segredo nele. */
export function readMcpFile(path: string): Record<string, FileServer> {
  if (!path) return {}
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    throw new BridgeError('O arquivo de MCPs (WHATSAPP_AGENT_MCP_CONFIG) não existe ou não pode ser lido.')
  }
  let servers: unknown
  try {
    servers = (JSON.parse(text) as { mcpServers?: unknown } | null)?.mcpServers
  } catch {
    // cai na conferência abaixo
  }
  if (typeof servers !== 'object' || servers === null || Array.isArray(servers))
    throw new BridgeError('O arquivo de MCPs (WHATSAPP_AGENT_MCP_CONFIG) não é um JSON com "mcpServers".')
  return servers as Record<string, FileServer>
}

/** Troca `${VAR}` e `${VAR:-padrão}` pelo ambiente do servidor. Quem falta é dito pelo nome, sem mostrar valor nenhum. */
export function expandEnv(text: string, env: Record<string, string | undefined>): string {
  return text.replace(/\$\{([A-Za-z_]\w*)(?::-([^}]*))?\}/g, (_, nome: string, padrao: string | undefined) => {
    const value = env[nome]
    if (value !== undefined && (value !== '' || padrao === undefined)) return value
    if (padrao !== undefined) return padrao
    throw new BridgeError(`A variável ${nome}, citada no arquivo de MCPs, não está definida no ambiente do servidor.`)
  })
}

const fileServer = z.object({
  command: z.string().min(1).optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  type: z.enum(['stdio', 'http', 'streamable-http']).optional(),
  url: z.string().optional(),
  headers: z.record(z.string(), z.string()).default({}),
})

// Segredos do próprio plugin: nenhum servidor MCP precisa deles, e a chave da Claude API já não chegava a eles antes da
// ponte. Os campos do plugin entram inteiros porque alguns repetem esses segredos.
const PLUGIN_SECRETS = /^(ANTHROPIC_API_KEY|WHATSAPP_MCP_TOKEN|WHATSAPP_TTS_API_KEY|CLAUDE_PLUGIN_OPTION_.*)$/i
/** O ambiente que um servidor por comando herda: o do plugin (proxy, certificados, credenciais por caminho), sem os segredos dele. */
export const childEnv = (env: Record<string, string | undefined>): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined && !PLUGIN_SECRETS.test(e[0])))

/** Passa cada linha adiante, cortada. O resto de uma linha comprida é descartado na chegada, sem acumular na memória. */
export function cutLines(stream: Readable, max: number, onLine: (line: string) => void): void {
  let line = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    const [first = '', ...rest] = chunk.split('\n')
    line = (line + first.slice(0, max)).slice(0, max)
    for (const next of rest) {
      if (line.trim()) onLine(line)
      line = next.slice(0, max)
    }
  })
  stream.on('end', () => line.trim() && onLine(line))
}

// `process.exit` não espera ninguém: servidor por comando que ignora o fim da entrada ficaria órfão.
const children = new Set<number>()
process.on('exit', () => {
  for (const pid of children)
    try {
      process.kill(pid)
    } catch {
      // já saiu
    }
})

/** O `connect` de produção: por comando ou URL do arquivo do dono, ou por URL e cabeçalho cadastrados. */
export function makeConnect(deps: {
  fileServers: BridgeDeps['fileServers']
  store: Pick<Store, 'mcpServers' | 'setting'>
  env?: Record<string, string | undefined>
  callTimeoutMs?: number
}): BridgeDeps['connect'] {
  const env = deps.env ?? process.env
  const timeout = deps.callTimeoutMs ?? CALL_TIMEOUT_MS
  const expand = (s: string) => expandEnv(s, env)
  const expandAll = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, expand(v)]))
  const http = (url: string, headers: Record<string, string>) => {
    if (!URL.canParse(url)) throw new BridgeError('O endereço deste servidor não é uma URL válida.')
    return new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } })
  }

  function transportFor(nome: string): StdioClientTransport | StreamableHTTPClientTransport {
    const row = deps.store.mcpServers().find((s) => s.nome === nome)
    if (row?.tipo === 'http') {
      // Sem expandir `${VAR}`: a URL cadastrada no painel não pode ler o ambiente do servidor.
      const secret = getSecret(deps.store, secretName(nome))
      return http(row.url, secret ? Object.fromEntries([parseHeader(secret)]) : {})
    }
    const parsed = fileServer.safeParse(deps.fileServers()[nome])
    if (!parsed.success || !(parsed.data.command || parsed.data.url))
      throw new BridgeError('A entrada deste servidor no arquivo de MCPs não serve: precisa de "command" ou de "url" (tipo http).')
    const s = parsed.data
    if (!s.command) return http(expand(s.url!), expandAll(s.headers))
    // Sozinho, o SDK passaria só HOME, PATH e poucos mais: quem depende de variável herdada pararia de funcionar.
    const transport = new StdioClientTransport({ command: expand(s.command), args: s.args.map(expand), env: { ...childEnv(env), ...expandAll(s.env) }, cwd: tmpdir(), stderr: 'pipe' })
    cutLines(transport.stderr as Readable, MAX_STDERR_LINE, (linha) => logger.debug({ servidor: nome, linha }, 'ponte: saída de erro do servidor MCP'))
    return transport
  }

  return async (nome) => {
    const transport = transportFor(nome)
    const client = new Client({ name: serverInfo.name, version: serverInfo.version }) // sem capacidades: a origem não pede modelo, arquivo nem formulário ao plugin
    await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS }).catch(async (e) => {
      await transport.close().catch(() => {})
      throw e
    })
    const pid = transport instanceof StdioClientTransport ? transport.pid : null
    if (pid) {
      children.add(pid)
      client.onclose = () => void children.delete(pid)
    }
    return {
      // `request` direto, e não `listTools`/`callTool`: estes compilam e conferem o `outputSchema`, que aqui é descartado.
      async tools() {
        const all: Awaited<ReturnType<Upstream['tools']>> = []
        let cursor: string | undefined
        for (let page = 0; page < MAX_PAGES && (page === 0 || cursor); page++) {
          const out = await client.request({ method: 'tools/list', params: cursor ? { cursor } : {} }, ListToolsResultSchema, { timeout })
          all.push(...out.tools)
          cursor = out.nextCursor
        }
        return all
      },
      async call(name, args) {
        try {
          const out = await client.request({ method: 'tools/call', params: { name, arguments: args } }, CallToolResultSchema, { timeout })
          return { content: out.content, isError: out.isError }
        } catch (e) {
          // Erro que a própria origem respondeu: a ligação continua boa.
          if (e instanceof McpError && e.code !== ErrorCode.ConnectionClosed && e.code !== ErrorCode.RequestTimeout) return { content: [], isError: true }
          throw e
        }
      },
      read: async (uri) => client.request({ method: 'resources/read', params: { uri } }, ReadResourceResultSchema, { timeout }),
      close: () => client.close(),
    }
  }
}
