// A lógica pura do painel, e as regras que valem para todo arquivo de painel/. O que é desenho se confere olhando.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { celulas, codigoDaQueda, esperaDeContato, formatarConta, lerRota, letreiros, motivoDaQueda, plural, proximaTentativa, quando, situacaoDaConexao } from '../painel/lib.js'

test('conexão: cada situação tem título, letreiro que cabe em 18 palhetas e a ação certa', () => {
  const casos = [
    [{ status: 'conectado', pareado: true }, 'conectado', undefined, false],
    [{ status: 'aguardando_qr', pareado: false }, 'qr', 'parear', true],
    [{ status: 'conectando', pareado: false }, 'preparando', 'parear', true],
    [{ status: 'conectando', pareado: true }, 'conectando', undefined, false],
    [{ status: 'desconectado', pareado: false }, 'nunca', 'parear', true],
    [{ status: 'desconectado', pareado: false, causa: 'revogada' }, 'revogada', 'parear', true],
    [{ status: 'desconectado', pareado: true, causa: 'tomada' }, 'tomada', 'retomar', true],
    [{ status: 'desconectado', pareado: true, causa: 'recusada' }, 'recusada', 'retomar', true],
    [{ status: 'desconectado', pareado: true, causa: 'desatualizado' }, 'desatualizado', 'retomar', true],
    [{ status: 'desconectado', pareado: true, causa: 'queda' }, 'queda', 'retomar', false],
    [{ status: 'desconectado', pareado: true, causa: 'uma-causa-nova' }, 'queda', 'retomar', false],
  ]
  for (const [conexao, chave, acao, pede] of casos) {
    const s = situacaoDaConexao(conexao)
    assert.deepEqual([s.chave, s.acao, s.pede], [chave, acao, pede], JSON.stringify(conexao))
    assert.ok(s.titulo && s.palheta.length <= 18, chave)
    if (acao === 'retomar') assert.ok(s.rotulo && s.semSucesso, chave)
    if (chave !== 'conectado') assert.ok(s.tarefa && s.resumo, chave)
  }
})

test('conexão: sem conta pareada pede QR qualquer que seja a causa, e a frase do servidor não decide nada', () => {
  for (const causa of ['tomada', 'recusada', 'desatualizado', 'queda', undefined]) assert.equal(situacaoDaConexao({ status: 'desconectado', pareado: false, causa }).acao, 'parear')
  assert.equal(situacaoDaConexao({ status: 'desconectado', pareado: true, causa: 'queda', ultimoErro: 'Outro programa conectou nesta conta' }).chave, 'queda')
})

test('conexão: um estado que o painel não conhece cai num texto neutro, nunca em branco', () => {
  for (const conexao of [undefined, {}, { status: 'novidade' }]) {
    const s = situacaoDaConexao(conexao)
    assert.ok(s.titulo && s.texto && s.palheta && s.resumo)
    assert.equal(s.acao, undefined)
  }
})

test('letreiros: dizem o estado em texto; sem contato, não repetem o que se sabia', () => {
  const estado = { conexao: { status: 'conectado', pareado: true }, modoAutonomo: true }
  assert.deepEqual(letreiros(estado).conexao, { texto: 'Conectado', dito: 'Conexão: conectado' })
  assert.equal(letreiros(estado).autonomo.dito, 'Modo autônomo: ligado')
  const desligado = letreiros({ conexao: { status: 'aguardando_qr' }, modoAutonomo: false })
  assert.deepEqual([desligado.conexao.dito, desligado.autonomo.tom, desligado.autonomo.texto.length], ['Conexão: aguardando QR', 'apagado', 18])
  const fora = letreiros(estado, false)
  assert.deepEqual([fora.conexao.texto, fora.autonomo.texto], ['Sem contato', ''])
  assert.match(fora.autonomo.dito, /sem informação/)
  assert.ok(letreiros(undefined).conexao.dito)
})

test('motivo da queda: mostra a frase do servidor, conhecida ou não; sem motivo, uma frase neutra', () => {
  assert.equal(motivoDaQueda('conexão fechada (código 428)'), 'Conexão fechada.')
  assert.equal(motivoDaQueda('A conexão foi fechada (código 428).'), 'A conexão foi fechada.')
  assert.deepEqual(['caiu (código 428).', 'caiu', undefined].map(codigoDaQueda), ['428', '', ''], 'o código vai à parte')
  assert.equal(motivoDaQueda(' algo novo '), 'Algo novo.')
  for (const nada of [undefined, null, '', '  ']) assert.equal(motivoDaQueda(nada), 'O servidor não informou o motivo.')
})

test('rota: lê a tela e os parâmetros do endereço; o que não é rota leva ao Início', () => {
  assert.equal(lerRota('#/conexao').rota, 'conexao')
  const { rota, parametros } = lerRota('#/atividade?situacao=sem-resposta&n=2')
  assert.deepEqual([rota, parametros.get('situacao'), parametros.get('n')], ['atividade', 'sem-resposta', '2'])
  for (const ruim of ['', '#', '#/', undefined, '#/../x', '#/<b>', '#/Início']) assert.equal(lerRota(ruim).rota, 'inicio', String(ruim))
  assert.equal(lerRota('#/nao-existe').rota, 'nao-existe', 'quem sabe quais telas existem é telas.js')
})

test('palhetas: texto curto completa com vazias, texto longo é cortado, espaço é palheta vazia', () => {
  assert.deepEqual(celulas('é o', 5), ['É', '', 'O', '', ''])
  assert.deepEqual(celulas('Desconectado', 4), ['D', 'E', 'S', 'C'])
  assert.deepEqual(celulas('Autônomo desligado', 18).join(''), 'AUTÔNOMODESLIGADO')
  assert.deepEqual(celulas(undefined, 2), ['', ''])
})

test('conta: número do Brasil formatado, com ou sem o aparelho; o que não é número volta sem o domínio', () => {
  assert.equal(formatarConta('5511900000001:7@s.whatsapp.net'), '+55 11 90000-0001')
  assert.equal(formatarConta('551130000001@s.whatsapp.net'), '+55 11 3000-0001')
  assert.equal(formatarConta('351900000001@s.whatsapp.net'), '+351900000001')
  assert.equal(formatarConta('algo@lid'), 'algo')
  assert.equal(formatarConta(undefined), '')
})

test('horários: no fuso do servidor, com o dia dito por extenso', () => {
  const agora = new Date('2026-12-27T20:00:00Z')
  const fuso = 'America/Sao_Paulo'
  assert.equal(quando('2026-12-27T17:20:00Z', fuso, agora), 'hoje às 14:20')
  assert.equal(quando('2026-12-27T01:05:00Z', fuso, agora), 'ontem às 22:05', 'em UTC ainda seria hoje')
  assert.match(quando('2026-12-03T17:20:00Z', fuso, agora), /^em 3 de dez\.? às 14:20$/)
  assert.match(quando('2025-12-03T17:20:00Z', fuso, agora), /2025/)
  for (const ruim of [undefined, '', 'x']) assert.equal(quando(ruim, fuso, agora), '')
  assert.equal(proximaTentativa('2026-12-27T20:00:30Z', fuso, agora), 'em instantes')
  assert.equal(proximaTentativa('2026-12-27T20:04:00Z', fuso, agora), 'hoje às 17:04')
  assert.equal(proximaTentativa(undefined, fuso, agora), '')
})

test('plural e espera de contato', () => {
  assert.deepEqual([plural(1, 'conversa', 'conversas'), plural(1284, 'conversa', 'conversas')], ['1 conversa', '1.284 conversas'])
  assert.deepEqual([0, 1, 4, 5, 99].map(esperaDeContato), [1_000, 2_000, 16_000, 30_000, 30_000])
})

test('painel/: nada embutido, nada de fora, nenhum innerHTML, nenhuma cor de terceiro nem cor solta', () => {
  const pasta = join(import.meta.dirname, '..', 'painel')
  const arquivos = readdirSync(pasta, { recursive: true }).filter((f) => /\.(html|css|js|svg)$/.test(f))
  assert.ok(arquivos.includes('index.html') && arquivos.length > 10)
  for (const nome of arquivos) {
    const texto = readFileSync(join(pasta, nome), 'utf8')
    assert.doesNotMatch(texto.replaceAll('http://www.w3.org/2000/svg', ''), /https?:\/\/|\/\/[a-z0-9-]+\.[a-z]{2,}\//i, `${nome}: endereço de fora`)
    assert.doesNotMatch(texto, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/, nome)
    assert.doesNotMatch(texto, /25d366|075e54|128c7e/i, `${nome}: verde do WhatsApp`)
    if (/\.(html|svg)$/.test(nome)) assert.doesNotMatch(texto, /<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/i, nome)
    if (nome.endsWith('.js')) assert.doesNotMatch(texto, /setAttribute\(\s*['"]style/, `${nome}: a CSP bloqueia`)
    if (nome.endsWith('.css')) assert.doesNotMatch(texto.replace(/:root \{[^}]*color-scheme[^}]*\}/, ''), /#[0-9a-f]{3,8}\b|\brgba?\(/i, `${nome}: cor fora de :root`)
  }
})

// `telas.js` segue em frente quando uma tela não carrega, e os outros testes só importam os `-lib.js`: sem isto, um erro de
// sintaxe numa tela só apareceria no navegador.
test('painel/: todo arquivo .js tem sintaxe válida', () => {
  const pasta = join(import.meta.dirname, '..', 'painel')
  const arquivos = readdirSync(pasta, { recursive: true }).filter((f) => f.endsWith('.js'))
  assert.ok(arquivos.length > 30)
  for (const nome of arquivos) {
    const { status, stderr } = spawnSync(process.execPath, ['--check', join(pasta, nome)], { encoding: 'utf8' })
    assert.equal(status, 0, `${nome}: ${stderr}`)
  }
})

/** Os seletores de uma folha, um por item, sem os quadros de `@keyframes`. A vírgula dentro de `:is()` não separa. */
function seletores(css) {
  const achados = []
  const limpo = css.replace(/\/\*[^]*?\*\//g, '').replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')
  for (const [, cabeca] of limpo.matchAll(/([^{};]+)\{/g)) {
    if (cabeca.trim().startsWith('@')) continue
    let fundo = 0
    let atual = ''
    for (const letra of cabeca) {
      if (letra === '(') fundo++
      if (letra === ')') fundo--
      if (letra === ',' && !fundo) {
        achados.push(atual.trim())
        atual = ''
      } else atual += letra
    }
    achados.push(atual.trim())
  }
  return achados
}

test('painel/telas: as folhas valem no painel inteiro, então todo seletor começa por uma classe da própria tela', () => {
  assert.deepEqual(seletores('@media (x) { .a:is(.b, .c), .d { e: f; } } @keyframes g { from { h: i; } to { h: j; } } /* .k { */ .l { m: n; }'), ['.a:is(.b, .c)', '.d', '.l'])
  // Classes que são só desta tela, mas não levam o nome dela.
  const OUTRAS = { avisos: ['aviso-'], conexao: ['pronto', 'parear', 'parear-qr', 'qr', 'passos', 'so-estreito'] }
  // A barra de salvar do agente muda com a casca em volta: a classe da tela vem logo depois.
  const DA_CASCA = /^(body:not\(\.uma-area\) |html:has\()(?=\.tela-agente )/
  const pasta = join(import.meta.dirname, '..', 'painel', 'telas')
  const folhas = readdirSync(pasta).filter((f) => f.endsWith('.css'))
  assert.ok(folhas.length > 7)
  for (const folha of folhas) {
    const tela = folha.slice(0, -4)
    for (const seletor of seletores(readFileSync(join(pasta, folha), 'utf8'))) {
      const classe = /^\.([\w-]+)/.exec(seletor.replace(DA_CASCA, ''))?.[1] ?? ''
      const serve = classe === tela || classe === `tela-${tela}` || classe.startsWith(`${tela}-`) || (OUTRAS[tela] ?? []).some((o) => (o.endsWith('-') ? classe.startsWith(o) : classe === o))
      assert.ok(serve, `${folha}: "${seletor}" vale para todas as telas. Comece por .tela-${tela} ou .${tela}-`)
    }
  }
})
