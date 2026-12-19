// Chat de configuração: o dono escreve no chat dele consigo mesmo e o Claude ajusta os agentes.
// Não importa whatsapp.ts: quem decide que a mensagem veio do dono (fromMe + chat próprio) é o
// server.ts; aqui só chega texto já autenticado.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { config } from './config.ts'
import { makeRateLimit } from './guard.ts'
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
}

export type Turn = { role: 'user' | 'assistant'; content: string }
export type AgentStore = { agents(): Agent[]; setAgent(a: Agent): void; deleteAgent(nome: string): boolean }

export type ConfigDeps = {
  ask: (turns: Turn[]) => Promise<string | undefined>
  send: (chat: string, text: string) => Promise<unknown>
  /** Primeira palavra que acorda o chat; sem ela a mensagem é uma anotação e fica intocada. */
  wakeWord: string
  /** Depois de acordado, quanto tempo a conversa segue sem repetir a palavra. */
  sessionMs: number
  now?: () => number
}

/**
 * Em áudio, "agente" e "a gente" soam igual e o whisper escolhe qualquer um. Só para transcrições:
 * troca "a gente"/"gente" no começo pela palavra de chamada. Texto digitado não passa por aqui.
 */
export const fixSpokenWake = (text: string, wakeWord: string): string =>
  wakeWord.toLowerCase() === 'agente' ? text.replace(/^\s*(a\s+)?gente(?![\p{L}\p{N}])/iu, wakeWord) : text

export function makeConfigChat(d: ConfigDeps) {
  const now = d.now ?? Date.now
  const wake = new RegExp(`^\\s*${d.wakeWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])[\\s,:;.!-]*`, 'iu')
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
export const agentTools = (store: AgentStore) => [
  betaZodTool({
    name: 'list_agents',
    description: 'Lista os agentes autônomos cadastrados, com todos os campos.',
    inputSchema: z.object({}),
    run: async () => json(store.agents()),
  }),
  betaZodTool({
    name: 'set_agent',
    description: 'Cria um agente ou substitui por inteiro o que tem o mesmo nome. Ativo = responde sozinho.',
    inputSchema: z.object(agentShape),
    run: async (a) => {
      store.setAgent({ ...a, ativo: +a.ativo })
      return `Agente "${a.nome}" salvo, ${a.ativo ? 'ativo' : 'inativo'}.`
    },
  }),
  betaZodTool({
    name: 'delete_agent',
    description: 'Apaga um agente pelo nome.',
    inputSchema: z.object({ nome: z.string() }),
    run: async ({ nome }) => (store.deleteAgent(nome) ? `Agente "${nome}" apagado.` : `Não existe agente "${nome}".`),
  }),
]

export const SYSTEM = `Você configura agentes autônomos de WhatsApp para o dono desta conta, que fala com você pelo chat dele consigo mesmo. Um agente ativo responde sozinho aos contatos do seu escopo, sem aprovação a cada mensagem.

Use as tools para listar, criar, alterar e apagar agentes. Regras:
- Novo agente nasce com ativo=false, a não ser que o dono peça para já ligar.
- Antes de ligar um agente ou apagar um, diga o que vai fazer e espere o dono confirmar, a não ser que ele já tenha pedido exatamente isso nesta conversa.
- set_agent substitui o agente inteiro: para mudar um campo, liste antes e reenvie os demais iguais.
- Ao escrever instruções para um agente, inclua o que ele não pode prometer (preço, prazo, desconto) quando o dono não disser.
- Responda curto, em texto simples, sem markdown: a resposta é lida no WhatsApp.
- O dono também manda áudios: eles chegam a você já transcritos, como texto. Trate como mensagem normal e releve erros de transcrição; nunca diga que não ouve áudio.
- Você só cuida da configuração dos agentes. Qualquer outro pedido: diga que não faz parte.`

let client: Anthropic | undefined

/** `ask` de produção: Claude com as três tools acima, e só elas. Credencial: ANTHROPIC_API_KEY. */
export const claudeConfig = (store: AgentStore) => {
  const tools = agentTools(store)
  return async (turns: Turn[]): Promise<string | undefined> => {
    client ??= new Anthropic()
    const res = await client.beta.messages.toolRunner({
      model: config.agentModel,
      max_tokens: 16000,
      max_iterations: 8,
      system: SYSTEM,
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
