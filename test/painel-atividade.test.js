// A lógica pura da tela de Atividade.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { conversasEmPausa, diaCurto, duracao, enderecoDoFiltro, esperaSemDecisao, juntar, lerFiltro, lerMinutos, letreiroDa, minutosAteAmanhaCedo, motivoDa, numeroDigitado, ondePausar, passadaAoDono, pausadaAte, porDia, quemE, SITUACOES, voltaDaPausa } from '../painel/telas/atividade-lib.js'

const FUSO = 'America/Sao_Paulo'
const em = (iso) => Date.parse(iso)

test('atividade: cada situação cabe em 14 palhetas; a que ninguém conhece cai num texto neutro', () => {
  for (const situacao of Object.keys(SITUACOES)) {
    const { texto } = letreiroDa({ situacao })
    assert.ok(texto.length <= 14, texto)
    assert.equal(lerFiltro(enderecoDoFiltro(situacao).split('=')[1]), situacao)
  }
  assert.deepEqual(letreiroDa({ situacao: 'novidade' }), { texto: 'Outra situação', tom: undefined })
  assert.deepEqual([letreiroDa({ situacao: 'sem_resposta' }).tom, letreiroDa({ situacao: 'sem_resposta' }, false).tom, letreiroDa({ situacao: 'calado' }, false).tom], ['ambar', undefined, 'apagado'])
  for (const ruim of [undefined, null, '', 'toString', 'outra']) assert.equal(lerFiltro(ruim), '')
})

test('atividade: todo motivo que o agente grava tem frase própria', () => {
  const agente = readFileSync(join(import.meta.dirname, '..', 'src', 'agent.ts'), 'utf8')
  // As linhas que escolhem o motivo; dali saem os códigos entre aspas que não são situação.
  const linhas = agente.split('\n').filter((l) => /\bnote\(|reason: '|whyNoAgent|return serves|serves\.some|semSaldo =/.test(l)).join()
  const gravados = [...linhas.matchAll(/(?<!=== )'([a-z]+(?:_[a-z]+)*)'(?! in )/g)].map((m) => m[1]).filter((m) => !Object.hasOwn(SITUACOES, m))
  assert.ok(new Set(gravados).size >= 17, [...new Set(gravados)].join())
  for (const motivo of ['pausa', 'observador', 'limite_dia', 'fora_do_horario', 'pedido_do_dono', ...gravados]) assert.doesNotMatch(motivoDa({ situacao: 'sem_resposta', motivo }), /não explicou/, motivo)
})

test('atividade: motivos com detalhe, sem detalhe e desconhecidos', () => {
  const m = (situacao, motivo, detalhe) => motivoDa({ situacao, motivo, detalhe })
  assert.equal(m('em_pausa', 'pausa', 'até 14:32'), 'Você assumiu esta conversa, e o agente ficou fora até 14:32.')
  assert.equal(m('em_pausa', 'pausa', ''), 'Você assumiu esta conversa, e o agente ficou fora por um tempo.')
  assert.equal(m('sem_resposta', 'erro_motor', ''), 'O Claude deu erro antes de responder.')
  assert.equal(m('respondida', 'sem_voz', 'a mensagem passou de 500 caracteres'), 'Foi em texto porque a voz falhou. A mensagem passou de 500 caracteres.')
  assert.equal(m('avisou_o_dono', '', '2 destinos'), 'Mandou o aviso para 2 destinos e não escreveu ao contato.')
  assert.equal(m('respondida', '', ''), '', 'resposta comum não precisa de motivo')
  assert.equal(m('respondida', '', 'avisou em 1 destino'), 'Avisou em 1 destino.')
  assert.equal(m('calado', 'coisa_nova', 'x'), 'O servidor não explicou o motivo.')
  assert.match(motivoDa({ situacao: 'sem_resposta', motivo: 'erro_envio' }, false), /falhou\. Já não espera você\.$/)
})

test('atividade: o contato é o nome, o número ou um texto neutro; identificador do WhatsApp não passa por telefone', () => {
  assert.equal(quemE('Ana', ['77@lid']), 'Ana')
  assert.equal(quemE(null, ['123456789012345@lid', '5511900000001@s.whatsapp.net']), '+55 11 90000-0001')
  assert.equal(quemE(null, ['123456789012345@lid']), 'Contato sem nome (final 2345)')
  assert.equal(quemE(null, ['120363000000004321@g.us']), 'Grupo sem nome (final 4321)')
  assert.equal(esperaSemDecisao(['1@g.us']), 'Os agentes não atendem grupos.')
  assert.match(esperaSemDecisao(['1@lid']), /nenhuma decisão/)
})

test('número digitado: sem DDI é do Brasil; com "+" vale como veio; a busca usa só o final', () => {
  assert.deepEqual(numeroDigitado('11 98000-0000'), { jid: '5511980000000@s.whatsapp.net', busca: '80000000' })
  assert.equal(numeroDigitado('+55 (11) 98000-0000').jid, '5511980000000@s.whatsapp.net')
  assert.equal(numeroDigitado('+1 415 555 0100').jid, '14155550100@s.whatsapp.net')
  assert.equal(numeroDigitado('1130000001').jid, '551130000001@s.whatsapp.net')
  for (const mesmo of ['011 98000-0000', '5511980000000', '0055 11 98000-0000', '(011) 98000-0000']) assert.equal(numeroDigitado(mesmo).jid, '5511980000000@s.whatsapp.net', mesmo)
  for (const semPais of ['015 11 98000-0000', '351 900 000 001', '001198000', '1'.repeat(16), '+0 11 98000-0000', '0011 98000-0000']) assert.ok(!numeroDigitado(semPais)?.jid?.startsWith('0'), semPais)
  assert.deepEqual(numeroDigitado('351 900 000 001'), { jid: undefined, busca: '00000001' }, 'de fora do Brasil só com "+"')
  assert.equal(numeroDigitado('015 11 98000-0000').jid, undefined, 'com código de operadora')
  for (const nao of ['Ana', '98000-0000', 'Ana 11 98000-0000', '']) assert.equal(numeroDigitado(nao), undefined, nao)
})

test('pausa: a hora de volta hoje, amanhã, noutro dia e já vencida', () => {
  const agora = em('2026-12-31T20:00:00Z')
  assert.equal(voltaDaPausa(em('2026-12-31T20:30:00Z'), FUSO, agora), 'hoje às 17:30')
  assert.equal(voltaDaPausa(em('2027-01-01T11:00:00Z'), FUSO, agora), 'amanhã às 08:00')
  assert.match(voltaDaPausa(em('2027-01-03T11:00:00Z'), FUSO, agora), /^3 de jan\.? às 08:00$/)
  for (const vencida of [agora, agora - 1, 0, undefined]) assert.equal(voltaDaPausa(vencida, FUSO, agora), '')
})

test('pausa: vale em qualquer endereço do contato, e a vencida não conta', () => {
  const pausas = [{ chat: '77@lid', ate: 200 }, { chat: 'outro', ate: 900 }]
  assert.deepEqual([pausadaAte(['5511@s.whatsapp.net', '77@lid'], pausas, 100), pausadaAte(['77@lid'], pausas, 200), pausadaAte(['x'], pausas, 100)], [200, 0, 0])
})

test('pausa: o contato em pausa pelo número e pelo LID é uma conversa só, com a volta mais tardia', () => {
  const [numero, lid, outro] = ['5511900000001@s.whatsapp.net', '77@lid', '5511900000002@s.whatsapp.net']
  const pausas = [
    { chat: lid, ate: 200, nome: 'Ana', enderecos: [lid, numero] },
    { chat: outro, ate: 500, nome: null, enderecos: [outro] },
    { chat: numero, ate: 900, nome: 'Ana', enderecos: [numero, lid] },
  ]
  const juntas = conversasEmPausa(pausas)
  assert.deepEqual(juntas.map((c) => [c.nome, c.ate]), [['+55 11 90000-0002', 500], ['Ana', 900]])
  // "Mudar o tempo" e "Retomar" recebem estes endereços: o tempo novo tem de valer nos dois.
  assert.deepEqual(ondePausar(juntas[1].enderecos, pausas, 100), [lid, numero])
  // No meio de "Mudar o tempo" um endereço já mudou e o outro não: a linha é a mesma, e o quadro dela não fecha.
  assert.equal(conversasEmPausa([pausas[2], { ...pausas[0], ate: 9_000 }])[0].chave, juntas[1].chave)
  assert.equal(conversasEmPausa([pausas[1]], [{ enderecos: [outro], nome: 'Beto' }])[0].nome, 'Beto', 'sem nome na agenda, vale o da decisão')
  assert.deepEqual(conversasEmPausa([]), [])
})

test('pausa: mudar o tempo grava em todo endereço do contato que já está em pausa', () => {
  const [numero, lid] = ['5511@s.whatsapp.net', '77@lid']
  const em = (...chats) => chats.map((chat) => ({ chat, ate: 200 }))
  assert.deepEqual(ondePausar([lid, numero], em(numero, 'outro'), 100), [numero], 'só no gêmeo')
  assert.deepEqual(ondePausar([lid, numero], em(numero, lid), 100), [lid, numero])
  assert.deepEqual(ondePausar([lid, numero], [], 100), [lid])
  assert.deepEqual(ondePausar([lid, numero], em(numero), 200), [lid], 'a vencida não conta')
})

test('pausa: "até amanhã às 8h" em minutos, no fuso do servidor', () => {
  assert.equal(minutosAteAmanhaCedo(FUSO, em('2026-12-27T20:30:00Z')), 14 * 60 + 30) // 17:30
  assert.equal(minutosAteAmanhaCedo(FUSO, em('2026-12-28T02:59:00Z')), 8 * 60 + 1) // 23:59
  assert.equal(minutosAteAmanhaCedo(FUSO, em('2026-12-28T03:00:00Z')), 32 * 60) // 00:00
})

test('pausa: os minutos digitados e a duração por extenso', () => {
  assert.deepEqual(['45', ' 1 ', '43200', '0', '43201', '1,5', '', 'dez', '-3'].map((t) => lerMinutos(t)), [45, 1, 43_200, undefined, undefined, undefined, undefined, undefined, undefined])
  assert.deepEqual([lerMinutos('3', 'dias'), lerMinutos('2', 'horas'), lerMinutos('31', 'dias')], [4_320, 120, undefined])
  assert.deepEqual([1, 30, 60, 90, 120].map(duracao), ['1 minuto', '30 minutos', '1 hora', '1 hora e 30 minutos', '2 horas'])
})

test('lista: linhas agrupadas pelo dia do servidor, com o dia dito por extenso', () => {
  const agora = em('2026-12-27T20:00:00Z')
  const linhas = ['2026-12-27T19:00:00Z', '2026-12-27T03:00:00Z', '2026-12-27T02:59:00Z', '2026-12-25T15:00:00Z', '2025-12-25T15:00:00Z'].map((iso, id) => ({ id, ts: em(iso) }))
  const grupos = porDia(linhas, FUSO, agora)
  assert.deepEqual(grupos.map((g) => [g.titulo, g.linhas.length]), [['Hoje', 2], ['Ontem', 1], ['sexta-feira, 25 de dezembro', 1], ['quinta-feira, 25 de dezembro de 2025', 1]])
  assert.deepEqual(porDia([], FUSO, agora), [])
  assert.deepEqual([diaCurto(linhas[0].ts, FUSO, agora), diaCurto(linhas[2].ts, FUSO, agora)], ['', '26/12'])
})

test('lista: linha nova entra na ordem; a mesma linha com outra situação ou hora substitui, sem duplicar', () => {
  const lista = [{ id: 3, ts: 30, situacao: 'sem_resposta' }, { id: 1, ts: 10, situacao: 'calado' }]
  assert.deepEqual(juntar(lista, { id: 4, ts: 20 }).map((l) => l.id), [3, 4, 1])
  const virou = juntar(lista, { id: 3, ts: 30, situacao: 'respondida' })
  assert.deepEqual([virou.length, virou[0].situacao], [2, 'respondida'])
  assert.deepEqual(juntar(lista, { id: 1, ts: 40, situacao: 'calado' }).map((l) => l.id), [1, 3], 'repetida sobe')
  assert.equal(lista[0].situacao, 'sem_resposta', 'a lista de antes não muda')
})

test('atividade: a conversa que o agente passou ao dono fica em âmbar só enquanto espera, e diz se o recado saiu', () => {
  assert.deepEqual([letreiroDa({ situacao: 'passou_ao_dono' }), letreiroDa({ situacao: 'passou_ao_dono' }, false)], [{ texto: 'Passou ao dono', tom: 'ambar' }, { texto: 'Passou ao dono', tom: undefined }])
  assert.equal(motivoDa({ situacao: 'passou_ao_dono', motivo: '' }), 'O agente passou esta conversa a você.')
  assert.equal(motivoDa({ situacao: 'passou_ao_dono', motivo: '', detalhe: 'o recado a você não saiu' }), 'O agente passou esta conversa a você. O recado a você não saiu.')
  assert.equal(motivoDa({ situacao: 'passou_ao_dono', motivo: '' }, false), 'O agente passou esta conversa a você. Já não espera você.')
  const esperam = [{ chat: '77@lid', passada: true }, { chat: '5511900000002@s.whatsapp.net', passada: false }]
  assert.equal(passadaAoDono(['5511900000001@s.whatsapp.net', '77@lid'], esperam), true)
  assert.equal(passadaAoDono(['5511900000002@s.whatsapp.net'], esperam), false, 'espera por mensagem não lida, e não por passagem')
})

test('atividade: o dono que assumiu logo depois da resposta aparece sem cor de alarme, com o tempo', () => {
  assert.deepEqual(letreiroDa({ situacao: 'dono_assumiu' }), { texto: 'Dono assumiu', tom: undefined })
  assert.equal(motivoDa({ situacao: 'dono_assumiu', motivo: '', detalhe: '3 minutos' }), 'Você escreveu nesta conversa 3 minutos depois de o agente responder.')
  assert.equal(motivoDa({ situacao: 'dono_assumiu', motivo: '' }), 'Você escreveu nesta conversa logo depois de o agente responder.')
})
