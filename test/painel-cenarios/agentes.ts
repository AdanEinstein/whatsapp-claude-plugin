// Cenários das telas de agentes. Tudo inventado: números, nomes, grupos e instruções.
import { CONTA, type Cenarios, type Mundo, type Partes } from '../painel-dev.ts'

type Agente = Parameters<Mundo['store']['setAgent']>[0]
const BASE = { ativo: 1, contatos: '', horario: '', imagens: 0, ferramentas: '', destinos: '', modelo: '', esforco: '', silencioso: 0, entregas: '' }
const criar = (m: Mundo, a: Pick<Agente, 'nome' | 'instrucoes'> & Partial<Agente>) => m.store.setAgent({ ...BASE, ...a } as Agente)

const ANA = '5511900000011@s.whatsapp.net'
const BRUNO = '5511900000012@s.whatsapp.net'
const BRUNO_LID = '100000000000012@lid'
const GRUPO = '120363000000000001@g.us'
const EU = CONTA.replace(/:\d+@/, '@')

/** Agenda, destinos liberados e motor que aceita destinos. */
function mundo(m: Mundo): void {
  for (const [id, name, notify, lid] of [
    [ANA, 'Ana Souza', undefined, undefined],
    [BRUNO, 'Bruno Lima', undefined, BRUNO_LID],
    ['5521900000013@s.whatsapp.net', undefined, 'carlinhos 🎸', undefined],
    ['5511900000014@s.whatsapp.net', 'Ana Clara, mãe do Théo (escola, turma da tarde, 3º B)', undefined, undefined],
    ...Array.from({ length: 25 }, (_, i) => [`55119000001${String(i).padStart(2, '0')}@s.whatsapp.net`, `Cliente ${i + 1}`, undefined, undefined] as const),
  ] as const) m.store.saveContact({ id, name, notify, lid })
  m.store.setSetting('cfg:agentEngine', 'claude')
  m.store.setSetting('approvedTargets', JSON.stringify([EU, GRUPO]))
  m.grupos = [{ jid: GRUPO, nome: 'Pedidos da loja', participantes: 4, soAdminsEscrevem: false, criadoPorMim: true }]
}

const LOJA = 'Você atende a Padaria Exemplo. Abrimos de segunda a sábado, das 7h às 19h, na Rua das Flores, 100.\n\nResponda em até três frases, com educação. Se pedirem encomenda, anote o que é, para quando e o nome.\n\nNão prometa preço, prazo de entrega nem desconto: diga que o dono confirma.'

function alguns(m: Mundo): void {
  mundo(m)
  criar(m, { nome: 'loja', instrucoes: LOJA, imagens: 1, destinos: `${EU},${GRUPO}` })
  criar(m, { nome: 'família', instrucoes: 'Diga que estou trabalhando e que respondo à noite.', contatos: `${ANA},${BRUNO}`, horario: '8-18' })
  criar(m, { nome: 'vigia de cobranças', instrucoes: 'Avise quando alguém falar em boleto vencido.', contatos: '5521900000013', silencioso: 1, destinos: EU, horario: '22-6' })
  criar(m, { nome: 'plantão', instrucoes: 'Atende quem escrever fora do horário.', ativo: 0 })
}

export const cenarios: Cenarios = {
  'agentes-vazio': mundo,
  'agentes-alguns': alguns,
  'agentes-avisos': (m) => {
    mundo(m)
    criar(m, { nome: 'vigia', instrucoes: 'Observa e avisa.', contatos: ANA, silencioso: 1 })
    criar(m, { nome: 'pedidos', instrucoes: 'Anota pedidos.', contatos: BRUNO, destinos: `${GRUPO},120363000000009999@g.us,5511900000099` })
    criar(m, { nome: 'agenda', instrucoes: 'Marca horários.', contatos: '5511900000105', ferramentas: 'mcp__agenda__criar_evento, mcp__agenda__listar_eventos', entregas: 'texto,documento', ativo: 0, modelo: 'claude-haiku-5-5', esforco: 'medium' })
  },
  // O segundo Bruno está pelo LID: é a mesma pessoa. E dois agentes atendem todos.
  'agentes-disputa': (m) => {
    alguns(m)
    criar(m, { nome: 'fornecedores', instrucoes: 'Trata de entregas.', contatos: `${BRUNO_LID},${ANA}` })
    criar(m, { nome: 'recepção', instrucoes: 'Dá boas-vindas.' })
  },
  // Como o chat de configuração grava: o número e o LID da mesma pessoa, os dois na lista.
  'agentes-dois-enderecos': (m) => {
    mundo(m)
    criar(m, { nome: 'bruno', instrucoes: 'Diga que respondo à noite.', contatos: `${BRUNO},${BRUNO_LID}` })
    criar(m, { nome: 'casa', instrucoes: 'Recados de casa.', contatos: `${BRUNO_LID},${ANA},${BRUNO}` })
  },
  'agentes-muitos': (m) => {
    mundo(m)
    criar(m, { nome: 'Atendimento da loja do centro, encomendas, trocas e dúvidas'.padEnd(60, '!').slice(0, 60), instrucoes: `${LOJA}\n\n`.repeat(40).slice(0, 8_000), contatos: Array.from({ length: 25 }, (_, i) => `55119000001${String(i).padStart(2, '0')}`).join(','), horario: '8-18' })
    criar(m, { nome: 'semespaco'.repeat(6), instrucoes: 'x'.repeat(300), contatos: '999999999999999@lid', horario: '8-8' })
    for (let i = 3; i <= 10; i++) criar(m, { nome: `agente ${i}`, instrucoes: 'Agente de exemplo.', contatos: `55119000001${String(i + 10)}`, ativo: i % 2 })
  },
  'agentes-autonomo-desligado': (m) => {
    alguns(m)
    m.store.setSetting('autonomousOff', '1')
  },
  // Toda escrita falha, e ler os destinos também.
  'agentes-erro': (m) => {
    alguns(m)
    m.falha = /^(PATCH|POST|DELETE) \/api\/agentes|^GET \/api\/destinos/
  },
  'agentes-lista-erro': (m) => {
    alguns(m)
    m.falha = /^GET \/api\/agentes/
  },
  // O motor da Claude API ignora destinos e ferramentas: o servidor avisa em cada agente que os usa.
  'agentes-motor-api': (m) => {
    alguns(m)
    m.store.setSetting('cfg:agentEngine', 'api')
  },
}

/**
 * O teste de agente, de mentira: demora um pouco e responde conforme o que o dono digitou, para olhar cada caso da tela.
 * "desconto": passaria a conversa; "ok": ficaria calado; "cardápio": imagem e duas mensagens; "erro": o motor falha;
 * "demora": meio minuto, para ver o "Parar de esperar".
 */
export const partes: Partes = () => ({
  async testar(agente, conversa) {
    const dito = conversa.at(-1)!.texto.toLowerCase()
    await new Promise((feito) => setTimeout(feito, dito.includes('demora') ? 30_000 : 1_200))
    if (dito.includes('erro')) throw new Error('motor de exemplo fora do ar')
    const base = { emAudio: false, calado: false, avisos: 0, semFerramentas: !!agente.ferramentas, ms: 1_200 }
    if (dito === 'ok') return { ...base, mensagens: [], calado: true }
    if (dito.includes('desconto')) return { ...base, mensagens: ['Desconto eu não consigo dar por aqui. Isso fica com o dono da loja.'], passaria: 'pede desconto na encomenda' }
    if (dito.includes('cardápio')) return { ...base, mensagens: ['Segue o cardápio de hoje.', 'Se quiser encomendar, é com um dia de antecedência.'], imagem: 'cardapio' }
    return { ...base, mensagens: ['O bolo de cenoura com cobertura é R$ 40. (resposta de exemplo)'] }
  },
})
