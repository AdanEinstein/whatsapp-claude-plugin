// A lógica pura da tela de Ajustes e o contrato dela com o servidor. O que é desenho se confere olhando.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mudarAjustes } from '../painel/api.js'
import { ajustesDe, descreverGrupo, EFEITO, fazerFila, GRUPOS, grupoDe, lerCampo, lerNumero, mesmoNumero, mostrarValor, nomeDoAparelho, nomeDoNumero, numeroDoContato, pergunta, resumoDe, resumoDoAssistente, SECOES, textoDaOrigem } from '../painel/telas/ajustes-lib.js'
import { describeSettings, SETTING_KEYS } from '../src/settings.ts'

const dia = { chave: 'agentPerDay', rotulo: 'Respostas por dia', tipo: 'numero', valor: 60, padrao: 200, definido: true, origem: 'painel', trava: true }
const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status })

/** Um servidor de mentira: responde o que `respostas` manda, na ordem, e guarda os pedidos. */
function servidor(...respostas) {
  const pedidos = []
  const chamar = async (caminho, { metodo, corpo }) => {
    pedidos.push([metodo, caminho, corpo])
    const r = respostas.shift()
    if (r instanceof Error) throw r
    return r
  }
  return { chamar, pedidos }
}

test('ajustes: 200 direto salva sem perguntar nada', async () => {
  const s = servidor(['lista'])
  assert.deepEqual(await mudarAjustes(s.chamar, { agentPerDay: 50 }, () => assert.fail('perguntou')), ['lista'])
  assert.deepEqual(s.pedidos, [['PATCH', '/api/ajustes', { agentPerDay: 50 }]])
})

test('ajustes: 409 pergunta com a frase do servidor, inteira, e confirmar repete o mesmo corpo com ?confirma=1', async () => {
  const frase = 'Respostas por dia: sobe o custo.\nEnvios por minuto: risco de banimento.'
  const s = servidor(erro(409, frase), ['nova'])
  const corpo = { agentPerDay: 500, maxPerMinute: 9 }
  let dita
  const feito = await mudarAjustes(s.chamar, corpo, (f, repetir) => ((dita = f), repetir()))
  assert.equal(dita, frase)
  assert.deepEqual(feito, ['nova'])
  assert.deepEqual(s.pedidos, [['PATCH', '/api/ajustes', corpo], ['PATCH', '/api/ajustes?confirma=1', corpo]])
})

test('ajustes: cancelar a pergunta não manda mais nada e não devolve lista: a tela volta ao valor anterior', async () => {
  const s = servidor(erro(409, 'risco'))
  assert.equal(await mudarAjustes(s.chamar, { agentPerDay: 500 }, async () => undefined), undefined)
  assert.equal(s.pedidos.length, 1)
})

test('ajustes: outro erro não vira pergunta, nem na primeira vez nem depois de confirmar', async () => {
  for (const status of [0, 400, 500]) await assert.rejects(mudarAjustes(servidor(erro(status, 'não')).chamar, {}, () => assert.fail('perguntou')), { status })
  await assert.rejects(mudarAjustes(servidor(erro(409, 'risco'), erro(400, 'não')).chamar, {}, (_, repetir) => repetir()), { status: 400 })
})

test('ajustes: todo ajuste do servidor tem lugar e efeito dito; os de voz são da tela de Voz; desconhecido vai para Outros', () => {
  const daVoz = SETTING_KEYS.filter((c) => c.startsWith('tts'))
  for (const chave of SETTING_KEYS) {
    if (daVoz.includes(chave)) assert.equal(grupoDe(chave), undefined, chave)
    else {
      assert.notEqual(grupoDe(chave), 'outros', `${chave}: ponha num grupo de ajustes-lib.js`)
      if (!['allowlist', 'agentTargets'].includes(chave)) assert.ok(EFEITO[chave], `${chave}: sem a linha do efeito`)
    }
  }
  assert.equal(grupoDe('umAjusteNovo'), 'outros')
  assert.deepEqual(ajustesDe('outros', [{ chave: 'ttsUrl' }, dia, { chave: 'umAjusteNovo' }]).map((a) => a.chave), ['umAjusteNovo'])
  assert.deepEqual(ajustesDe('limites', [{ chave: 'agentPauseMinutes' }, dia]).map((a) => a.chave), ['agentPerDay', 'agentPauseMinutes'], 'na ordem desenhada')
  assert.deepEqual(SECOES.flatMap((s) => s.grupos).sort(), Object.keys(GRUPOS).sort(), 'todo grupo aparece no início')
})

test('ajustes: o resumo do início sai dos valores do servidor; sem eles, fica a descrição', () => {
  const lista = Object.entries(describeSettings({ setting: () => undefined })).map(([chave, a]) => ({ chave, ...a, padrao: a.valor, definido: !!a.valor }))
  assert.match(resumoDe('destinatarios', lista), /não envia a ninguém/)
  assert.equal(resumoDe('guarda', lista), 'Mensagens por 30 dias e até 50 imagens.')
  assert.equal(resumoDe('acesso', lista), 'Só abre na máquina do servidor.')
  const comAudio = (grupos) => lista.map((a) => (a.chave === 'whisperModel' ? { ...a, definido: true } : a.chave === 'audioGroups' ? { ...a, valor: grupos } : a))
  assert.equal(resumoDe('audio', lista), 'Não são transcritos: falta o modelo.')
  assert.equal(resumoDe('audio', comAudio([])), 'Transcritos até 120 segundos, só de conversa individual.')
  assert.equal(resumoDe('audio', comAudio(['1@g.us', '2@g.us'])), 'Transcritos até 120 segundos, também em 2 grupos.')
  for (const id of Object.keys(GRUPOS)) {
    assert.ok(resumoDe(id, lista))
    assert.equal(resumoDe(id, []), GRUPOS[id].texto)
  }
})

test('motor: no automático, a tela diz qual vale, conforme haja chave', () => {
  const lista = (motor, definido) => [{ chave: 'agentEngine', valor: motor }, { chave: 'agentModel', valor: 'm' }, { chave: 'anthropicApiKey', segredo: true, definido }]
  assert.equal(resumoDe('motor', lista('', false)), 'Claude Code, com m.')
  assert.equal(resumoDe('motor', lista('', true)), 'Claude API, com m.')
  assert.equal(ajustesDe('motor', lista('', true))[0].detalhe, 'Agora é Claude API, porque há chave.')
  assert.equal(ajustesDe('motor', lista('claude', true))[0].detalhe, undefined)
  assert.equal(resumoDoAssistente('Bia', [{ chave: 'assistantEffort', valor: 'high' }]), 'Atende por “Bia”, com esforço alto.')
})

test('ajustes: origem dita em palavras', () => {
  assert.deepEqual(['padrao', 'ambiente', 'painel', 'novidade'].map((origem) => textoDaOrigem({ origem })), ['No padrão', 'Veio do ambiente', 'Alterado por você', 'Origem desconhecida'])
})

test('ajustes: segredo e caminho nunca aparecem, nem que o servidor mande o valor', () => {
  const s = { chave: 'anthropicApiKey', segredo: true, definido: true, valor: 'chave-de-exemplo' }
  assert.equal(mostrarValor(s), 'Definida')
  assert.equal(mostrarValor({ ...s, definido: false }), 'Não definida')
  assert.equal(mostrarValor({ chave: 'whisperModel', caminho: true, definido: true, valor: '/x/y.bin' }), 'Definido')
})

test('ajustes: valores como o dono lê', () => {
  assert.equal(mostrarValor({ chave: 'agentEngine', valor: '' }), 'Automático')
  assert.equal(mostrarValor({ chave: 'agentPerDay', valor: 1500 }), '1.500')
  assert.equal(mostrarValor({ chave: 'agentEnabled', valor: false }), 'desligado')
  assert.equal(mostrarValor({ chave: 'x', valor: [] }), 'lista vazia')
  assert.equal(mostrarValor({ chave: 'assistantModel', valor: '' }), 'o dos agentes')
})

test('ajustes: número estragado é recusado aqui, porque viraria null, que é "volte ao padrão"', () => {
  for (const ruim of ['', ' ', 'abc', '0', '-1', '1,5', '1.5', '9'.repeat(400)]) assert.ok(lerCampo(dia, ruim).erro, ruim.slice(0, 9))
  assert.deepEqual([lerCampo(dia, ' 80 ').valor, lerCampo(dia, '1.500').valor], [80, 1500])
  assert.deepEqual(lerCampo({ tipo: 'texto' }, ' pt '), { valor: 'pt' })
})

test('ajustes: a pergunta diz o que muda, com o padrão no lugar de null, e não fala de risco', () => {
  assert.equal(pergunta(dia, 500).titulo, 'Mudar “Respostas por dia” de 60 para 500?')
  assert.equal(pergunta(dia, null).titulo, 'Mudar “Respostas por dia” de 60 para 200?')
  assert.equal(pergunta({ rotulo: 'X', valor: ['1'], padrao: [] }, []).titulo, 'Deixar a lista vazia?')
  assert.deepEqual(pergunta({ rotulo: 'Modo', valor: false, padrao: false }, true), { titulo: 'Ligar “Modo”?', confirmar: 'Ligar' })
  assert.equal(pergunta({ chave: 'painelUrl', rotulo: 'Endereço', valor: '', padrao: '' }, 'x.y').texto, 'De nenhum para x.y.')
})

test('destinatário: número com o código do país; sem ele, pede; nome vai para a busca', () => {
  assert.deepEqual(lerNumero('+55 (11) 90000-0001'), { numero: '5511900000001' })
  assert.deepEqual(lerNumero('5511900000001'), { numero: '5511900000001' })
  assert.deepEqual(lerNumero('+1 555 010 0000'), { numero: '15550100000' })
  assert.match(lerNumero('11 90000-0001').erro, /código do país/)
  assert.match(lerNumero('1234').erro, /incompleto/)
  for (const nome of ['Ana', 'Loja 24 horas', '']) assert.deepEqual(lerNumero(nome), {})
})

test('números: o mesmo escrito de outro jeito, com aparelho ou com domínio, é o mesmo', () => {
  assert.ok(mesmoNumero('+55 11 90000-0001', '5511900000001:7@s.whatsapp.net'))
  assert.ok(!mesmoNumero('5511900000001', '5511900000002'))
  assert.equal(nomeDoNumero('5511900000001'), '+55 11 90000-0001')
  assert.equal(nomeDoNumero('1203@g.us'), 'grupo sem nome conhecido')
  assert.equal(numeroDoContato({ jids: ['9@lid', '5511900000001@s.whatsapp.net'] }), '5511900000001')
  assert.equal(numeroDoContato({ jids: ['9@lid'] }), '9@lid')
})

test('grupo: tamanho, quem criou, quando e quem escreve', () => {
  const criadoEm = Date.UTC(2026, 0, 15, 15) / 1000
  assert.equal(descreverGrupo({ participantes: 12, criadoEm, criadoPorMim: true }), '12 participantes, criado por você em 15/01/2026')
  assert.equal(descreverGrupo({ participantes: 1, soAdminsEscrevem: true }), '1 participante, criador desconhecido, só administradores escrevem')
  assert.match(descreverGrupo({ participantes: 3, criadoEm, criadoPorMim: false }), /criado por outra pessoa em 15/)
})

test('aparelho: o nome sai do que o navegador disse, mesmo cortado', () => {
  assert.equal(nomeDoAparelho('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHT'), 'iPhone')
  assert.equal(nomeDoAparelho('Mozilla/5.0 (Linux; Android 10; K)'), 'Celular ou tablet Android')
  assert.equal(nomeDoAparelho('Mozilla/5.0 (X11; Linux x86_64)'), 'Computador com Linux')
  assert.deepEqual([nomeDoAparelho('curl/8'), nomeDoAparelho('')], ['curl/8', 'Aparelho sem nome'])
})

test('fila: gravações saem na ordem dos cliques, uma de cada vez, e uma que falha não trava as outras', async () => {
  const fila = fazerFila()
  const passos = []
  const demora = (nome, ms) => async () => {
    passos.push(`${nome} começa`)
    await new Promise((r) => setTimeout(r, ms))
    passos.push(`${nome} acaba`)
    if (nome === 'a') throw new Error('falhou')
    return nome
  }
  const [a, b] = await Promise.allSettled([fila.gravar(demora('a', 20)), fila.gravar(demora('b', 1))])
  assert.deepEqual([a.status, b.value], ['rejected', 'b'])
  assert.deepEqual(passos, ['a começa', 'a acaba', 'b começa', 'b acaba'])
})

test('fila: leitura que cruzou com uma gravação é pedida de novo', async () => {
  const fila = fazerFila()
  let valor = 80
  let leituras = 0
  const lida = fila.ler(async () => {
    const visto = valor
    if (++leituras === 1) await new Promise((r) => setTimeout(r, 30)) // a resposta velha demora no caminho
    return visto
  })
  await new Promise((r) => setTimeout(r, 5))
  await fila.gravar(async () => (valor = 60))
  assert.deepEqual([await lida, leituras], [60, 2])
})

test('endereço do painel: só o nome ganha o começo; escrito inteiro, vai como está', () => {
  const url = { tipo: 'texto', chave: 'painelUrl' }
  assert.equal(lerCampo(url, 'maquina.exemplo.ts.net').valor, 'https://maquina.exemplo.ts.net')
  assert.equal(lerCampo(url, 'http://x.y').valor, 'http://x.y', 'quem recusa é o servidor')
  assert.equal(lerCampo(url, ' ').valor, '')
})
