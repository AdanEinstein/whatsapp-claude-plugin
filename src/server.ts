// Ponto de entrada. Roda direto, sem build: `node src/server.ts` (Node >= 23.6).
// Sem PORT: MCP por stdio (plugin local). Com PORT: MCP por HTTP (nuvem).
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { config } from './config.ts'
import { startHttp } from './http.ts'
import { logger } from './logger.ts'
import { buildServer } from './tools.ts'
import { connect, hasSession } from './whatsapp.ts'

process.on('SIGTERM', () => process.exit(0)) // como PID 1 no contêiner, o Node não encerra sozinho

if (config.port === undefined) {
  await buildServer().connect(new StdioServerTransport())
} else {
  startHttp({ port: config.port, host: config.host, token: config.httpToken, buildServer })
}

// Sessão já pareada: reconecta sozinho ao subir. Sem sessão, espera o pedido de QR.
if (hasSession()) connect().catch((e) => logger.error(e))
