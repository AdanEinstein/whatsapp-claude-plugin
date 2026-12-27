// E2: quanto tempo a mais (ou a menos)? Mesma pergunta, 5 vezes com o servidor por stdio subindo a cada
// execução e 5 vezes pelo portão com a origem já ligada. Alternadas, para a variação da rede pesar igual.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { claude, mediana } from './comum.ts'
import { abrirPortao, origemFalsa } from './portao.ts'

const PERGUNTA = 'Chame buscar_texto e diga o horário.'
const tools = ['mcp__falso__buscar_texto']
const pasta = mkdtempSync(join(tmpdir(), 'ponte-e2-'))
const direto = join(pasta, 'direto.json')
writeFileSync(direto, JSON.stringify({ mcpServers: { falso: { type: 'stdio', ...origemFalsa } } }), { mode: 0o600 })

const subida: number[] = []
for (let i = 0; i < 5; i++) {
  const t = Date.now()
  const c = new Client({ name: 'e2', version: '0.0.0' })
  await c.connect(new StdioClientTransport(origemFalsa))
  await c.listTools()
  subida.push(Date.now() - t)
  await c.close()
}

const portao = await abrirPortao({ falso: origemFalsa })
const tempos: Record<'direto' | 'portao', number[]> = { direto: [], portao: [] }
try {
  for (let i = 0; i < 5; i++)
    for (const via of i % 2 ? (['portao', 'direto'] as const) : (['direto', 'portao'] as const)) {
      const ex = via === 'portao' ? portao.abrir(tools) : undefined
      const r = await claude(PERGUNTA, { config: ex?.config ?? direto, tools })
      ex?.fechar()
      const usou = r.usos.some((u) => u.nome === tools[0]) && !r.final.is_error
      console.log(`  ${via} #${i + 1}: ${r.ms} ms${usou ? '' : ' (NÃO chamou a tool)'}`)
      tempos[via].push(r.ms)
    }
} finally {
  await portao.fechar()
  rmSync(pasta, { recursive: true, force: true })
}
for (const [via, v] of Object.entries(tempos)) console.log(`E2 ${via}: mediana ${mediana(v)} ms, pior ${Math.max(...v)} ms`)
console.log(`E2 subida do servidor falso por stdio (initialize + tools/list): mediana ${mediana(subida)} ms, pior ${Math.max(...subida)} ms`)
