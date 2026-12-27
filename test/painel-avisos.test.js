// A lógica pura da tela de avisos (painel/telas/avisos-lib.js). O processo roda num fuso longe do Brasil de propósito:
// a validade é hora de parede do servidor, e nenhum fuso daqui pode entrar na conta.
process.env.TZ = 'Pacific/Kiritimati' // UTC+14
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avisosShape, saveAvisos, avisos as lerAvisos } from '../src/config-chat.ts'
import { aindaVale, ATALHOS, emOrdem, endereco, enumerar, escopoPorExtenso, igual, mesclar, MAX_AVISOS, MAX_ENDERECOS, MAX_TEXTO, mesmoRelogio, montar, novoId, pessoa, pessoasDe, recadoDeGuardado, validadePorExtenso, validar } from '../painel/telas/avisos-lib.js'

const AGORA = '2026-12-18T14:20' // sexta
const rascunho = (r = {}) => ({ texto: 'Em reunião.', expira: '', incompleta: false, soAgentes: false, agentes: [], soContatos: false, contatos: [], ...r })

test('validade por extenso: lê o texto como está, sem passar pelo fuso de ninguém', () => {
  assert.equal(new Date(2026, 0, 1).getTimezoneOffset(), -840, 'o teste precisa rodar noutro fuso')
  const casos = [
    ['', 'sem prazo'],
    ['2026-12-18T18:00', 'até hoje, às 18:00'],
    ['2026-12-18T23:59', 'até hoje, às 23:59'],
    ['2026-12-19T00:30', 'até amanhã, 19/12, às 00:30'],
    ['2026-12-20T18:00', 'até domingo, 20/12, às 18:00'],
    ['2027-01-02T09:05', 'até sábado, 02/01/2027, às 09:05'],
  ]
  for (const [expira, dito] of casos) assert.equal(validadePorExtenso(expira, AGORA), dito)
  assert.equal(validadePorExtenso('2027-01-01T08:00', '2026-12-31T22:00'), 'até amanhã, 01/01, às 08:00')
})

test('atalhos: daqui a uma hora vira o dia, o mês e o ano; o fim do dia nunca nasce vencido', () => {
  assert.equal(ATALHOS.hora(AGORA), '2026-12-18T15:20')
  assert.equal(ATALHOS.hora('2026-12-31T23:30'), '2027-01-01T00:30')
  assert.equal(ATALHOS.dia(AGORA), '2026-12-18T23:59')
  assert.equal(ATALHOS.dia('2026-12-18T23:59'), '2026-12-19T23:59')
  assert.equal(ATALHOS.nunca(AGORA), '')
  for (const agora of [AGORA, '2026-12-18T23:58', '2026-12-18T23:59', '2026-12-18T00:00']) for (const faz of Object.values(ATALHOS)) assert.ok(aindaVale(faz(agora), agora))
})

test('ainda vale: na hora marcada já não vale, como no servidor', () => {
  assert.deepEqual(['', '2026-12-18T14:21', AGORA, '2026-12-18T14:19'].map((e) => aindaVale(e, AGORA)), [true, true, false, false])
})

test('relógio: compara a hora de parede, com folga para relógio um pouco errado', () => {
  assert.equal(mesmoRelogio(AGORA, new Date(2026, 11, 18, 14, 23)), true)
  assert.equal(mesmoRelogio(AGORA, new Date(2026, 11, 18, 13, 20)), false)
})

test('validação: texto vazio, texto longo, data no passado e data pela metade', () => {
  assert.deepEqual(validar(rascunho(), AGORA), {})
  assert.ok(validar(rascunho({ texto: '' }), AGORA).texto)
  assert.equal(validar(rascunho({ texto: 'a'.repeat(MAX_TEXTO) }), AGORA).texto, undefined)
  assert.match(validar(rascunho({ texto: 'a'.repeat(MAX_TEXTO + 1) }), AGORA).texto, /passou 1 caractere /)
  assert.match(validar(rascunho({ expira: '2026-12-18T14:00' }), AGORA).expira, /já passou.*14:20/)
  assert.match(validar(rascunho({ incompleta: true }), AGORA).expira, /completar/, 'data pela metade não vira aviso sem prazo')
  assert.ok(validar(rascunho({ expira: '12026-12-18T14:00' }), AGORA).expira)
})

test('validação do escopo: pedir "só alguns" sem escolher ninguém é erro, nunca "para todos"', () => {
  assert.ok(validar(rascunho({ soAgentes: true }), AGORA, ['padaria']).agentes)
  assert.ok(validar(rascunho({ soContatos: true }), AGORA).contatos)
  assert.deepEqual(validar(rascunho({ soAgentes: true, agentes: ['padaria'], soContatos: true, contatos: ['1@lid'] }), AGORA, ['padaria']), {})
  assert.match(validar(rascunho({ soAgentes: true, agentes: ['velho'] }), AGORA, ['padaria']).agentes, /O agente velho não existe mais/)
  assert.deepEqual(validar(rascunho({ soAgentes: true, agentes: ['velho'] }), AGORA, undefined), {}, 'sem a lista de agentes, quem confere é o servidor')
  assert.ok(validar(rascunho({ soAgentes: true, agentes: Array.from({ length: 11 }, (_, i) => `a${i}`) }), AGORA).agentes)
  assert.ok(validar(rascunho({ soContatos: true, contatos: Array(MAX_ENDERECOS + 1).fill('1@lid') }), AGORA).contatos)
})

test('escopo por extenso: todos, um agente, vários contatos, e os dois filtros juntos', () => {
  assert.equal(escopoPorExtenso([], []), 'Todos os agentes e contatos')
  assert.equal(escopoPorExtenso(['padaria'], []), 'Só o agente padaria')
  assert.equal(escopoPorExtenso(['padaria', 'suporte'], []), 'Só os agentes padaria e suporte')
  assert.equal(escopoPorExtenso([], ['Ana', 'Bia', 'Caio']), 'Só nas conversas com Ana, Bia e Caio')
  assert.equal(escopoPorExtenso(['padaria'], ['Ana']), 'Só o agente padaria, e só nas conversas com Ana')
  const deAgora = [{ nome: 'padaria', ativo: true }, { nome: 'aluguel', ativo: false }]
  assert.equal(escopoPorExtenso(['velho'], [], deAgora), 'Só o agente velho, que não existe mais')
  assert.equal(escopoPorExtenso(['aluguel'], [], deAgora), 'Só o agente aluguel, que está desligado')
  assert.equal(escopoPorExtenso(['velho', 'padaria'], [], deAgora), 'Só os agentes velho e padaria')
  assert.equal(enumerar(['a', 'b', 'c', 'd', 'e']), 'a, b e mais 3')
})

test('contato: nome da agenda, senão o número; LID não vira telefone e apelido não passa por nome', () => {
  const numero = '5511900000002@s.whatsapp.net'
  assert.deepEqual(pessoa({ nome: 'Ana', apelido: 'aninha', jids: ['77@lid', numero] }), { titulo: 'Ana', nomeNaFrase: 'Ana', detalhe: '+55 11 90000-0002', jids: ['77@lid', numero] })
  assert.deepEqual(pessoa({ nome: null, apelido: 'Banco Oficial', jids: [numero] }).titulo, '+55 11 90000-0002')
  assert.match(pessoa({ nome: null, apelido: 'Banco Oficial', jids: [numero] }).detalhe, /^diz se chamar Banco Oficial$/)
  const lid = pessoa({ jids: ['123456789012345@lid'] })
  assert.doesNotMatch(lid.titulo + lid.detalhe, /\d/)
})

test('pessoas do aviso: os dois endereços do mesmo contato são uma pessoa, e o texto gravado não muda', () => {
  const ana = { nome: 'Ana', apelido: null, jids: ['5511900000002@s.whatsapp.net', '77@lid'] }
  const conhecidos = new Map(ana.jids.map((j) => [j, ana]))
  const pessoas = pessoasDe(['5511900000002', '77@lid', '5511900000003@s.whatsapp.net'], conhecidos)
  assert.deepEqual(pessoas.map((p) => p.titulo), ['Ana', '+55 11 90000-0003'])
  assert.deepEqual(pessoas.flatMap((p) => p.jids), ['5511900000002', '77@lid', '5511900000003@s.whatsapp.net'])
  assert.equal(endereco('+55 11 90000-0002'), '5511900000002@s.whatsapp.net')
})

test('edição com mudança por fora: o campo que o dono não tocou fica como está no servidor, e o escopo nunca se alarga calado', () => {
  const todos = montar(rascunho(), 'a')
  const com = (r, base = todos) => ({ ...base, ...r })
  const para = (agentes, contatos = []) => ({ para: { agentes, contatos } })
  const restrito = com(para(['padaria']))
  assert.deepEqual(mesclar([todos], com({ texto: 'Outro.' }), restrito), { item: com({ texto: 'Outro.' }, restrito), conflito: false })
  assert.deepEqual(mesclar([todos], com({ texto: 'Meu.' }), com({ texto: 'De lá.' })), { item: com({ texto: 'Meu.' }), conflito: true })
  assert.equal(mesclar([todos], com({ texto: 'Igual.' }), com({ texto: 'Igual.' })).conflito, false)
  assert.equal(mesclar([todos], com(para(['suporte'])), restrito).conflito, true)
  // Agentes e contatos são dois filtros: um mexido aqui e o outro lá valem juntos.
  assert.deepEqual(mesclar([todos], restrito, com(para([], ['1@lid']))), { item: com(para(['padaria'], ['1@lid'])), conflito: false })
})

test('pedido sem resposta: voltar atrás grava o que está na tela, tenha o pedido valido ou não', () => {
  const restrito = montar(rascunho({ soAgentes: true, agentes: ['padaria'] }), 'a')
  const todos = montar(rascunho(), 'a')
  for (const noServidor of [todos, restrito]) assert.deepEqual(mesclar([restrito, todos], restrito, noServidor), { item: restrito, conflito: false })
  // Aviso novo enviado sem resposta, restringido por fora e depois emendado aqui.
  assert.deepEqual(mesclar([todos], { ...todos, texto: 'Emenda.' }, restrito), { item: { ...restrito, texto: 'Emenda.' }, conflito: false })
  // Sem nenhuma versão conhecida, pergunta: nunca decide sozinho.
  assert.equal(mesclar([], todos, restrito).conflito, true)
})

test('recado de guardado: só diz "desde já" quando há agente para usar', () => {
  const agentes = [{ nome: 'padaria', ativo: true }]
  assert.equal(recadoDeGuardado('Guardado', '', { modoAutonomo: true, agentes }), 'Guardado. Vale desde já, até você tirar.')
  assert.match(recadoDeGuardado('Salvo', 'até hoje, às 18:00', { modoAutonomo: false, agentes }), /^Salvo\. Vale até hoje, às 18:00, mas o modo autônomo está desligado/)
  assert.match(recadoDeGuardado('Guardado', '', { modoAutonomo: true, agentes: [] }), /quando você criar um/)
  assert.match(recadoDeGuardado('Guardado', '', { modoAutonomo: true, agentes: undefined }), /desde já/)
})

test('ordem: o que vence antes vem antes; sem prazo por último, do mais novo para o mais antigo', () => {
  const lista = [{ id: 'a', expira: '' }, { id: 'b', expira: '2026-12-20T10:00' }, { id: 'c', expira: '' }, { id: 'd', expira: '2026-12-19T10:00' }]
  assert.deepEqual(emOrdem(lista).map((a) => a.id), ['d', 'b', 'c', 'a'])
  assert.equal(lista[0].id, 'a', 'não mexe na lista do servidor')
})

test('o que a tela monta é o que o servidor aceita, com os mesmos tetos', () => {
  const item = montar(rascunho({ texto: 'a'.repeat(MAX_TEXTO), expira: '2099-12-18T18:00', soContatos: true, contatos: Array(MAX_ENDERECOS).fill('1@lid'), agentes: ['não marcado'] }), novoId())
  assert.deepEqual(item.para.agentes, [], 'o que ficou marcado num filtro desligado não vai')
  assert.deepEqual(avisosShape.parse([item]), [item])
  assert.equal(avisosShape.safeParse(Array(MAX_AVISOS).fill(item)).success, true)
  for (const demais of [Array(MAX_AVISOS + 1).fill(item), [{ ...item, texto: 'a'.repeat(MAX_TEXTO + 1) }], [{ ...item, para: { agentes: [], contatos: Array(MAX_ENDERECOS + 1).fill('1@lid') } }]]) assert.equal(avisosShape.safeParse(demais).success, false)
  let gravado = ''
  saveAvisos({ agents: () => [], setSetting: (_, valor) => void (gravado = valor) }, [montar(rascunho(), 'abcd1234')])
  const [lido] = lerAvisos({ setting: () => gravado })
  assert.equal(lido.id, 'abcd1234', 'o servidor guarda o id que a tela deu')
  assert.ok(igual(lido, montar(rascunho(), 'outro')))
  assert.equal(igual(lido, montar(rascunho({ expira: '2099-12-18T18:00' }), 'abcd1234')), false)
  assert.match(novoId(), /^[0-9a-f]{8}$/)
})
