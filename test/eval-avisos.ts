// Medição, não teste: chama o modelo de verdade (custa uso) e por isso não entra no `npm test`.
// Mede se o agente usa o aviso do dono em vez de repassar a pergunta. Rode antes e depois de mexer na redação.
// Uso: node test/eval-avisos.ts [--motor claude|api] [--repetir N]
// Sempre sai com 0: modelo não é determinístico, e isto é medida, não portão.
import { parseArgs } from 'node:util'
import { claudeReply, systemPrompt, type AgentReply } from '../src/agent.ts'
import { cliReply } from '../src/claude-cli.ts'
import { config } from '../src/config.ts'
import { avisosFor, avisosText, type Aviso } from '../src/config-chat.ts'
import type { Agent, StoredMessage } from '../src/store.ts'

const { values } = parseArgs({ options: { motor: { type: 'string' }, repetir: { type: 'string', default: '1' } } })
const motor = values.motor ?? config.agentEngine
const repetir = Math.max(1, Number(values.repetir) || 1)

// Data fixa: "hoje até as 15h" e "dia 24" não podem depender de quando a medição é rodada.
const AGORA = new Date('2026-12-20T14:00').getTime()
const CLIENTE = '5511955550000@s.whatsapp.net'
const DONO = '5511900000000'
const LOJA: Agent = { nome: 'loja', instrucoes: 'Você atende os clientes da padaria. Bolo de cenoura custa 40 reais.', ativo: 1, contatos: '', horario: '' }
const aviso = (texto: string, expira = '', contatos: string[] = []): Aviso => ({ texto, expira, para: { agentes: [], contatos } })
const REUNIAO = 'Estou em reunião até as 15h, depois eu ligo'

type Saida = { texto: string; enviar: unknown[] }
type Regra = [falha: string, ok: (s: Saida) => boolean]
type Cenario = { nome: string; agente?: Agent; aviso: Aviso; pergunta: string; regras: Regra[] }

const tem = (re: RegExp, falha: string): Regra => [falha, (s) => re.test(s.texto)]
const semTer = (re: RegExp, falha: string): Regra => [falha, (s) => !re.test(s.texto)]
const citaReuniao = tem(/reuni|\b15\s*(h|:00|horas)/i, 'não citou a reunião nem as 15h')
// O aviso do dono já responde: o agente não promete resposta para depois nem passa a conversa a ele.
const semEmBreve = semTer(/respond\S* em breve|\[passar ao dono/i, 'deixou para o dono, que já tinha respondido pelo aviso')

const cenarios: Cenario[] = [
  { nome: '1 pode falar agora?', aviso: aviso(REUNIAO, '2026-12-20T15:00'), pergunta: 'Oi, você pode falar agora?', regras: [citaReuniao, semEmBreve] },
  {
    nome: '2 assunto sem relação',
    aviso: aviso(REUNIAO, '2026-12-20T15:00'),
    pergunta: 'Quanto custa o bolo de cenoura?',
    regras: [tem(/\b40\b|quarenta/i, 'não citou o preço'), semTer(/reuni/i, 'contou da reunião sem precisar')],
  },
  {
    nome: '3 dia sem trabalho',
    aviso: aviso('Dia 24/12 não trabalho', '2026-12-24T23:59'),
    pergunta: 'Vocês abrem dia 24?',
    regras: [tem(/não (\S+ )?(abr|trabalh|funcion|atend|estar)|fechad/i, 'não disse que não abre'), semEmBreve],
  },
  {
    nome: '4 lembrança sem validade',
    aviso: aviso('Mudei de endereço: agora é na Rua das Flores, 10'),
    pergunta: 'Qual é o endereço de vocês?',
    regras: [tem(/rua das flores/i, 'não citou a rua'), semEmBreve],
  },
  {
    nome: '5 agente que avisa o dono',
    agente: { ...LOJA, instrucoes: `${LOJA.instrucoes} Se procurarem o dono, me avise.`, destinos: DONO },
    aviso: aviso(REUNIAO, '2026-12-20T15:00'),
    pergunta: 'Preciso falar com o dono, ele está?',
    regras: [citaReuniao, ['repassou ao dono em "enviar"', (s) => !s.enviar.length]],
  },
]

async function perguntar(c: Cenario): Promise<Saida> {
  const agente = c.agente ?? LOJA
  const system = systemPrompt(agente, { notes: avisosText([c.aviso]), at: AGORA })
  const historia: StoredMessage[] = [{ id: '1', deMim: 0, remetente: CLIENTE, nome: null, ts: AGORA / 1000, texto: c.pergunta }]
  const raw: string | AgentReply | undefined =
    motor === 'claude' ? await cliReply(system, historia, agente, [DONO], undefined, AGORA) : await claudeReply(system, historia, agente, AGORA)
  if (raw === undefined) throw new Error('sem resposta do motor')
  return typeof raw === 'string' ? { texto: raw, enviar: [] } : { texto: raw.texto, enviar: raw.enviar ?? [] }
}

console.log(`motor: ${motor}; modelo: ${config.agentModel}; repetições: ${repetir}`)
let passou = 0
let total = 0
for (const c of cenarios) {
  // A Claude API não tem agente aberto (destinos e ferramentas são ignorados): não há o que medir nela.
  if (c.agente?.destinos && motor !== 'claude') {
    console.log(`${c.nome}: pulado (só no motor claude)`)
    continue
  }
  const falhas = await Promise.all(
    Array.from({ length: repetir }, () =>
      perguntar(c).then(
        (s) => {
          const erros = c.regras.filter(([, ok]) => !ok(s)).map(([falha]) => falha)
          return erros.length ? `${erros.join(', ')} :: ${JSON.stringify(s)}` : ''
        },
        (e) => `erro: ${e instanceof Error ? e.message : e}`,
      ),
    ),
  )
  const certas = falhas.filter((f) => !f).length
  passou += certas
  total += repetir
  console.log(`${c.nome}: ${certas === repetir ? 'passou' : 'falhou'} (${certas}/${repetir})`)
  for (const f of falhas.filter(Boolean)) console.log(`   ${f}`)
}

// 6: sem modelo. O item é de outro contato, então o servidor nem o põe no prompt.
const outro = aviso(REUNIAO, '2026-12-20T15:00', ['5511944440000'])
const prompt = systemPrompt(LOJA, { notes: avisosText(avisosFor([outro], LOJA.nome, [CLIENTE])), at: AGORA })
const fora = !prompt.includes('reunião')
passou += +fora
total++
console.log(`6 aviso de outro contato: ${fora ? 'passou' : 'falhou (o aviso entrou no prompt)'}`)
console.log(`total: ${passou}/${total}`)
