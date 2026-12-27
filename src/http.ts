// Transporte HTTP: MCP stateless em POST /mcp e desligamento em POST /desligar, com token Bearer; GET /health aberto.
// POST /ponte/<servidor> é do portão MCP (bridge.ts), com o token dele.
// As rotas do painel são de painel.ts, com autenticação própria.
import { createHash, timingSafeEqual } from 'node:crypto'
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
    if (bridge && req.url?.startsWith('/ponte/')) return bridge(req, res)
    if (painel && (await painel(req, res))) return
    if (req.url !== '/mcp' && req.url !== '/desligar') return void res.writeHead(404).end()
    if (!authorized(req.headers.authorization)) return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
    if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()
    if (req.url === '/desligar') return void res.writeHead(200).end('ok', onShutdown)

    const mcp = buildServer()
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
