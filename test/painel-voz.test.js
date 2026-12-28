// A lógica pura da tela de Voz.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cronometro, ehLocal, explicarFalha, fimDaPausa, linhasDeVoz, mudancasDoServidor, pedeArquivo, perderiaArquivo, recusaDoArquivo, semCrases, situacaoDaVoz, vozEmUso } from '../painel/telas/voz-lib.js'

const fuso = 'America/Sao_Paulo'
const agora = new Date('2026-12-27T17:10:00Z') // 14:10
const LOCAL = 'http://127.0.0.1:3900'
const REMOTO = 'http://192.0.2.15:3900'
const vozes = [{ id: 'a1', nome: 'Minha voz' }, { id: 'b2', nome: 'Narrador' }]
const pronta = { ligada: true, servidor: LOCAL, alcancavel: true, ligando: false, vozes, vozAtual: 'a1', arquivo: null, pausadaAte: 0, ultimaFalha: null, oQueFazer: null }
const s = (muda = {}, mais = {}) => situacaoDaVoz({ ...pronta, ...muda }, { fuso, agora, ...mais })

test('voz: cada situação tem título, texto e no máximo uma ação em âmbar', () => {
  const desligada = { ligada: false, vozAtual: '' }
  const fora = { alcancavel: false, vozes: null }
  const casos = [
    [{}, 'pronta', 'amostra'],
    [{ ...desligada }, 'desligada', undefined],
    [{ ...desligada, vozes: [] }, 'desligada', 'enviar'],
    [{ ...desligada, ...fora }, 'desligada', 'enviar'],
    [{ ...desligada, ...fora, servidor: REMOTO }, 'desligada', undefined],
    [{ ...desligada, ...fora, ligando: true }, 'ligando', undefined],
    [{ ...fora, ligando: true }, 'ligando', undefined],
    [{ ...fora }, 'fechado', 'amostra'],
    [{ ...fora, servidor: REMOTO }, 'fora', undefined],
    [{ ...fora, pausadaAte: agora.getTime() + 60_000 }, 'pausa', 'tentar'],
    [{ pausadaAte: agora.getTime() + 60_000, ultimaFalha: { erro: 'Servidor de voz recusou o arquivo de voz (400): clone_ref_too_long' } }, 'pausa', 'outro'],
    [{ pausadaAte: agora.getTime() - 1 }, 'pronta', 'amostra'],
    [{ vozes: null, oQueFazer: 'O servidor de voz recusou a chave.' }, 'recusa', 'endereco'],
    [{ vozes: null, oQueFazer: null }, 'recusa', undefined],
    [{ vozAtual: 'sumiu' }, 'sumida', undefined],
    [{ vozAtual: 'sumiu', vozes: [] }, 'sumida', 'enviar'],
    [{ vozAtual: '', arquivo: 'x.ovsvoice' }, 'pronta', 'amostra'],
  ]
  for (const [muda, chave, ambar] of casos) {
    const feita = s(muda)
    assert.deepEqual([feita.chave, feita.ambar], [chave, ambar], JSON.stringify(muda))
    assert.ok(feita.titulo && feita.texto)
    assert.equal(!!feita.pede, ['pausa', 'fora', 'recusa', 'sumida'].includes(chave), 'fechado nesta máquina é normal: ele liga sozinho')
    assert.doesNotMatch(`${feita.titulo} ${feita.texto}`, /TTS|\blog\b|undefined|ovsvoice/, 'nada de jargão nem do nome de arquivo gerado pelo servidor')
  }
})

test('voz: a frase diz a voz em uso, o endereço de fora e o motivo do servidor', () => {
  assert.match(s().texto, /Minha voz/)
  assert.match(s({ vozAtual: 'Narrador' }).texto, /Narrador/, 'o servidor guarda o id ou o nome')
  assert.match(s({ alcancavel: false, vozes: null, servidor: REMOTO }).texto, /192\.0\.2\.15/)
  assert.equal(s({ vozes: null, oQueFazer: 'O servidor de voz recusou a chave.' }).texto, 'O servidor de voz recusou a chave.')
  assert.match(s({ vozAtual: 'x9' }, { nome: 'Voz antiga' }).texto, /não tem Voz antiga/)
  assert.equal(vozEmUso([{ id: 'b', nome: 'a' }, { id: 'a', nome: 'z' }], 'a').nome, 'z', 'o id vale antes do nome')
  assert.equal(vozEmUso(null, 'a'), undefined)
  assert.equal(vozEmUso(vozes, ''), undefined)
})

test('voz: fim da pausa hoje e virando o dia, no fuso do servidor', () => {
  assert.equal(fimDaPausa(Date.parse('2026-12-27T17:20:00Z'), fuso, agora), 'até as 14:20')
  assert.equal(fimDaPausa(Date.parse('2026-12-28T03:05:00Z'), fuso, new Date('2026-12-28T02:55:00Z')), 'até amanhã às 00:05')
  assert.match(s({ pausadaAte: Date.parse('2026-12-27T17:20:00Z') }).titulo, /até as 14:20$/)
})

test('voz: a falha usa a frase do servidor; a que ele não conhece ganha uma neutra, com o erro à parte', () => {
  assert.equal(explicarFalha({ erro: 'clone_ref_too_long', oQueFazer: 'Corte para 3 a 10 s.' }).texto, 'Corte para 3 a 10 s.')
  const nova = explicarFalha({ erro: 'algo novo', oQueFazer: 'A voz falhou: algo novo.' })
  assert.doesNotMatch(nova.texto, /algo novo/)
  assert.equal(nova.erro, 'algo novo')
  assert.equal(semCrases('Falta o `ffmpeg`.'), 'Falta o ffmpeg.')
})

test('voz: arquivo conferido pelo nome e pelo tamanho antes de sair do aparelho', () => {
  for (const name of ['ana.ovsvoice', 'ANA.OVSVOICE', 'antiga.omnivoice']) assert.equal(recusaDoArquivo({ name, size: 10 }), '', name)
  for (const name of ['ana.wav', 'ana', 'ana.ovsvoice.zip']) assert.match(recusaDoArquivo({ name, size: 10 }), /não é um arquivo de voz/, name)
  assert.match(recusaDoArquivo({ name: 'a.ovsvoice', size: 0 }), /vazio/)
  assert.equal(recusaDoArquivo({ name: 'a.ovsvoice', size: 50 * 1024 * 1024 }), '')
  assert.match(recusaDoArquivo({ name: 'a.ovsvoice', size: 50 * 1024 * 1024 + 1 }), /50 MB/)
})

test('voz: a lista procura sem acento, corta no limite, põe a voz em uso na frente e separa nomes iguais', () => {
  const muitas = [{ id: '1', nome: 'João' }, { id: '2', nome: 'Ana' }, { id: '3', nome: 'Ana' }, { id: '4', nome: 'Bia' }]
  assert.deepEqual(linhasDeVoz(muitas, { busca: 'joao' }).linhas.map((v) => v.id), ['1'])
  const { linhas, total } = linhasDeVoz(muitas, { primeira: '4', limite: 3 })
  assert.deepEqual([linhas.map((v) => v.id), total], [['4', '1', '2'], 4])
  assert.deepEqual(linhasDeVoz(muitas).linhas.map((v) => v.detalhe), ['', '2', '3', ''])
  assert.deepEqual(linhasDeVoz([]), { total: 0, linhas: [] })
})

test('servidor de voz: só vai o que o dono mudou, e vazio volta ao padrão', () => {
  const base = { atual: REMOTO, padrao: false, digitado: REMOTO, chave: '', apagarChave: false, temChave: false, arquivo: null }
  const m = (muda) => mudancasDoServidor({ ...base, ...muda })
  assert.deepEqual(m({}), { mudancas: {} })
  assert.deepEqual(m({ chave: ' nova ' }), { mudancas: { ttsApiKey: 'nova' } }, 'sem o endereço, que perderia usuário e senha')
  assert.deepEqual(m({ temChave: true, apagarChave: true }), { mudancas: { ttsApiKey: '' } })
  assert.deepEqual(m({ digitado: '' }), { mudancas: { ttsUrl: '' } })
  assert.deepEqual(mudancasDoServidor({ ...base, atual: LOCAL, padrao: true, digitado: '' }), { mudancas: {} })
  assert.deepEqual(m({ digitado: 'localhost:3900' }), { mudancas: { ttsUrl: 'http://localhost:3900' } })
  assert.deepEqual(m({ digitado: '192.0.2.99:3900/' }), { mudancas: { ttsUrl: 'http://192.0.2.99:3900' } })
  assert.deepEqual(m({ digitado: 'https://voz.example' }), { mudancas: { ttsUrl: 'https://voz.example' } })
  for (const ruim of ['ftp://voz.example', 'a b', 'http://', '192.0.2.1:999999']) assert.equal(m({ digitado: ruim }).campo, 'endereco', ruim)
})

test('servidor de voz: outro servidor não recebe a chave nem o arquivo de voz do atual', () => {
  const base = { atual: REMOTO, padrao: false, digitado: 'http://192.0.2.99:3900', chave: '', apagarChave: false, temChave: true, arquivo: null }
  assert.equal(mudancasDoServidor(base).campo, 'chave')
  assert.deepEqual(mudancasDoServidor({ ...base, chave: 'k' }).mudancas, { ttsUrl: 'http://192.0.2.99:3900', ttsApiKey: 'k' })
  assert.deepEqual(mudancasDoServidor({ ...base, apagarChave: true }).mudancas, { ttsUrl: 'http://192.0.2.99:3900', ttsApiKey: '' })
  assert.equal(mudancasDoServidor({ ...base, digitado: `${REMOTO}/v2` }).campo, undefined, 'mesma máquina e porta: a chave é a mesma')
  assert.deepEqual(mudancasDoServidor({ ...base, atual: `${LOCAL}/v2`, urlPadrao: LOCAL, digitado: '' }).mudancas, { ttsUrl: '' }, 'o padrão é o mesmo servidor')
  assert.equal(mudancasDoServidor({ ...base, urlPadrao: LOCAL, digitado: '' }).campo, 'chave', 'o padrão é outro servidor')
  assert.match(mudancasDoServidor({ ...base, chave: 'k', arquivo: 'x.ovsvoice' }).erro, /arquivo/)
})

test('voz: endereço local e cronômetro', () => {
  assert.deepEqual([LOCAL, 'http://localhost:3900', 'http://[::1]:3900', REMOTO, 'lixo'].map(ehLocal), [true, true, true, false, false])
  assert.deepEqual([0, 9.7, 72, 3601].map(cronometro), ['0:00', '0:09', '1:12', '60:01'])
})

test('voz: só avisa que o arquivo se perde quando não dá para escolhê-lo de novo', () => {
  const casos = [
    [{ arquivo: null, vozAtual: 'a1', vozes }, false],
    [{ arquivo: 'x.ovsvoice', vozAtual: '', vozes: null }, true],
    [{ arquivo: 'x.ovsvoice', vozAtual: 'a1', vozes }, false],
    [{ arquivo: 'x.ovsvoice', vozAtual: 'a1', vozes: null }, false],
    [{ arquivo: 'x.ovsvoice', vozAtual: 'sumiu', vozes }, true],
  ]
  for (const [dados, perde] of casos) assert.equal(perderiaArquivo(dados), perde, JSON.stringify(dados))
  assert.deepEqual([{ erro: 'x clone_ref_too_long' }, { erro: 'fetch failed' }, null].map(pedeArquivo), [true, false, false])
})
