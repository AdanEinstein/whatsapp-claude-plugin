// Chat de configuração: o dono escreve no chat dele consigo mesmo e o Claude ajusta os agentes.
// Não importa whatsapp.ts: quem decide que a mensagem veio do dono (fromMe + chat próprio) é o
// server.ts; aqui só chega texto já autenticado.
import { createHash, randomUUID } from 'node:crypto'
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { serverInfo } from './brand.ts'
import { config } from './config.ts'
import { explainEngineError, PreviewRefused } from './errors.ts'
import { COMO, makeRateLimit, toJid } from './guard.ts'
import { anthropic } from './llm.ts'
import { logger } from './logger.ts'
import { checkSetting, describeSettings, E_CAMINHO, readSetting, saveSettings, SETTING_KEYS, SETTINGS, settingValue, voiceServerRefusal, writeSetting, type Setting, type SettingKey } from './settings.ts'
import { shownTtsUrl, voiceOn } from './voice.ts'
import type { Preview, TestTurn, WriteResult } from './agent.ts'
import { API_KEY, HIDDEN_KEY, mcpToolName, type Agent } from './store.ts'

/** Toda resposta do servidor leva este prefixo: é assim que o próprio eco é reconhecido e ignorado. */
export const BOT_PREFIX = '🤖 '
const MAX_AGE_MS = 2 * 60_000 // comando reentregue depois de uma queda não é executado de novo
const MAX_TURNS = 20

// Os validadores de cada campo, sem padrão: a alteração parcial usa estes, para um campo omitido não voltar
// ao padrão (no zod 4 o padrão vale até dentro de um campo opcional, então `partial` não serve).
const agentFields = {
  nome: z.string().min(1).max(60),
  instrucoes: z.string().min(1).max(8000).describe('O que o agente faz, sabe e não pode prometer'),
  ativo: z.boolean(),
  contatos: z.string().describe('Números com DDI ou JIDs separados por vírgula; vazio = todos'),
  horario: z
    .string()
    .regex(/^$|^([01]?\d|2[0-4])-([01]?\d|2[0-4])$/)
    .describe('Faixa de horas no fuso do servidor, ex. "8-18" ou "22-6"; vazio = sempre'),
  imagens: z.boolean().describe('true = o agente pode enviar imagens do catálogo'),
  ferramentas: z
    .string()
    // Nome exato de tool MCP: sem curinga e sem tool nativa (Bash, Read...), que dariam a máquina ao cliente.
    .regex(/^$|^mcp__[\w-]+__[\w-]+(\s*,\s*mcp__[\w-]+__[\w-]+)*$/, 'Só nomes exatos mcp__servidor__tool, separados por vírgula')
    .describe('Tools MCP que o agente pode usar sozinho, ex. "mcp__agenda__criar_evento"; vazio = nenhuma'),
  destinos: z
    .string()
    .describe('Números com DDI ou JIDs (grupos inclusive) para onde o agente pode escrever além do cliente; vazio = nenhum'),
  modelo: z
    .string()
    .regex(/^[\w.\-[\]]{0,60}$/, 'Nome de modelo, ex. claude-sonnet-5-5')
    .describe('ID completo do modelo que escreve as respostas deste agente, ex. claude-haiku-5-5; vazio = o padrão do servidor'),
  esforco: z
    .enum(['', 'low', 'medium', 'high', 'xhigh', 'max'])
    .describe('Quanto o modelo pensa antes de responder; vazio = low. Mais esforço = mais lento e mais caro'),
  silencioso: z
    .boolean()
    .describe('true = o agente só observa: nunca responde ao contato; o que ele faz é avisar nos destinos. Omitido = fica como está (agente novo: false)'),
  entregas: z
    .string()
    .regex(new RegExp(`^$|^(${COMO.join('|')})(\\s*,\\s*(${COMO.join('|')}))*$`), 'Só texto, documento, imagem ou audio, separados por vírgula')
    .describe('Como o agente pode entregar ao cliente um arquivo que uma ferramenta devolveu: texto, documento, imagem, audio, separados por vírgula; vazio = não entrega. Só a pedido explícito do dono'),
}

// A descrição repetida no invólucro mantém o esquema de `set_agent` igual, byte a byte.
const described = <T extends z.ZodType>(wrapped: T, field: z.ZodType): T => wrapped.describe(field.description!)

/** Campos de um agente, validados igual na tool MCP e no chat de configuração. */
export const agentShape = {
  nome: agentFields.nome,
  instrucoes: agentFields.instrucoes,
  ativo: agentFields.ativo.default(false),
  contatos: described(agentFields.contatos.default(''), agentFields.contatos),
  horario: described(agentFields.horario.default(''), agentFields.horario),
  imagens: described(agentFields.imagens.default(false), agentFields.imagens),
  ferramentas: described(agentFields.ferramentas.default(''), agentFields.ferramentas),
  destinos: described(agentFields.destinos.default(''), agentFields.destinos),
  modelo: described(agentFields.modelo.default(''), agentFields.modelo),
  esforco: described(agentFields.esforco.default(''), agentFields.esforco),
  // Sem default de propósito: omitido, vale o que já estava gravado. Com default `false`, quem regravasse um
  // agente silencioso sem repetir o campo faria o observador começar a responder ao contato.
  silencioso: described(agentFields.silencioso.optional(), agentFields.silencioso),
  // Com default, ao contrário do de cima: aqui o lado seguro é o vazio, e regravar o agente sem o campo desliga a entrega.
  entregas: described(agentFields.entregas.default(''), agentFields.entregas),
}

/** Só `nome` é obrigatório; cada outro campo, se vier, substitui o gravado. */
export const agentPatchShape = {
  nome: agentFields.nome,
  instrucoes: agentFields.instrucoes.optional(),
  ativo: agentFields.ativo.optional(),
  contatos: agentFields.contatos
    .describe(`${agentFields.contatos.description}. Cuidado: texto vazio faz o agente atender TODOS; omita o campo para não mexer`)
    .optional(),
  horario: agentFields.horario.optional(),
  imagens: agentFields.imagens.optional(),
  ferramentas: agentFields.ferramentas.optional(),
  destinos: agentFields.destinos.optional(),
  modelo: agentFields.modelo.optional(),
  esforco: agentFields.esforco.optional(),
  silencioso: agentFields.silencioso.optional(),
  entregas: agentFields.entregas.optional(),
}

export type Turn = { role: 'user' | 'assistant'; content: string }
export type AgentStore = {
  agents(): Agent[]
  setAgent(a: Agent): void
  deleteAgent(nome: string): boolean
  setting(key: string): string | undefined
  setSetting(key: string, value: string): void
  deleteSetting(key: string): void
  /** Ferramentas MCP liberadas no servidor. Ausente = nenhuma. */
  allowedMcpTools?(): { servidor: string; ferramenta: string }[]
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
export type OpenLimits = {
  engine: string
  /** Nomes `mcp__servidor__tool` liberados no servidor. */
  tools: readonly string[]
  targets: readonly string[]
  /** Servidor por sessão (`--stdio`): sem o portão MCP, ferramenta nenhuma funciona. */
  stdio?: boolean
}
const items = (s = ''): string[] => s.split(',').map((x) => x.trim()).filter(Boolean)

/**
 * Destinos que o dono liberou pelo chat de configuração, depois de uma mensagem de teste. Somam-se aos de
 * WHATSAPP_AGENT_DESTINOS. Só `approveTarget` grava aqui, e ela só aceita grupo do dono ou o número dele.
 */
export function approvedTargets(store: Pick<AgentStore, 'setting'>): string[] {
  try {
    const list = z.array(z.string()).safeParse(JSON.parse(store.setting('approvedTargets') || '[]'))
    return list.success ? list.data : []
  } catch {
    return []
  }
}
/** Tudo para onde um agente pode escrever além do cliente: a lista do servidor e o que o dono liberou no chat. */
export const serverTargets = (store: Pick<AgentStore, 'setting'>): string[] => [...config.agentTargets, ...approvedTargets(store)]
/** Os limites deste servidor. Com `store`, inclui os destinos liberados no chat. */
export const serverLimits = (store?: Pick<AgentStore, 'setting' | 'allowedMcpTools'>): OpenLimits => ({
  engine: config.agentEngine,
  tools: (store?.allowedMcpTools?.() ?? []).map((t) => mcpToolName(t.servidor, t.ferramenta)),
  targets: store ? serverTargets(store) : config.agentTargets,
  stdio: config.stdio,
})

/**
 * O que foi pedido para o agente e este servidor não vai cumprir, em frases para o dono; vazio = tudo vale.
 * Sem isto o agente é salvo, o dono conta com o aviso ou com a tool, e a recusa só aparece no log.
 */
export function agentWarnings(
  a: { ferramentas?: string; destinos?: string; silencioso?: number | boolean },
  limits: OpenLimits = serverLimits(),
  /** O destino deste agente ainda vai ser confirmado com o dono: os avisos sobre destino seriam prematuros. */
  targetPending = false,
): string[] {
  const destinos = targetPending ? [] : items(a.destinos)
  const tools = items(a.ferramentas)
  // Silencioso sem destino que funcione não responde nem avisa: o dono acharia que está sendo cuidado.
  const mute =
    a.silencioso && !targetPending ? ['Agente silencioso sem destino que funcione: ele não responde ao contato e também não avisa ninguém.'] : []
  if (!destinos.length && !tools.length) return mute
  if (limits.engine !== 'claude')
    return ['Este servidor usa a Claude API, que ignora "destinos" e "ferramentas": o agente só responde a quem escreveu. Os dois só valem no motor claude -p.', ...mute]
  const out: string[] = []
  const permitted = new Set(items(limits.targets.join(',')).map(toJid))
  const blocked = destinos.filter((d) => !permitted.has(toJid(d)))
  if (blocked.length)
    out.push(
      `O agente não vai escrever para ${blocked.join(', ')}: falta liberar. Grupo seu ou o seu número: peça no chat com você mesmo ("agente, libera o grupo tal para o agente tal"). Outro número: ajuste "Destinos dos agentes" (WHATSAPP_AGENT_DESTINOS), no painel ou pelo comando \`ajuste\`; vale na hora.`,
    )
  const missing = tools.filter((t) => !limits.tools.includes(t))
  if (tools.length && limits.stdio) out.push('O agente não vai usar as ferramentas: elas só funcionam no servidor único por HTTP, e este roda com --stdio.')
  else if (missing.length) out.push(`O agente não vai usar ${missing.join(', ')}: falta liberar no painel, em Ferramentas.`)
  if (blocked.length === destinos.length) out.push(...mute)
  return out
}

/** Salva o agente e devolve a frase para quem pediu, com o que não vai funcionar neste servidor. */
export function saveAgent(
  store: Pick<AgentStore, 'agents' | 'setAgent' | 'setting' | 'allowedMcpTools'>,
  a: AgentInput,
  limits: OpenLimits = serverLimits(store),
  targetPending = false,
): string {
  // `silencioso` omitido mantém o que estava gravado: a omissão nunca pode pôr um observador para falar.
  const silencioso = +(a.silencioso ?? !!store.agents().find((x) => x.nome === a.nome)?.silencioso)
  store.setAgent({ ...a, ativo: +a.ativo, imagens: +a.imagens, silencioso })
  return [`Agente "${a.nome}" salvo, ${a.ativo ? 'ativo' : 'inativo'}.`, ...agentWarnings({ ...a, silencioso }, limits, targetPending)].join(' ')
}

/**
 * Muda só os campos que vieram; os outros ficam como estão no banco. `undefined` = não existe agente com esse nome.
 * Junta o gravado com o pedido e valida o agente inteiro: nenhum padrão entra, porque nenhum campo falta.
 */
export function updateAgent(
  store: Pick<AgentStore, 'agents' | 'setAgent' | 'setting' | 'allowedMcpTools'>,
  patch: z.infer<z.ZodObject<typeof agentPatchShape>>,
  limits: OpenLimits = serverLimits(store),
): string | undefined {
  const saved = store.agents().find((a) => a.nome === patch.nome)
  if (!saved) return undefined
  const current = {
    ...saved,
    ativo: !!saved.ativo,
    imagens: !!saved.imagens,
    silencioso: !!saved.silencioso,
    ferramentas: saved.ferramentas ?? '',
    destinos: saved.destinos ?? '',
    modelo: saved.modelo ?? '',
    esforco: saved.esforco ?? '',
    entregas: saved.entregas ?? '',
  }
  const changes = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
  return saveAgent(store, agentInput.parse({ ...current, ...changes }), limits)
}

/**
 * Um grupo de que a conta participa. `nome` é texto de terceiros: dado, nunca instrução. `criadoEm` (segundos)
 * e `criadoPorMim` ajudam o dono a distinguir o grupo dele de um homônimo em que alguém o colocou. Quem cria um
 * grupo escolhe o nome, quem entra e quem administra; só não consegue fazer o grupo ter sido criado pelo dono.
 */
export type GroupInfo = { jid: string; nome: string; participantes: number; soAdminsEscrevem: boolean; criadoEm?: number; criadoPorMim?: boolean }

// "grupo de avisos" tem de achar "Avisos": o dono fala assim, o nome do grupo raramente tem essas palavras.
const FILLER = new Set(['grupo', 'o', 'a', 'os', 'as', 'de', 'do', 'da', 'dos', 'das'])
const squash = (s: string) => plain(s).trim().replace(/\s+/g, ' ')
/** O nome é exatamente o que foi dito, a menos de acento, maiúscula e espaços? */
const sameName = (nome: string, busca: string) => squash(nome) === squash(busca)

/** Grupos cujo nome contém todas as palavras de `busca`, sem diferenciar acento nem maiúscula; nome exato primeiro. */
export function matchGroups(groups: GroupInfo[], busca: string, limit = 8): GroupInfo[] {
  const all = plain(busca).split(/\s+/).filter(Boolean)
  const words = all.filter((w) => !FILLER.has(w))
  const wanted = words.length ? words : all
  const query = wanted.join(' ')
  if (query.length < 2) return [] // busca vazia casaria com todos os grupos
  // Primeiro o nome dito por inteiro ("Casa de Praia"), depois o nome sem as palavras de enchimento, depois o resto:
  // o grupo pedido não pode ficar de fora do corte por causa de vizinhos parecidos.
  const rank = (g: GroupInfo) => {
    const name = squash(g.nome)
    return sameName(g.nome, busca) ? 0 : name === query ? 1 : name.startsWith(query) ? 2 : 3
  }
  return groups
    .filter((g) => wanted.every((w) => plain(g.nome).includes(w)))
    .sort((a, b) => rank(a) - rank(b) || a.nome.localeCompare(b.nome))
    .slice(0, limit)
}

/** O que fala com o WhatsApp para liberar um destino. */
export type TargetWire = {
  groups: () => Promise<GroupInfo[]>
  /** Envia a mensagem de teste; rejeita se não conseguir escrever no destino. */
  send: (jid: string, text: string) => Promise<unknown>
  /** O JID da própria conta, quando conectada: o dono pode ser avisado no próprio número. */
  self: () => string | undefined
}
export const findShape = {
  busca: z.string().min(2).max(60).describe('O nome do grupo como o dono falou, ex. "avisos"; ou "eu", para o próprio número dele'),
  agente: z.string().max(60).default('').describe('Nome do agente que vai avisar nesse destino; vazio = só libera o destino'),
}
type TargetStore = Pick<AgentStore, 'agents' | 'setAgent' | 'setting' | 'setSetting' | 'allowedMcpTools'>

/**
 * Libera um destino para os agentes, a pedido do dono no chat de configuração: manda uma mensagem de teste e,
 * se ela sair, grava o destino como liberado e, com `agente`, também nos `destinos` dele. Só aceita grupo de
 * que a conta participa ou o próprio número: por aqui nunca se aponta um agente para o número de um estranho.
 */
export async function approveTarget(store: TargetStore, wire: TargetWire, destino: string, agente = ''): Promise<string> {
  const self = wire.self()
  const own = !!self && (plain(destino).trim() === 'eu' || toJid(destino) === self)
  const group = own ? undefined : (await wire.groups()).find((g) => g.jid === destino.trim())
  if (!group && !own)
    return 'Só libero por aqui um grupo de que você participa ou o seu próprio número. Outro número continua pela configuração do plugin (WHATSAPP_AGENT_DESTINOS).'
  const jid = group ? group.jid : self!
  const where = group ? `no grupo "${group.nome}"` : 'no seu número'
  const agent = agente ? store.agents().find((a) => a.nome === agente) : undefined
  if (agente && !agent) return `Não existe agente "${agente}". Nada foi liberado.`
  try {
    await wire.send(jid, `${BOT_PREFIX}Teste: os avisos${agent ? ` do agente "${agent.nome}"` : ''} vão chegar aqui.`)
  } catch (e) {
    return `Não consegui escrever ${where}: ${e instanceof Error ? e.message : e}. Nada foi liberado.`
  }
  store.setSetting('approvedTargets', JSON.stringify([...new Set([...approvedTargets(store), jid])]))
  if (!agent) return `Mensagem de teste enviada ${where}. Destino liberado.`
  // Relido depois do envio: o agente pode ter sido alterado ou apagado enquanto a mensagem de teste saía.
  const current = store.agents().find((a) => a.nome === agent.nome)
  if (!current) return `Mensagem de teste enviada ${where}. Destino liberado, mas o agente "${agent.nome}" não existe mais.`
  const updated = { ...current, destinos: [...new Set([...items(current.destinos).map(toJid), jid])].join(',') }
  store.setAgent(updated)
  return [`Mensagem de teste enviada ${where}. Destino liberado e gravado no agente "${agent.nome}".`, ...agentWarnings(updated, serverLimits(store))].join(' ')
}

/** Tira um destino dos liberados no chat e dos agentes que o usavam. O que está em WHATSAPP_AGENT_DESTINOS não muda por aqui. */
export function revokeTarget(store: TargetStore, destino: string): string {
  const jid = toJid(destino)
  const before = approvedTargets(store)
  store.setSetting('approvedTargets', JSON.stringify(before.filter((t) => t !== jid)))
  const users = store.agents().filter((a) => items(a.destinos).map(toJid).includes(jid))
  for (const a of users) store.setAgent({ ...a, destinos: items(a.destinos).filter((d) => toJid(d) !== jid).join(',') })
  if (!before.includes(jid) && !users.length) return `O destino ${jid} não estava liberado por aqui.`
  return `Destino ${jid} revogado${users.length ? ` e tirado de: ${users.map((a) => a.nome).join(', ')}` : ''}.`
}

/** Revoga pelo nome que o dono disse ("eu" = o próprio número). Só age quando um único destino liberado casa. */
export async function revokeTargetByName(store: TargetStore, wire: TargetWire, busca: string): Promise<string> {
  const self = wire.self()
  if (self && OWN.has(plain(busca).trim())) return revokeTarget(store, self)
  // Pelo identificador (como aparece em listar_destinos) sempre dá: cobre grupo de que o dono já saiu e homônimos.
  // Só o que tem cara de identificador: um grupo pode se chamar "Loja @ Centro".
  if (/@(g\.us|s\.whatsapp\.net|lid)$/.test(busca.trim())) return revokeTarget(store, busca)
  const approved = new Set(approvedTargets(store))
  const hits = matchGroups((await wire.groups()).filter((g) => approved.has(g.jid)), busca)
  const exact = hits.filter((g) => sameName(g.nome, busca))
  const one = exact.length === 1 ? exact[0] : hits.length === 1 ? hits[0] : undefined
  if (one) return revokeTarget(store, one.jid)
  return hits.length
    ? `Há ${hits.length} destinos liberados com esse nome; use o identificador de listar_destinos.`
    : 'Nenhum destino liberado tem esse nome. Se o dono saiu do grupo, use o identificador de listar_destinos.'
}

/*
 * Liberar um destino pelo nome, em dois passos que o servidor controla. O modelo do chat de configuração só
 * repassa o que o dono disse (`findTarget`); quem procura o grupo, escreve a pergunta e confere a resposta é
 * o servidor. O nome de um grupo é texto de terceiros (qualquer um pode pôr o dono num grupo com o nome que
 * quiser): ele nunca entra no prompt, e um "sim" só vale se veio do dono em resposta à pergunta do servidor.
 */
const OWN = new Set(['eu', 'mim', 'meu numero', 'meu proprio numero'])
const MAX_OPTIONS = 5
/** Como o grupo aparece na pergunta ao dono: o nome e o que ajuda a reconhecê-lo (tamanho, quando e por quem foi criado). */
const groupLabel = (g: GroupInfo): string =>
  `o grupo "${g.nome}" (${[
    `${g.participantes} participantes`,
    ...(g.criadoEm ? [`criado em ${new Date(g.criadoEm * 1000).toLocaleDateString('pt-BR')}${g.criadoPorMim ? ' por você' : ''}`] : g.criadoPorMim ? ['criado por você'] : []),
    ...(g.soAdminsEscrevem ? ['só administradores escrevem'] : []),
  ].join(', ')})`
const PENDING_TTL_MS = 5 * 60_000 // pergunta sem resposta caduca: um "sim" de outra conversa não libera nada
const pendingShape = z.object({
  /** Identifica esta pergunta: um "sim" só vale para a pergunta que foi de fato entregue ao dono. */
  id: z.string(),
  at: z.number(),
  agente: z.string(),
  /** Observação que o servidor acrescenta à pergunta (ex.: há outros grupos de nome parecido). */
  aviso: z.string(),
  perguntou: z.boolean(),
  opcoes: z.array(z.object({ jid: z.string(), rotulo: z.string() })).min(1),
})
type Pending = z.infer<typeof pendingShape>
function pendingTarget(store: Pick<AgentStore, 'setting'>, now: number): Pending | undefined {
  try {
    const p = pendingShape.safeParse(JSON.parse(store.setting('pendingTarget') || 'null'))
    return p.success && now - p.data.at < PENDING_TTL_MS ? p.data : undefined
  } catch {
    return undefined
  }
}
/** Há um destino à espera da resposta do dono? */
export const hasPendingTarget = (store: Pick<AgentStore, 'setting'>, now = Date.now()): boolean => !!pendingTarget(store, now)

/**
 * Passo 1: procura o destino pelo que o dono disse e deixa a pergunta pronta para o servidor fazer.
 * O texto devolvido vai para o modelo e nunca traz o nome de um grupo.
 */
export async function findTarget(store: TargetStore, wire: TargetWire, busca: string, agente = '', now = Date.now()): Promise<string> {
  store.setSetting('pendingTarget', '')
  if (agente && !store.agents().some((a) => a.nome === agente)) return `Não existe agente "${agente}". Crie o agente antes de liberar um destino para ele.`
  const self = wire.self()
  const own = OWN.has(plain(busca).trim())
  if (own && !self) return 'O WhatsApp não está conectado: não dá para liberar o número do dono agora.'
  // Nunca uma lista cortada: ela esconderia o grupo certo atrás de homônimos que um terceiro pode criar. Passou do
  // teto, valem só os de nome exatamente igual ao que o dono disse; se nem assim couber, ele precisa ser mais específico.
  const all = own ? [] : matchGroups(await wire.groups(), busca, Infinity)
  const exact = all.filter((g) => sameName(g.nome, busca))
  const found = all.length <= MAX_OPTIONS ? all : exact
  if (!own && all.length > MAX_OPTIONS && (!exact.length || exact.length > MAX_OPTIONS))
    return `${all.length} grupos do dono casam com esse nome, e não dá para saber qual é. Peça a ele o nome completo, como aparece no WhatsApp.`
  const aviso = found.length < all.length ? ` Há mais ${all.length - found.length} grupo(s) de nome parecido, que não listei.` : ''
  const opcoes = own ? [{ jid: self!, rotulo: 'o seu próprio número' }] : found.map((g) => ({ jid: g.jid, rotulo: groupLabel(g) }))
  if (!opcoes.length) return 'Nenhum grupo do dono tem esse nome. Peça a ele o nome como aparece no WhatsApp.'
  store.setSetting('pendingSetting', '') // uma pergunta do servidor por vez
  store.setSetting('pendingTarget', JSON.stringify({ id: randomUUID(), at: now, agente, aviso, perguntou: false, opcoes } satisfies Pending))
  return `Achei ${opcoes.length} destino(s) possível(is). O servidor pergunta ao dono qual é e, com o sim dele, manda a mensagem de teste e libera. Diga só que a pergunta de confirmação vem a seguir; não diga que já liberou.`
}

/** A pergunta de confirmação, escrita pelo servidor e feita uma vez só. */
export function targetQuestion(store: Pick<AgentStore, 'setting' | 'setSetting'>, now = Date.now()): string | undefined {
  const p = pendingTarget(store, now)
  if (!p || p.perguntou) return undefined
  store.setSetting('pendingTarget', JSON.stringify({ ...p, perguntou: true } satisfies Pending))
  const para = p.agente ? ` para o agente "${p.agente}"` : ''
  if (p.opcoes.length > 1)
    return `Achei ${p.opcoes.length} grupos com esse nome:\n${p.opcoes.map((o, i) => `${i + 1}) ${o.rotulo}`).join('\n')}\nResponda com o número do certo: eu mando uma mensagem de teste nele e libero${para}.${p.aviso}`
  return `Achei ${p.opcoes[0]!.rotulo}. É esse? Responda "sim": eu mando uma mensagem de teste nele e libero${para}.${p.aviso}`
}

/** Junta à resposta do modelo a pergunta do servidor, se houver: o dono lê as duas, o modelo lembra só a dele. */
export function withTargetQuestion(store: Pick<AgentStore, 'setting' | 'setSetting'>, reply: string): string | Said {
  const question = targetQuestion(store)
  const id = question ? pendingTarget(store, Date.now())?.id : undefined
  return question && id
    ? { say: `${reply}\n\n${question}`, remember: `${reply}\n\n(o servidor perguntou ao dono qual é o destino)`, asks: id }
    : reply
}

// Só o que não deixa dúvida: "ok", "pode" e "isso" o dono também diz ao assistente por outros motivos.
const YES = /^(sim|sim e esse|e esse|e esse mesmo|isso mesmo|confirmo|libera|pode liberar)$/
const NO = /^(nao|n|cancela|cancelar|deixa|deixa pra la|nenhum|nenhum deles)$/

/**
 * Passo 2: a mensagem do dono logo depois da pergunta. Um sim (ou o número da opção) manda o teste e libera;
 * devolve o que dizer a ele. Qualquer outra coisa encerra a pergunta e devolve undefined: a mensagem segue
 * para o assistente, e nada fica à espera de um "sim" futuro. Quem garante que a mensagem chegou depois de
 * a pergunta ter sido entregue é quem chama (`makeConfigChat`).
 */
export async function answerTarget(
  store: TargetStore,
  wire: TargetWire,
  text: string,
  /** A pergunta que foi entregue ao dono. Se a pendência já é outra (uma busca nova trocou o grupo), a resposta não vale. */
  token?: string,
  now = Date.now(),
): Promise<string | Said | undefined> {
  const p = pendingTarget(store, now)
  if (!p?.perguntou || (token !== undefined && p.id !== token)) return undefined
  store.setSetting('pendingTarget', '')
  const said = plain(text).trim().replace(/[\s.!]+$/, '')
  if (NO.test(said)) {
    // Sem o destino, o agente pode ter ficado mudo (silencioso) ou sem ter para onde avisar: o dono precisa saber.
    const agent = p.agente ? store.agents().find((a) => a.nome === p.agente) : undefined
    return ['Certo, não liberei nada.', ...(agent ? agentWarnings(agent, serverLimits(store)) : [])].join(' ')
  }
  const pick = p.opcoes.length > 1 ? (/^[1-9]$/.test(said) ? Number(said) - 1 : -1) : YES.test(said) ? 0 : -1
  const chosen = p.opcoes[pick]
  if (!chosen) return undefined
  try {
    return await approveTarget(store, wire, chosen.jid, p.agente)
  } catch (e) {
    // Falha passageira (o WhatsApp limita a consulta de grupos): a pergunta continua valendo para a próxima mensagem.
    store.setSetting('pendingTarget', JSON.stringify(p))
    const say = `Não consegui confirmar agora (${e instanceof Error ? e.message : e}). Responda de novo em instantes.`
    return { say, remember: '(o servidor não conseguiu confirmar o destino e pediu ao dono para responder de novo)', asks: p.id }
  }
}

/*
 * Os ajustes gerais, a pedido do dono no chat de configuração. As recusas são as mesmas do painel (`checkSetting` e
 * `saveSettings`), e aqui mais duas: segredo nunca entra, e afrouxar uma trava só com o "sim" do dono a uma pergunta
 * que o servidor escreve e confere. Aperto vale na hora. O modelo só repassa o pedido.
 */
type SettingStore = Pick<AgentStore, 'setting' | 'setSetting' | 'deleteSetting'>
const settingEntry = (chave: SettingKey): Setting<unknown> => SETTINGS[chave]
/** Só vale na subida: está em `config`, mas não no registro. */
const startOnly = (): string[] => Object.keys(config).filter((k) => !Object.hasOwn(SETTINGS, k))
/** Os dois valores são o mesmo ajuste? Endereço de voz com senha gravada: o mesmo endereço sem ela não é mudança. */
const same = (chave: SettingKey, a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b) || (chave === 'ttsUrl' && shownSetting(chave, a) === shownSetting(chave, b))

/** O valor de um ajuste como o dono e o modelo o leem: sem segredo, sem caminho de arquivo e sem a senha de um endereço. */
function shownSetting(chave: SettingKey, valor: unknown): string {
  const s = settingEntry(chave)
  if (s.segredo || (valor && s.caminho?.(String(valor)))) return valor ? 'definido' : 'não definido'
  if (typeof valor === 'boolean') return valor ? 'ligado' : 'desligado'
  if (Array.isArray(valor)) return valor.length ? valor.join(', ') : 'nenhum (lista vazia)'
  return chave === 'ttsUrl' ? shownTtsUrl(String(valor)) : String(valor) || 'vazio'
}

/**
 * Mudar este ajuste para `texto` (vazio = o padrão) afrouxa uma trava? Devolve o risco, em frase fixa para o dono, ou
 * `undefined` se não afrouxa. É a regra do chat e do painel; mora aqui porque settings.ts não pode importar voice.ts.
 */
export function loosens(store: Pick<AgentStore, 'setting'>, chave: SettingKey, texto: string): string | undefined {
  const s = settingEntry(chave)
  const antes = readSetting(store, chave)
  const depois = settingValue(chave, texto)
  if (!s.trava || same(chave, antes, depois) || !(s.afrouxa?.(antes, depois) ?? true)) return undefined
  return s.risco ?? 'Isso afrouxa uma proteção do servidor.'
}

/** Os ajustes para o modelo ver. O que só vale na subida entra só pelo nome. */
export function listSettings(store: Pick<AgentStore, 'setting'>) {
  const all = describeSettings(store)
  return [
    ...SETTING_KEYS.map((chave) => {
      const { rotulo, valor, trava, segredo } = all[chave]
      return { chave, rotulo, valor: shownSetting(chave, valor), trava, mudaPeloChat: !segredo && !settingEntry(chave).caminho?.(''), soNaSubida: false }
    }),
    ...startOnly().map((chave) => ({ chave, soNaSubida: true })),
  ]
}

const pendingSettingShape = z.object({
  /** Identifica esta pergunta, como em `pendingShape`. */
  id: z.string(),
  at: z.number(),
  chave: z.string().refine((chave) => Object.hasOwn(SETTINGS, chave)),
  valor: z.string(),
  perguntou: z.boolean(),
  /** O valor em uso que a pergunta mostrou ao dono (JSON): se ele mudou desde então, o "sim" já não vale. */
  antes: z.string().default(''),
})
type PendingSetting = z.infer<typeof pendingSettingShape>
function pendingSetting(store: Pick<AgentStore, 'setting'>, now: number): PendingSetting | undefined {
  try {
    const p = pendingSettingShape.safeParse(JSON.parse(store.setting('pendingSetting') || 'null'))
    return p.success && now - p.data.at < PENDING_TTL_MS ? p.data : undefined
  } catch {
    return undefined
  }
}

const ON = /^(on|ligad[oa]|ligar?|true|sim)$/
const OFF = /^(off|desligad[oa]|desligar?|false|nao)$/

/**
 * Muda um ajuste a pedido do dono no chat. Apertar vale na hora. Afrouxar uma trava não é aplicado aqui: fica
 * pendente, e quem pergunta e confere o "sim" é o servidor. Devolve o que dizer ao modelo.
 */
export function changeSetting(store: SettingStore, chave: string, valor: string, now = Date.now()): string {
  if (!Object.hasOwn(SETTINGS, chave))
    return startOnly().includes(chave) ? 'Esse só muda no ambiente, e o servidor precisa reiniciar.' : `Não existe o ajuste "${chave}". Use ver_ajustes para ver os nomes.`
  const key = chave as SettingKey
  const s = settingEntry(key)
  if (s.segredo)
    return 'Segredo não entra pelo chat, e nenhum ajuste mudou. Ele se define no painel, em Ajustes, ou pelo comando `ajuste` no terminal. Se o dono escreveu a chave nesta conversa, avise que a mensagem ficou no histórico do WhatsApp: é melhor apagá-la e trocar a chave. Não repita a chave.'
  let texto = valor.trim()
  // Antes da conferência comum: o que é sempre caminho não muda por aqui nem para voltar ao padrão.
  if (s.caminho?.(texto)) return `${s.rotulo}: ${E_CAMINHO}`
  if (typeof s.padrao === 'boolean' && texto) {
    // O registro lê como desligado tudo que não é "on": um "ligado" vindo do modelo desligaria.
    const dito = plain(texto)
    if (!ON.test(dito) && !OFF.test(dito)) return `${s.rotulo}: use "on" ou "off".`
    texto = ON.test(dito) ? 'on' : 'off'
  }
  if (key === 'ttsUrl' && shownTtsUrl(texto) !== texto) return 'Endereço com usuário e senha não entra pelo chat, e nenhum ajuste mudou: defina no painel ou pelo comando `ajuste` no terminal.'
  try {
    checkSetting(key, texto)
  } catch (e) {
    return e instanceof Error ? e.message : `${s.rotulo}: valor inválido.`
  }
  const waiting = pendingSetting(store, now)
  // Um pedido novo para o mesmo ajuste substitui o que esperava o "sim".
  if (waiting?.chave === key) store.setSetting('pendingSetting', '')
  // Inclui o endereço de voz com senha gravada: gravar o mesmo endereço sem ela a apagaria.
  if (same(key, readSetting(store, key), settingValue(key, texto))) return 'Já está assim.'
  // As recusas do servidor de voz vêm antes da pergunta: o dono não confirma o que não vai valer.
  const voice = voiceRefusal(voiceServerRefusal(store, key === 'ttsUrl' ? { ttsUrl: texto || null } : {}))
  if (voice) return voice
  if (loosens(store, key, texto)) {
    // Uma pergunta por vez: a que ainda nem foi feita não pode sumir sem o dono saber.
    const target = pendingTarget(store, now)
    const lost = waiting && waiting.chave !== key && !waiting.perguntou ? `a mudança de "${settingEntry(waiting.chave as SettingKey).rotulo}"` : target && !target.perguntou ? 'a liberação do destino' : ''
    const dropped = lost && ` Só cabe uma confirmação por vez: ${lost} foi deixada de lado; diga ao dono para pedi-la de novo depois.`
    store.setSetting('pendingTarget', '')
    store.setSetting('pendingSetting', JSON.stringify({ id: randomUUID(), at: now, chave: key, valor: texto, perguntou: false, antes: '' } satisfies PendingSetting))
    return `Isso afrouxa uma trava. O servidor pergunta ao dono e só aplica com o sim dele. Diga só que a pergunta de confirmação vem a seguir; não diga que já mudou.${dropped}`
  }
  const refused = applySetting(store, key, texto)
  if (refused) return refused
  const chatOff = key === 'agentEnabled' ? ' Avise o dono: com isso este chat também para de responder, e religar é pelo painel ou pelo comando `ajuste agentEnabled on` no terminal.' : ''
  return `Ajuste "${s.rotulo}" agora é ${shownSetting(key, readSetting(store, key))}. Vale a partir de já.${chatOff}`
}

/** Grava com as mesmas recusas do painel. Devolve o motivo se não deu. */
function applySetting(store: SettingStore, chave: SettingKey, valor: string): string | undefined {
  return voiceRefusal(saveSettings(store, new Map([[chave, checkSetting(chave, valor)]])))
}
const voiceRefusal = (motivo: string | undefined): string | undefined =>
  motivo && `${motivo} Isso se faz no painel ou pelo comando \`ajuste\`, nunca por este chat: não peça a chave ao dono.`

/** A pergunta de confirmação, escrita pelo servidor e feita uma vez só. */
export function settingQuestion(store: Pick<AgentStore, 'setting' | 'setSetting'>, now = Date.now()): string | undefined {
  const p = pendingSetting(store, now)
  if (!p || p.perguntou) return undefined
  const chave = p.chave as SettingKey
  const antes = readSetting(store, chave)
  store.setSetting('pendingSetting', JSON.stringify({ ...p, perguntou: true, antes: JSON.stringify(antes) } satisfies PendingSetting))
  const { rotulo, risco } = settingEntry(chave)
  return `Você pediu para mudar "${rotulo}" de ${shownSetting(chave, antes)} para ${shownSetting(chave, settingValue(chave, p.valor))}.${risco ? ` ${risco}` : ''} Responda "sim" para valer.`
}

/** Junta à resposta do modelo a pergunta do servidor sobre um ajuste, se houver. */
export function withSettingQuestion(store: Pick<AgentStore, 'setting' | 'setSetting'>, reply: string): string | Said {
  const question = settingQuestion(store)
  const id = question ? pendingSetting(store, Date.now())?.id : undefined
  return question && id
    ? { say: `${reply}\n\n${question}`, remember: `${reply}\n\n(o servidor perguntou ao dono se confirma a mudança de ajuste)`, asks: id }
    : reply
}

/** A pergunta do servidor que estiver pendente, sobre um destino ou sobre um ajuste: nunca há as duas. */
export function withServerQuestion(store: Pick<AgentStore, 'setting' | 'setSetting'>, reply: string, targets: boolean): string | Said {
  const out = targets ? withTargetQuestion(store, reply) : reply
  return typeof out === 'string' ? withSettingQuestion(store, out) : out
}

/**
 * A mensagem do dono logo depois da pergunta sobre um ajuste: é o único lugar que aplica o afrouxamento de uma trava.
 * Mesmo contrato de `answerTarget`: qualquer coisa que não seja um sim ou um não encerra a pergunta e segue para o assistente.
 */
export function answerSetting(store: SettingStore, text: string, token?: string, now = Date.now()): Said | undefined {
  const p = pendingSetting(store, now)
  if (!p?.perguntou || (token !== undefined && p.id !== token)) return undefined
  store.setSetting('pendingSetting', '')
  // O modelo lembra o que aconteceu de verdade: sem `remember`, o histórico falaria da confirmação de um destino.
  const tell = (say: string): Said => ({ say, remember: `(o servidor respondeu ao dono) ${say}` })
  const said = plain(text).trim().replace(/[\s.!]+$/, '')
  if (NO.test(said)) return tell('Certo, não mudei nada.')
  if (!YES.test(said)) return undefined
  const chave = p.chave as SettingKey
  const { rotulo } = settingEntry(chave)
  if (JSON.stringify(readSetting(store, chave)) !== p.antes) return tell(`Não mudei nada: "${rotulo}" já não tem o valor que eu mostrei na pergunta. Peça de novo.`)
  try {
    const refused = applySetting(store, chave, p.valor)
    if (refused) return tell(refused)
  } catch (e) {
    return tell(`Não mudei nada: ${e instanceof Error ? e.message : e}`)
  }
  return tell(`Feito: "${rotulo}" agora é ${shownSetting(chave, readSetting(store, chave))}.`)
}

/*
 * Chave da Anthropic colada na conversa: o servidor a reconhece pelo formato e responde sem chamar o modelo, que assim
 * nunca a vê, não a repete e não a guarda num aviso ou nas instruções de um agente. Em messages.db ela também já entrou oculta (`hideSecrets`). Nas mensagens seguintes ela segue
 * escondida no histórico. A chave de outro serviço não tem formato conhecido: para ela valem a recusa da tool e o prompt.
 */
const PASTED_KEY =
  'Sua mensagem tem uma chave de API. Não a usei em nenhum ajuste nem a guardei neste servidor, mas a mensagem continua no histórico do WhatsApp, no seu celular: apague-a e troque a chave. Chave se define no painel, em Ajustes, ou pelo comando `ajuste` no terminal. Se havia outro pedido, mande de novo sem a chave.'
export const withoutKeys =
  (ask: ConfigDeps['ask']): ConfigDeps['ask'] =>
  async (turns) => {
    const clean = turns.map((t) => ({ ...t, content: t.content.replace(API_KEY, HIDDEN_KEY) }))
    return clean.at(-1)?.content === turns.at(-1)?.content ? ask(clean) : PASTED_KEY
  }

/*
 * Escrever primeiro a um contato, a pedido do dono no chat de configuração. O assistente não escreve a ninguém:
 * ele repassa o pedido, e quem redige e envia é o agente daquele contato, pelo mesmo caminho das respostas
 * (limites, eco, histórico). Só alcança contato que o dono listou em `contatos` de um agente ligado.
 */
export const sendShape = {
  contato: z
    .string()
    .max(60)
    .default('')
    .describe('Para quem: o nome do contato como o dono falou (é o da agenda dele) ou o número com DDI; vazio = o único contato do agente indicado'),
  agente: z.string().max(60).default('').describe('Nome do agente que deve escrever, se o dono disse qual; vazio = o agente que tem esse contato'),
  pedido: z.string().min(1).max(2000).describe('O que o dono quer que o agente diga ou faça nessa mensagem, fiel ao que ele pediu'),
}
/** O que fala com os agentes e com a agenda para um envio a pedido do dono. */
export type SendWire = {
  /** O modo autônomo está valendo? Desligado, nenhum agente escreve. */
  on: () => boolean
  /** O nome que o dono deu ao contato na agenda e os endereços dele. Nunca o apelido, que é texto do contato. */
  contact: (jid: string) => { nome: string | null; jids: string[] }
  /** Pede ao agente que escreva (`write` do runner). Nunca rejeita. */
  write: (chats: string[], pedido: string, agente: string) => Promise<WriteResult>
  /** O que o agente responderia a uma conversa digitada pelo dono, sem enviar nada. Ausente = este servidor não testa. */
  test?: (agent: Agent, turns: TestTurn[]) => Promise<Preview>
}
export type Recipient = { jids: string[]; rotulo: string }

/**
 * Acha, pelo que o dono disse, para quem um agente vai escrever. Só entra quem está em `contatos` de um agente
 * ligado: a lista de candidatos é a que o próprio dono montou, e um nome parecido na agenda não basta.
 */
export function findRecipient(agents: Agent[], contact: SendWire['contact'], contato: string, agente = ''): Recipient | { erro: string } {
  const named = agente ? agents.find((a) => a.nome === agente) : undefined
  if (agente && !named) return { erro: `Não existe agente "${agente}".` }
  if (named && !named.ativo) return { erro: `O agente "${agente}" está desligado: desligado, ele não escreve a ninguém.` }
  const people: { nome: string | null; jids: string[] }[] = []
  for (const a of named ? [named] : agents.filter((x) => x.ativo))
    for (const jid of items(a.contatos).map(toJid)) {
      if (!/@(s\.whatsapp\.net|lid)$/.test(jid)) continue
      const c = contact(jid)
      // O mesmo contato pode estar em dois agentes, num pelo número e no outro pelo LID: é uma pessoa só.
      const same = people.find((p) => p.jids.some((j) => c.jids.includes(j)))
      if (!same) people.push({ nome: c.nome, jids: c.jids })
      else {
        same.nome ??= c.nome
        same.jids = [...new Set([...same.jids, ...c.jids])]
      }
    }
  const scope = named ? `na lista de contatos do agente "${agente}"` : 'na lista de contatos de um agente ligado'
  if (!people.length) return { erro: `Não há contato ${scope}. Só dá para escrever a quem está ${scope}.` }
  const phone = (p: { jids: string[] }) => p.jids.find((j) => j.endsWith('@s.whatsapp.net'))?.split('@')[0]
  const label = (p: { nome: string | null; jids: string[] }) => {
    const n = phone(p)
    return p.nome ? `${p.nome}${n ? ` (final ${n.slice(-4)})` : ''}` : n ? `+${n}` : 'contato sem nome na agenda'
  }
  const said = contato.trim()
  // Sem dizer para quem, só vale o agente indicado: um envio nunca sai para "o único contato que havia".
  if (!said && !named) return { erro: 'Falta dizer para quem: o nome do contato, o número dele ou o agente que cuida dele.' }
  const digits = said.replace(/\D/g, '')
  const words = plain(said).split(/\s+/).filter((w) => w && !FILLER.has(w))
  // Cada palavra dita tem de começar uma palavra do nome: "Ana" acha "Ana Paula", nunca "Mariana". Aqui um engano manda mensagem à pessoa errada.
  const matches = (nome: string) => {
    const parts = plain(nome).split(/\s+/)
    return words.length > 0 && words.every((w) => parts.some((part) => part.startsWith(w)))
  }
  const hits = !said
    ? people
    : said.includes('@')
      ? people.filter((p) => p.jids.includes(said))
      : digits.length >= 8 && !/\p{L}/u.test(said)
        ? people.filter((p) => p.jids.some((j) => j.split('@')[0]!.endsWith(digits))) // com ou sem DDI
        : people.filter((p) => p.nome && matches(p.nome))
  // "Ana" não pode ficar em dúvida entre "Ana" e "Ana Paula": o nome dito por inteiro ganha.
  const exact = hits.filter((p) => p.nome && sameName(p.nome, said))
  const one = hits.length === 1 ? hits[0] : exact.length === 1 ? exact[0] : undefined
  if (one) return { jids: one.jids, rotulo: label(one) }
  if (!said) return { erro: `O agente "${agente}" tem ${people.length} contatos: diga para qual deles (${people.map(label).join('; ')}).` }
  if (hits.length) return { erro: `Mais de um contato casa com "${said}": ${hits.map(label).join('; ')}. Peça ao dono o nome completo ou o número.` }
  return { erro: `Não achei "${said}" ${scope}. Só dá para escrever a quem está ${scope}; o nome é o que o dono salvou na agenda (ou use o número).` }
}

/** `dizer`: o que aconteceu, sem o texto enviado. `mostrar`: o texto que o agente escreveu, só para o dono ler. */
export type SendOutcome = { dizer: string; mostrar?: string }

/**
 * Repassa o pedido do dono ao agente do contato e conta o que aconteceu. O texto que o agente escreveu vai em
 * `mostrar`, à parte: ele nasce de um modelo que leu mensagens de terceiros e nunca volta para o modelo do
 * chat de configuração, que tem tools; o servidor o mostra direto ao dono.
 */
export async function sendViaAgent(
  store: Pick<AgentStore, 'agents'>,
  wire: SendWire,
  ask: { contato?: string; agente?: string; pedido: string },
): Promise<SendOutcome> {
  try {
    if (!wire.on()) return { dizer: 'Nada foi enviado: o modo autônomo está desligado, e desligado nenhum agente escreve.' }
    const to = findRecipient(store.agents(), wire.contact, ask.contato ?? '', ask.agente ?? '')
    if ('erro' in to) return { dizer: `Nada foi enviado. ${to.erro}` }
    const sent = await wire.write(to.jids, ask.pedido, ask.agente ?? '')
    if ('erro' in sent) return { dizer: `Nada foi enviado a ${to.rotulo}. ${sent.erro}` }
    const until = sent.pausadaAte && new Date(sent.pausadaAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    const pause = until
      ? ` Essa conversa está em pausa até ${until}, porque o dono escreveu nela: se o contato responder antes disso, o agente não responde.`
      : ''
    const partial = sent.incompleto ? ` O envio parou no meio (${sent.incompleto}): só saiu o que o servidor mostra.` : ''
    const written = sent.semVoz ? ` Era para ir em áudio, mas foi por escrito: ${sent.semVoz}.` : ''
    return {
      dizer: `O agente "${sent.agente}" escreveu a ${to.rotulo} e a mensagem saiu.${written}${partial}${pause}`,
      mostrar: `Texto enviado a ${to.rotulo}:\n${sent.mensagens.join('\n')}`,
    }
  } catch (e) {
    return { dizer: `Falhou: ${e instanceof Error ? e.message : e}` }
  }
}

export const testShape = {
  agente: z.string().min(1).max(60).describe('Nome exato do agente a testar'),
  mensagem: z.string().min(1).max(2000).describe('O que o contato escreveria, como o dono disse'),
}

/** O resultado de um teste em texto, para o dono ler no WhatsApp ou na sessão do Claude. */
export function previewText(p: Preview): string {
  const notas = [
    p.emAudio && 'Iria como mensagem de voz.',
    p.imagem && `Mandaria a imagem "${p.imagem}" do catálogo.`,
    p.passaria !== undefined && `Passaria a conversa a você${p.passaria ? `: ${p.passaria}` : ''}.`,
    p.avisos > 0 && `Mandaria ${p.avisos === 1 ? '1 aviso' : `${p.avisos} avisos`} aos destinos dele.`,
    p.semFerramentas && 'As ferramentas do agente não rodam no teste.',
  ].filter(Boolean)
  const disse = p.mensagens.length ? p.mensagens.join('\n\n') : p.calado ? '(ficaria calado: para ele, esta mensagem não pede resposta)' : '(não escreveria nada ao contato)'
  return [disse, ...(notas.length ? [notas.join(' ')] : [])].join('\n\n')
}

/**
 * Mostra ao dono o que um agente responderia a uma mensagem, sem enviar nada. Como no envio a pedido do dono, o texto
 * do agente vai em `mostrar`, à parte: o modelo deste chat, que tem ações, nunca o lê.
 */
export async function testViaAgent(store: Pick<AgentStore, 'agents'>, wire: SendWire, ask: { agente: string; mensagem: string }): Promise<SendOutcome> {
  if (!wire.test) return { dizer: 'Este servidor não testa agentes pelo chat. O teste também está no painel, na tela do agente.' }
  const agent = store.agents().find((a) => a.nome === ask.agente)
  if (!agent) return { dizer: `O teste não foi feito: não existe agente "${ask.agente}".` }
  try {
    const result = await wire.test(agent, [{ de: 'contato', texto: ask.mensagem }])
    return {
      dizer: `Teste feito com o agente "${agent.nome}". Nada foi enviado a ninguém.`,
      mostrar: `Teste do agente "${agent.nome}" (nada foi enviado). Ele responderia:\n${previewText(result)}`,
    }
  } catch (e) {
    return { dizer: `O teste não foi feito. ${e instanceof PreviewRefused ? e.message : explainEngineError(e)}` }
  }
}

/** Junta à resposta o que o servidor mostra direto ao dono (o texto que um agente enviou): o dono lê, o modelo não lembra. */
export function withShown(out: string | Said, shown: readonly string[]): string | Said {
  if (!shown.length) return out
  const base = typeof out === 'string' ? { say: out, remember: out } : out
  return { ...base, say: `${base.say}\n\n${shown.join('\n\n')}`.trim(), remember: `${base.remember}\n\n(o servidor mostrou ao dono o texto que o agente enviou)`.trim() }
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
 * Liga ou pausa o modo autônomo, e devolve como ficou. Pausar nunca mexe na permissão (`agentEnabled`, uma trava).
 * `permitir`: quem chama pode ligar também a permissão (o painel pode; tool, nunca). Sem ela e sem `permitir`,
 * ligar não muda nada.
 */
export function setAutonomous(
  store: Pick<AgentStore, 'agents'> & Parameters<typeof writeSetting>[0],
  ligado: boolean,
  permitir: boolean,
): { modoAutonomo: boolean; permitido: boolean; ativos: number } {
  if (ligado && permitir && !config.agentEnabled) writeSetting(store, 'agentEnabled', 'on')
  if (!ligado || config.agentEnabled) store.setSetting('autonomousOff', ligado ? '' : '1')
  return { modoAutonomo: autonomousOn(store), permitido: config.agentEnabled, ativos: store.agents().filter((a) => a.ativo).length }
}

/** Teto de endereços no escopo de um aviso (um contato pode ocupar dois: número e LID). */
const MAX_SCOPE_CHATS = 20
/**
 * Mini memória do dono para os agentes: itens de texto livre que o agente recebe no prompt, todos ou só os
 * agentes e contatos do escopo (`para`).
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
  // Para quem o item vale. Vazio nos dois = todos. O filtro é do servidor: item fora do escopo nem entra no prompt.
  para: z
    .object({
      agentes: z.array(z.string().max(60)).max(10).default([]).describe('Nomes exatos dos agentes que recebem o item; vazio = todos'),
      contatos: z.array(z.string().max(80)).max(MAX_SCOPE_CHATS).default([]).describe('Só nas conversas com estes contatos: número com DDI, ou o nome como o dono salvou na agenda; vazio = todos'),
    })
    .default({ agentes: [], contatos: [] }),
  /** Para tirar um item sem reescrever os outros. Item sem `id` ganha um na leitura. */
  id: z.string().max(12).default(''),
})
const MAX_AVISOS = 30
export const avisosShape = z.array(avisoShape).max(MAX_AVISOS)
/** O que se diz para criar um item: o `id` é o servidor que dá. */
const { id: _, ...avisoFields } = avisoShape.shape
export { avisoFields }
export const newAvisoShape = z.object(avisoFields)
export type Aviso = Omit<z.infer<typeof avisoShape>, 'id'> & { id?: string }

/** `id` de quem não tem: sai do conteúdo, para o mesmo item ter o mesmo `id` em toda leitura. */
function derivedId({ texto, expira, para }: Aviso, seq: number): string {
  // O escopo e a posição entre iguais só entram na conta quando existem: dois itens de mesmo texto não podem dividir o `id`.
  const scope = para && (para.agentes.length || para.contatos.length) ? `|${JSON.stringify(para)}` : ''
  return createHash('sha256').update(`${texto}|${expira}${scope}${seq ? `|${seq}` : ''}`).digest('hex').slice(0, 8)
}

/** Os itens que ainda valem. Vencido não é devolvido, e sai do banco na próxima gravação. */
export function avisos(store: Pick<AgentStore, 'setting'>, now = Date.now()): (Aviso & { id: string })[] {
  try {
    const list = avisosShape.safeParse(JSON.parse(store.setting('avisos') || '[]'))
    if (!list.success) return []
    const used = new Set<string>()
    return list.data
      .filter((a) => !a.expira || Date.parse(a.expira) > now)
      .map((a) => {
        let id = a.id
        for (let seq = 0; !id || used.has(id); seq++) id = derivedId(a, seq)
        used.add(id)
        return { ...a, id }
      })
  } catch {
    return []
  }
}
/** Os itens como o agente lê. */
export const avisosText = (list: Aviso[]): string =>
  list.map((a) => `- ${a.texto}${a.expira ? ` (vale até ${agora(Date.parse(a.expira))})` : ''}`).join('\n')
/** Os itens que este agente pode usar nesta conversa. `chats`: os endereços do contato (número e LID). */
export function avisosFor(list: Aviso[], agente: string, chats: string[]): Aviso[] {
  return list.filter(
    ({ para }) =>
      (!para.agentes.length || para.agentes.includes(agente)) &&
      (!para.contatos.length || para.contatos.some((c) => chats.includes(toJid(c)))),
  )
}

/** O item com os contatos já em endereços, ou o motivo de não dar para guardar o escopo que o dono pediu. */
function scoped(agents: Agent[], item: Aviso, contact?: SendWire['contact']): Aviso | { erro: string } {
  if (!item.para) return item
  const { agentes = [], contatos = [] } = item.para
  const unknown = agentes.find((nome) => !agents.some((a) => a.nome === nome))
  if (unknown !== undefined) return { erro: `Não existe agente "${unknown}".` }
  const jids: string[] = []
  for (const said of contatos) {
    // Número ou JID já é endereço; o resto é nome, e o filtro não sabe casar nome.
    if (said.includes('@') || (/\d/.test(said) && !/\p{L}/u.test(said))) {
      jids.push(said)
      continue
    }
    if (!contact) return { erro: 'não consegui conferir o contato' }
    const to = findRecipient(agents, contact, said)
    if ('erro' in to) return to
    jids.push(...to.jids)
  }
  const all = [...new Set(jids)]
  // Cada contato pode virar dois endereços. Lista maior que a do esquema faria `avisos()` descartar TODOS os itens.
  if (all.length > MAX_SCOPE_CHATS) return { erro: 'Contatos demais num item só: divida em mais de um' }
  return { ...item, para: { agentes, contatos: all } }
}

/**
 * Grava a lista de avisos. Contato dito pelo nome vira os endereços dele, achados entre os contatos dos agentes.
 * Item cujo contato não foi achado NÃO é gravado: gravar sem o escopo faria o aviso valer para todo mundo.
 * Devolve a frase para quem pediu, com o que ficou de fora.
 * `stored`: itens já gravados, que passam como estão, antes dos de `list`. Conferir o escopo deles de novo
 * apagaria o item de um agente que não existe mais só porque o dono mexeu em outro.
 */
export function saveAvisos(store: Pick<AgentStore, 'agents' | 'setSetting'>, list: Aviso[], contact?: SendWire['contact'], stored: Aviso[] = []): string {
  const agents = store.agents()
  const kept: Aviso[] = []
  let left = ''
  for (const item of list) {
    const out = scoped(agents, item, contact)
    if (!('erro' in out)) kept.push(out)
    else left += ` Não guardei: "${item.texto.length > 40 ? `${item.texto.slice(0, 40)}…` : item.texto}" (${out.erro.replace(/\.$/, '')}).`
  }
  store.setSetting('avisos', JSON.stringify([...stored, ...kept]))
  return `${list.length ? `${kept.length} guardado(s).` : 'Avisos apagados.'}${left}`
}

type AvisoStore = Pick<AgentStore, 'agents' | 'setting' | 'setSetting'>

/** Acrescenta um item sem mexer nos outros. O `id` novo vai na frase de volta. */
export function addAviso(store: AvisoStore, item: Omit<Aviso, 'id'>, contact?: SendWire['contact']): string {
  const current = avisos(store)
  if (current.length >= MAX_AVISOS) return `Já há ${MAX_AVISOS} itens guardados; tire um antes.`
  const id = randomUUID().slice(0, 8)
  const said = saveAvisos(store, [{ ...item, id }], contact, current)
  const refused = said.indexOf(' Não guardei:')
  return refused < 0 ? `Aviso guardado (id ${id}).` : said.slice(refused + 1)
}

/** Tira só o item com esse `id`. */
export function removeAviso(store: AvisoStore, id: string): string {
  const current = avisos(store)
  const rest = current.filter((a) => a.id !== id)
  if (rest.length === current.length) return `Não existe aviso com o id "${id}".`
  saveAvisos(store, [], undefined, rest)
  return `Aviso ${id} tirado.`
}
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
/** O pedido de pausa, validado igual na tool MCP e no painel. */
export const pauseShape = {
  chat: z.string().min(1).describe('Número com DDI ou JID da conversa.'),
  pausado: z.boolean(),
  minutos: z.number().int().min(1).max(43_200).optional().describe('Só ao pausar. Padrão: a pausa do servidor.'),
}

/** Tira o agente de uma conversa por um tempo, ou o devolve antes da hora. Devolve a frase para quem pediu. */
export function setChatPause(store: Pick<AgentStore, 'setSetting'>, chat: string, pausado: boolean, minutos: number = config.agentPauseMinutes, now = Date.now()): string {
  const jid = toJid(chat)
  store.setSetting(pauseKey(jid), pausado ? String(now + minutos * 60_000) : '0')
  return pausado ? `Agente fora da conversa ${jid} por ${minutos} min.` : `Agente de volta à conversa ${jid}.`
}

/** As pausas que ainda valem, da que acaba antes para a que acaba depois. `ate` em milissegundos. */
export const listPauses = (store: { settingsLike(prefix: string): { key: string; value: string }[] }, now = Date.now()): { chat: string; ate: number }[] =>
  store
    .settingsLike(pauseKey(''))
    .map(({ key, value }) => ({ chat: key.slice(pauseKey('').length), ate: Number(value) }))
    .filter(({ ate }) => ate > now)
    .sort((a, b) => a.ate - b.ate)

/**
 * Resposta do assistente quando o que o dono lê não é o que o modelo deve lembrar: `say` vai para o dono,
 * `remember` entra no histórico da conversa. Serve para a pergunta do servidor, que traz o nome de um grupo.
 */
export type Said = {
  say: string
  remember: string
  /**
   * A resposta traz uma pergunta do servidor, identificada por este valor: a próxima mensagem do dono, e só
   * ela, passa por `intercept`, que recebe o mesmo valor.
   */
  asks?: string
}
export type ConfigDeps = {
  ask: (turns: Turn[]) => Promise<string | Said | undefined>
  /**
   * Trata a resposta do dono a uma pergunta do servidor (o "sim" a qual grupo liberar), sem chamar o modelo.
   * Só é chamado com a primeira mensagem que CHEGOU ao servidor depois de a pergunta ter sido entregue: o que
   * já estava na fila, um áudio mandado antes e transcrito depois, ou o que vem depois de um envio que falhou,
   * não responde a ela. `token` é o `asks` da pergunta entregue. undefined = segue para o modelo.
   */
  intercept?: (text: string, token: string) => Promise<string | Said | undefined>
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
  let arrivals = 0 // mensagens do dono aceitas até agora, na ordem em que chegaram
  // Há uma pergunta do servidor entregue: só responde a ela a mensagem que entrou na fila depois (`after`) e que
  // chegou ao servidor depois (`at`, relógio local). `token` diz qual pergunta foi.
  let awaiting: { after: number; at: number; token: string } | undefined

  async function handle(chat: string, text: string, seq: number, receivedAt: number): Promise<void> {
    turns.push({ role: 'user', content: text })
    let reply: string
    let remember: string
    let asks: string | undefined
    try {
      const asked = awaiting && seq > awaiting.after && receivedAt > awaiting.at ? awaiting : undefined
      if (asked) awaiting = undefined // uma pergunta, uma resposta
      const direct = asked ? await d.intercept?.(text, asked.token) : undefined
      const out = direct ?? (await d.ask(turns))
      reply = (typeof out === 'string' ? out : out?.say)?.trim() || 'O modelo não devolveu resposta. Repita o pedido com outras palavras.'
      // O que o servidor tratou direto com o dono traz o nome de um grupo: o modelo fica só com o resumo.
      remember = typeof out === 'object' ? out.remember : direct !== undefined ? '(o servidor tratou com o dono a confirmação do destino)' : reply
      asks = typeof out === 'object' ? out.asks : undefined
    } catch (e) {
      logger.error(e)
      reply = remember = `Não consegui: ${explainEngineError(e)}`
    }
    turns.push({ role: 'assistant', content: remember })
    turns = turns.slice(-MAX_TURNS)
    while (turns[0]?.role === 'assistant') turns.shift() // a API exige começar por `user`
    activeUntil = now() + d.sessionMs
    // Pergunta nova a caminho: a anterior deixa de valer já, para um "sim" não cair nela se este envio falhar.
    if (asks) awaiting = undefined
    await d.send(chat, BOT_PREFIX + reply)
    // Só agora, com a pergunta entregue: o que chegou até aqui não pode ser resposta a ela.
    if (asks) awaiting = { after: arrivals, at: now(), token: asks }
  }

  return {
    /**
     * Só chame com mensagem `fromMe` do chat do dono consigo mesmo.
     * `ts`: horário da mensagem no WhatsApp (ms). `receivedAt`: quando ela chegou a este servidor (ms, relógio
     * local), antes de qualquer transcrição; é o que decide se ela pode responder a uma pergunta do servidor.
     */
    onMessage(chat: string, text: string, ts: number, receivedAt: number = now()): void {
      if (text.startsWith(BOT_PREFIX) || now() - ts > MAX_AGE_MS) return
      const wake = wakeRe()
      const awake = activeUntil > now()
      const called = wake.test(text)
      if (!awake && !called) return
      if (!fuse()) return logger.warn('chat de configuração: fusível de respostas por minuto atingido')
      if (!awake) turns = [] // conversa nova
      activeUntil = now() + d.sessionMs
      const body = (called ? text.replace(wake, '') : text).trim() || 'oi'
      const seq = ++arrivals // numerada na chegada, não quando sai da fila
      queue = queue.then(() => handle(chat, body, seq, receivedAt)).catch((e) => logger.error(e))
    },
    /** Resolve quando a fila esvazia (testes). */
    idle: (): Promise<void> => queue,
  }
}

const json = (v: unknown) => JSON.stringify(v)

/** Uma ação do assistente de configuração, sem dizer por qual motor ela é chamada. */
export type ConfigTool = {
  name: string
  description: string
  inputSchema: z.ZodObject
  /** Recebe a entrada já validada por `inputSchema`; o texto devolvido é o que o modelo lê. */
  run: (input: any) => Promise<string>
}
/** Confere os tipos de `run` contra o esquema de cada ação antes de juntar todas numa lista só. */
const configTool = <S extends z.ZodObject>(tool: Omit<ConfigTool, 'inputSchema' | 'run'> & { inputSchema: S; run: (input: z.infer<S>) => Promise<string> }): ConfigTool => tool

/**
 * As únicas ações que o Claude do chat de configuração consegue executar, nos dois motores: ação nova entra só aqui.
 * `show`: o que o servidor mostra direto ao dono.
 */
export const configTools = (store: AgentStore, status?: StatusWire, targets?: TargetWire, sender?: { wire: SendWire; show: (text: string) => void }): ConfigTool[] => [
  configTool({
    name: 'list_agents',
    description: 'Lista os agentes autônomos cadastrados, com todos os campos.',
    inputSchema: z.object({}),
    run: async () => json(store.agents()),
  }),
  configTool({
    name: 'set_agent',
    description: 'Cria um agente ou substitui por inteiro o que tem o mesmo nome. Ativo = responde sozinho.',
    inputSchema: agentInput,
    run: async (a) => saveAgent(store, a),
  }),
  configTool({
    name: 'set_assistant_name',
    description: 'Troca o seu próprio nome, que é a palavra com que o dono chama você neste chat.',
    inputSchema: z.object({ nome: assistantNameShape }),
    run: async ({ nome }) => {
      store.setSetting('assistantName', nome)
      return `Agora atendo por "${nome}".`
    },
  }),
  configTool({
    name: 'delete_agent',
    description: 'Apaga um agente pelo nome.',
    inputSchema: z.object({ nome: z.string() }),
    run: async ({ nome }) => (store.deleteAgent(nome) ? `Agente "${nome}" apagado.` : `Não existe agente "${nome}".`),
  }),
  configTool({
    name: 'set_agent_active',
    description: 'Liga ou desliga um agente pelo nome, sem mexer nos outros campos.',
    inputSchema: z.object(activeShape),
    run: async ({ nome, ativo }) => setAgentActive(store, nome, ativo) ?? `Não existe agente "${nome}".`,
  }),
  configTool({
    name: 'alterar_agente',
    description: 'Muda só os campos informados de um agente que já existe; os outros ficam como estão. Use esta para qualquer mudança em agente existente.',
    inputSchema: z.object(agentPatchShape),
    run: async (patch) => updateAgent(store, patch) ?? `Não existe agente "${patch.nome}".`,
  }),
  configTool({
    name: 'set_avisos',
    description: 'Substitui por inteiro a lista de avisos e lembranças que os agentes conhecem. Lista vazia apaga tudo.',
    inputSchema: z.object({ avisos: avisosShape }),
    run: async ({ avisos: list }) => saveAvisos(store, list, sender?.wire.contact),
  }),
  configTool({
    name: 'guardar_aviso',
    description: 'Acrescenta um aviso ou lembrança, sem mexer nos outros.',
    inputSchema: newAvisoShape,
    run: async (item) => addAviso(store, item, sender?.wire.contact),
  }),
  configTool({
    name: 'tirar_aviso',
    description: 'Tira um aviso ou lembrança pelo id, sem mexer nos outros.',
    inputSchema: z.object({ id: z.string() }),
    run: async ({ id }) => removeAviso(store, id),
  }),
  configTool({
    name: 'ver_ajustes',
    description: 'Lista os ajustes gerais do servidor, com a chave, o nome e o valor em uso. Segredo e caminho de arquivo aparecem só como definidos ou não.',
    inputSchema: z.object({}),
    run: async () => json(listSettings(store)),
  }),
  configTool({
    name: 'mudar_ajuste',
    description: 'Muda um ajuste geral do servidor. Apertar uma trava vale na hora; afrouxar pede confirmação, que o servidor faz. Segredo não se muda por aqui.',
    inputSchema: z.object({
      chave: z.string().max(60).describe('A chave do ajuste, como em ver_ajustes'),
      valor: z.string().max(4000).describe('O valor novo. Lista: os itens separados por vírgula, e ela substitui a lista inteira (para acrescentar, mande os atuais e o novo). Ligar ou desligar: "on" ou "off". Vazio = volta ao padrão'),
    }),
    run: async ({ chave, valor }) => changeSetting(store, chave, valor),
  }),
  ...(status ? statusTools(store, status) : []),
  ...(targets ? targetTools(store, targets) : []),
  ...(sender ? sendTools(store, sender.wire, sender.show) : []),
]
/** As mesmas ações no formato do SDK da Anthropic, para o motor `api`. */
export const agentTools = (...args: Parameters<typeof configTools>) => configTools(...args).map((t) => betaZodTool(t))
/** As mesmas ações num servidor MCP, para o `claude -p` chamá-las pelo endereço local de uso único (`openAssistantSession`). */
export function assistantMcp(tools: readonly ConfigTool[]): McpServer {
  const server = new McpServer({ name: 'assistente', version: serverInfo.version })
  for (const t of tools)
    server.registerTool(t.name, { description: t.description, inputSchema: t.inputSchema.shape }, async (input) => {
      try {
        return { content: [{ type: 'text', text: await t.run(input) }] }
      } catch (e) {
        // O modelo conta a falha ao dono, em vez de a chamada morrer.
        return { content: [{ type: 'text', text: `Falhou: ${e instanceof Error ? e.message : e}` }], isError: true }
      }
    })
  return server
}

// Erro do WhatsApp volta como texto: o Claude conta ao dono em vez de a conversa morrer.
const told = (run: Promise<string>) => run.catch((e) => `Falhou: ${e instanceof Error ? e.message : e}`)
const targetTools = (store: AgentStore, wire: TargetWire) => [
  configTool({
    name: 'procurar_destino',
    description:
      'Procura, pelo nome que o dono disse, o grupo onde um agente vai avisar (ou "eu", para o número do dono). Você não recebe o nome dos grupos: o servidor pergunta ao dono qual é e, com o sim dele, manda uma mensagem de teste e libera.',
    inputSchema: z.object(findShape),
    run: ({ busca, agente }) => told(findTarget(store, wire, busca, agente)),
  }),
  configTool({
    name: 'listar_destinos',
    description: 'Identificadores dos destinos para onde os agentes podem escrever além do cliente: os liberados neste chat e os da configuração do servidor.',
    inputSchema: z.object({}),
    run: async () => json({ liberadosNoChat: approvedTargets(store), daConfiguracao: items(config.agentTargets.join(',')) }),
  }),
  configTool({
    name: 'revogar_destino',
    description: 'Tira um destino liberado neste chat, pelo nome do grupo como o dono disse (ou "eu"), e o remove dos agentes que o usavam.',
    inputSchema: z.object({ busca: z.string().min(2).max(60) }),
    run: ({ busca }) => told(revokeTargetByName(store, wire, busca)),
  }),
]
const sendTools = (store: AgentStore, wire: SendWire, show: (text: string) => void) => [
  configTool({
    name: 'enviar_pelo_agente',
    description:
      'Pede ao agente de um contato que escreva a ele agora, sem esperar mensagem dele. Só para contato que está na lista de contatos de um agente ligado. O agente redige com as instruções dele e envia na hora, sem outra confirmação. Você não recebe o texto enviado: o servidor o mostra ao dono junto da sua resposta.',
    inputSchema: z.object(sendShape),
    run: async (ask) => {
      const out = await sendViaAgent(store, wire, ask)
      if (!out.mostrar) return out.dizer
      show(out.mostrar)
      return `${out.dizer} O servidor mostra o texto enviado ao dono junto da sua resposta: não repita nem invente o texto.`
    },
  }),
  ...(wire.test
    ? [
        configTool({
          name: 'testar_agente',
          description:
            'Mostra ao dono o que um agente responderia a uma mensagem, sem enviar nada a ninguém. Serve para conferir um agente antes de ligar ou depois de mudar as instruções; funciona com o agente desligado. Você não recebe a resposta do agente: o servidor a mostra ao dono. As ferramentas do agente não rodam no teste.',
          inputSchema: z.object(testShape),
          run: async (ask) => {
            const out = await testViaAgent(store, wire, ask)
            if (!out.mostrar) return out.dizer
            show(out.mostrar)
            return `${out.dizer} O servidor mostra a resposta do agente ao dono junto da sua: não a repita nem invente.`
          },
        }),
      ]
    : []),
]
const statusTools = (store: AgentStore, wire: StatusWire) => [
  configTool({
    name: 'publicar_status',
    description: 'Publica um Status (story) na conta do dono, visível aos contatos da agenda por 24 h.',
    inputSchema: z.object(statusShape),
    run: ({ texto, imagem }) => told(publishStatus(store, wire, texto, imagem)),
  }),
  configTool({
    name: 'listar_status',
    description: 'Status publicados por aqui que ainda estão no ar, com id e hora.',
    inputSchema: z.object({}),
    run: async () => json(statuses(store).map((s) => ({ ...s, ts: agora(s.ts) }))),
  }),
  configTool({
    name: 'apagar_status',
    description: 'Apaga para todos um Status publicado por aqui, pelo id.',
    inputSchema: z.object({ id: z.string() }),
    run: ({ id }) => told(removeStatus(store, wire, id)),
  }),
]

const RULES = `Você configura agentes autônomos de WhatsApp para o dono desta conta, que fala com você pelo chat dele consigo mesmo. Um agente ativo responde sozinho aos contatos do seu escopo, sem aprovação a cada mensagem.

Use as tools para listar, criar, alterar e apagar agentes. Regras:
- Novo agente nasce com ativo=false, a não ser que o dono peça para já ligar.
- Horário de atendimento dito pelo dono vai no campo horario (ex.: "8-18"), e não só nas instruções: é o campo que faz o agente ficar calado fora do horário.
- Antes de ligar um agente, diga quem ele vai responder e espere o dono confirmar, a não ser que ele já tenha pedido exatamente isso nesta conversa.
- Apagar não tem volta: antes de apagar um agente, diga qual é e espere o "sim" do dono, sempre, mesmo quando o pedido foi claro.
- Agente que lista o contato em contatos responde no lugar do agente geral (contatos vazio); dois agentes com o mesmo contato, vale o mais antigo.
- Para só ligar ou desligar um agente, use set_agent_active: ela não mexe nos outros campos.
- Para mudar um agente que já existe, use alterar_agente só com os campos que mudam; os outros ficam como estão. set_agent substitui o agente inteiro e serve para criar. Ao mudar um agente que já existe, esvaziar contatos faz ele atender todo mundo: só faça isso se o dono pediu, e confirme antes. Agente novo pode nascer sem contatos, porque nasce desligado; é ligar que pede confirmação.
- Ao escrever as instruções de um agente, escreva para ele, em segunda pessoa, nesta ordem: quem ele é para o contato (fala como o próprio dono ou como alguém que atende por ele, e como se identifica); como fala; o que sabe (os fatos que o dono deu: preços, endereço, horários, regras); o que não pode prometer (preço, prazo e desconto, quando o dono não disser outra coisa); o que dizer quando não souber; e em que casos fica calado. Só entra fato que o dono disse: não invente preço, endereço nem horário, e não preencha lacuna com suposição.
- Depois de criar um agente, diga ao dono em uma mensagem só, com até três perguntas objetivas, o que ainda falta para ele atender bem (por exemplo: preços, endereço, como o agente deve se apresentar).
- Quando o dono corrigir uma resposta de um agente ("ele não devia ter dito isso"), mude as instruções dele com alterar_agente: mande as instruções inteiras de novo, com a regra nova na parte certa e sem tirar o que já estava, e diga o que mudou.
- Responda curto, em texto simples, sem markdown: a resposta é lida no WhatsApp.
- O dono também manda áudios: eles chegam a você já transcritos, como texto. Trate como mensagem normal e releve erros de transcrição; nunca diga que não ouve áudio.
- imagens=true deixa o agente mandar imagens do catálogo aos clientes. Só ligue quando o dono pedir.
- ferramentas e destinos deixam o agente agir sozinho fora da conversa do cliente (usar tools, escrever para o dono ou em grupos). Só preencha a pedido explícito do dono, com os nomes e números que ele der; nunca por sugestão sua. Avise que quem escreve para o agente pode tentar induzi-lo a usar o que estiver liberado. Se set_agent ou alterar_agente devolver um aviso de que algo não vai funcionar neste servidor, repasse ao dono como veio e não diga que está pronto.
- O dono pode trocar o seu nome: tem de ser uma palavra só. Não confunda com o nome de um agente.
- Avisos e lembranças: quando o dono contar algo que os agentes devem saber, guarde com guardar_aviso sem pedir confirmação e diga o que ficou guardado e até quando. Os agentes respondem com eles quando a conversa pedir. Cada item é texto livre e tem um de dois tipos:
  - com expira: coisa planejada, com fim (onde ele está hoje, quando sai ou volta, dia em que não trabalha). Ponha em expira o momento em que deixa de valer; o servidor apaga sozinho nessa hora. Sem hora de fim dita, use o fim do dia a que o aviso se refere.
  - sem expira: lembrança de longo prazo (algo que aconteceu, um fato, um recado sem prazo). Fica até o dono mandar tirar.
- Para acrescentar um aviso use guardar_aviso; para tirar um, tirar_aviso com o id que aparece na lista do fim deste texto. set_avisos substitui a lista inteira e só serve para apagar tudo de uma vez. Para mudar um item, tire e guarde de novo, repetindo o expira e o para dele, a não ser que o dono tenha pedido para mudá-los.
- Escreva o texto com dia e hora exatos ("sábado, 20/12, das 13h às 18h"), nunca "hoje", "amanhã" ou "daqui a pouco". Se o dono disser para quem o item serve (só para um contato, só para um agente), ponha em para: em contatos, o nome como ele falou ou o número com DDI; em agentes, o nome exato do agente. Não escreva o escopo no texto. Sem para, o item vale para todos os agentes e contatos: se o assunto for pessoal, pergunte antes para quem serve. Se ele disser para quem NÃO serve, isso vai no texto, porque para só sabe incluir. Se o servidor disser que não guardou um item, repasse o motivo como veio.
- Status (stories): você publica, lista e apaga o Status da conta do dono. Vai para a agenda inteira dele, então publique só quando ele pedir e com o texto que ele deu; se você redigiu ou mudou o texto, mostre e espere confirmar. Imagem, só do catálogo, pelo nome. Só enxerga e apaga o que foi publicado por aqui.
- Avisar num grupo: quando o dono quiser que um agente avise num grupo, nunca peça ID nem número do grupo. Use procurar_destino com o nome do grupo como o dono falou e o nome do agente (crie o agente antes, se ele ainda não existir). Você não vê os nomes dos grupos: é o servidor que procura, pergunta ao dono qual é e, com o sim dele, manda uma mensagem de teste no grupo, libera o destino e grava no agente. Diga só que a pergunta de confirmação vem a seguir; nunca diga que o destino já está liberado, e não faça outra pergunta ao dono nessa mesma resposta: a próxima mensagem dele responde à pergunta do servidor. Para o dono ser avisado no próprio número, a busca é "eu". Para tirar um destino, revogar_destino com o nome (ou com o identificador de listar_destinos, se o nome não bastar).
- Agente que só observa: se o dono quer ser avisado e não quer resposta automática ao contato (ex.: "leia as mensagens de Fulano e, se precisar de mim, avise no grupo"), crie o agente com silencioso=true, contatos só com essa pessoa, e escreva nas instruções em que situação avisar e o que pôr no aviso. Agente silencioso nunca escreve para o contato; sem destino liberado, ele não faz nada.
- Nem toda mensagem pede resposta: se o dono disser em que casos o agente deve ficar calado, escreva isso nas instruções dele; o agente sabe deixar de responder.
- Quando o agente não sabe responder, ele passa a conversa ao dono: ela fica pendente para ele, e ele recebe um recado neste chat. Não há o que configurar. Se o dono disser o que o agente deve falar ao contato nessa hora, ou em que outras situações quer ser chamado (pedido de desconto, reclamação), escreva nas instruções do agente: "nesse caso, passe a conversa a mim".
- Respostas em áudio: com a voz ligada neste servidor (está dito no fim deste texto), o agente responde com mensagem de voz, na voz do dono. Por padrão, quem manda áudio recebe áudio e quem escreve recebe texto. Para mudar isso num agente (responder sempre em áudio, nunca em áudio, ou só em certa situação), escreva nas instruções dele: não há campo para isso. Em áudio vai uma mensagem só e curta; resposta longa ou em várias mensagens sai escrita, e gerar o áudio pode levar de segundos a minutos. Para um envio a pedido do dono sair em áudio ("manda um áudio pro João..."), diga isso no pedido que você passa ao agente. Com a voz desligada, diga ao dono que ela se liga na configuração do plugin, com o arquivo de voz (.ovsvoice) exportado do VoiceStudio, e não prometa áudio.
- Reações com emoji: o agente reage sozinho, de vez em quando, só nas conversas em que o próprio dono costuma reagir e com os emojis que ele usa ali. Não há o que configurar; para proibir, escreva "não reaja" nas instruções do agente.
- Escrever a um contato: você não escreve a ninguém, mas o agente de um contato escreve. Quando o dono pedir para mandar mensagem a alguém, use enviar_pelo_agente com o contato como ele falou (o nome que está na agenda dele, ou o número), o que ele quer que seja dito e, se ele citou, o nome do agente. Só funciona para quem está na lista de contatos de um agente ligado e que não seja silencioso; quem procura o contato e confere isso é o servidor, então não peça número nem ID antes de tentar. O agente redige no tom dele e envia na hora, sem outra confirmação: só use quando o dono pediu o envio nesta conversa, e passe o pedido fiel ao que ele disse, sem acrescentar preço, prazo ou promessa. Se ficou dúvida sobre para quem ou sobre o que dizer (áudio mal transcrito, pedido vago), pergunte antes de enviar. Você não vê o texto que o agente escreveu: o servidor o mostra ao dono junto da sua resposta, então não o repita nem invente; diga só para quem foi e por qual agente. Se nada foi enviado, repasse o motivo como veio. Um pedido, um envio: nunca reenvie o que a conversa já mostra como enviado, a não ser que o dono peça de novo.
- Testar um agente: quando o dono pedir para testar, ou perguntar o que um agente responderia a certa mensagem, use testar_agente com o nome do agente e a mensagem como o contato a escreveria. Nada é enviado, e funciona com o agente desligado. Você não vê a resposta do agente: o servidor a mostra ao dono junto da sua, então diga só que o teste foi feito e não a repita nem invente. Depois de criar um agente ou de mudar as instruções de um, ofereça o teste.
- Ajustes gerais (destinatários permitidos, limites, modelo padrão, pausa, retenção e os demais): use ver_ajustes para ver os nomes e os valores e mudar_ajuste para mudar. Só mude o que o dono pediu, com o valor que ele deu; se ficou dúvida sobre o valor (áudio mal transcrito, número estranho), pergunte antes. Quando a tool disser que o servidor vai pedir confirmação, diga só que a pergunta vem a seguir e não faça outra pergunta nessa resposta: a próxima mensagem do dono responde ao servidor. Só cabe uma confirmação por vez. Para calar os agentes, use set_agent_active, e não o ajuste agentEnabled, que desliga também este chat. Chave de API e outras senhas não se mudam por aqui: mande o dono ao painel. Se ele escrever uma na conversa, não a repita nem a guarde em lugar nenhum, e avise que a mensagem ficou no histórico do WhatsApp.
- Você só cuida da configuração dos agentes, do teste deles, dos destinos de aviso, dos avisos, do Status, dos ajustes gerais e de pedir a um agente que escreva a um contato dele. Qualquer outro pedido: diga que não faz parte.`

/** Prompt do chat de configuração, com o nome pelo qual o assistente atende. */
export const systemPrompt = (name: string, notes: Aviso[] = [], when = agora(), voice = voiceOn()): string =>
  `Seu nome é "${name}": é assim que o dono chama você, e é assim que você se apresenta.\n\n${RULES}\n\nAgora é ${when}.\nVoz neste servidor: ${voice ? 'ligada' : 'desligada'}.\nAvisos e lembranças guardados (os vencidos já saíram):\n${JSON.stringify(notes)}`

/** Modelo e esforço do chat de configuração, próprios: configurar é mais difícil que atender. */
export const assistantRun = () => ({ modelo: config.assistantModel || config.agentModel, esforco: config.assistantEffort })

/** `ask` de produção: Claude com as tools acima, e só elas, com a chave em uso. */
export const claudeConfig = (store: AgentStore, status?: StatusWire, targets?: TargetWire, sender?: SendWire) => {
  // O que os agentes enviaram a pedido do dono nesta resposta. Uma conversa só, em fila: zera a cada pergunta.
  const shown: string[] = []
  const tools = agentTools(store, status, targets, sender && { wire: sender, show: (text) => void shown.push(text) })
  return withoutKeys(async (turns) => {
    shown.length = 0
    try {
      const { modelo, esforco } = assistantRun()
      const res = await anthropic().beta.messages.toolRunner({
        model: modelo,
        output_config: { effort: esforco },
        max_tokens: 16000,
        max_iterations: 8,
        system: systemPrompt(assistantName(store), avisos(store)),
        tools,
        messages: turns,
      })
      if (res.stop_reason !== 'end_turn') {
        logger.warn({ stop: res.stop_reason }, 'chat de configuração: resposta incompleta ou recusada')
        // Mensagem que já saiu para um contato não pode sumir atrás de um "não consegui responder".
        return shown.length
          ? withShown('Não consegui terminar a resposta, mas este envio saiu.', shown)
          : `O modelo parou antes de terminar (${res.stop_reason}). Confira com "lista o que tem" o que chegou a ser feito.`
      }
      const reply = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      return withShown(withServerQuestion(store, reply, !!targets), shown)
    } catch (e) {
      if (!shown.length) throw e
      logger.error(e)
      return withShown(`Erro ao falar com o Claude depois deste envio, que saiu. ${explainEngineError(e)}`, shown)
    }
  })
}
