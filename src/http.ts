// Transporte HTTP (nuvem): MCP stateless em POST /mcp com token Bearer; GET /health aberto.
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { logger } from './logger.ts'

const MIN_TOKEN_LENGTH = 32
const sha256 = (s: string) => createHash('sha256').update(s).digest()

type Options = { port: number; host: string; token: string; buildServer: () => McpServer }

/** O token trafega em texto no cabeçalho: publicar só atrás de TLS (proxy reverso ou túnel). */
export function startHttp({ port, host, token, buildServer }: Options): Server {
  if (token.length < MIN_TOKEN_LENGTH)
    throw new Error(`WHATSAPP_MCP_TOKEN ausente ou curto (mínimo ${MIN_TOKEN_LENGTH} caracteres)`)
  // Comparar hashes de tamanho fixo em tempo constante não vaza nem o tamanho do token.
  const expected = sha256(`Bearer ${token}`)

  return createServer(async (req, res) => {
    if (req.url === '/health') return void res.writeHead(200).end('ok')
    if (req.url !== '/mcp') return void res.writeHead(404).end()
    if (!timingSafeEqual(sha256(req.headers.authorization ?? ''), expected))
      return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
    if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()

    const server = buildServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res)
    } catch (e) {
      logger.error(e)
      if (!res.headersSent) res.writeHead(500).end()
    }
  }).listen(port, host)
}
