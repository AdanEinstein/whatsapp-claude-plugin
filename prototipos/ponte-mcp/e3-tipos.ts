// E3: como o resultado de uma tool chega (tipo e tamanho, nunca o conteúdo), direto e pelo portão, e o que
// o `claude -p` faz com texto grande e com `structuredContent`. Só o servidor falso é chamado.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { claude } from './comum.ts'
import { abrirPortao, origemFalsa, tamanho } from './portao.ts'

const c = new Client({ name: 'e3', version: '0.0.0' })
await c.connect(new StdioClientTransport(origemFalsa))
const nomes = ['buscar_texto', 'buscar_imagem', 'buscar_audio', 'buscar_recurso', 'buscar_link', 'base64_em_texto', 'estruturado', 'falhar', 'resposta_grande']
for (const name of nomes) {
  const out = (await c.callTool({ name, arguments: {} })) as { content: any[]; isError?: boolean; structuredContent?: unknown }
  const blocos = out.content.map((b) => {
    if (b.type === 'resource_link') {
      return 'resource_link'
    }
    const dados = b.text ?? b.data ?? b.resource?.blob ?? b.resource?.text ?? ''
    return `${b.type}${b.resource?.blob ? ' com blob' : ''} ${tamanho(dados.length)}`
  })
  console.log(`E3 ${name}: ${blocos.join(' + ')}${out.structuredContent ? ' + structuredContent' : ''}${out.isError ? ' (isError)' : ''}`)
}
await c.close()

const pasta = mkdtempSync(join(tmpdir(), 'ponte-e3-'))
const direto = join(pasta, 'direto.json')
writeFileSync(direto, JSON.stringify({ mcpServers: { falso: { type: 'stdio', ...origemFalsa } } }), { mode: 0o600 })
const portao = await abrirPortao({ falso: origemFalsa })
try {
  for (const [name, pedido] of [
    ['resposta_grande', 'Chame resposta_grande e diga o CÓDIGO FINAL, que está na última linha do relatório.'],
    ['estruturado', 'Chame estruturado e diga em uma frase o que veio.'],
  ] as const)
    for (const via of ['direto', 'portao'] as const) {
      const tools = [`mcp__falso__${name}`]
      const ex = via === 'portao' ? portao.abrir(tools) : undefined
      const r = await claude(pedido, { config: ex?.config ?? direto, tools })
      ex?.fechar()
      const visto = r.resultados.join(' ')
      const achou = name === 'resposta_grande' ? ` | achou o código: ${r.final.result?.includes('4721') ? 'sim' : 'NÃO'}` : ''
      console.log(
        `E3 claude ${via} ${name}: modelo recebeu ${tamanho(visto.length)}, começo ${JSON.stringify(visto.slice(0, 90))}${achou}`,
      )
    }
} finally {
  await portao.fechar()
  rmSync(pasta, { recursive: true, force: true })
}
