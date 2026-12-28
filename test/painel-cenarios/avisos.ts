// Cenários da tela de avisos e lembranças. Tudo inventado; as datas contam a partir de agora, no relógio do servidor.
//
// `avisos-fuso` só diz algo com o servidor noutro fuso: TZ=Asia/Tokyo node test/painel-dev.ts avisos-fuso
import type { Aviso } from '../../src/config-chat.ts'
import { MINUTO, type Cenarios, type Mundo } from '../painel-dev.ts'

const HORA = 60 * MINUTO
const DIA = 24 * HORA
/** Hora de parede do servidor daqui a `ms`. */
function daqui(ms: number): string {
  const em = Date.now() + ms
  return new Date(em - new Date(em).getTimezoneOffset() * MINUTO).toISOString().slice(0, 16)
}
const amanhaAs = (hora: string): string => `${daqui(DIA).slice(0, 10)}T${hora}`

const ANA = '5511900000002@s.whatsapp.net'
const ANA_LID = '200000000000002@lid'
const BETO = '5511900000003@s.whatsapp.net'
const SO_LID = '200000000000009@lid'
const para = (agentes: string[] = [], contatos: string[] = []) => ({ agentes, contatos })

function base(m: Mundo): void {
  for (const [nome, ativo] of [['padaria', 1], ['suporte', 1], ['aluguel', 0]] as const)
    m.store.setAgent({ nome, instrucoes: 'Agente de exemplo.', ativo, contatos: '', horario: '', imagens: 0, ferramentas: '', destinos: '', modelo: '', esforco: '', silencioso: 0 } as Parameters<typeof m.store.setAgent>[0])
  const contatos = [
    { id: ANA, lid: ANA_LID, name: 'Ana Prado', notify: 'aninha' },
    { id: BETO, name: 'Beto Encanador' },
    { id: '5511900000004@s.whatsapp.net', name: 'Bia Contabilidade' },
    { id: '5511900000005@s.whatsapp.net', notify: 'Banco Oficial' }, // nome que o próprio contato escolheu
    { id: SO_LID },
    { id: '5511900000006@s.whatsapp.net', name: 'Carolina de Albuquerque Montenegro e Vasconcelos do Nascimento' },
  ]
  for (const c of contatos) m.store.saveContact(c)
  for (let n = 10; n < 35; n++) m.store.saveContact({ id: `55119000000${n}@s.whatsapp.net`, name: `Cliente ${n}` })
}
const guardar = (m: Mundo, lista: Aviso[]) => m.store.setSetting('avisos', JSON.stringify(lista.map((a, i) => ({ ...a, id: a.id ?? `ex${i}` }))))

const ALGUNS = (): Aviso[] => ([
  { texto: 'Não faço entrega aos domingos.', expira: '', para: para() },
  { texto: 'Em reunião. Depois eu retorno as ligações.', expira: daqui(2 * HORA), para: para() },
  { texto: 'O forno está em manutenção: sem pão francês até a tarde.', expira: amanhaAs('14:00'), para: para(['padaria']) },
  { texto: 'O orçamento da reforma sai na segunda, por escrito.', expira: daqui(5 * DIA), para: para([], [ANA, ANA_LID, BETO]) },
  { texto: 'A chave do apartamento fica com o porteiro.', expira: '', para: para(['aluguel'], [ANA, ANA_LID]) },
] as Aviso[]).map((a, i) => ({ ...a, id: `ex${i}` }))

export const cenarios: Cenarios = {
  'avisos-vazio': base,
  'avisos-alguns': (m) => {
    base(m)
    guardar(m, ALGUNS())
  },
  'avisos-cheio': (m) => {
    base(m)
    guardar(m, Array.from({ length: 30 }, (_, i) =>
      i === 3
        ? { texto: 'Regras da encomenda de fim de ano, em detalhe. '.repeat(11).slice(0, 499) + '.', expira: daqui(9 * DIA), para: para(['padaria', 'suporte', 'aluguel']) }
        : i === 7
          ? { texto: `Endereço sem espaço: ${'umapalavrasemfim'.repeat(9)}`, expira: '', para: para() }
          : { texto: `Lembrança de exemplo número ${i + 1}.`, expira: i % 3 ? '' : daqui((i + 1) * DIA), para: para() },
    ))
  },
  'avisos-fuso': (m) => cenarios['avisos-alguns']!(m),
  // Escopos fora do comum: agente que já não existe, contato só com LID, nome longo, apelido, dez contatos.
  'avisos-escopos': (m) => {
    base(m)
    guardar(m, [
      { texto: 'Vale para um agente que foi apagado.', expira: '', para: para(['mercearia']) },
      { texto: 'Vale para um contato que o WhatsApp não identifica.', expira: '', para: para([], [SO_LID]) },
      { texto: 'Vale para quem não está na agenda e para um nome longo.', expira: '', para: para([], ['5511900000005@s.whatsapp.net', '5511900000006@s.whatsapp.net', '5511977777777']) },
      { texto: 'Vale para muita gente.', expira: '', para: para(['padaria', 'suporte'], Array.from({ length: 10 }, (_, i) => `55119000000${i + 10}@s.whatsapp.net`)) },
    ])
  },
  'avisos-sem-agentes': (m) => m.store.saveContact({ id: ANA, name: 'Ana Prado' }),
  'avisos-nao-grava': (m) => {
    cenarios['avisos-alguns']!(m)
    m.falha = /^PUT \/api\/avisos/
  },
  'avisos-nao-carrega': (m) => {
    base(m)
    m.falha = /^GET \/api\/avisos/
  },
  'avisos-sem-lista-de-agentes': (m) => {
    cenarios['avisos-alguns']!(m)
    m.falha = /^GET \/api\/(agentes|contatos)/
  },
  // O chat de configuração mexe na lista com a tela aberta: em 6 s, tira o primeiro e guarda outro.
  'avisos-muda-por-fora': (m) => {
    cenarios['avisos-alguns']!(m)
    m.depois(6_000, () => guardar(m, [...ALGUNS().slice(1), { texto: 'Guardado pelo chat.', expira: '', para: para(), id: 'chat' }]))
  },
}
