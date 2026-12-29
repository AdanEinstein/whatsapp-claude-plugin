// As listas da tela de Ajustes: destinatários permitidos, destinos de aviso, grupos transcritos e aparelhos com acesso.
import { api, ErroDaApi } from '../api.js'
import { botao, campo, el, esqueleto, falha, fraseDoErro, lista, recado, trocar, vazio } from '../componentes.js'
import { plural, quando } from '../lib.js'
import { estaAqui, fila, gravarLista, lugarDaPergunta } from './ajustes-campos.js'
import { descreverGrupo, EFEITO, lerNumero, mesmoNumero, nomeDoAparelho, nomeDoNumero, numeroDoContato } from './ajustes-lib.js'

const ESPERA_MS = 250 // entre a última tecla e a busca

/** Linha com um botão no fim. O botão diz a mesma palavra em todas: `sobre` completa para o leitor de tela. */
function item(titulo, texto, acao, sobre = titulo) {
  if (acao) acao.setAttribute('aria-label', `${acao.textContent}: ${sobre}`)
  return el('div', { className: 'item' }, el('span', { className: 'linha-titulo' }, titulo), texto && el('span', { className: 'linha-texto' }, texto), acao)
}

/** Botão que recebe a linha em que está: a pergunta e a resposta dele aparecem ali, junto do toque. */
function comLugar(rotulo, faz, opcoes) {
  const no = botao(rotulo, () => faz(no.closest('li')), opcoes)
  return no
}

/**
 * Campo que procura enquanto o dono escreve, e também pelo botão. `buscar(texto)` devolve os nós do resultado, ou
 * `{ erro }`; com texto vazio, devolve sugestões (ou nada). `aoComecar`: apaga a resposta da vez anterior.
 */
function procura({ rotulo, ajuda, acao, buscar, aoComecar }) {
  const resultado = el('div')
  // Só a contagem é anunciada: a pergunta de uma linha abre aqui dentro e já leva o foco.
  const contagem = el('span', { className: 'so-leitor', role: 'status' })
  const c = campo({ rotulo, ajuda, controle: el('input', { type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search' }) })
  const enviar = botao(acao, () => ir(), { ocupado: 'Um instante…' })
  const linha = el('div', { className: 'ajuste-linha' })
  c.controle.replaceWith(linha)
  linha.append(c.controle, enviar)
  const no = el('form', { className: 'procura', onsubmit: (e) => {
    e.preventDefault()
    enviar.click()
  } }, c.no, contagem, resultado)
  let espera
  let vez = 0 // uma resposta que chega depois de outro pedido não entra na tela
  /** `aoVivo`: o dono ainda está escrevendo. O resultado anterior fica até o novo chegar, e erro de formato não aparece. */
  async function ir(aoVivo = false) {
    const esta = ++vez
    clearTimeout(espera)
    c.erro('')
    await aoComecar()
    if (!aoVivo) {
      resultado.replaceChildren()
      contagem.textContent = ''
    }
    try {
      const achado = await buscar(c.controle.value.trim())
      if (esta !== vez) return
      if (!achado.erro) {
        resultado.replaceChildren(...achado)
        const n = resultado.querySelectorAll('.item').length
        contagem.textContent = n ? plural(n, 'resultado', 'resultados') : resultado.textContent
        return
      }
      if (aoVivo) return void resultado.replaceChildren()
      c.erro(achado.erro)
    } catch (e) {
      if (esta !== vez || aoVivo) return
      c.erro(fraseDoErro(e))
    }
    if (estaAqui(no)) c.controle.focus()
  }
  /** Campo vazio: o que `buscar('')` sugere, para o dono só tocar. Não apaga a resposta de uma ação que acabou de terminar. */
  async function sugerir() {
    const esta = ++vez
    clearTimeout(espera)
    const achado = await buscar('').catch(() => [])
    if (esta !== vez || c.controle.value.trim() || achado.erro) return
    resultado.replaceChildren(...achado)
    contagem.textContent = ''
  }
  c.controle.addEventListener('input', () => {
    clearTimeout(espera)
    const texto = c.controle.value.trim()
    if (!texto) return c.erro(''), void sugerir()
    if (texto.length >= 2) espera = setTimeout(() => ir(true), ESPERA_MS)
  })
  c.controle.addEventListener('focus', () => !c.controle.value.trim() && !resultado.firstChild && void sugerir())
  // Seta para baixo leva do campo ao primeiro resultado.
  no.addEventListener('keydown', (e) => {
    const primeiro = e.key === 'ArrowDown' && document.activeElement === c.controle && resultado.querySelector('button')
    if (!primeiro) return
    e.preventDefault()
    primeiro.focus()
  })
  return {
    no,
    /** Chame no começo da ação; a função devolvida, no fim: limpa a busca, se o dono já não começou outra. */
    marcar() {
      const texto = c.controle.value
      return () => {
        if (c.controle.value !== texto) return
        c.controle.value = ''
        c.erro('')
        resultado.replaceChildren()
        contagem.textContent = ''
        if (estaAqui(no)) c.controle.focus()
      }
    },
  }
}

/** Procura na agenda ou recebe um número digitado. `aoEscolher(numero, nome)`; `aoTirar`, para quem já está na lista. */
const procuraDeNumero = ({ rotulo, tem, aoEscolher, aoTirar, aoComecar }) =>
  procura({
    rotulo,
    aoComecar,
    ajuda: 'O nome, como está na agenda, ou o número com o código do país.',
    acao: 'Procurar',
    async buscar(texto) {
      const escolher = (n, nome, detalhe) => {
        if (!tem(n)) return item(nome, detalhe, comLugar('Adicionar', (onde) => aoEscolher(n, nome, onde)))
        return item(nome, detalhe, aoTirar && botao('Tirar', () => aoTirar(n, nome)))
      }
      const linhas = (contatos) =>
        lista(...contatos.map((c) => {
          const n = numeroDoContato(c)
          const nome = c.nome ?? c.apelido ?? nomeDoNumero(n)
          return escolher(n, nome, [n.includes('@') ? 'Sem número conhecido' : nomeDoNumero(n), tem(n) && 'já está na lista'].filter(Boolean).join(', '))
        }))
      if (!texto) {
        const recentes = (await api('/api/contatos?sugestoes=1')).filter((c) => !tem(numeroDoContato(c)))
        return recentes.length ? [el('p', { className: 'nota' }, 'Sugestões das conversas recentes e da agenda. Escreva para procurar.'), linhas(recentes)] : []
      }
      if (texto.length < 2) return { erro: 'Escreva um nome ou um número.' }
      const { numero, erro } = lerNumero(texto)
      if (erro) return { erro }
      if (numero) return [lista(escolher(numero, nomeDoNumero(numero), tem(numero) ? 'Já está na lista.' : 'Confira o número antes de adicionar.'))]
      const contatos = await api(`/api/contatos?busca=${encodeURIComponent(texto)}`)
      if (!contatos.length) return [el('p', { className: 'nota' }, `Ninguém na agenda com “${texto}”. Você também pode digitar o número, começando por + e o código do país.`)]
      return [
        linhas(contatos),
        contatos.length >= 20 && el('p', { className: 'nota' }, 'Só os 20 primeiros aparecem. Escreva mais do nome para achar os outros.'),
      ].filter(Boolean)
    },
  })

/** Número → nome na agenda, ou '' para quem não está nela. Vale enquanto a página está aberta. */
const nomes = new Map()
/** Pede o nome só da linha que aparece na tela: uma lista de 30 não vira 30 pedidos de uma vez. */
const vigia = new IntersectionObserver((vistos) => {
  for (const { target, isIntersecting } of vistos) {
    if (!isIntersecting) continue
    vigia.unobserve(target)
    void target.buscarNome()
  }
})

/**
 * Um destinatário. Tirado, ele continua no lugar, com "Desfazer" no mesmo botão: nada pula e o engano tem volta.
 * `mudar(dentro, li)` grava e devolve se valeu. Devolve `{ li, nome(), marcar(dentro) }`.
 */
function destinatario(n, mudar) {
  const numero = nomeDoNumero(n)
  let dentro = true
  const titulo = el('span', { className: 'linha-titulo' })
  const texto = el('span', { className: 'linha-texto' })
  const nome = () => nomes.get(n) || numero
  const ir = async (paraDentro) => {
    // Só leva o foco de quem ainda está nesta linha: o outro botão tomou o lugar do que foi tocado.
    if ((await mudar(paraDentro, li)) && estaAqui(li)) (paraDentro ? tirar : desfazer).focus()
  }
  const tirar = botao('Tirar', () => ir(false), { discreto: true })
  const desfazer = botao('Desfazer', () => ir(true))
  const li = el('li', {}, el('div', { className: 'item' }, titulo, texto, tirar, desfazer))
  function mostrar() {
    titulo.textContent = nome()
    texto.textContent = dentro ? (nome() === numero ? '' : numero) : 'Saiu da lista.'
    texto.hidden = !texto.textContent
    tirar.hidden = !dentro
    desfazer.hidden = dentro
    tirar.setAttribute('aria-label', `Tirar: ${nome()}`)
    desfazer.setAttribute('aria-label', `${nome()} saiu da lista. Desfazer`)
  }
  mostrar()
  if (!nomes.has(n)) {
    li.buscarNome = async () => {
      const contatos = await api(`/api/contatos?busca=${encodeURIComponent(n.split('@')[0].replace(/\D/g, ''))}`).catch(() => undefined)
      if (!contatos) return
      const c = contatos.find(({ jids }) => jids.some((j) => mesmoNumero(j, n)))
      nomes.set(n, c?.nome ?? c?.apelido ?? '')
      mostrar()
    }
    vigia.observe(li)
  }
  return {
    li,
    nome,
    dentro: () => dentro,
    marcar(sim) {
      dentro = sim
      mostrar()
    },
  }
}

/** Destinatários permitidos. Devolve `{ no, receber(ajuste) }`. */
export function destinatarios(ajuste, { aoSalvar }) {
  let atual = ajuste
  const lugar = lugarDaPergunta()
  const resposta = recado()
  const daBusca = el('div', {}, lugar.no, resposta.no)
  const cabeca = el('div')
  const linhas = new Map() // número → linha, inclusive a de quem saiu nesta visita
  const ul = el('ul', { className: 'lista' })
  const aoComecar = async () => {
    await lugar.cancelar()
    resposta.limpar()
  }
  const erros = new Map([[daBusca, resposta]]) // cada linha tem a sua resposta: duas mudanças seguidas não se confundem

  /** `onde`: a pergunta e o erro aparecem ali, junto do que o dono tocou. */
  async function mudar(faz, onde, dizer = () => ({})) {
    if (!erros.has(onde)) {
      erros.set(onde, recado())
      onde.append(erros.get(onde).no)
    }
    erros.get(onde).limpar()
    await aoComecar()
    try {
      const ajustes = await gravarLista('allowlist', faz, lugar, (tinha) => ({ ...dizer(tinha), onde }))
      if (!ajustes) return false
      receber(ajustes.find((a) => a.chave === 'allowlist'))
      aoSalvar(ajustes)
      return true
    } catch (e) {
      erros.get(onde).erro(e)
      return false
    }
  }
  const por = (numero, nome, onde) =>
    mudar((tinha) => [...tinha.filter((v) => !mesmoNumero(v, numero)), numero], onde, (tinha) => ({
      titulo: `Adicionar ${nome}?`,
      confirmar: 'Adicionar',
      texto: tinha.length ? undefined : 'A lista está vazia agora. Com alguém nela, os agentes param de responder a quem não está na lista.',
    }))
  const busca = procuraDeNumero({
    rotulo: 'Adicionar destinatário',
    aoComecar,
    tem: (n) => atual.valor.some((v) => mesmoNumero(v, n)),
    async aoEscolher(numero, nome) {
      const primeiro = !atual.valor.length
      const terminar = busca.marcar()
      if (!(await por(numero, nome, daBusca))) return
      terminar()
      resposta.certo(`Salvo. O Claude já pode enviar a ${nome}, com a sua aprovação.${primeiro ? ' Os agentes agora só respondem a quem está na lista.' : ''}`)
    },
    async aoTirar(numero, nome) {
      const terminar = busca.marcar()
      if (!(await mudar((tinha) => tinha.filter((v) => !mesmoNumero(v, numero)), daBusca))) return
      terminar()
      resposta.certo(`Salvo. ${nome} saiu da lista. Para desfazer, use o botão ao lado do nome, na lista.`)
    },
  })

  function receber(novo) {
    atual = novo
    const { valor } = novo
    for (const n of valor) {
      const linha = [...linhas].find(([v]) => mesmoNumero(v, n))?.[1]
      if (linha) linha.marcar(true)
      else {
        const nova = destinatario(n, (dentro, li) => (dentro ? por(n, nova.nome(), li) : mudar((tinha) => tinha.filter((v) => !mesmoNumero(v, n)), li)))
        linhas.set(n, nova)
        ul.append(nova.li)
      }
    }
    for (const [n, linha] of linhas) if (!valor.some((v) => mesmoNumero(v, n))) linha.marcar(false)
    ul.hidden = !linhas.size
    cabeca.replaceChildren(
      valor.length
        ? el('h2', {}, plural(valor.length, 'permitido', 'permitidos'))
        : vazio({ titulo: 'Ninguém na lista', texto: 'O Claude não envia mensagens a ninguém. Os agentes não têm este limite: respondem a qualquer contato que cada um atende.' }),
    )
  }
  receber(ajuste)
  return { no: el('div', { className: 'grupo' }, el('p', {}, 'O Claude só envia a quem está aqui, e sempre com a sua aprovação. Se houver alguém na lista, os agentes também só respondem a quem está nela.'), busca.no, daBusca, el('div', {}, cabeca, ul)), receber }
}

/** Destinos de aviso: os liberados com mensagem de teste e os da lista de ajustes, numa lista só. */
export function destinos(ajuste, { conta, aoSalvar }) {
  let atual = ajuste
  let liberados = []
  let fechada = false
  let carregando
  let mostrados // o que está na tela, para não redesenhar o igual
  const corpo = el('div', {}, esqueleto(2))
  const lugar = lugarDaPergunta()
  const resposta = recado()
  const meuNumero = el('div')
  const daLista = el('div', {}, lugar.no, resposta.no)
  const doMeu = el('div', {}, meuNumero)
  /** A pergunta e a resposta mudam de lugar para ficar junto do que o dono tocou. */
  const levar = (onde) => onde.append(lugar.no, resposta.no)
  const tem = (n) => liberados.some((d) => mesmoNumero(d.jid, n))
  const aoComecar = async (onde = daLista) => {
    await lugar.cancelar()
    resposta.limpar()
    levar(onde)
  }

  async function mudarLista(faz, dizer) {
    const ajustes = await gravarLista('agentTargets', faz, lugar, () => dizer)
    if (!ajustes) return false
    atual = ajustes.find((a) => a.chave === 'agentTargets')
    aoSalvar(ajustes)
    await carregar()
    return true
  }

  /** A ação inteira de um botão: o erro vai para a resposta, e a frase de sucesso também. */
  const agir = async (faz) => {
    try {
      const frase = await faz()
      if (frase) resposta.certo(frase)
      return !!frase
    } catch (e) {
      resposta.erro(e)
      return false
    }
  }

  /** `perto`: onde perguntar; `sob`: onde responder, porque a linha some. `detalhe`: qual, entre os de mesmo nome. */
  const liberar = ({ destino, nome, onde, detalhe = '', perto, sob }) =>
    agir(async () => {
      await aoComecar(perto)
      const dizer = { titulo: `Liberar ${nome}?`, confirmar: 'Mandar teste e liberar', texto: `${detalhe}O servidor manda agora uma mensagem de teste ${onde}. Se ela não sair, nada é liberado.` }
      const feito = await lugar.perguntar(dizer, atual.risco ?? undefined, () =>
        // Pedir de novo mandaria outro teste: se só a resposta se perdeu, a lista diz se valeu.
        semResposta(() => fila.gravar(() => api('/api/destinos', { corpo: { destino }, prazoMs: 60_000 })), () => tem(destino === 'eu' ? conta : destino) && { liberado: true }))
      if (!feito) return
      levar(sob)
      if (!feito.liberado) throw new ErroDaApi(200, feito.mensagem)
      await carregar()
      return `A mensagem de teste saiu, e ${nome} está liberado. Agora escolha esse destino no agente que vai avisar.`
    })

  const revogar = ({ jid, nome, daConfiguracao, detalhe }, perto) =>
    agir(async () => {
      await aoComecar(perto)
      const dizer = { titulo: `Revogar ${nome}?`, confirmar: 'Revogar', texto: `${detalhe}. Os agentes que avisam aqui param de avisar. Para voltar, você libera de novo.` }
      if (daConfiguracao) {
        if (!(await lugar.perguntar(dizer, undefined, async () => true))) return
        return (await mudarLista((tinha) => tinha.filter((v) => !mesmoNumero(v, jid)))) && `Salvo. ${nome} saiu dos destinos.`
      }
      const feito = await lugar.perguntar(dizer, undefined, () => semResposta(() => fila.gravar(() => api(`/api/destinos/${encodeURIComponent(jid)}`, { metodo: 'DELETE' })), () => !tem(jid) && { mensagem: `${nome} revogado.` }))
      if (!feito) return
      await carregar()
      return feito.mensagem.replace(`Destino ${jid}`, nome)
    })

  /** Faz o pedido; se só a resposta se perdeu, recarrega e pergunta a `valeu()`. */
  async function semResposta(pedir, valeu) {
    try {
      return await pedir()
    } catch (e) {
      if (e.status !== 0) throw e
      await carregar()
      const feito = valeu()
      if (!feito) throw e
      return feito
    }
  }

  const grupo = procura({
    rotulo: 'Liberar um grupo',
    aoComecar,
    ajuda: 'Só um grupo de que você participa.',
    acao: 'Procurar',
    async buscar(texto) {
      if (texto.length === 1) return { erro: 'Escreva pelo menos duas letras do nome do grupo.' }
      const grupos = await api(texto ? `/api/grupos?busca=${encodeURIComponent(texto)}` : '/api/grupos?sugestoes=1')
      if (!grupos.length) return texto ? [el('p', { className: 'nota' }, `Nenhum grupo seu tem “${texto}” no nome.`)] : []
      return [
        !texto && el('p', { className: 'nota' }, 'Os seus grupos, por ordem de nome. Escreva para procurar.'),
        el('p', { className: 'nota' }, 'Qualquer pessoa pode criar um grupo com o mesmo nome e pôr você nele. Confira os detalhes.'),
        lista(...grupos.map((g) => item(g.nome, `${descreverGrupo(g)}${tem(g.jid) ? '. Já está liberado' : ''}.`, tem(g.jid) ? undefined : comLugar('Liberar', async (li) => {
          const terminar = grupo.marcar()
          if (!(await liberar({ destino: g.jid, nome: `“${g.nome}”`, onde: 'nesse grupo', detalhe: `Grupo com ${descreverGrupo(g)}. `, perto: li, sob: grupo.no }))) return
          terminar()
        }), `${g.nome}, ${descreverGrupo(g)}`))),
        grupos.length >= 8 && el('p', { className: 'nota' }, 'Só os 8 primeiros aparecem. Se o seu não está aqui, escreva o nome completo.'),
      ].filter(Boolean)
    },
  })
  const numero = procuraDeNumero({
    rotulo: 'Quem vai receber os avisos',
    aoComecar,
    tem,
    async aoEscolher(n, nome, li) {
      const terminar = numero.marcar()
      await aoComecar(li)
      const valeu = await agir(async () => {
        const feito = await mudarLista((tinha) => [...tinha.filter((v) => !mesmoNumero(v, n)), n], { titulo: `Liberar ${nome}?`, confirmar: 'Liberar', texto: `${nomeDoNumero(n)}. Aqui não há mensagem de teste: confira o número.` })
        levar(numero.no)
        return feito && `Salvo. ${nome} está liberado. Agora escolha esse destino no agente que vai avisar.`
      })
      if (valeu) terminar()
    },
  })

  function desenhar(novos) {
    const agora = JSON.stringify(novos)
    if (agora === mostrados) return
    mostrados = agora
    const nomear = (daConfiguracao) => (d) => ({ ...d, daConfiguracao, nome: conta && mesmoNumero(d.jid, conta) ? 'Meu número' : (d.nome ?? nomeDoNumero(d.jid)) })
    const comTeste = novos.liberadosNoChat.map(nomear(false))
    liberados = [...comTeste, ...novos.daConfiguracao.filter((d) => !comTeste.some((l) => mesmoNumero(l.jid, d.jid))).map(nomear(true))]
    // Dois grupos de mesmo nome só se distinguem pelo fim do identificador.
    const repetido = (d) => liberados.filter((o) => o.nome === d.nome).length > 1
    const oQueE = (d) => (d.jid.endsWith('@g.us') ? `Grupo${repetido(d) ? `, final ${d.jid.split('@')[0].slice(-4)}` : ''}` : d.nome === nomeDoNumero(d.jid) ? 'Número' : nomeDoNumero(d.jid))
    if (corpo.contains(lugar.no)) levar(daLista)
    trocar(
      corpo,
      liberados.length
        ? [el('h2', {}, plural(liberados.length, 'liberado', 'liberados')), lista(...liberados.map((d) => item(d.nome, `${oQueE(d)}${d.daConfiguracao ? ', liberado sem mensagem de teste' : ''}`, comLugar('Revogar', (li) => revogar({ ...d, detalhe: oQueE(d) }, li), { discreto: true }), `${d.nome}, ${oQueE(d)}`)))]
        : vazio({ titulo: 'Nenhum destino liberado', texto: 'Os agentes respondem aos contatos, mas ainda não têm onde avisar você. Comece pelo seu próprio número ou por um grupo seu.' }),
    )
    const falta = !!conta && !tem(conta)
    if (falta !== !!meuNumero.firstChild) trocar(meuNumero, falta && botao('Liberar o meu próprio número', () => liberar({ destino: 'eu', nome: 'o seu número', onde: 'no seu chat com você mesmo', perto: doMeu, sob: doMeu })))
  }
  async function pedir() {
    try {
      const novos = await fila.ler(() => api('/api/destinos'))
      if (!fechada) desenhar(novos)
    } catch (e) {
      // Com a lista na tela, uma recarga que falha não a apaga.
      if (!fechada && !mostrados) trocar(corpo, falha(e, carregar))
    } finally {
      carregando = undefined
    }
  }
  const carregar = () => (carregando ??= pedir())
  void carregar()
  return {
    no: el('div', { className: 'grupo' }, el('p', {}, 'Além de responder ao contato, um agente pode escrever para estes destinos sem pedir a sua aprovação. Quem usa cada um você escolhe no agente.'), el('div', {}, corpo, daLista), doMeu, grupo.no, el('details', { className: 'mais' }, el('summary', {}, 'Liberar o número de outra pessoa'), numero.no)),
    receber(novo) {
      if (novo === atual) return // a mudança saiu daqui, e a lista já foi pedida
      atual = novo
      if (!lugar.aberta()) void carregar()
    },
    fechar: () => (fechada = true),
  }
}

/** Os grupos cujos áudios viram texto. Não é trava: põe e tira sem perguntar. */
export function gruposDeAudio(ajuste, { aoSalvar }) {
  let atual = ajuste
  let fechada = false
  let nomeando = false
  let mostrados // o que está na tela, para não redesenhar o igual
  const nomes = new Map()
  const corpo = el('div')
  const lugar = lugarDaPergunta() // `gravarLista` pede um; aqui o servidor nunca pergunta
  const resposta = recado()
  const tem = (jid) => atual.valor.includes(jid)

  async function mudar(faz, frase) {
    resposta.limpar()
    try {
      const ajustes = await gravarLista('audioGroups', faz, lugar)
      if (!ajustes) return false
      receber(ajustes.find((a) => a.chave === 'audioGroups'))
      aoSalvar(ajustes)
      resposta.certo(frase)
      return true
    } catch (e) {
      resposta.erro(e)
      return false
    }
  }

  const grupo = procura({
    rotulo: 'Transcrever os áudios de um grupo',
    aoComecar: () => resposta.limpar(),
    ajuda: 'Só um grupo de que você participa.',
    acao: 'Procurar',
    async buscar(texto) {
      if (texto.length === 1) return { erro: 'Escreva pelo menos duas letras do nome do grupo.' }
      const grupos = await api(texto ? `/api/grupos?busca=${encodeURIComponent(texto)}` : '/api/grupos?sugestoes=1')
      if (!grupos.length) return texto ? [el('p', { className: 'nota' }, `Nenhum grupo seu tem “${texto}” no nome.`)] : []
      return [
        !texto && el('p', { className: 'nota' }, 'Os seus grupos, por ordem de nome. Escreva para procurar.'),
        lista(...grupos.map((g) => item(g.nome, `${descreverGrupo(g)}${tem(g.jid) ? '. Já está na lista' : ''}.`, tem(g.jid) ? undefined : botao('Adicionar', async () => {
          const terminar = grupo.marcar()
          nomes.set(g.jid, g.nome)
          if (await mudar((tinha) => [...tinha.filter((v) => v !== g.jid), g.jid], `Salvo. Os próximos áudios de “${g.nome}” viram texto.`)) terminar()
        }), `${g.nome}, ${descreverGrupo(g)}`))),
        grupos.length >= 8 && el('p', { className: 'nota' }, 'Só os 8 primeiros aparecem. Se o seu não está aqui, escreva o nome completo.'),
      ].filter(Boolean)
    },
  })

  const tirar = async (jid, nome) => {
    // O resultado aberto na busca ainda diria que ele está na lista.
    if (await mudar((tinha) => tinha.filter((v) => v !== jid), `Salvo. Os áudios de “${nome}” não viram mais texto.`)) grupo.marcar()()
  }
  function desenhar() {
    const linhas = atual.valor.map((jid) => ({ jid, nome: nomes.get(jid) ?? 'Grupo sem nome conhecido', final: `Final ${jid.split('@')[0].slice(-4)}` }))
    const agora = JSON.stringify(linhas)
    if (agora === mostrados) return
    mostrados = agora
    trocar(
      corpo,
      el('h2', {}, linhas.length ? plural(linhas.length, 'grupo transcrito', 'grupos transcritos') : 'Nenhum grupo transcrito'),
      el('p', { className: 'nota' }, EFEITO.audioGroups),
      // O final do identificador distingue dois grupos de mesmo nome.
      linhas.length > 0 && lista(...linhas.map(({ jid, nome, final }) => item(nome, final, botao('Tirar', () => tirar(jid, nome), { discreto: true }), `${nome}, ${final}`))),
    )
  }
  async function nomear() {
    if (nomeando) return
    nomeando = true
    // Sem conexão os nomes não vêm: a lista fica com o final do identificador, e a próxima visita tenta de novo.
    const vieram = await api('/api/grupos/transcritos').catch(() => [])
    nomeando = false
    for (const { jid, nome } of vieram) if (nome) nomes.set(jid, nome)
    if (!fechada) desenhar()
  }
  function receber(novo) {
    atual = novo
    desenhar()
    if (atual.valor.some((jid) => !nomes.has(jid))) void nomear()
  }
  receber(ajuste)
  return { no: el('div', { className: 'grupo' }, el('div', {}, corpo, resposta.no), grupo.no), receber, fechar: () => (fechada = true) }
}

/** Os aparelhos que entraram no painel. */
export function aparelhos({ fuso, sair }) {
  const corpo = el('div', {}, esqueleto(2))
  const lugar = lugarDaPergunta()
  const resposta = recado()
  let fechada = false
  const embaixo = el('div', {}, lugar.no, resposta.no)
  let mostrados
  let acessos = []

  async function tirar({ id, nome, atual, entrou }, li) {
    await lugar.cancelar()
    resposta.limpar()
    li.append(lugar.no, resposta.no)
    try {
      const feito = atual
        ? await lugar.perguntar({ titulo: 'Sair do painel neste aparelho?', confirmar: 'Sair', texto: 'O WhatsApp e os agentes continuam como estão. Para voltar, você vai precisar de um link novo.' }, undefined, sair)
        : await lugar.perguntar({ titulo: `Tirar o acesso de ${nome}?`, confirmar: 'Tirar o acesso', texto: `${entrou}. O painel fecha nesse aparelho em instantes. Para voltar, ele vai precisar de um link novo.` }, undefined, () => api(`/api/acessos/${id}`, { metodo: 'DELETE' }))
      if (!feito) return
    } catch (e) {
      // Já não existia, ou só a resposta se perdeu: vale o que a lista diz agora.
      await carregar()
      if (atual || acessos.some((a) => a.id === id)) return resposta.erro(e)
    }
    await carregar()
    resposta.certo(`${nome} não entra mais no painel.`)
  }

  async function carregar() {
    let novos
    try {
      novos = await api('/api/acessos')
    } catch (e) {
      return void (fechada || mostrados || trocar(corpo, falha(e, carregar)))
    }
    acessos = novos
    const agora = JSON.stringify(novos.map(({ visto, ...a }) => a))
    if (fechada || agora === mostrados) return
    mostrados = agora
    embaixo.append(lugar.no, resposta.no)
    const linhas = novos
      .map((a) => ({ ...a, nome: nomeDoAparelho(a.rotulo) }))
      .sort((a, b) => b.atual - a.atual || b.visto - a.visto)
      .map((a) => {
        const entrou = `Entrou ${quando(a.criado, fuso)}`
        return item(a.atual ? `${a.nome} (este aparelho)` : a.nome, a.atual ? entrou : `${entrou}, usado por último ${quando(a.visto, fuso)}`, comLugar(a.atual ? 'Sair' : 'Tirar acesso', (li) => tirar({ ...a, entrou }, li), { discreto: true }), `${a.nome}. ${entrou}`)
      })
    trocar(corpo, el('h2', {}, 'Aparelhos com acesso'), el('p', { className: 'nota' }, 'Não reconhece um deles? Tire o acesso.'), lista(...linhas))
  }
  void carregar()
  return { no: el('div', { className: 'grupo' }, corpo, embaixo), receber: () => mostrados && !lugar.aberta() && void carregar(), fechar: () => (fechada = true) }
}
