// A lógica pura do catálogo de imagens, conferida também contra as regras do servidor.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ajustarNome, combina, contagem, erroDaDescricao, erroDoArquivo, erroDoNome, limparDescricao, MAX_BYTES, MAX_DESCRICAO, quemUsa, sugerirNome, tamanho, tipoDaImagem } from '../painel/telas/catalogo-lib.js'
import { imageShape } from '../src/catalog.ts'
import { imageMime, MAX_IMAGE_BYTES } from '../src/guard.ts'
import { imagemDeExemplo } from './painel-cenarios/catalogo.ts'

test('nome: aceita e recusa o mesmo que o servidor, e diz por quê', () => {
  for (const nome of ['cardapio-almoco', 'a', '7_dias', 'a'.repeat(40), 'Cardapio', 'cardápio', 'dois nomes', '-almoco', 'a'.repeat(41), 'a.png', '../x', ''])
    assert.equal(erroDoNome(nome) === '', imageShape.nome.safeParse(nome).success, nome)
  assert.match(erroDoNome(''), /Dê um nome/)
  assert.match(erroDoNome('a'.repeat(41)), /40 caracteres/)
  assert.match(erroDoNome('Cardapio'), /minúsculas/)
  assert.match(erroDoNome('mapa', ['cardapio', 'mapa']), /Já existe/)
})

test('nome: o que a pessoa digita vira um nome que serve', () => {
  assert.equal(ajustarNome(' Cardápio  Almoço! '), 'cardapio-almoco')
  for (const texto of ['Ação & Reação', '--x--', `${'palavra '.repeat(9)}`, 'É']) assert.equal(erroDoNome(ajustarNome(texto)), '', texto)
  assert.equal(ajustarNome('!!!'), '')
})

test('nome sugerido: sai do arquivo, menos quando ele só traz o nome da câmera', () => {
  assert.equal(sugerirNome('Cardápio Almoço.PNG'), 'cardapio-almoco')
  assert.equal(sugerirNome('tabela.v2.webp'), 'tabela-v2')
  assert.equal(sugerirNome('foto do bolo.jpg'), 'foto-do-bolo')
  for (const camera of ['IMG_20261227_101112.jpg', 'image.jpg', 'PXL_20261227.jpg', 'WhatsApp Image 2026-12-27 at 10.11.12.jpeg', 'Captura de tela de 2026-12-27.png', 'DSC0001.JPG', '3f2a9b10-1a2b-4c3d-8e9f-0123456789ab.jpg', undefined])
    assert.equal(sugerirNome(camera), '', String(camera))
})

test('descrição: uma linha só, de 1 a 300 caracteres, como no servidor', () => {
  assert.equal(limparDescricao(' Cardápio.\n\nEnviar  hoje. '), 'Cardápio. Enviar hoje.')
  assert.ok(erroDaDescricao(''))
  assert.equal(erroDaDescricao('x'.repeat(MAX_DESCRICAO)), '')
  assert.match(erroDaDescricao('x'.repeat(MAX_DESCRICAO + 1)), /301.*300/)
  for (const n of [1, MAX_DESCRICAO, MAX_DESCRICAO + 1]) assert.equal(erroDaDescricao('x'.repeat(n)) === '', imageShape.descricao.safeParse('x'.repeat(n)).success)
})

test('arquivo: o tipo sai do conteúdo e o tamanho tem o teto do servidor', () => {
  const png = imagemDeExemplo('mapa', 40, 30)
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
  const webp = Buffer.from('RIFF0000WEBP', 'latin1')
  const texto = Buffer.from('isto nao e imagem')
  for (const bytes of [png, jpeg, webp, texto, Buffer.from('RIFF0000WAVE'), Buffer.alloc(3)]) assert.equal(tipoDaImagem(bytes) || undefined, imageMime(bytes))
  assert.equal(MAX_BYTES, MAX_IMAGE_BYTES)
  assert.equal(erroDoArquivo(MAX_BYTES, png), '')
  assert.match(erroDoArquivo(MAX_BYTES + 1, png), /5,1\sMB.*5\sMB/)
  assert.match(erroDoArquivo(100, texto), /JPEG, PNG ou WebP/)
  assert.match(erroDoArquivo(0, new Uint8Array()), /vazio/)
  assert.deepEqual([1, 1024, 860_000, 3_300_000].map((n) => tamanho(n).replace('\u00a0', ' ')), ['1 KB', '1 KB', '840 KB', '3,2 MB'])
})

test('quem usa: nenhum, um e vários agentes; o silencioso não envia nada', () => {
  const agente = (nome, resto) => ({ nome, ativo: true, imagens: true, silencioso: false, ...resto })
  for (const nenhum of [[], [agente('a', { imagens: false })], [agente('a', { silencioso: true })]]) assert.equal(quemUsa(nenhum).alguem, false)
  assert.equal(quemUsa([agente('padaria'), agente('b', { imagens: false })]).texto, 'Pode enviar: padaria.')
  assert.equal(quemUsa([agente('padaria'), agente('festas'), agente('noite', { ativo: false })]).texto, 'Podem enviar: padaria e festas. Desligado por enquanto: noite.')
  const soDesligado = quemUsa([agente('noite', { ativo: false })])
  assert.deepEqual([soDesligado.alguem, soDesligado.falta], [false, 'ligar o agente'], 'desligado não envia')
  assert.match(quemUsa([]).falta, /imagens/)
})

test('busca: no nome e na descrição, sem acento, palavras em qualquer ordem', () => {
  const imagem = { nome: 'cardapio-almoco', descricao: 'Pratos do dia com preço.' }
  for (const serve of ['', '  ', 'cardápio', 'ALMOÇO', 'preço pratos', 'cardapio-al']) assert.ok(combina(imagem, serve), serve)
  for (const nao of ['bolo', 'cardápio bolo']) assert.ok(!combina(imagem, nao), nao)
})

test('contagem: diz o teto, e cheio quando chega ou passa dele', () => {
  assert.deepEqual(contagem(12, 50), { cheio: false, texto: '12 de 50 imagens' })
  assert.equal(contagem(50, 50).cheio && contagem(52, 50).cheio, true, 'o teto pode ter baixado depois')
  assert.deepEqual([contagem(1).texto, contagem(3).texto, contagem(3).cheio], ['1 imagem', '3 imagens', false], 'sem saber o teto')
})
