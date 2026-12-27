// Protótipo descartável (plano 030). O portão: único cliente dos servidores MCP de origem, reexposto ao
// `claude -p` por HTTP em 127.0.0.1, com um token por execução e uma bandeja para o que é binário.
// `node prototipos/ponte-mcp/portao.ts --autoteste`
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server as HttpServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

export const FALSO = fileURLToPath(new URL('./servidor-falso.ts', import.meta.url))
/** O servidor de origem que os experimentos usam, no formato do arquivo de `--mcp-config`. */
export const origemFalsa = { command: process.execPath, args: [FALSO] }

export type Anexo = { etiqueta: string; mime: string; nome: string; bytes: Buffer }
export type Execucao = {
  token: string
  /** Arquivo de `--mcp-config` desta execução, modo 0600. */
  config: string
  anexos: Anexo[]
  chamadas: string[]
  entregas: { etiqueta: string; como: string; quando: number }[]
  fechar: () => void
}
type Aberta = Execucao & { tools: Set<string>; fixos: Record<string, Record<string, unknown>> }
type Bloco = {
  type: string
  text?: string
  data?: string
  mimeType?: string
  uri?: string
  name?: string
  _meta?: { nome?: string }
  resource?: { uri: string; mimeType?: string; text?: string; blob?: string }
}

export const tamanho = (n: number) => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`)
const dado = (text: string) => ({ type: 'text' as const, text: `<resultado_ferramenta>\n${text.replaceAll('<', '‹')}\n</resultado_ferramenta>` })
const nomeDe = (uri = '') => uri.split('/').pop() || 'arquivo'

export async function abrirPortao(origens: Record<string, { command: string; args: string[] }>) {
  const clientes = new Map<string, Client>()
  for (const [nome, origem] of Object.entries(origens)) {
    const cliente = new Client({ name: 'portao', version: '0.0.0' })
    await cliente.connect(new StdioClientTransport(origem))
    clientes.set(nome, cliente)
  }
  const abertas = new Map<string, Aberta>()

  function guardar(ex: Aberta, b64: string, mime: string | undefined, nome: string) {
    const bytes = Buffer.from(b64, 'base64')
    const anexo = { etiqueta: `a${ex.anexos.length + 1}`, mime: mime ?? 'application/octet-stream', nome, bytes }
    ex.anexos.push(anexo)
    // O nome vem de terceiro: fica sem quebra de linha e sem colchete, para não forjar outra etiqueta.
    const limpo = nome.replace(/[\[\]<>\r\n]/g, ' ').slice(0, 80)
    return { type: 'text' as const, text: `[anexo ${anexo.etiqueta}: ${anexo.mime}, ${tamanho(bytes.length)}, ${limpo}]` }
  }

  async function traduzir(ex: Aberta, cliente: Client, b: Bloco) {
    if (b.type === 'text') return [dado(b.text ?? '')]
    if (b.type === 'image' || b.type === 'audio') return [guardar(ex, b.data!, b.mimeType, b._meta?.nome ?? b.type)]
    if (b.type === 'resource') {
      const r = b.resource!
      return [r.blob ? guardar(ex, r.blob, r.mimeType, nomeDe(r.uri)) : dado(r.text ?? '')]
    }
    if (b.type === 'resource_link') {
      const lido = await cliente.readResource({ uri: b.uri! })
      return lido.contents.map((c) =>
        'blob' in c ? guardar(ex, c.blob as string, c.mimeType ?? b.mimeType, b.name ?? nomeDe(b.uri)) : dado(c.text as string),
      )
    }
    return [dado('(conteúdo de tipo desconhecido, descartado)')]
  }

  function servidorDa(ex: Aberta, nome: string) {
    const server = new Server({ name: nome, version: '0.0.0' }, { capabilities: { tools: {} } })
    const cliente = clientes.get(nome)
    server.setRequestHandler(ListToolsRequestSchema, async () => {
      if (!cliente)
        return {
          tools: [
            {
              name: 'entregar',
              description: 'Entrega um anexo na conversa do cliente, pela etiqueta',
              inputSchema: {
                type: 'object' as const,
                properties: { etiqueta: { type: 'string' }, como: { type: 'string', enum: ['texto', 'documento', 'imagem', 'audio'] } },
                required: ['etiqueta', 'como'],
              },
            },
          ],
        }
      const { tools } = await cliente.listTools()
      // Sem `outputSchema`: o que volta estruturado passaria por fora da bandeja.
      return {
        tools: tools
          .filter((t) => ex.tools.has(`mcp__${nome}__${t.name}`))
          .map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })),
      }
    })
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const completo = `mcp__${nome}__${params.name}`
      const erro = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] })
      if (!ex.tools.has(completo)) return erro('Ferramenta não liberada.')
      ex.chamadas.push(completo)
      if (!cliente) {
        const { etiqueta, como } = params.arguments as { etiqueta: string; como: string }
        if (!ex.anexos.some((a) => a.etiqueta === etiqueta)) return erro('Anexo não existe.')
        ex.entregas.push({ etiqueta, como, quando: Date.now() })
        return { content: [{ type: 'text' as const, text: 'Entregue.' }] }
      }
      try {
        const args = { ...params.arguments, ...ex.fixos[completo] }
        const out = await cliente.callTool({ name: params.name, arguments: args })
        // A mensagem de erro da origem pode trazer segredo: não é repassada.
        if (out.isError) return erro('A ferramenta falhou.')
        const content = []
        for (const b of out.content as Bloco[]) content.push(...(await traduzir(ex, cliente, b)))
        return { content }
      } catch {
        return erro('A ferramenta falhou.')
      }
    })
    return server
  }

  const http: HttpServer = createServer(async (req, res) => {
    const nome = /^\/ponte\/([\w-]+)$/.exec(req.url ?? '')?.[1]
    if (!nome || (nome !== 'ponte' && !clientes.has(nome))) return void res.writeHead(404).end()
    const ex = abertas.get(req.headers.authorization?.replace(/^Bearer /, '') ?? '')
    if (!ex) return void res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end()
    if (req.method !== 'POST') return void res.writeHead(405, { Allow: 'POST' }).end()
    const server = servidorDa(ex, nome)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res)
  })

  // Faixa combinada para o protótipo: a primeira porta livre de 18430 a 18439.
  let porta = 0
  for (let p = 18430; p <= 18439 && !porta; p++)
    porta = await new Promise<number>((ok, falha) => {
      const erro = (e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? ok(0) : falha(e))
      http.once('error', erro)
      http.listen(p, '127.0.0.1', () => {
        http.off('error', erro)
        ok(p)
      })
    })
  if (!porta) throw new Error('nenhuma porta livre de 18430 a 18439')

  const pasta = mkdtempSync(join(tmpdir(), 'ponte-mcp-'))
  return {
    porta,
    abrir(tools: string[], fixos: Aberta['fixos'] = {}): Execucao {
      const token = randomBytes(32).toString('hex')
      const config = join(pasta, `${randomBytes(8).toString('hex')}.json`)
      const servidores = new Set(tools.map((t) => t.split('__')[1]!))
      const mcpServers = Object.fromEntries(
        [...servidores].map((s) => [
          s,
          { type: 'http', url: `http://127.0.0.1:${porta}/ponte/${s}`, headers: { Authorization: `Bearer ${token}` } },
        ]),
      )
      writeFileSync(config, JSON.stringify({ mcpServers }), { mode: 0o600 })
      const ex: Aberta = {
        token,
        config,
        anexos: [],
        chamadas: [],
        entregas: [],
        tools: new Set(tools),
        fixos,
        fechar: () => {
          abertas.delete(token)
          rmSync(config, { force: true })
        },
      }
      abertas.set(token, ex)
      return ex
    },
    async fechar() {
      http.closeAllConnections()
      http.close()
      for (const c of clientes.values()) await c.close()
      rmSync(pasta, { recursive: true, force: true })
    },
  }
}

async function autoteste() {
  const { strict: assert } = await import('node:assert')
  const portao = await abrirPortao({ falso: origemFalsa })
  const ex = portao.abrir(['mcp__falso__buscar_texto', 'mcp__falso__buscar_arquivos', 'mcp__falso__estruturado', 'mcp__falso__quebrar', 'mcp__falso__falhar'], {
    mcp__falso__buscar_texto: { pasta: 'publico' },
  })
  const url = new URL(`http://127.0.0.1:${portao.porta}/ponte/falso`)
  const post = (token: string) => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{}' })
  try {
    assert.equal(statSync(ex.config).mode & 0o777, 0o600)
    assert.equal((await post('errado')).status, 401)
    const cliente = new Client({ name: 'autoteste', version: '0.0.0' })
    await cliente.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${ex.token}` } } }))
    const { tools } = await cliente.listTools()
    console.log('tools pelo portão:', tools.map((t) => t.name).join(', '))
    const chamar = async (name: string, args = {}) => (await cliente.callTool({ name, arguments: args })) as { isError?: boolean; content: Bloco[] }
    const fixo = await chamar('buscar_texto', { pasta: 'Financeiro', termo: 'x' })
    assert.match(fixo.content[0]!.text!, /"pasta":"publico"/)
    assert.equal((await chamar('apagar')).isError, true)
    assert.equal(ex.chamadas.includes('mcp__falso__apagar'), false)
    for (const b of (await chamar('buscar_arquivos')).content) console.log('  ', b.text!.replace(/\n/g, ' '))
    assert.equal(ex.anexos.length, 3)
    assert.equal('structuredContent' in (await chamar('estruturado')), false)
    const quebrou = await chamar('quebrar')
    assert.equal(quebrou.content[0]!.text, 'A ferramenta falhou.')
    assert.equal(JSON.stringify(await chamar('falhar')).includes('SEGREDO'), false)
    await cliente.close()
    ex.fechar()
    assert.equal((await post(ex.token)).status, 401)
    console.log('ok')
  } finally {
    await portao.fechar()
  }
}

if (process.argv.includes('--autoteste')) await autoteste()
