// A lógica das telas de agentes do painel. As regras que o servidor também tem são conferidas contra as dele.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { avisoCurto, calados, campoDoAviso, conflitos, erroDoServidor, fraseDaQualidade, fraseDaSobreposicao, fraseDoCalado, horasDe, juntar, lerAviso, MAX_FALAS_DE_TESTE, mostrarEndereco, mudancas, notaDoHorario, notasDoTeste, numerosDigitados, paraEnvio, paraFormulario, paraJid, pedeConfirmacao, pedidoDeTeste, ROTEIRO, porPessoa, resumo, sobreposicoes, validar } from '../painel/telas/agentes-lib.js'
import { inHours, pickAgent } from '../src/agent.ts'
import { agentInput, agentWarnings } from '../src/config-chat.ts'
import { toJid } from '../src/guard.ts'

const agente = (mais = {}) => ({ nome: 'loja', instrucoes: 'Atende.', ativo: true, contatos: '', horario: '', imagens: false, ferramentas: '', destinos: '', modelo: '', esforco: '', silencioso: false, entregas: '', ...mais })
const mexer = (a, mais) => mudancas(a, { ...paraFormulario(a), ...mais })

test('mudanças: só o que o dono tocou; nada tocado, nada a enviar', () => {
  const a = agente({ contatos: '5511900000001, 5511900000002@s.whatsapp.net', horario: '08-18', destinos: 'a@g.us , b@g.us', ferramentas: 'mcp__a__b', entregas: 'texto' })
  assert.deepEqual(mexer(a, {}), {}, 'escrita diferente do mesmo valor não é mudança')
  assert.deepEqual(mexer(a, { instrucoes: 'Outra.' }), { instrucoes: 'Outra.' })
  assert.deepEqual(mexer(a, { imagens: true, ate: 20 }), { imagens: true, horario: '8-20' })
  assert.deepEqual(mexer(a, { contatos: ['5511900000001'] }), { contatos: '5511900000001' })
  assert.deepEqual(mexer(a, { todos: true }), { contatos: '' }, 'abrir a todos só quando o dono escolhe')
  assert.deepEqual(mexer(a, { ferramentas: ['mcp__a__b', 'mcp__a__c'], entregas: ['documento', 'texto'] }), { ferramentas: 'mcp__a__b,mcp__a__c', entregas: 'texto,documento' })
  assert.deepEqual(mexer(a, { ferramentas: [], entregas: [] }), { ferramentas: '', entregas: '' }, 'tirar tudo também vai')
  assert.deepEqual(mexer(agente({ ferramentas: 'mcp__a__b , mcp__a__c', entregas: 'documento, texto' }), {}), {}, 'espaço e ordem não são mudança')
  for (const campo of ['contatos', 'ferramentas', 'entregas', 'nome', 'ativo']) assert.ok(!(campo in mexer(a, { modelo: 'x', sempre: true, silencioso: true })), campo)
})

test('agente novo: nasce com os padrões seguros e com campos que o servidor aceita', () => {
  const f = { ...paraFormulario(), nome: 'novo', instrucoes: 'Oi' }
  assert.equal(f.todos, false, 'atender todos é escolha do dono, nunca o padrão')
  assert.ok(validar(f, true).contatos)
  const enviado = agentInput.strict().parse({ nome: f.nome, ...paraEnvio({ ...f, contatos: ['5511900000001'] }) })
  assert.deepEqual([enviado.ativo, enviado.destinos, enviado.ferramentas, enviado.entregas, enviado.horario], [false, '', '', '', ''])
})

test('validação: nome, instruções e "Só estes" sem ninguém, que para o servidor seria todos', () => {
  const certo = { ...paraFormulario(agente({ contatos: '1' })) }
  assert.deepEqual(validar(certo, false), {})
  assert.deepEqual(Object.keys(validar({ ...certo, nome: ' ', instrucoes: '  ', contatos: [] }, true)), ['nome', 'instrucoes', 'contatos'])
  assert.deepEqual(validar({ ...certo, nome: '' }, false), {}, 'na edição o nome não muda')
  assert.deepEqual(validar({ ...certo, contatos: [], todos: true }, false), {})
  assert.deepEqual(validar({ ...certo, instrucoes: 'x'.repeat(8_000) }, false), {})
  assert.match(validar({ ...certo, instrucoes: 'x'.repeat(8_001) }, false).instrucoes, /1 caractere /)
  assert.ok(validar({ ...certo, nome: 'x'.repeat(61) }, true).nome)
})

test('horário: a mesma regra do servidor, e a volta para os dois seletores', () => {
  for (const h of ['', '8-18', '22-6', '8-8', '0-24', '22-0', '22-24', '24-6'])
    assert.deepEqual(horasDe(h), Array.from({ length: 24 }, (_, i) => i).filter((i) => inHours(h, i)), h)
  const volta = (horario) => { const { sempre, das, ate } = paraFormulario(agente({ horario })); return [sempre, das, ate] }
  assert.deepEqual([volta(''), volta('8-18'), volta('22-6')], [[true, 8, 18], [false, 8, 18], [false, 22, 6]])
  assert.match(notaDoHorario('22-6'), /até as 6h do dia seguinte/)
  assert.match(notaDoHorario('8-8'), /hora nenhuma/)
  for (const h of ['', '8-18', '22-0', '22-24']) assert.equal(notaDoHorario(h), '', h)
})

test('resumo: para quem responde, por extenso', () => {
  assert.equal(resumo(agente()), 'Responde a todos, sempre')
  assert.equal(resumo(agente({ contatos: '1', horario: '8-18' })), 'Atende 1 contato, 8h às 18h')
  assert.equal(resumo(agente({ contatos: '1, 2,3', horario: '22-6' })), 'Atende 3 contatos, 22h às 6h')
  assert.equal(resumo(agente({ silencioso: true })), 'Só observa todos, sempre')
  assert.equal(resumo(agente({ contatos: ',' })), 'Atende nenhum contato, sempre')
  assert.equal(resumo(agente({ contatos: '1,2' }), { nomes: ['Ana', 'Bruno'] }), 'Atende Ana e Bruno, sempre')
  const deDia = agente({ horario: '8-18' })
  assert.equal(resumo(deDia, { hora: 20 }), 'Responde a todos, 8h às 18h, fora do horário agora')
  for (const [a, hora] of [[deDia, 8], [{ ...deDia, ativo: false }, 20], [agente({ horario: '8-8' }), 9]]) assert.doesNotMatch(resumo(a, { hora }), /fora/)
})

test('confirmação: ligar um agente que atende todos sempre pergunta; baixar a exposição nunca', () => {
  const [ligado, desligado] = [agente(), agente({ ativo: false })]
  assert.equal(pedeConfirmacao(desligado, ligado), 'responde')
  assert.equal(pedeConfirmacao({ ...desligado, silencioso: true }, { ...ligado, silencioso: true }), 'observa')
  assert.equal(pedeConfirmacao({ ...ligado, contatos: '1' }, ligado), 'responde', 'abrir a todos um agente ligado')
  assert.equal(pedeConfirmacao({ ...ligado, silencioso: true }, ligado), 'responde', 'deixar de só observar')
  assert.equal(pedeConfirmacao(undefined, ligado), 'responde')
  for (const [antes, depois] of [[ligado, desligado], [desligado, { ...ligado, contatos: '1' }], [ligado, { ...ligado, instrucoes: 'x' }], [ligado, { ...ligado, silencioso: true }], [{ ...desligado, contatos: '1' }, desligado]])
    assert.equal(pedeConfirmacao(antes, depois), '')
})

test('sobreposição: diz quem vale, e é o mesmo que o servidor escolhe', () => {
  const [a, b] = ['5511900000001', '5511900000002']
  const lista = [agente({ nome: 'velho', contatos: `${a},${b}`, horario: '8-18' }), agente({ nome: 'geral' }), agente({ nome: 'novo', contatos: `${paraJid(a)},5511900000003` }), agente({ nome: 'geral 2' })]
  assert.deepEqual(sobreposicoes(lista), [{ nome: 'novo', vale: 'velho', contatos: [paraJid(a)], observa: false }, { nome: 'geral 2', vale: 'geral', contatos: [], observa: false }])
  assert.equal(pickAgent(lista, toJid(a), 10).nome, 'velho')
  assert.equal(pickAgent(lista, 'outro@s.whatsapp.net', 10).nome, 'geral')
  assert.deepEqual(sobreposicoes(lista.map((x) => ({ ...x, ativo: x.nome === 'novo' }))), [], 'desligado não disputa')
  assert.deepEqual(sobreposicoes([lista[0], { ...lista[2], horario: '18-8' }]), [], 'horários que não se cruzam')
  const lid = [agente({ nome: 'velho', contatos: a }), agente({ nome: 'novo', contatos: '77@lid' })]
  assert.deepEqual(sobreposicoes(lid), [])
  assert.equal(sobreposicoes(lid, (jid) => (jid === '77@lid' ? [paraJid(a)] : []))[0].vale, 'velho', 'a mesma pessoa pelo outro endereço')
  const tres = [agente({ nome: 'x', contatos: a }), agente({ nome: 'y', contatos: a }), agente({ nome: 'z', contatos: a })]
  assert.deepEqual(sobreposicoes(tres).map((d) => [d.nome, d.vale]), [['y', 'x'], ['z', 'x']], 'cada contato perde para um só')
  assert.match(fraseDaSobreposicao({ vale: 'x', contatos: [a] }), /^"x" é mais antigo e também atende \+55 11 90000-0001\./)
  assert.match(fraseDaSobreposicao({ vale: 'x', contatos: ['1', '2', '3'] }), /atende 3 contatos\./)
  assert.match(fraseDaSobreposicao({ vale: 'x', contatos: [], observa: true }), /ele só observa, e ninguém responde/)
  assert.match(fraseDaSobreposicao({ vale: 'x', contatos: [] }), /atende todos/)
  assert.equal(fraseDaSobreposicao({ vale: 'x'.repeat(60), contatos: ['1'] }, ['Ana'], true), `"${'x'.repeat(22)}…" já responde a Ana no mesmo horário.`)
})

test('quem só observa cala o agente geral para aqueles contatos, como o servidor escolhe', () => {
  const vigia = agente({ nome: 'vigia', contatos: '5511900000001', silencioso: true, horario: '22-6' })
  const lista = [agente({ nome: 'loja' }), vigia]
  assert.deepEqual(calados(lista), [{ nome: 'vigia', cala: 'loja', contatos: ['5511900000001'] }])
  assert.equal(pickAgent(lista, toJid('5511900000001'), 23).nome, 'vigia')
  assert.equal(fraseDoCalado(calados(lista)[0], ['Ana']), 'Enquanto ele observa, "loja" não responde a Ana.')
  assert.deepEqual(calados([agente({ nome: 'antigo', contatos: '5511900000001' }), ...lista]), [], 'quem age ali é o mais antigo')
  for (const outra of [[lista[0], { ...vigia, silencioso: false }], [lista[0], { ...vigia, ativo: false }], [agente({ horario: '8-18' }), vigia], [agente({ silencioso: true }), vigia], [vigia]]) assert.deepEqual(calados(outra), [])
})

test('mudança por outro lugar: entra o que veio de lá, fica o que o dono mexeu', () => {
  const antes = agente({ contatos: '1,2', horario: '8-18' })
  const f = { ...paraFormulario(antes), imagens: true, ate: 20 }
  const novo = agente({ contatos: '1', instrucoes: 'Do chat.', horario: '9-17' })
  assert.deepEqual(mudancas(novo, juntar(antes, f, novo)), { imagens: true, horario: '8-20' })
  assert.deepEqual(conflitos(antes, f, novo), ['horario'], 'só o que os dois mudaram')
  assert.deepEqual(conflitos(antes, f, agente({ contatos: '1,2', horario: '08-20' })), [], 'os dois mudaram para o mesmo')
})

test('avisos do servidor: cada um vai para o seu campo, na forma de ler', () => {
  const limites = { engine: 'claude', tools: [], targets: [] }
  const campos = (a, l = limites) => agentWarnings(a, l).map(campoDoAviso)
  assert.deepEqual(campos({ silencioso: true }), ['silencioso'])
  assert.deepEqual(campos({ destinos: '5511900000001', ferramentas: 'mcp__a__b' }), ['destinos', 'ferramentas'])
  assert.deepEqual(campos({ ferramentas: 'mcp__a__b' }, { ...limites, stdio: true }), ['ferramentas'])
  assert.deepEqual(campos({ destinos: '1@g.us', silencioso: true }, { ...limites, engine: 'api' }), ['destinos', 'silencioso'])
  assert.equal(campoDoAviso('algo novo'), '', 'aviso desconhecido não some: a tela o mostra mesmo assim')
  const [destino, ferramenta] = agentWarnings({ destinos: '120363000000009999@g.us, 5511900000001', ferramentas: 'mcp__minha_agenda__criar_evento' }, limites)
  assert.equal(avisoCurto(destino), 'O agente não vai escrever para grupo com final 9999, +55 11 90000-0001: falta liberar.')
  assert.match(lerAviso(ferramenta), /usar criar_evento \(minha_agenda\): falta/)
})

test('erro do servidor: separa o campo da frase', () => {
  assert.deepEqual(erroDoServidor('Campo "modelo": está num formato que não vale.'), { campo: 'modelo', texto: 'Está num formato que não vale.' })
  assert.deepEqual(erroDoServidor('Não existe agente com esse nome.'), { campo: '', texto: 'Não existe agente com esse nome.' })
})

test('contatos: o endereço é o do servidor, e o número digitado sem o país tem as duas leituras', () => {
  for (const c of ['+55 (11) 90000-0001', '123@lid', ' 120@g.us ']) assert.equal(paraJid(c), toJid(c))
  assert.deepEqual([mostrarEndereco('5511900000001'), mostrarEndereco('120363000000001234@g.us'), mostrarEndereco('999991234@lid')], ['+55 11 90000-0001', 'grupo com final 1234', 'contato com final 1234'])
  assert.deepEqual(numerosDigitados('11 90000-0001'), ['5511900000001', '11900000001'])
  assert.deepEqual(numerosDigitados('+1 415 555 0000'), ['14155550000'])
  assert.deepEqual(numerosDigitados('5511900000001'), ['5511900000001'])
  for (const nada of ['ana', '12345', 'rua 1190000-0001', '1'.repeat(16)]) assert.deepEqual(numerosDigitados(nada), [])
})

test('uma linha por pessoa: o número e o LID do mesmo contato não viram dois', () => {
  const NUMERO = '5511900000012@s.whatsapp.net'
  const LID = '100000000000012@lid'
  const gemeos = (jid) => ([NUMERO, LID].includes(jid) ? [NUMERO, LID] : [])
  assert.deepEqual(porPessoa([NUMERO, LID], gemeos), [[NUMERO, LID]])
  assert.deepEqual(porPessoa([LID, '5511900000011', NUMERO], gemeos), [[LID, NUMERO], ['5511900000011']]) // a ordem é a da lista
  assert.deepEqual(porPessoa(['5511900000012', LID], gemeos), [['5511900000012', LID]]) // número sem o @ é o mesmo endereço
  assert.deepEqual(porPessoa([NUMERO, LID]), [[NUMERO], [LID]]) // sem saber quem é quem, não junta
  assert.deepEqual(porPessoa([], gemeos), [])
  // O resumo conta pessoas, e as frases de disputa também.
  assert.equal(resumo(agente({ contatos: `${NUMERO},${LID}` }), { nomes: ['Bruno Lima'], pessoas: 1 }), 'Atende Bruno Lima, sempre')
  assert.equal(fraseDoCalado({ cala: 'loja', contatos: [NUMERO, LID] }, ['Bruno Lima']), 'Enquanto ele observa, "loja" não responde a Bruno Lima.')
  assert.match(fraseDoCalado({ cala: 'loja', contatos: ['1', '2', '3', '4'] }, ['A', 'B', 'C']), /a 3 contatos\./)
})

test('testar: o pedido leva o agente como está na tela, e o servidor o aceita', () => {
  const f = { ...paraFormulario(agente({ instrucoes: 'Atende a padaria.', destinos: '5511988880000' })), instrucoes: 'Atende a padaria, sem salvar ainda.' }
  const falas = Array.from({ length: 25 }, (_, i) => ({ de: i % 2 ? 'agente' : 'contato', texto: `fala ${i}` }))
  const pedido = pedidoDeTeste('loja', f, falas)
  assert.equal(agentInput.strict().safeParse(pedido.agente).success, true)
  assert.deepEqual([pedido.agente.nome, pedido.agente.ativo, pedido.agente.instrucoes], ['loja', false, 'Atende a padaria, sem salvar ainda.'])
  assert.deepEqual([pedido.conversa.length, pedido.conversa.at(-1).texto], [MAX_FALAS_DE_TESTE, 'fala 24'])
  assert.equal(pedidoDeTeste('', f, []).agente.nome, 'teste', 'agente novo ainda sem nome')
})

test('testar: o que mais aconteceria, em frases', () => {
  const r = (mais = {}) => ({ mensagens: ['oi'], emAudio: false, calado: false, avisos: 0, semFerramentas: false, ms: 1, ...mais })
  assert.deepEqual(notasDoTeste(r()), [])
  assert.deepEqual(notasDoTeste(r({ mensagens: [], calado: true })), ['Ele ficaria calado: para ele, esta mensagem não pede resposta.'])
  assert.deepEqual(notasDoTeste(r({ mensagens: [] })), ['Ele não escreveria nada ao contato.'])
  assert.deepEqual(notasDoTeste(r({ mensagens: [], passaria: '' })), ['Passaria a conversa a você.'])
  assert.deepEqual(notasDoTeste(r({ emAudio: true, imagem: 'cardapio', passaria: 'quer desconto', avisos: 2, semFerramentas: true })), [
    'Iria como mensagem de voz.',
    'Mandaria a imagem "cardapio" do catálogo.',
    'Passaria a conversa a você: quer desconto.',
    'Mandaria 2 avisos aos lugares em que ele avisa.',
    'As ferramentas dele não rodam no teste.',
  ])
})

test('roteiro das instruções: as seis partes, e o servidor o aceita como instruções', () => {
  for (const parte of ['Quem você é para o contato:', 'Como fala:', 'O que você sabe:', 'O que você não pode prometer:', 'Quando não souber:', 'Quando ficar calado:']) assert.ok(ROTEIRO.includes(parte), parte)
  assert.equal(agentInput.safeParse(agente({ instrucoes: ROTEIRO })).success, true)
  assert.equal(validar({ ...paraFormulario(agente()), instrucoes: ROTEIRO }, false).instrucoes, undefined)
})

test('como o agente anda: só fala com volume, e sugere rever as instruções', () => {
  const q = (respostas, assumidas, passadas = 0) => fraseDaQualidade({ respostas, assumidas, passadas })
  assert.equal(q(4, 4), '', 'com poucas respostas, nada a dizer')
  assert.equal(q(20, 4), '', 'abaixo de um quarto')
  assert.equal(q(20, 6), 'Nos últimos 7 dias você assumiu a conversa depois de 6 das 20 respostas dele. Vale rever as instruções.')
  assert.equal(q(20, 0, 8), 'Nos últimos 7 dias ele passou a você 8 das 20 conversas que atendeu. Pode faltar informação nas instruções.')
  assert.equal(q(20, 0, 7), '')
  assert.equal(fraseDaQualidade(undefined), '', 'servidor antigo, sem os números')
})
