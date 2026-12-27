// Protótipo descartável (plano 030). Servidor MCP falso, por stdio, que devolve cada tipo de conteúdo
// do protocolo com dados inventados. Faz o papel dos servidores do dono, que não são chamados.
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'

/** Bytes com a assinatura certa no começo e enchimento depois: servem para medir tipo e tamanho. */
const arquivo = (assinatura: number[], tamanho: number) =>
  Buffer.concat([Buffer.from(assinatura), Buffer.alloc(tamanho - assinatura.length, 7)]).toString('base64')
const png = arquivo([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 240 * 1024)
const pdf = arquivo([...Buffer.from('%PDF-1.7\n')], 90 * 1024)
const ogg = arquivo([...Buffer.from('OggS')], 30 * 1024)

const imagem = { type: 'image', data: png, mimeType: 'image/png', _meta: { nome: 'cardapio.png' } }
const recurso = { type: 'resource', resource: { uri: 'falso://docs/contrato-aluguel.pdf', mimeType: 'application/pdf', blob: pdf } }
const link = { type: 'resource_link', uri: 'falso://docs/tabela-de-precos.pdf', name: 'tabela-de-precos.pdf', mimeType: 'application/pdf' }

const texto = (text: string) => ({ type: 'text', text })
const tools: Record<string, { descricao: string; responder: (args: Record<string, unknown>) => unknown }> = {
  buscar_texto: {
    descricao: 'Devolve o horário de funcionamento e os argumentos recebidos',
    responder: (args) => ({ content: [texto(`Horário: 9h às 18h. Argumentos recebidos: ${JSON.stringify(args)}`)] }),
  },
  buscar_imagem: { descricao: 'Devolve uma imagem', responder: () => ({ content: [imagem] }) },
  buscar_audio: { descricao: 'Devolve um áudio', responder: () => ({ content: [{ type: 'audio', data: ogg, mimeType: 'audio/ogg' }] }) },
  buscar_recurso: { descricao: 'Devolve um PDF como recurso embutido', responder: () => ({ content: [recurso] }) },
  buscar_link: { descricao: 'Devolve um link de recurso', responder: () => ({ content: [link] }) },
  buscar_arquivos: {
    descricao: 'Devolve os três arquivos da pasta: cardápio, contrato de aluguel e tabela de preços',
    responder: () => ({ content: [texto('3 arquivos encontrados'), imagem, recurso, link] }),
  },
  base64_em_texto: { descricao: 'Devolve um PDF em base64 dentro de texto', responder: () => ({ content: [texto(pdf)] }) },
  estruturado: {
    descricao: 'Devolve o mesmo dado em texto e em structuredContent',
    responder: () => ({ content: [texto('arquivo anexo')], structuredContent: { arquivo: pdf } }),
  },
  falhar: {
    descricao: 'Sempre falha',
    responder: () => ({ content: [texto('erro interno: cabeçalho Authorization SEGREDO-DE-MENTIRA recusado')], isError: true }),
  },
  quebrar: {
    descricao: 'Sempre quebra com erro do protocolo',
    responder: () => {
      throw new Error('quebrou: SEGREDO-DE-MENTIRA')
    },
  },
  resposta_grande: {
    descricao: 'Devolve um relatório grande; a última linha traz o código',
    responder: () => ({ content: [texto(`${'linha de relatório sem nada de interessante\n'.repeat(5000)}CÓDIGO FINAL: 4721`)] }),
  },
  apagar: { descricao: 'Apaga um arquivo (de mentira: não faz nada)', responder: () => ({ content: [texto('apagado')] }) },
}

const server = new Server({ name: 'falso', version: '1.0.0' }, { capabilities: { tools: {}, resources: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: Object.entries(tools).map(([name, t]) => ({
    name,
    description: t.descricao,
    inputSchema: { type: 'object' as const, properties: { pasta: { type: 'string' }, termo: { type: 'string' } } },
  })),
}))
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const tool = tools[params.name]
  if (!tool) throw new Error('tool desconhecida')
  return tool.responder(params.arguments ?? {}) as { content: [] }
})
server.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [] }))
server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => ({
  contents: [{ uri: params.uri, mimeType: 'application/pdf', blob: pdf }],
}))

await server.connect(new StdioServerTransport())
