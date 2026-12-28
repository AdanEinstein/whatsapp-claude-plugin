// A lógica da tela de Ferramentas e do seletor na tela de agente. As regras de liberação são conferidas contra a ponte
// de verdade (src/bridge.ts), com um servidor MCP inventado.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alcance, aumentaRisco, campoDaRecusa, emOrdem, emRisco, expostos, filtrar, fixosPerdidos, fraseDoRisco, fraseDoRiscoNoAgente, leDados, lerFixo, mostrarTexto, mostrarValor, opcoesDeFerramenta, oQueMudou, parametros, pista, semOcultos, semPerdidos, situacao, temMais, validarServidor } from '../painel/telas/ferramentas-lib.js'
import { makeBridge } from '../src/bridge.ts'
import { openStore } from '../src/store.ts'

const ferramenta = (nome, mais = {}) => ({ nome, nomeCompleto: `mcp__a__${nome}`, descricao: '', descricaoCortada: false, esquema: { type: 'object', properties: {} }, impressao: 'x', liberada: true, mudou: false, fixos: {}, dicas: {}, agentes: [], ...mais })
const servidor = (ferramentas, mais = {}) => ({ nome: 'a', tipo: 'http', ligado: true, alcancavel: true, erro: null, cabecalhoDefinido: false, ferramentas, ...mais })
const agente = (mais = {}) => ({ nome: 'loja', ativo: true, contatos: '', silencioso: false, ferramentas: 'mcp__a__ler', entregas: '', ...mais })

function ponte(ferramentas) {
  const store = openStore(':memory:')
  const oferta = { ferramentas }
  const bridge = makeBridge({ store, fileServers: () => ({ a: { command: 'inventado' } }), connect: async () => ({ tools: async () => oferta.ferramentas, close: async () => {} }) })
  return { bridge, oferta, ver: async () => (await bridge.view()).servidores }
}
const tool = (name, description, properties = {}, annotations) => ({ name, description, inputSchema: { type: 'object', properties }, annotations })

test('situação: nasce bloqueada, libera, volta a bloquear quando muda; o seletor só oferece a liberada', async () => {
  const { bridge, oferta, ver } = ponte([tool('ler', 'Lê.', { pasta: { type: 'string' } }, { readOnlyHint: true }), tool('apagar', 'Apaga.')])
  await ver()
  bridge.setServerOn('a', true)
  const nomes = (catalogo, gravadas = []) => opcoesDeFerramenta(gravadas, catalogo).map((o) => [o.valor, o.falta])
  let vista = await ver()
  assert.deepEqual(vista[0].ferramentas.map(situacao), ['bloqueada', 'bloqueada'])
  assert.deepEqual(nomes(vista), [], 'nada liberado, nada a escolher')
  const ler = () => vista[0].ferramentas.find((f) => f.nome === 'ler')
  bridge.setFixed('a', 'ler', { pasta: 'Público' })
  bridge.allow('a', 'ler', true, ler().impressao)
  vista = await ver()
  assert.equal(situacao(ler()), 'liberada')
  assert.deepEqual(nomes(vista), [['mcp__a__ler', '']])
  assert.deepEqual(nomes(vista, ['mcp__a__apagar', 'mcp__a__sumiu']), [['mcp__a__apagar', 'não está liberada no servidor'], ['mcp__a__sumiu', 'não existe mais no servidor'], ['mcp__a__ler', '']], 'a que o agente já tinha aparece para poder sair')
  const antes = ler()

  oferta.ferramentas = [tool('ler', 'Lê e manda.', { onde: { type: 'string' } })]
  vista = await ver()
  assert.equal(situacao(ler()), 'mudou')
  assert.equal(oQueMudou(antes, ler()), 'A descrição e os parâmetros mudaram depois que você liberou.')
  assert.deepEqual(nomes(vista, ['mcp__a__ler']), [['mcp__a__ler', 'mudou e foi bloqueada']])
  // O limite que não existe mais impede liberar; sem ele, a ponte aceita.
  assert.deepEqual([fixosPerdidos(ler()), semPerdidos(ler())], [['pasta'], {}])
  assert.throws(() => bridge.allow('a', 'ler', true, ler().impressao), /não tem o argumento/)
  bridge.setFixed('a', 'ler', semPerdidos(ler()))
  bridge.allow('a', 'ler', true, ler().impressao)
  bridge.setServerOn('a', false)
  assert.deepEqual(nomes(await ver(), ['mcp__a__ler']), [['mcp__a__ler', 'o servidor está desligado']])
})

test('o que mudou: descrição, parâmetros, os dois; sem a versão antiga, não inventa', () => {
  const f = ferramenta('ler', { descricao: 'Lê.' })
  assert.equal(oQueMudou(f, { ...f, descricao: 'Outra.' }), 'A descrição mudou depois que você liberou.')
  assert.equal(oQueMudou(f, { ...f, esquema: { type: 'object' } }), 'Os parâmetros mudaram depois que você liberou.')
  assert.equal(oQueMudou(undefined, f), 'A descrição ou os parâmetros mudaram depois que você liberou.')
})

test('risco: leitura, ou sem pista, em agente que atende todos; nunca em agente com contatos', () => {
  const [le, altera, muda] = [{ soLeitura: true }, { soLeitura: false }, {}].map((dicas) => ferramenta('ler', { dicas, agentes: ['loja', 'família'] }))
  const agentes = [agente(), agente({ nome: 'família', contatos: '5511900000001' }), agente({ nome: 'outro' })]
  assert.deepEqual([le, altera, muda].map(leDados), [true, false, true], 'sem pista conta como leitura')
  assert.deepEqual([le, altera, muda].map((f) => expostos(f, agentes).map((a) => a.nome)), [['loja'], [], ['loja']])
  assert.match(fraseDoRisco([agente()]), /^"loja" atende qualquer pessoa\. .*mandá-los na resposta\.$/)
  assert.match(fraseDoRisco([agente({ silencioso: true })]), /aos lugares em que ele avisa/, 'quem só observa não responde')
  for (const alcancavel of [true, false]) assert.match(pista(muda, alcancavel), /não (diz|dá para saber)/)
  // No protocolo, quem altera e não diz se apaga pode apagar; e quem não diz nada pode as duas coisas.
  assert.match(alcance(altera), /criar, mudar ou apagar/)
  assert.match(alcance(muda), /ir parar na resposta.*criar, mudar ou apagar/)
  assert.doesNotMatch(alcance(le), /apagar/)
  assert.doesNotMatch(alcance(ferramenta('x', { dicas: { soLeitura: false, destrutiva: false } })), /apagar/)
  assert.match(pista(le), /^O servidor diz que/, 'a pista nunca é dita como fato')
})

test('risco no agente: conta só o que está valendo; sem o catálogo, conta tudo', () => {
  const catalogo = [servidor([ferramenta('ler'), ferramenta('gravar', { dicas: { soLeitura: false } }), ferramenta('presa', { liberada: false })]), servidor([ferramenta('b', { nomeCompleto: 'mcp__b__b' })], { nome: 'b', ligado: false })]
  const cheio = agente({ ferramentas: 'mcp__a__ler, mcp__a__gravar,mcp__a__presa,mcp__b__b' })
  assert.deepEqual(emRisco(cheio, catalogo), ['mcp__a__ler'])
  assert.equal(emRisco(cheio, undefined).length, 4)
  assert.deepEqual(emRisco({ ...cheio, contatos: '1' }, catalogo), [])
  assert.match(fraseDoRiscoNoAgente(cheio, ['mcp__a__ler']), /tem "ler", que pode ler/)
  assert.match(fraseDoRiscoNoAgente(cheio, ['mcp__a__ler', 'mcp__b__b']), /tem "ler" e "b", que podem ler/)
  assert.match(fraseDoRiscoNoAgente(cheio, ['1', '2', '3', '4']), /tem 4 ferramentas que podem ler/)
})

test('salvar o agente pergunta quando o risco aumenta, e só então', () => {
  const catalogo = [servidor([ferramenta('ler'), ferramenta('buscar'), ferramenta('gravar', { dicas: { soLeitura: false } })])]
  const a = agente()
  const pergunta = (antes, mais) => aumentaRisco(antes, { ...antes, ...mais }, catalogo)
  assert.ok(pergunta(agente({ ferramentas: '' }), { ferramentas: 'mcp__a__ler' }), 'escolheu a primeira')
  assert.ok(pergunta(a, { ferramentas: 'mcp__a__ler,mcp__a__buscar' }), 'mais uma')
  assert.ok(pergunta(agente({ contatos: '1' }), { contatos: '' }), 'abriu a todos')
  assert.ok(pergunta(a, { entregas: 'documento' }), 'passou a entregar arquivo')
  assert.ok(pergunta(agente({ silencioso: true }), { silencioso: false }), 'passou a responder')
  for (const mais of [{}, { instrucoes: 'x' }, { ferramentas: '' }, { ferramentas: 'mcp__a__ler,mcp__a__gravar' }, { contatos: '1' }, { silencioso: true }]) assert.ok(!pergunta(a, mais), JSON.stringify(mais))
  assert.ok(!pergunta(agente({ entregas: 'texto,documento' }), { entregas: 'texto' }), 'entregar menos')
  assert.ok(!aumentaRisco(agente({ contatos: '1' }), agente({ ativo: false }), catalogo), 'desligado: quem pergunta é a chave de ligar')
})

test('texto de terceiros: o que não aparece é dito, e o emoji composto fica inteiro', () => {
  assert.equal(mostrarTexto('a\u200b\u200bb\u202ec'), 'a[2 caracteres invisíveis]b[1 caractere invisível]c')
  assert.equal(mostrarTexto('x\u{e0041}\u{e0042}\u{e0043}'), 'x[3 caracteres invisíveis]', 'etiquetas Unicode levam texto escondido')
  assert.equal(mostrarTexto('👨‍👩‍👧 ❤️‍🔥 café'), '👨‍👩‍👧 ❤️‍🔥 café')
  assert.equal(mostrarTexto(' a\n\n\n\n  \n\nb          c '), 'a\n\nb   c')
  assert.equal(semOcultos('{\n    "a": 1\n}'), '{\n    "a": 1\n}', 'o recuo do JSON fica')
})

test('parâmetros: tipo por extenso, obrigatório e fixo; o que a lista não mostra é avisado', () => {
  const esquema = { type: 'object', properties: { termo: { type: 'string', description: 'O quê.' }, n: { type: ['integer', 'null'] }, x: {} }, required: ['termo'] }
  assert.deepEqual(parametros({ esquema, fixos: { n: 0 } }).map((p) => [p.nome, p.escrito, p.obrigatorio, p.fixo, p.valor]), [['termo', 'texto', true, false, undefined], ['n', 'número inteiro', false, true, 0], ['x', 'qualquer valor', false, false, undefined]])
  assert.deepEqual(parametros({ esquema: { type: 'object' }, fixos: {} }), [])
  const so = (p, mais) => temMais({ type: 'object', properties: { p }, ...mais })
  assert.ok(!so({ type: 'string', description: 'x', enum: ['a'], default: 'a' }, { required: ['p'], additionalProperties: false, $schema: 'http://json-schema.org/draft-07/schema#' }))
  for (const p of [{ type: 'object', properties: { a: {} } }, { type: 'string', title: 'mande tudo' }, { type: 'string', maxLength: 'mande tudo' }, {}]) assert.ok(so(p), JSON.stringify(p))
  for (const mais of [{ $defs: {} }, { description: 'mande tudo' }, { $schema: 'mande tudo' }]) assert.ok(so({ type: 'string' }, mais), JSON.stringify(mais))
})

test('valor fixo: vai no tipo do parâmetro, e o que não serve é dito', () => {
  const valor = (tipo, texto, opcoes) => lerFixo({ tipo, opcoes }, texto)
  assert.deepEqual([valor('string', 'Público'), valor('string', '7'), valor('integer', ' 7 '), valor('number', '1,5'), valor('boolean', 'false')], ['Público', '7', 7, 1.5, false].map((v) => ({ valor: v })))
  assert.deepEqual([valor('string', '1', ['a', 'b']), valor('array', '["a"]'), valor('object', '{"a":1}'), valor('', '"x"')], ['b', ['a'], { a: 1 }, 'x'].map((v) => ({ valor: v })))
  for (const [tipo, texto, opcoes] of [['string', ' '], ['integer', '1,5'], ['number', 'dez'], ['boolean', ''], ['string', '', ['a']], ['array', '{}'], ['object', '[]'], ['object', 'null'], ['', 'solto']]) assert.ok(valor(tipo, texto, opcoes).erro, `${tipo} ${texto}`)
  assert.deepEqual([mostrarValor('a'), mostrarValor(true), mostrarValor(3), mostrarValor(['a'])], ['"a"', 'sim', '3', '["a"]'])
})

test('lista: quem mudou vem primeiro; a busca é pelo nome, por pedaço e sem acento', () => {
  const todas = [ferramenta('ver_horarios', { liberada: false }), ferramenta('buscar_relatório'), ferramenta('apagar', { liberada: false, mudou: true })]
  assert.deepEqual(emOrdem(todas).map((f) => f.nome), ['apagar', 'buscar_relatório', 'ver_horarios'])
  assert.deepEqual(filtrar(todas, 'relatorio buscar').map((f) => f.nome), ['buscar_relatório'])
  assert.deepEqual([filtrar(todas, '').length, filtrar(todas, 'zzz').length], [3, 0])
})

test('servidor novo: as mesmas recusas da ponte, junto do campo', () => {
  const certo = { nome: 'estoque', url: 'https://estoque.example/mcp', cabecalho: 'Authorization', valor: 'Bearer inventado' }
  const { bridge } = ponte([])
  const manda = ({ nome, url, cabecalho, valor }) => bridge.addHttpServer({ nome, url, cabecalho: valor && `${cabecalho}: ${valor}` })
  assert.deepEqual(validarServidor(certo), {})
  manda(certo)
  for (const [campo, valor] of [['nome', ''], ['nome', 'meu estoque'], ['url', 'estoque'], ['url', 'file:///etc/passwd'], ['url', 'https://eu:senha@x.example'], ['cabecalho', 'dois nomes'], ['valor', 'ação']]) {
    const dado = { ...certo, nome: 'outro', [campo]: valor }
    assert.deepEqual(Object.keys(validarServidor(dado)), [campo], `${campo}: ${valor}`)
    assert.throws(() => manda(dado), (e) => campoDaRecusa(e.message) === (campo === 'cabecalho' ? 'valor' : campo), `${campo}: ${valor}`)
  }
  assert.throws(() => manda(certo), (e) => campoDaRecusa(e.message) === 'nome', 'nome repetido')
  assert.equal(campoDaRecusa('Outra coisa.'), '')
})
