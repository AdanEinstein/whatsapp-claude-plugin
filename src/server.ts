// Ponto de entrada. Roda direto, sem build: `node src/server.ts` (Node >= 23.6).
// Padrão: um servidor só, MCP por HTTP. Com --stdio: o modo antigo, um servidor por sessão do Claude.
// A porta é a trava de instância. Importar app.ts abre os bancos, então só com import() e depois da porta:
// nada importado aqui no topo pode chegar a whatsapp.ts.
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { config } from './config.ts'
import { bearerCheck, loopbackPort, openPort, serve } from './http.ts'
import { logger } from './logger.ts'
import { readOrCreateToken } from './token.ts'

process.on('SIGTERM', () => process.exit(0)) // como PID 1 no contêiner, o Node não encerra sozinho

if (config.stdio) {
  const { buildServer, start } = await import('./app.ts')
  await buildServer().connect(new StdioServerTransport())
  logger.warn(`servidor no ar por stdio, só para esta sessão; dados em ${config.dataDir}`)
  await start({})
} else {
  const server = await claimPort()
  // Depois da porta: quem sai sem ela não deixa nem o token na pasta.
  const token = config.httpToken || readOrCreateToken(config.dataDir)
  const { bridge, buildPainel, buildServer, start } = await import('./app.ts')
  // A porta de fato, e não a do ajuste: é ela que o navegador manda no Host.
  const painel = buildPainel(() => (server.address() as AddressInfo).port, bearerCheck(token))
  serve(server, { token, buildServer, onShutdown: () => process.exit(0), painel: painel.handle, bridge: bridge.handle })
  logger.warn(`servidor no ar por HTTP na porta ${config.port}; dados em ${config.dataDir}`)
  await start({ painel, assistantPort: loopbackPort(server) })
}

async function claimPort(): Promise<Server> {
  try {
    return await openPort(config.port, config.host)
  } catch (e) {
    const { code, message } = e as NodeJS.ErrnoException
    if (code === 'EADDRINUSE') {
      console.error(`já há um servidor do WhatsApp na porta ${config.port}; este processo sai sem abrir a conexão`)
      process.exit(0)
    }
    console.error(`não foi possível abrir a porta ${config.port}: ${message}`)
    process.exit(1)
  }
}
