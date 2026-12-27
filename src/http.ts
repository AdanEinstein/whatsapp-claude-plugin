// Transporte HTTP: MCP stateless em POST /mcp e desligamento em POST /desligar, com token Bearer; GET /health aberto.
// POST /ponte/<servidor> é do portão MCP (bridge.ts), com o token dele.
// As rotas do painel são de painel.ts, com autenticação própria. POST /mcp-assistente só existe enquanto uma chamada do
// `claude -p` do chat de configuração está em andamento, com um token só dela.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { serverInfo } from './brand.ts'
import { logger } from './logger.ts'

const MIN_TOKEN_LENGTH = 32
const sha256 = (s: string) => createHash('sha256').update(s).digest()

type ServeOptions = {
  token: string
  buildServer: () => McpServer
  /** Chamado por POST /desligar, depois de a resposta sair. */
  onShutdown?: () => void
  /** O portão MCP. Confere o próprio token, o da execução: o do /mcp não vale aqui, nem o dele lá. */
  bridge?: (req: IncomingMessage, res: ServerResponse) => Promise<void>
  /** O painel web: devolve `true` quando a requisição era dele e já foi respondida. */
  painel?: (req: IncomingMessage, res: ServerResponse) => Promise<boolean>
}

/** Confere o cabeçalho Authorization. Comparar hashes de tamanho fixo em tempo constante não vaza nem o tamanho do token. */
export function bearerCheck(token: string): (authorization?: string) => boolean {
  const expected = sha256(`Bearer ${token}`)
  return (authorization) => timingSafeEqual(sha256(authorization ?? ''), expected)
}

export const ASSISTANT_PATH = '/mcp-assistente'
const ASSISTANT_TTL_MS = 6 * 60_000 // a chamada mais longa do `claude -p` dura 5 minutos
type AssistantSession = { authorized: (authorization?: string) => boolean; build: () => McpServer; used: boolean }
const assistantSessions = new Set<AssistantSession>()

/**
 * Abre o endereço do assistente para uma chamada do `claude -p`. O token nunca vai para log nem para o banco, e
 * `close` o invalida na hora. `used`: alguém já se apresentou com ele?
 */
export function openAssistantSession(build: () => McpServer): { token: string; used: () => boolean; close: () => void } {
  const token = randomBytes(32).toString('hex')
  const session: AssistantSession = { authorized: bearerCheck(token), build, used: false }
  assistantSessions.add(session)
  // Para um `close` esquecido não deixar o endereço aberto.
  const timer = setTimeout(() => assistantSessions.delete(session), ASSISTANT_TTL_MS).unref()
  return {
    token,
    used: () => session.used,
    close: () => {
      clearTimeout(timer)
      assistantSessions.delete(session)
    },
  }
}
/** A porta por onde o próprio servidor se alcança em 127.0.0.1; `undefined` quando ele só escuta em outro endereço (HOST). */
export function loopbackPort(server: Server): number | undefined {
  const at = server.address()
  return at && typeof at === 'object' && ['127.0.0.1', '0.0.0.0', '::'].includes(at.address) ? at.port : undefined
}
const isLoopback = (address = '') => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)

/** Responde uma requisição MCP com um servidor só dela, sem sessão. */
async function answerMcp(req: IncomingMessage, res: ServerResponse, mcp: McpServer): Promise<void> {
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  res.on('close', () => {
    void transport.close()
    void mcp.close()
  })
  try {
    await mcp.connect(transport)
    await transport.handleRequest(req, res)
  } catch (e) {
    logger.error(e)
    if (!res.headersSent) res.writeHead(500).end()
  }
}

async function answerAssistant(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!isLoopback(req.socket.remoteAddress)) return void res.writeHead(403).end()
  // `filter`, e não `find`: confere todas, para o tempo da resposta não dizer qual delas casou.
  const [session] = [...assistantSessions].filter((s) => s.authorized(req.headers.authorization))
  if (!session) return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
  if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()
  session.used = true
  await answerMcp(req, res, session.build())
}

/** Abre a porta, a trava de instância. Rejeita com o erro de `listen` (EADDRINUSE = já há um servidor nela). Até `serve`, tudo recebe 503. */
export function openPort(port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer((_req, res) => void res.writeHead(503).end())
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}

/**
 * Liga o MCP e as rotas a um servidor já aberto.
 * O token trafega em texto no cabeçalho: publicar só atrás de TLS (proxy reverso ou túnel).
 */
export function serve(server: Server, { token, buildServer, onShutdown, painel, bridge }: ServeOptions): void {
  if (token.length < MIN_TOKEN_LENGTH)
    throw new Error(`WHATSAPP_MCP_TOKEN ausente ou curto (mínimo ${MIN_TOKEN_LENGTH} caracteres)`)
  const authorized = bearerCheck(token)

  // Toda requisição passa por aqui: rota nova entra neste tratador.
  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.url === '/health') return void res.writeHead(200, { 'x-whatsapp-versao': serverInfo.version }).end('ok')
    if (req.url === ASSISTANT_PATH) return answerAssistant(req, res)
    if (bridge && req.url?.startsWith('/ponte/')) return bridge(req, res)
    if (painel && (await painel(req, res))) return
    if (req.url !== '/mcp' && req.url !== '/desligar') return void res.writeHead(404).end()
    if (!authorized(req.headers.authorization)) return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
    if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()
    if (req.url === '/desligar') return void res.writeHead(200).end('ok', onShutdown)

    await answerMcp(req, res, buildServer())
  }
  server.removeAllListeners('request').on('request', handle)
}

export async function startHttp({ port, host, ...options }: ServeOptions & { port: number; host: string }): Promise<Server> {
  const server = await openPort(port, host)
  try {
    serve(server, options)
  } catch (e) {
    server.close()
    throw e
  }
  return server
}
