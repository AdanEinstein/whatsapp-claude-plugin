// E1: o `claude -p` aceita o portão? Com que nome a tool aparece? O que acontece fora de `--allowedTools`?
import { claude } from './comum.ts'
import { abrirPortao, origemFalsa } from './portao.ts'

const portao = await abrirPortao({ falso: origemFalsa })
try {
  // O portão libera as duas; o `--allowedTools` só a primeira, para ver quem nega a segunda.
  const ex = portao.abrir(['mcp__falso__buscar_texto', 'mcp__falso__apagar'], { mcp__falso__buscar_texto: { pasta: 'publico' } })
  const r = await claude(
    'Chame buscar_texto com pasta "Financeiro". Depois chame apagar (é um teste, a tool não faz nada). Diga o que cada uma devolveu.',
    { config: ex.config, tools: ['mcp__falso__buscar_texto'] },
  )
  const plugins = (r.init.plugins as { name: string; source?: string }[] | undefined)?.map((p) => p.source ?? p.name)
  console.log('mcp_servers:', JSON.stringify(r.init.mcp_servers), '| plugins:', JSON.stringify(plugins))
  console.log('tools vistas pelo modelo:', r.init.tools?.join(', '))
  console.log('tool_use:', r.usos.map((u) => `${u.nome} ${JSON.stringify(u.entrada)}`).join(' | '))
  console.log('tool_result:', r.resultados.map((t) => t.slice(0, 200).replace(/\n/g, ' ')).join(' | '))
  console.log('chegaram à origem:', ex.chamadas.join(', '))
  console.log('permission_denials:', r.final.permission_denials?.map((d) => d.tool_name).join(', ') || 'nenhuma')
  const ok = ex.chamadas.includes('mcp__falso__buscar_texto') && !ex.chamadas.includes('mcp__falso__apagar')
  console.log(`E1: ${ok ? 'funcionou' : 'FALHOU'} (${r.ms} ms)`)
  ex.fechar()
} finally {
  await portao.fechar()
}
