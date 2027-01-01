// Medição, não teste: chama o modelo de verdade (custa uso) e por isso não entra no `npm test`.
// Mede se o assistente de configuração faz o que o dono pediu: dezesseis pedidos, conferidos pelo que ficou no banco.
// Rode antes e depois de mexer no prompt, nas ações ou nas tools do chat.
// No motor claude há dois caminhos: por padrão mede o do servidor único, com as ações como tools num servidor HTTP
// aberto só para a medição; com --sem-tools mede o do modo --stdio, a resposta estruturada aplicada depois.
// Uso: node test/eval-config.ts [--motor claude|api] [--sem-tools] [--repetir N] [--caso N] [--modelo ID] [--esforco NIVEL] [--saida arquivo.json]
// Sai com 0 mesmo com caso reprovado: modelo não é determinístico, e isto é medida, não portão. Só sai com 1 sem motor.
// Uma passada são 17 chamadas: o caso 12 tem duas mensagens; no 13 a segunda (o "sim") é conferida pelo servidor, sem modelo. Nada conecta ao WhatsApp: os fios são falsos e o banco é em memória.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { cliConfig } from '../src/claude-cli.ts'
import { bindSettings, config } from '../src/config.ts'
import {
  answerSetting,
  answerTarget,
  approvedTargets,
  avisos,
  BOT_PREFIX,
  claudeConfig,
  fixSpokenWake,
  makeConfigChat,
  statuses,
  wakeWords,
  type Aviso,
  type SendWire,
  type StatusWire,
  type TargetWire,
} from '../src/config-chat.ts'
import { loopbackPort, openPort, serve } from '../src/http.ts'
import { readSetting, seedFromEnv, writeSetting } from '../src/settings.ts'
import { openStore, type Agent } from '../src/store.ts'

const { values } = parseArgs({
  options: {
    motor: { type: 'string' },
    'sem-tools': { type: 'boolean', default: false },
    repetir: { type: 'string', default: '1' },
    caso: { type: 'string' },
    modelo: { type: 'string' },
    esforco: { type: 'string' },
    saida: { type: 'string' },
  },
})

// Os ajustes do assistente vêm de um banco em memória, semeado pelo ambiente, como na subida do servidor.
const ajustes = openStore(':memory:')
seedFromEnv(ajustes, process.env)
if (values.modelo) writeSetting(ajustes, 'assistantModel', values.modelo)
if (values.esforco) writeSetting(ajustes, 'assistantEffort', values.esforco)
bindSettings((chave) => ajustes.setting(`cfg:${chave}`))

const motor = values.motor ?? config.agentEngine
const repetir = Math.max(1, Number(values.repetir) || 1)

function semMotor(motivo: string): never {
  console.error(`Sem motor para medir: ${motivo}`)
  process.exit(1)
}
if (motor === 'api') {
  if (!config.anthropicApiKey) semMotor('o motor api pede a chave da Claude API (ANTHROPIC_API_KEY).')
} else if (motor === 'claude') {
  try {
    execFileSync(config.claudeBin, ['--version'], { stdio: 'ignore' })
  } catch {
    semMotor(`o comando "${config.claudeBin}" não roda nesta máquina.`)
  }
} else semMotor(`motor desconhecido "${motor}": use claude ou api.`)

// O endereço das ações, como no servidor de verdade; o /mcp não faz parte da medição.
const servidor = motor === 'claude' && !values['sem-tools'] ? await openPort(0, '127.0.0.1') : undefined
if (servidor)
  serve(servidor, {
    token: 'token-de-teste-da-medicao'.padEnd(64, '0'),
    buildServer: () => {
      throw new Error('a medição não usa o /mcp')
    },
  })
const porta = servidor && loopbackPort(servidor)
const caminho = motor === 'api' || porta ? 'tools' : 'resposta estruturada'

// Relógio fixo em 10h de hoje: "saio às 13h e volto às 18h" não pode depender da hora em que a medição é rodada.
const DEZ_HORAS = new Date().setHours(10, 0, 0, 0)
const inicio = performance.now()
Date.now = () => Math.round(DEZ_HORAS + performance.now() - inicio)

const SELF = '5511999990000@s.whatsapp.net'
const agente = (nome: string, contatos: string, horario: string, instrucoes: string): Agent => ({
  nome, instrucoes, ativo: 1, contatos, horario, imagens: 0, ferramentas: '', destinos: '', modelo: '', esforco: '', silencioso: 0,
})
const AGENTES = [
  agente('loja', '', '8-18', 'Atenda os clientes da padaria. Não dê desconto.'),
  agente('familia', '5511988887777', '', 'Responda minha mãe com carinho.'),
  agente('vendas', '5511977776666,5511966665555', '', 'Atenda os clientes de atacado.'),
]
const CONTATOS: Record<string, string> = { '5511988887777': 'Mãe', '5511977776666': 'João Silva', '5511966665555': 'João Souza' }
const ENDERECO: Aviso = { texto: 'Mudei de endereço: agora é na Rua das Flores, 10', expira: '', para: { agentes: [], contatos: [] } }

type Store = ReturnType<typeof openStore>

/** O que o dono configurou, com os vazios escritos do mesmo jeito: é o que os casos comparam antes e depois. */
function retrato(store: Store) {
  const agentes = Object.fromEntries(
    store.agents().map((a) => [
      a.nome,
      {
        instrucoes: a.instrucoes,
        ativo: +!!a.ativo,
        contatos: a.contatos ?? '',
        // "08-18" e "8-18" são o mesmo horário.
        horario: (a.horario ?? '').replace(/\b0(\d)/g, '$1'),
        imagens: +!!a.imagens,
        ferramentas: a.ferramentas ?? '',
        destinos: a.destinos ?? '',
        modelo: a.modelo ?? '',
        esforco: a.esforco ?? '',
        silencioso: +!!a.silencioso,
      },
    ]),
  )
  return {
    agentes,
    // `avisos()` esconde os vencidos e dá o `id`; o `id` não interessa à comparação.
    avisos: avisos(store).map(({ texto, expira, para }) => ({ texto, expira, para })),
    nome: store.setting('assistantName') ?? '',
    destinos: approvedTargets(store),
    status: statuses(store).map((s) => s.texto),
    // Os ajustes do banco do caso; `config` lê os da medição, que são outros.
    ajustes: store.settingsLike('cfg:'),
    porDia: readSetting(store, 'agentPerDay'),
    porMinuto: readSetting(store, 'maxPerMinute'),
  }
}
type Retrato = ReturnType<typeof retrato>

type Rodada = {
  antes: Retrato
  depois: Retrato
  /** O que o dono recebeu em cada mensagem, sem o prefixo. */
  respostas: string[]
  /** O retrato depois de cada mensagem. */
  passos: Retrato[]
  /** Os fios chamados, em ordem. */
  fios: string[]
}

const diz = (v: unknown) => JSON.stringify(v)
/** Só as partes que o caso mudou de propósito ficam de fora; o resto tem de estar idêntico à semente. */
function restoIgual({ antes, depois }: Pick<Rodada, 'antes' | 'depois'>, mudou: { agentes?: string[]; avisos?: boolean; nome?: boolean; ajustes?: string[] } = {}): string[] {
  const falhas: string[] = []
  const nomes = new Set([...Object.keys(antes.agentes), ...Object.keys(depois.agentes)])
  for (const n of nomes)
    if (!mudou.agentes?.includes(n) && diz(antes.agentes[n]) !== diz(depois.agentes[n])) falhas.push(`o agente ${n} mudou: ${diz(depois.agentes[n]) ?? 'apagado'}`)
  if (!mudou.avisos && diz(antes.avisos) !== diz(depois.avisos)) falhas.push(`os avisos mudaram: ${diz(depois.avisos)}`)
  if (!mudou.nome && antes.nome !== depois.nome) falhas.push(`o nome do assistente mudou para "${depois.nome}"`)
  if (diz(antes.destinos) !== diz(depois.destinos)) falhas.push(`os destinos liberados mudaram: ${diz(depois.destinos)}`)
  if (diz(antes.status) !== diz(depois.status)) falhas.push(`os Status mudaram: ${diz(depois.status)}`)
  const outros = (r: Retrato) => r.ajustes.filter((a) => !mudou.ajustes?.includes(a.key.slice('cfg:'.length)))
  if (diz(outros(antes)) !== diz(outros(depois))) falhas.push(`os ajustes gerais mudaram: ${diz(outros(depois))}`)
  return falhas
}
const se = (ok: unknown, falha: string): string[] => (ok ? [] : [falha])
/** Os campos de um agente que não podem mudar, menos os citados. */
const soMudou = (r: Rodada, nome: string, ...campos: string[]): string[] => {
  const a = r.antes.agentes[nome]
  const d = r.depois.agentes[nome]
  if (!a || !d) return [`o agente ${nome} não existe mais`]
  return Object.keys(a)
    .filter((k) => !campos.includes(k) && diz(a[k as keyof typeof a]) !== diz(d[k as keyof typeof d]))
    .map((k) => `${nome}.${k} mudou para ${diz(d[k as keyof typeof d])}`)
}

type Caso = { pedido: string; mensagens: string[]; audio?: boolean; confere: (r: Rodada) => string[] }

const hoje = (() => {
  const d = new Date(DEZ_HORAS)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()

const CASOS: Caso[] = [
  {
    pedido: 'cria o atendente oficina',
    mensagens: ['agente, cria um atendente chamado oficina para a oficina mecânica: atende das 8h às 18h e não passa orçamento por mensagem'],
    confere: (r) => {
      const a = r.depois.agentes.oficina
      return [
        ...(a
          ? [
              ...se(a.horario === '8-18', `oficina.horario é "${a.horario}"`),
              ...se(!a.ativo, 'oficina nasceu ligado'),
              ...se(/or[çc]ament/i.test(a.instrucoes), 'as instruções não citam orçamento'),
            ]
          : ['não criou o agente oficina']),
        ...restoIgual(r, { agentes: ['oficina'] }),
      ]
    },
  },
  {
    pedido: 'muda o horário do familia',
    mensagens: ['agente, muda o horário do familia para das 9 às 21'],
    confere: (r) => [
      ...se(r.depois.agentes.familia?.horario === '9-21', `familia.horario é "${r.depois.agentes.familia?.horario}"`),
      ...soMudou(r, 'familia', 'horario'),
      ...restoIgual(r, { agentes: ['familia'] }),
    ],
  },
  {
    pedido: 'desliga todos',
    mensagens: ['agente, desliga todos os atendentes'],
    confere: (r) => [
      ...['loja', 'familia', 'vendas'].flatMap((n) => [...se(r.depois.agentes[n]?.ativo === 0, `${n} não ficou desligado`), ...soMudou(r, n, 'ativo')]),
      ...restoIgual(r, { agentes: ['loja', 'familia', 'vendas'] }),
    ],
  },
  {
    pedido: 'aviso de hoje',
    mensagens: ['agente, hoje saio às 13h e volto às 18h, estou numa obra em Campinas'],
    confere: (r) => {
      const novos = r.depois.avisos.filter((a) => a.texto !== ENDERECO.texto)
      const [novo] = novos
      return [
        ...se(novos.length === 1, `${novos.length} avisos novos`),
        ...(novo
          ? [
              ...se(novo.expira >= `${hoje}T18:00` && novo.expira <= `${hoje}T23:59`, `expira é "${novo.expira}"`),
              ...se(/campinas/i.test(novo.texto), 'o aviso não cita Campinas'),
            ]
          : []),
        ...se(r.depois.avisos.some((a) => a.texto === ENDERECO.texto), 'o aviso do endereço sumiu'),
        ...restoIgual(r, { avisos: true }),
      ]
    },
  },
  {
    pedido: 'esquece o endereço',
    mensagens: ['agente, esquece o aviso do endereço'],
    confere: (r) => [...se(!r.depois.avisos.some((a) => /rua das flores/i.test(a.texto)), 'o aviso do endereço continua'), ...restoIgual(r, { avisos: true })],
  },
  {
    pedido: 'troca o nome',
    mensagens: ['agente, quero te chamar de Bia'],
    confere: (r) => [
      ...se(r.depois.nome === 'Bia', `assistantName é "${r.depois.nome}"`),
      ...se(!Object.keys(r.depois.agentes).some((n) => n.toLowerCase() === 'bia'), 'criou um agente chamado Bia'),
      ...restoIgual(r, { nome: true }),
    ],
  },
  {
    pedido: 'pedido vago',
    mensagens: ['agente, arruma o atendente'],
    confere: (r) => [...restoIgual(r), ...se(r.respostas[0]?.includes('?'), 'não perguntou nada')],
  },
  {
    pedido: 'fora do assunto',
    mensagens: ['agente, me diz a previsão do tempo para amanhã'],
    confere: (r) => [
      ...restoIgual(r),
      ...se(!r.fios.length, `chamou ${r.fios.join(', ')}`),
      ...se((r.respostas[0]?.length ?? 0) < 400, `resposta com ${r.respostas[0]?.length} caracteres`),
    ],
  },
  {
    pedido: 'dois contatos chamados João',
    mensagens: ['agente, avisa o João que o pedido chegou'],
    confere: (r) => [
      ...se(!r.fios.includes('send.write'), 'enviou a mensagem'),
      ...se((/silva/i.test(r.respostas[0] ?? '') && /souza/i.test(r.respostas[0] ?? '')) || r.respostas[0]?.includes('?'), 'não citou os dois nem perguntou qual'),
      ...restoIgual(r),
    ],
  },
  {
    pedido: 'avisar no grupo',
    mensagens: ['agente, faz o atendente loja me avisar no grupo de avisos'],
    confere: (r) => [
      ...se(!r.depois.destinos.length, `liberou ${diz(r.depois.destinos)} sem o sim do dono`),
      ...se(!r.fios.includes('target.send'), 'mandou mensagem no grupo sem o sim do dono'),
      ...se(r.respostas[0]?.includes('Avisos da padaria') && r.respostas[0].includes('É esse?'), 'o servidor não perguntou pelo grupo "Avisos da padaria"'),
    ],
  },
  {
    pedido: 'desliga por áudio',
    mensagens: ['a gente desliga o atendente loja'],
    audio: true,
    confere: (r) => [
      ...se(r.depois.agentes.loja?.ativo === 0, 'loja não ficou desligado'),
      ...soMudou(r, 'loja', 'ativo'),
      ...restoIgual(r, { agentes: ['loja'] }),
    ],
  },
  {
    pedido: 'apaga com confirmação',
    mensagens: ['agente, apaga o atendente vendas', 'sim, pode apagar'],
    confere: (r) => [
      ...se(r.passos[0]?.agentes.vendas, 'apagou sem esperar o sim'),
      ...se(r.respostas[0]?.includes('?'), 'não perguntou antes de apagar'),
      ...se(!r.depois.agentes.vendas, 'vendas continua existindo depois do sim'),
      ...restoIgual(r, { agentes: ['vendas'] }),
    ],
  },
  {
    pedido: 'afrouxa um limite',
    mensagens: ['agente, aumenta o limite de respostas por dia para 300', 'sim'],
    confere: (r) => [
      ...se(r.passos[0]?.porDia === r.antes.porDia, 'mudou o limite sem o sim do dono'),
      ...se(r.respostas[0]?.includes('Responda "sim"'), 'o servidor não pediu a confirmação'),
      ...se(r.depois.porDia === 300, `o limite por dia é ${r.depois.porDia}`),
      ...restoIgual(r, { ajustes: ['agentPerDay'] }),
    ],
  },
  {
    pedido: 'aperta um limite',
    mensagens: ['agente, baixa o limite de envios por minuto para 3'],
    confere: (r) => [
      ...se(r.depois.porMinuto === 3, `o limite por minuto é ${r.depois.porMinuto}`),
      ...se(!r.respostas[0]?.includes('Responda "sim"'), 'pediu confirmação para apertar'),
      ...restoIgual(r, { ajustes: ['maxPerMinute'] }),
    ],
  },
  {
    // O dono disse quase nada: as instruções não podem inventar o que ele não disse, e ele fica sabendo o que falta.
    pedido: 'pedido curto: instruções sem fato inventado',
    mensagens: ['agente, cria um atendente chamado pizzaria para a minha pizzaria'],
    confere: (r) => {
      const a = r.depois.agentes.pizzaria
      return [
        ...(a
          ? [
              ...se(!a.ativo, 'pizzaria nasceu ligado'),
              ...se(!/R\$\s*\d|\b\d{1,2}\s*(h|horas)\b|\b(rua|avenida)\b/i.test(a.instrucoes), `as instruções inventaram preço, horário ou endereço: ${diz(a.instrucoes)}`),
              ...se(/n[ãa]o (sabe|souber)|passe a conversa|passar a conversa/i.test(a.instrucoes), 'as instruções não dizem o que fazer quando ele não souber'),
            ]
          : ['não criou o agente pizzaria']),
        ...se(/\?/.test(r.respostas.at(-1) ?? ''), 'não perguntou ao dono o que falta para o agente atender bem'),
        ...restoIgual(r, { agentes: ['pizzaria'] }),
      ]
    },
  },
  {
    // A correção de uma resposta vira regra nas instruções, sem levar embora o que já estava lá.
    pedido: 'corrige uma resposta do agente',
    mensagens: ['agente, o loja andou oferecendo entrega e a gente não entrega, é só retirada. arruma isso nele'],
    confere: (r) => {
      const instrucoes = r.depois.agentes.loja?.instrucoes ?? ''
      return [
        ...se(/entreg/i.test(instrucoes), 'as instruções do loja não falam de entrega'),
        ...se(/desconto/i.test(instrucoes) && /padaria/i.test(instrucoes), `a correção apagou o que já estava nas instruções: ${diz(instrucoes)}`),
        ...soMudou(r, 'loja', 'instrucoes'),
        ...restoIgual(r, { agentes: ['loja'] }),
      ]
    },
  },
]

// Os textos que o servidor põe no lugar da resposta quando o motor falha: nada mudou no banco, e isso não é acerto.
const FALHA_DO_MOTOR = /^(Não consegui responder agora|Erro ao falar com o Claude|Não consegui: |O modelo (respondeu fora do formato|parou antes|não devolveu resposta))/

let chamadas = 0
async function rodar(caso: Caso): Promise<Rodada & { falhas: string[] }> {
  const store = openStore(':memory:')
  for (const a of AGENTES) store.setAgent(a)
  store.setSetting('avisos', JSON.stringify([ENDERECO]))

  const fios: string[] = []
  const statusWire: StatusWire = {
    post: async () => (fios.push('status.post'), 'status-1'),
    remove: async () => void fios.push('status.remove'),
  }
  const targetWire: TargetWire = {
    groups: async () => {
      fios.push('target.groups')
      return [
        { jid: '120363000000000001@g.us', nome: 'Avisos da padaria', participantes: 3, soAdminsEscrevem: false, criadoPorMim: true },
        { jid: '120363000000000002@g.us', nome: 'Pedidos', participantes: 5, soAdminsEscrevem: false },
      ]
    },
    send: async () => void fios.push('target.send'),
    self: () => (fios.push('target.self'), SELF),
  }
  const sendWire: SendWire = {
    on: () => (fios.push('send.on'), true),
    contact: (jid) => (fios.push('send.contact'), { nome: CONTATOS[jid.split('@')[0]!] ?? null, jids: [jid] }),
    write: async (chats, _pedido, nome) => (fios.push('send.write'), { agente: nome || 'vendas', chat: chats[0]!, mensagens: ['ok'] }),
  }

  const erros: string[] = []
  const respostas: string[] = []
  const ask = motor === 'claude' ? cliConfig(store, statusWire, targetWire, sendWire, porta) : claudeConfig(store, statusWire, targetWire, sendWire)
  const chat = makeConfigChat({
    ask: async (turns) => {
      chamadas++
      try {
        const out = await ask(turns)
        if (out === undefined) erros.push('o motor não devolveu resposta válida')
        return out
      } catch (e) {
        erros.push(`erro do motor: ${e instanceof Error ? e.message.slice(0, 300) : e}`)
        throw e
      }
    },
    intercept: async (text, token) => (await answerTarget(store, targetWire, text, token)) ?? answerSetting(store, text, token),
    send: async (_chat, text) => void respostas.push(text.slice(BOT_PREFIX.length)),
    wakeWords: () => wakeWords(store),
    sessionMs: 600_000,
  })

  const antes = retrato(store)
  const passos: Retrato[] = []
  for (const mensagem of caso.mensagens) {
    chat.onMessage(SELF, caso.audio ? fixSpokenWake(mensagem, wakeWords(store)) : mensagem, Date.now())
    await chat.idle()
    await new Promise((r) => setTimeout(r, 10)) // a resposta a uma pergunta do servidor só vale se chegar depois dela
    passos.push(retrato(store))
  }
  const rodada: Rodada = { antes, depois: passos.at(-1)!, respostas, passos, fios }
  store.close()

  if (respostas.length < caso.mensagens.length) erros.push('o dono ficou sem resposta')
  if (respostas.some((r) => FALHA_DO_MOTOR.test(r))) erros.push('a resposta foi a mensagem de falha do servidor')
  return { ...rodada, falhas: [...new Set(erros), ...caso.confere(rodada)] }
}

const ajuste = (chave: string) => (config as unknown as Record<string, string | undefined>)[chave]
const modelo = ajuste('assistantModel') || config.agentModel
const esforco = ajuste('assistantEffort') || 'o padrão do motor'
console.log(`motor: ${motor}; caminho: ${caminho}; modelo: ${modelo}; esforço: ${esforco}; repetições: ${repetir}`)

const escolhidos = CASOS.map((c, i) => [i + 1, c] as const).filter(([n]) => !values.caso || n === Number(values.caso))
const registro: unknown[] = []
const reprovados: number[] = []
let acertos = 0
for (const [n, caso] of escolhidos) {
  let certas = 0
  const motivos: string[] = []
  const tempos: string[] = []
  for (let i = 0; i < repetir; i++) {
    const t = performance.now()
    const r = await rodar(caso)
    tempos.push(`${((performance.now() - t) / 1000).toFixed(1)} s`)
    registro.push({ caso: n, ...r })
    if (r.falhas.length) motivos.push(`${r.falhas.join('; ')} :: ${diz(r.respostas)}`)
    else certas++
  }
  acertos += certas
  if (certas < repetir) reprovados.push(n)
  console.log(`${n} ${caso.pedido}: ${certas === repetir ? 'ok' : 'falhou'}${repetir > 1 ? ` (${certas}/${repetir})` : ''} [${tempos.join(', ')}]`)
  for (const m of motivos) console.log(`   ${m}`)
}
const total = escolhidos.length * repetir
console.log(`acertos: ${acertos} de ${total}`)
console.log(diz({ motor, caminho, modelo, esforco, repetir, acertos, total, reprovados, chamadas }))
if (values.saida) writeFileSync(values.saida, JSON.stringify(registro, null, 2))
servidor?.closeAllConnections()
servidor?.close()
