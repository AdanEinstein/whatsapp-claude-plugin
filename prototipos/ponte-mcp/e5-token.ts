// E5: com o `claude -p` rodando, o token aparece na lista de processos? E o arquivo, quem lê?
import { statSync } from 'node:fs'
import { claude } from './comum.ts'
import { abrirPortao, origemFalsa } from './portao.ts'

const portao = await abrirPortao({ falso: origemFalsa })
try {
  const ex = portao.abrir(['mcp__falso__buscar_texto'])
  const modo = (statSync(ex.config).mode & 0o777).toString(8)
  const r = await claude('Chame buscar_texto e diga o horário.', {
    system: 'INSTRUÇÃO-DO-AGENTE-DE-MENTIRA. Responda em poucas palavras.',
    config: ex.config,
    tools: ['mcp__falso__buscar_texto'],
  })
  ex.fechar()
  const linhas = r.ps.join('')
  const vazou = linhas.includes(ex.token)
  console.log('primeira linha de ps:', (r.ps[0] ?? '(nenhuma)').trim().slice(0, 700))
  console.log(`amostras de ps: ${r.ps.length} | o arquivo da configuração aparece: ${linhas.includes(ex.config)} | o system prompt aparece: ${linhas.includes('INSTRUÇÃO-DO-AGENTE-DE-MENTIRA')}`)
  console.log(`E5: token na lista de processos: ${vazou ? 'SIM' : 'não'} | arquivo modo ${modo} | tool chamada: ${ex.chamadas.length > 0}`)
} finally {
  await portao.fechar()
}
