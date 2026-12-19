// Testes de unidade: sem rede, sem disco. `npm test`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WAMessage } from 'baileys'
import { makeSendGuard, toJid } from '../src/guard.ts'
import { messageText, openStore } from '../src/store.ts'

const CHAT = 'a@s.whatsapp.net'
const msg = (id: string, ts: number, text: string, fromMe = false, chat = CHAT) =>
  ({
    key: { remoteJid: chat, id, fromMe },
    pushName: 'Fulano',
    messageTimestamp: ts,
    message: { conversation: text },
  }) as WAMessage

test('messageText extrai texto, rotula mídia e ignora mensagens de protocolo', () => {
  assert.equal(messageText({ message: { extendedTextMessage: { text: 'x' } } }), 'x')
  assert.equal(messageText({ message: { imageMessage: { caption: 'legenda' } } }), 'legenda')
  assert.equal(messageText({ message: { imageMessage: {} } }), '[image]')
  assert.equal(messageText({ message: { protocolMessage: {} } }), undefined)
  assert.equal(messageText({ message: null }), undefined)
})

test('store: só mensagens ao vivo contam como não lidas; duplicadas e status são ignorados', () => {
  const s = openStore(':memory:')
  s.save(msg('1', 10, 'antiga'), false) // histórico
  s.save(msg('2', 20, 'oi'), true)
  s.save(msg('2', 20, 'oi'), true) // duplicada
  s.save(msg('3', 30, 'tudo bem?'), true)
  s.save(msg('9', 5, 'status', false, 'status@broadcast'), true)
  assert.deepEqual(s.unreadChats(), [{ chat: CHAT, naoLidas: 2, ts: 30, nome: 'Fulano', ultima: 'tudo bem?' }])
  s.close()
})

test('store: ler devolve em ordem cronológica, respeita o limite e marca como lida', () => {
  const s = openStore(':memory:')
  for (const [id, ts, text] of [['1', 10, 'a'], ['2', 20, 'b'], ['3', 30, 'c']] as const) s.save(msg(id, ts, text), true)
  assert.deepEqual(s.read(CHAT, 2).map((r) => r.texto), ['b', 'c'])
  assert.deepEqual(s.unreadChats(), [])
  s.close()
})

test('store: responder ou ler pelo celular limpa a pendência', () => {
  const s = openStore(':memory:')
  s.save(msg('1', 10, 'e aí?'), true)
  s.save(msg('2', 20, 'respondi', true), true)
  assert.deepEqual(s.unreadChats(), [])
  s.save(msg('3', 30, 'outra'), true)
  s.markRead(CHAT)
  assert.deepEqual(s.unreadChats(), [])
  s.close()
})

test('toJid aceita número formatado ou JID', () => {
  assert.equal(toJid('+55 (11) 90000-0000'), '5511900000000@s.whatsapp.net')
  assert.equal(toJid(' 123@g.us '), '123@g.us')
})

test('guard: allowlist vazia recusa tudo; fora da lista é recusado', () => {
  assert.ok('error' in makeSendGuard([''], 2)('5511900000000'))
  const g = makeSendGuard(['5511900000000', ' 123@g.us ', ''], 2)
  assert.ok('error' in g('5511911111111'))
  assert.ok('error' in g(''))
  assert.deepEqual(g('+55 11 90000-0000'), { jid: '5511900000000@s.whatsapp.net' })
})

test('guard: limite por minuto com janela deslizante', () => {
  let now = 0
  const g = makeSendGuard(['123@g.us'], 2, () => now)
  assert.ok('jid' in g('123@g.us'))
  assert.ok('jid' in g('123@g.us'))
  assert.ok('error' in g('123@g.us'), 'terceiro envio no mesmo minuto')
  now = 60_000
  assert.ok('jid' in g('123@g.us'), 'janela seguinte libera')
})

test('guard: limite inválido falha na criação', () => {
  assert.throws(() => makeSendGuard([], NaN))
  assert.throws(() => makeSendGuard([], 0))
})
