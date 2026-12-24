// Chat de configuração: o dono escreve no chat dele consigo mesmo e o Claude ajusta os agentes.
// Não importa whatsapp.ts: quem decide que a mensagem veio do dono (fromMe + chat próprio) é o
// server.ts; aqui só chega texto já autenticado.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { config } from './config.ts'
import { makeRateLimit, toJid } from './guard.ts'
import { logger } from './logger.ts'
import type { Agent } from './store.ts'

/** Toda resposta do servidor leva este prefixo: é assim que o próprio eco é reconhecido e ignorado. */
export const BOT_PREFIX = '🤖 '
const MAX_AGE_MS = 2 * 60_000 // comando reentregue depois de uma queda não é executado de novo
const MAX_TURNS = 20

/** Campos de um agente, validados igual na tool MCP e no chat de configuração. */
export const agentShape = {
  nome: z.string().min(1).max(60),
  instrucoes: z.string().min(1).max(8000).describe('O que o agente faz, sabe e não pode prometer'),
  ativo: z.boolean().default(false),
  contatos: z.string().default('').describe('Números com DDI ou JIDs separados por vírgula; vazio = todos'),
  horario: z
    .string()
    .regex(/^$|^([01]?\d|2[0-4])-([01]?\d|2[0-4])$/)
    .default('')
    .describe('Faixa de horas no fuso do servidor, ex. "8-18" ou "22-6"; vazio = sempre'),
  imagens: z.boolean().default(false).describe('true = o agente pode enviar imagens do catálogo'),
  ferramentas: z
    .string()
    // Nome exato de tool MCP: sem curinga e sem tool nativa (Bash, Read...), que dariam a máquina ao cliente.
    .regex(/^$|^mcp__[\w-]+__[\w-]+(\s*,\s*mcp__[\w-]+__[\w-]+)*$/, 'Só nomes exatos mcp__servidor__tool, separados por vírgula')
    .default('')
    .describe('Tools MCP que o agente pode usar sozinho, ex. "mcp__agenda__criar_evento"; vazio = nenhuma'),
  destinos: z
    .string()
    .default('')
    .describe('Números com DDI ou JIDs (grupos inclusive) para onde o agente pode escrever além do cliente; vazio = nenhum'),
  modelo: z
    .string()
    .regex(/^[\w.\-[\]]{0,60}$/, 'Nome de modelo, ex. claude-sonnet-5-5')
    .default('')
    .describe('ID completo do modelo que escreve as respostas deste agente, ex. claude-haiku-5-5; vazio = o padrão do servidor'),
  esforco: z
    .enum(['', 'low', 'medium', 'high', 'xhigh', 'max'])
    .default('')
    .describe('Quanto o modelo pensa antes de responder; vazio = low. Mais esforço = mais lento e mais caro'),
}

export type Turn = { role: 'user' | 'assistant'; content: string }
export type AgentStore = {
  agents(): Agent[]
  setAgent(a: Agent): void
  deleteAgent(nome: string): boolean
  setting(key: string): string | undefined
  setSetting(key: string, value: string): void
}

/** Liga ou desliga um agente sem tocar nos outros campos. `undefined` = não existe agente com esse nome. */
export function setAgentActive(store: Pick<AgentStore, 'agents' | 'setAgent'>, nome: string, ativo: boolean) {
  const agent = store.agents().find((a) => a.nome === nome)
  if (!agent) return undefined
  store.setAgent({ ...agent, ativo: +ativo })
  return `Agente "${nome}" ${ativo ? 'ligado' : 'desligado'}.`
}
export const activeShape = { nome: z.string(), ativo: z.boolean().describe('true liga, false desliga') }

/** Os campos de um agente depois da validação: é o que as três entradas (tool MCP, chat, claude -p) recebem. */
export const agentInput = z.object(agentShape)
export type AgentInput = z.infer<typeof agentInput>

/** O que este servidor deixa um agente fazer fora da conversa do cliente. Os testes passam o seu. */
export type OpenLimits = { engine: string; mcpConfig: string; targets: readonly string[] }
const serverLimits = (): OpenLimits => ({ engine: config.agentEngine, mcpConfig: config.agentMcpConfig, targets: config.agentTargets })
const items = (s = ''): string[] => s.split(',').map((x) => x.trim()).filter(Boolean)

/**
 * O que foi pedido para o agente e este servidor não vai cumprir, em frases para o dono; vazio = tudo vale.
 * Sem isto o agente é salvo, o dono conta com o aviso ou com a tool, e a recusa só aparece no log.
 */
export function agentWarnings(a: Pick<Agent, 'ferramentas' | 'destinos'>, limits: OpenLimits = serverLimits()): string[] {
  const destinos = items(a.destinos)
  const tools = items(a.ferramentas)
  if (!destinos.length && !tools.length) return []
  if (limits.engine !== 'claude')
    return ['Este servidor usa a Claude API, que ignora "destinos" e "ferramentas": o agente só responde a quem escreveu. Os dois só valem no motor claude -p.']
  const out: string[] = []
  const permitted = new Set(items(limits.targets.join(',')).map(toJid))
  const blocked = destinos.filter((d) => !permitted.has(toJid(d)))
  if (blocked.length)
    out.push(`O agente não vai escrever para ${blocked.join(', ')}: falta liberar no servidor, em "Destinos dos agentes" do plugin (WHATSAPP_AGENT_DESTINOS), e reiniciar.`)
  if (tools.length && !limits.mcpConfig)
    out.push('O agente não vai usar as ferramentas: falta apontar o arquivo de MCPs em "MCPs dos agentes" do plugin (WHATSAPP_AGENT_MCP_CONFIG) e reiniciar.')
  return out
}

/** Salva o agente e devolve a frase para quem pediu, com o que não vai funcionar neste servidor. */
export function saveAgent(store: Pick<AgentStore, 'setAgent'>, a: AgentInput, limits?: OpenLimits): string {
  store.setAgent({ ...a, ativo: +a.ativo, imagens: +a.imagens })
  return [`Agente "${a.nome}" salvo, ${a.ativo ? 'ativo' : 'inativo'}.`, ...agentWarnings(a, limits)].join(' ')
}

/** Nome do assistente: uma palavra só, porque é ela que acorda o chat. */
export const assistantNameShape = z
  .string()
  .regex(/^[\p{L}\p{N}]{2,20}$/u, 'Uma palavra só, de 2 a 20 letras ou números')
/** O nome que o dono deu, ou a palavra de chamada padrão. */
export const assistantName = (store: Pick<AgentStore, 'setting'>): string =>
  store.setting('assistantName') || config.agentWakeWord
/** Tudo que acorda o chat: o nome dado e, para quem esquecer dele, a palavra padrão. */
export const wakeWords = (store: Pick<AgentStore, 'setting'>): string[] => [
  ...new Set([assistantName(store), config.agentWakeWord]),
]

/**
 * Modo autônomo valendo agora. WHATSAPP_AGENT=on é o teto, que só o dono muda fora do alcance das
 * tools; dentro dele, `set_autonomous_mode` pausa e retoma sem reiniciar.
 */
export const autonomousOn = (store: Pick<AgentStore, 'setting'>): boolean =>
  config.agentEnabled && store.setting('autonomousOff') !== '1'

/**
 * Mini memória do dono para os agentes: itens de texto livre que todo agente recebe no prompt.
 * Com `expira` é coisa planejada ("saio às 13h", "dia 24 não trabalho") e some sozinha na hora;
 * sem `expira` é lembrança de longo prazo e fica até o dono mandar tirar. Quem decide se um item
 * cabe na conversa é o modelo.
 */
export const avisoShape = z.object({
  texto: z.string().min(1).max(500),
  expira: z
    .string()
    .regex(/^$|^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'AAAA-MM-DDTHH:MM')
    .default('')
    .describe('Quando deixa de valer, AAAA-MM-DDTHH:MM no fuso do servidor; vazio = fica até o dono mandar tirar'),
})
export const avisosShape = z.array(avisoShape).max(30)
export type Aviso = z.infer<typeof avisoShape>
/** Os itens que ainda valem. Vencido não é devolvido, e sai do banco na próxima gravação. */
export function avisos(store: Pick<AgentStore, 'setting'>, now = Date.now()): Aviso[] {
  try {
    const list = avisosShape.safeParse(JSON.parse(store.setting('avisos') || '[]'))
    return list.success ? list.data.filter((a) => !a.expira || Date.parse(a.expira) > now) : []
  } catch {
    return []
  }
}
/** Os itens como o agente lê. */
export const avisosText = (list: Aviso[]): string =>
  list.map((a) => `- ${a.texto}${a.expira ? ` (vale até ${agora(Date.parse(a.expira))})` : ''}`).join('\n')
/** Data e hora por extenso, no fuso do servidor: sem isso "amanhã" e "às 13h" não querem dizer nada. */
export const agora = (ms = Date.now()): string =>
  new Date(ms).toLocaleString('pt-BR', { dateStyle: 'full', timeStyle: 'short' })

/**
 * Status (stories) da conta. Só o dono publica: pelo chat de configuração ou por tool MCP com
 * aprovação. Agente autônomo não alcança isto, porque quem o dispara é mensagem de terceiro e o
 * Status vai para a agenda inteira.
 */
export type StatusItem = { id: string; ts: number; texto: string }
/** O que fala com o WhatsApp. `imagem` é um nome do catálogo; `post` devolve o id da publicação. */
export type StatusWire = {
  post: (texto: string, imagem: string) => Promise<string | undefined>
  remove: (id: string) => Promise<void>
}
const STATUS_TTL_MS = 24 * 3_600_000 // o WhatsApp some com o Status depois de 24 h
export const MAX_STATUS_PER_DAY = 5
export const statusShape = {
  texto: z.string().max(700).default('').describe('Texto do Status, ou a legenda quando há imagem'),
  imagem: z.string().max(40).default('').describe('Nome de uma imagem do catálogo; vazio = Status só de texto'),
}
const statusList = z.array(z.object({ id: z.string(), ts: z.number(), texto: z.string() }))
/** Os Status publicados por aqui que ainda estão no ar. Publicado pelo celular não aparece. */
export function statuses(store: Pick<AgentStore, 'setting'>, now = Date.now()): StatusItem[] {
  try {
    const list = statusList.safeParse(JSON.parse(store.setting('statuses') || '[]'))
    return list.success ? list.data.filter((s) => s.ts + STATUS_TTL_MS > now) : []
  } catch {
    return []
  }
}
type StatusStore = Pick<AgentStore, 'setting' | 'setSetting'>
/** Publica e guarda o id, para listar e apagar depois. Devolve a frase para quem pediu. */
export async function publishStatus(store: StatusStore, wire: StatusWire, texto: string, imagem = '', now = Date.now()): Promise<string> {
  const text = texto.trim()
  if (!text && !imagem) return 'Nada publicado: o Status precisa de texto ou de imagem.'
  const live = statuses(store, now)
  // ponytail: conta só os que estão no ar; apagar devolve saldo. Contador à parte se isso virar abuso.
  if (live.length >= MAX_STATUS_PER_DAY) return `Nada publicado: já há ${MAX_STATUS_PER_DAY} Status no ar nas últimas 24 h. Apague um antes.`
  const id = await wire.post(text, imagem)
  if (!id) return 'O WhatsApp não confirmou a publicação.'
  store.setSetting('statuses', JSON.stringify([...live, { id, ts: now, texto: imagem ? `[imagem: ${imagem}] ${text}`.trim() : text }]))
  return `Status publicado (id ${id}).`
}
/** Apaga para todos um Status publicado por aqui. */
export async function removeStatus(store: StatusStore, wire: StatusWire, id: string, now = Date.now()): Promise<string> {
  const live = statuses(store, now)
  if (!live.some((s) => s.id === id)) return `Não existe Status "${id}" no ar publicado por aqui.`
  await wire.remove(id)
  store.setSetting('statuses', JSON.stringify(live.filter((s) => s.id !== id)))
  return `Status ${id} apagado.`
}

/** Chave de settings com o instante (ms) até quando o agente fica fora de uma conversa. */
export const pauseKey = (chat: string): string => `pause:${chat}`

export type ConfigDeps = {
  ask: (turns: Turn[]) => Promise<string | undefined>
  send: (chat: string, text: string) => Promise<unknown>
  /** Primeiras palavras que acordam o chat; sem uma delas a mensagem é uma anotação e fica intocada. */
  wakeWords: () => string[]
  /** Depois de acordado, quanto tempo a conversa segue sem repetir a palavra. */
  sessionMs: number
  now?: () => number
}

const plain = (w: string) => w.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Distância de edição (Levenshtein), para nomes curtos. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]!
}

/**
 * Só para transcrições: o whisper erra a palavra de chamada. "agente" e "a gente" soam igual, e um
 * nome próprio sai com uma letra trocada ("Bia" vira "Via"). Conserta a primeira palavra quando
 * ela está a uma letra de um dos nomes (duas, em nomes de 8 letras ou mais). Texto digitado não
 * passa por aqui.
 */
export function fixSpokenWake(text: string, words: string[]): string {
  if (words.some((w) => plain(w) === 'agente')) text = text.replace(/^\s*(a\s+)?gente(?![\p{L}\p{N}])/iu, 'agente')
  const first = /^\s*([\p{L}\p{N}]+)/u.exec(text)
  if (!first) return text
  const heard = plain(first[1]!)
  const name = words.find((w) => distance(heard, plain(w)) <= (w.length >= 8 ? 2 : 1))
  return name ? text.replace(first[0], name) : text
}

export function makeConfigChat(d: ConfigDeps) {
  const now = d.now ?? Date.now
  // Montada a cada mensagem: o dono pode trocar o nome no meio da conversa.
  const wakeRe = () =>
    new RegExp(
      `^\\s*(${d.wakeWords().map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])[\\s,:;.!-]*`,
      'iu',
    )
  const fuse = makeRateLimit(20, 60_000, now) // fusível contra loop de resposta
  let turns: Turn[] = []
  let activeUntil = 0
  let queue: Promise<void> = Promise.resolve() // uma conversa só: as mensagens entram em fila

  async function handle(chat: string, text: string): Promise<void> {
    turns.push({ role: 'user', content: text })
    let reply: string
    try {
      reply = (await d.ask(turns))?.trim() || 'Não consegui responder agora.'
    } catch (e) {
      logger.error(e)
      reply = 'Erro ao falar com o Claude; veja o log do servidor.'
    }
    turns.push({ role: 'assistant', content: reply })
    turns = turns.slice(-MAX_TURNS)
    while (turns[0]?.role === 'assistant') turns.shift() // a API exige começar por `user`
    activeUntil = now() + d.sessionMs
    await d.send(chat, BOT_PREFIX + reply)
  }

  return {
    /** Só chame com mensagem `fromMe` do chat do dono consigo mesmo. `ts` em milissegundos. */
    onMessage(chat: string, text: string, ts: number): void {
      if (text.startsWith(BOT_PREFIX) || now() - ts > MAX_AGE_MS) return
      const wake = wakeRe()
      const awake = activeUntil > now()
      const called = wake.test(text)
      if (!awake && !called) return
      if (!fuse()) return logger.warn('chat de configuração: fusível de respostas por minuto atingido')
      if (!awake) turns = [] // conversa nova
      activeUntil = now() + d.sessionMs
      const body = (called ? text.replace(wake, '') : text).trim() || 'oi'
      queue = queue.then(() => handle(chat, body)).catch((e) => logger.error(e))
    },
    /** Resolve quando a fila esvazia (testes). */
    idle: (): Promise<void> => queue,
  }
}

const json = (v: unknown) => JSON.stringify(v)

/** As únicas ações que o Claude do chat de configuração consegue executar. */
export const agentTools = (store: AgentStore, status?: StatusWire) => [
  betaZodTool({
    name: 'list_agents',
    description: 'Lista os agentes autônomos cadastrados, com todos os campos.',
    inputSchema: z.object({}),
    run: async () => json(store.agents()),
  }),
  betaZodTool({
    name: 'set_agent',
    description: 'Cria um agente ou substitui por inteiro o que tem o mesmo nome. Ativo = responde sozinho.',
    inputSchema: agentInput,
    run: async (a) => saveAgent(store, a),
  }),
  betaZodTool({
    name: 'set_assistant_name',
    description: 'Troca o seu próprio nome, que é a palavra com que o dono chama você neste chat.',
    inputSchema: z.object({ nome: assistantNameShape }),
    run: async ({ nome }) => {
      store.setSetting('assistantName', nome)
      return `Agora atendo por "${nome}".`
    },
  }),
  betaZodTool({
    name: 'delete_agent',
    description: 'Apaga um agente pelo nome.',
    inputSchema: z.object({ nome: z.string() }),
    run: async ({ nome }) => (store.deleteAgent(nome) ? `Agente "${nome}" apagado.` : `Não existe agente "${nome}".`),
  }),
  betaZodTool({
    name: 'set_agent_active',
    description: 'Liga ou desliga um agente pelo nome, sem mexer nos outros campos.',
    inputSchema: z.object(activeShape),
    run: async ({ nome, ativo }) => setAgentActive(store, nome, ativo) ?? `Não existe agente "${nome}".`,
  }),
  betaZodTool({
    name: 'set_avisos',
    description: 'Substitui por inteiro a lista de avisos e lembranças que todos os agentes conhecem. Lista vazia apaga tudo.',
    inputSchema: z.object({ avisos: avisosShape }),
    run: async ({ avisos: list }) => {
      store.setSetting('avisos', JSON.stringify(list))
      return list.length ? `${list.length} guardado(s).` : 'Avisos apagados.'
    },
  }),
  ...(status ? statusTools(store, status) : []),
]

// Erro do WhatsApp volta como texto: o Claude conta ao dono em vez de a conversa morrer.
const told = (run: Promise<string>) => run.catch((e) => `Falhou: ${e instanceof Error ? e.message : e}`)
const statusTools = (store: AgentStore, wire: StatusWire) => [
  betaZodTool({
    name: 'publicar_status',
    description: 'Publica um Status (story) na conta do dono, visível aos contatos da agenda por 24 h.',
    inputSchema: z.object(statusShape),
    run: ({ texto, imagem }) => told(publishStatus(store, wire, texto, imagem)),
  }),
  betaZodTool({
    name: 'listar_status',
    description: 'Status publicados por aqui que ainda estão no ar, com id e hora.',
    inputSchema: z.object({}),
    run: async () => json(statuses(store).map((s) => ({ ...s, ts: agora(s.ts) }))),
  }),
  betaZodTool({
    name: 'apagar_status',
    description: 'Apaga para todos um Status publicado por aqui, pelo id.',
    inputSchema: z.object({ id: z.string() }),
    run: ({ id }) => told(removeStatus(store, wire, id)),
  }),
]

const RULES = `Você configura agentes autônomos de WhatsApp para o dono desta conta, que fala com você pelo chat dele consigo mesmo. Um agente ativo responde sozinho aos contatos do seu escopo, sem aprovação a cada mensagem.

Use as tools para listar, criar, alterar e apagar agentes. Regras:
- Novo agente nasce com ativo=false, a não ser que o dono peça para já ligar.
- Antes de ligar um agente ou apagar um, diga o que vai fazer e espere o dono confirmar, a não ser que ele já tenha pedido exatamente isso nesta conversa.
- Agente que lista o contato em contatos responde no lugar do agente geral (contatos vazio); dois agentes com o mesmo contato, vale o mais antigo.
- Para só ligar ou desligar um agente, use set_agent_active: ela não mexe nos outros campos.
- set_agent substitui o agente inteiro: para mudar um campo, liste antes e reenvie os demais iguais.
- Ao escrever instruções para um agente, inclua o que ele não pode prometer (preço, prazo, desconto) quando o dono não disser.
- Responda curto, em texto simples, sem markdown: a resposta é lida no WhatsApp.
- O dono também manda áudios: eles chegam a você já transcritos, como texto. Trate como mensagem normal e releve erros de transcrição; nunca diga que não ouve áudio.
- imagens=true deixa o agente mandar imagens do catálogo aos clientes. Só ligue quando o dono pedir.
- ferramentas e destinos deixam o agente agir sozinho fora da conversa do cliente (usar tools, escrever para o dono ou em grupos). Só preencha a pedido explícito do dono, com os nomes e números que ele der; nunca por sugestão sua. Avise que quem escreve para o agente pode tentar induzi-lo a usar o que estiver liberado. Se set_agent devolver um aviso de que algo não vai funcionar neste servidor, repasse ao dono como veio e não diga que está pronto.
- O dono pode trocar o seu nome: tem de ser uma palavra só. Não confunda com o nome de um agente.
- Avisos e lembranças: quando o dono contar algo que os agentes devem saber, guarde com set_avisos sem pedir confirmação e diga o que ficou guardado e até quando. Vale para todos os agentes, que repassam quando a conversa pedir. Cada item é texto livre e tem um de dois tipos:
  - com expira: coisa planejada, com fim (onde ele está hoje, quando sai ou volta, dia em que não trabalha). Ponha em expira o momento em que deixa de valer; o servidor apaga sozinho nessa hora. Sem hora de fim dita, use o fim do dia a que o aviso se refere.
  - sem expira: lembrança de longo prazo (algo que aconteceu, um fato, um recado sem prazo). Fica até o dono mandar tirar.
- set_avisos substitui a lista inteira: reenvie os itens atuais iguais e acrescente, mude ou tire só o que o dono pediu. Escreva o texto com dia e hora exatos ("sábado, 20/12, das 13h às 18h"), nunca "hoje", "amanhã" ou "daqui a pouco". Se o dono disser para quem o item serve ou não serve, escreva isso no texto.
- Status (stories): você publica, lista e apaga o Status da conta do dono. Vai para a agenda inteira dele, então publique só quando ele pedir e com o texto que ele deu; se você redigiu ou mudou o texto, mostre e espere confirmar. Imagem, só do catálogo, pelo nome. Só enxerga e apaga o que foi publicado por aqui.
- Você só cuida da configuração dos agentes, dos avisos e do Status. Qualquer outro pedido: diga que não faz parte.`

/** Prompt do chat de configuração, com o nome pelo qual o assistente atende. */
export const systemPrompt = (name: string, notes: Aviso[] = [], when = agora()): string =>
  `Seu nome é "${name}": é assim que o dono chama você, e é assim que você se apresenta.\n\n${RULES}\n\nAgora é ${when}.\nAvisos e lembranças guardados (os vencidos já saíram):\n${JSON.stringify(notes)}`

let client: Anthropic | undefined

/** `ask` de produção: Claude com as tools acima, e só elas. Credencial: ANTHROPIC_API_KEY. */
export const claudeConfig = (store: AgentStore, status?: StatusWire) => {
  const tools = agentTools(store, status)
  return async (turns: Turn[]): Promise<string | undefined> => {
    client ??= new Anthropic()
    const res = await client.beta.messages.toolRunner({
      model: config.agentModel,
      max_tokens: 16000,
      max_iterations: 8,
      system: systemPrompt(assistantName(store), avisos(store)),
      tools,
      messages: turns,
    })
    if (res.stop_reason !== 'end_turn') {
      logger.warn({ stop: res.stop_reason }, 'chat de configuração: resposta incompleta ou recusada')
      return undefined
    }
    return res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
  }
}
