// Cenários da tela de Atividade e das pausas. Tudo inventado; nenhuma linha traz texto de mensagem.
import { setChatPause } from '../../src/config-chat.ts'
import { activityView } from '../../src/painel.ts'
import type { ActivityEntry, Outcome } from '../../src/store.ts'
import { MINUTO, type Cenarios, type Mundo } from '../painel-dev.ts'

type Decisao = [Outcome, string, string?]
const DECISOES: Decisao[] = [
  ['respondida', ''],
  ['respondida', ''],
  ['calado', 'instrucoes'],
  ['sem_resposta', 'erro_motor', 'Limite de uso do Claude atingido, ou o serviço está sobrecarregado. Tente mais tarde.'],
  ['respondida', '', 'entregou documento (pdf, 120 KB)'],
  ['em_pausa', 'pausa', 'até 14:32'],
  ['fora_do_escopo', 'fora_do_horario'],
  ['respondida', 'sem_voz', 'a mensagem passou de 500 caracteres'],
  ['avisou_o_dono', '', '1 destino'],
  ['respondida', ''],
  ['fora_do_escopo', 'sem_agente'],
  ['sem_resposta', 'limite_conversa'],
  ['respondida', 'pedido_do_dono'],
  ['calado', 'observador'],
  ['sem_resposta', 'midia_sem_texto'],
  ['respondida', ''],
  ['sem_resposta', 'erro_envio', 'Erro do motor: caiu no meio do envio'],
]
const NOMES = ['Ana Souza', 'Bruno Lima', 'Carla (padaria)', null, 'Diego Prado', 'Dona Lúcia', 'Eduardo', 'Fernanda Reis', 'Oficina do Zé', 'Gabriela Nunes', 'Hélio', 'Iara Martins']
const numero = (i: number) => `55119${String(80_000_000 + i * 1_234_567).slice(0, 8)}@s.whatsapp.net`

function comContatos(m: Mundo, nomes: (string | null)[] = NOMES): void {
  nomes.forEach((nome, i) => nome && m.store.saveContact({ id: numero(i), name: nome }))
  m.store.saveContact({ id: '187654321098765@lid', name: undefined })
}
const agenteDe = (i: number) => (i % 3 === 2 ? 'suporte' : 'padaria')

/** `quantas` decisões, uma a cada `cada` minutos, terminando há 2 minutos. */
function preencher(m: Mundo, quantas: number, cada: number, contatos = NOMES.length): void {
  const agora = Date.now()
  for (let i = quantas - 1; i >= 0; i--) {
    const [outcome, reason, detail = ''] = DECISOES[(i * 5 + 3) % DECISOES.length]!
    m.store.recordActivity({ ts: agora - 2 * MINUTO - i * cada * MINUTO, chat: i % 23 === 7 ? '187654321098765@lid' : numero((i * 7) % contatos), agent: outcome === 'fora_do_escopo' ? '' : agenteDe(i), outcome, reason, detail })
  }
}
/** Conversas com algo sem resposta, como no servidor de verdade; o texto fica no banco de exemplo e a rota não o mostra. */
function esperar(m: Mundo, quais: number[]): void {
  for (const i of quais) m.store.save({ key: { remoteJid: numero(i), id: `espera-${i}` }, message: { conversation: 'exemplo' }, messageTimestamp: Math.floor(Date.now() / 1000) }, true)
  m.pedemODono = quais.length
}
const agora = (m: Mundo, chat: string, outcome: Outcome, reason = '', detail = '') => {
  const e: ActivityEntry = { ts: Date.now(), chat, agent: outcome === 'fora_do_escopo' ? '' : 'padaria', outcome, reason, detail }
  m.store.recordActivity(e)
}

export const cenarios: Cenarios = {
  'atividade-vazia': () => undefined,
  'atividade-vazia-desligado': (m) => m.store.setSetting('autonomousOff', '1'),
  'atividade-dia': (m) => {
    comContatos(m)
    preencher(m, 40, 31)
    esperar(m, [0, 11])
  },
  // Quem espera o dono sem o agente ter tentado: o Início conta, e o filtro "Sem resposta" vem vazio.
  'atividade-esperam': (m) => {
    comContatos(m)
    agora(m, numero(0), 'fora_do_escopo', 'fora_do_horario')
    agora(m, numero(1), 'calado', 'instrucoes')
    agora(m, numero(2), 'respondida')
    esperar(m, [0, 1, 4, 5])
  },
  // O agente não soube responder e passou duas conversas ao dono; numa delas o recado não saiu.
  'atividade-passagens': (m) => {
    comContatos(m)
    preencher(m, 12, 31)
    agora(m, numero(2), 'passou_ao_dono')
    agora(m, numero(5), 'passou_ao_dono', '', 'o recado a você não saiu')
    for (const i of [2, 5]) m.store.openHandoff(numero(i), 'padaria', Date.now())
    m.pedemODono = 2
  },
  // Uma linha nova a cada 5 s, e uma "sem resposta" que vira "respondida".
  'atividade-ao-vivo': (m) => {
    comContatos(m)
    preencher(m, 24, 31)
    esperar(m, [1])
    agora(m, numero(1), 'sem_resposta', 'erro_motor', 'O modelo demorou demais e a resposta foi cancelada.')
    const [linha] = m.store.activity(1)
    // O servidor de hoje grava a resposta em outra linha; a troca na mesma linha é só daqui, e some ao recarregar.
    m.depois(8_000, () => m.publicar('atividade', { ...activityView(m.store, linha!), situacao: 'respondida', motivo: '', detalhe: '' }))
    let n = 0
    m.aCada(5_000, () => {
      const [outcome, reason, detail] = DECISOES[(n * 3) % DECISOES.length]!
      agora(m, numero(2 + (n++ % 9)), outcome, reason, detail)
    })
  },
  'atividade-longa': (m) => {
    const longo = 'Maria Aparecida dos Santos Albuquerque de Vasconcelos Filha'
    comContatos(m, [`${longo}!`.slice(0, 60), 'Ana', null, 'Sr. Wolfeschlegelsteinhausenbergerdorff', 'Zé', ...NOMES])
    preencher(m, 300, 17, 17)
    m.store.recordActivity({ ts: Date.now(), chat: numero(0), agent: 'atendimento-da-padaria-do-bairro-aos-sabados', outcome: 'sem_resposta', reason: 'erro_motor', detail: 'Claude Code não encontrado neste servidor (comando "claude"). Instale-o ou defina a chave da Claude API.' })
    setChatPause(m.store, numero(0), true, 20 * 24 * 60)
    esperar(m, [0, 1, 2, 3, 4, 5])
  },
  pausas: (m) => {
    comContatos(m)
    preencher(m, 12, 31)
    setChatPause(m.store, numero(5), true, 1)
    setChatPause(m.store, numero(0), true, 28)
    setChatPause(m.store, numero(8), true, 16 * 60)
    agora(m, numero(0), 'em_pausa', 'pausa', 'até 14:32')
  },
  // O contato está em pausa longa pelo número, e a decisão chegou pelo outro endereço dele.
  'pausa-gemea': (m) => {
    m.store.saveContact({ id: numero(0), lid: '777@lid', name: 'Ana Souza' })
    agora(m, '777@lid', 'em_pausa', 'pausa', 'até 14:32')
    setChatPause(m.store, numero(0), true, 20 * 60)
  },
  // Em pausa pelos dois endereços, com tempos diferentes, e sem nenhuma decisão que ligue um ao outro.
  'pausa-dois-enderecos': (m) => {
    m.store.saveContact({ id: numero(0), lid: '777@lid', name: 'Ana Souza' })
    setChatPause(m.store, '777@lid', true, 30)
    setChatPause(m.store, numero(0), true, 20 * 60)
  },
  'pausas-muitas': (m) => {
    cenarios.pausas!(m)
    for (let i = 1; i < 12; i++) setChatPause(m.store, numero(i), true, 10 + i * 7)
  },
  'pausa-erro': (m) => {
    cenarios.pausas!(m)
    m.falha = /^PUT \/api\/pausas/
  },
  'atividade-erro': (m) => {
    cenarios['atividade-dia']!(m)
    m.falha = /^GET \/api\/atividade/
  },
}
