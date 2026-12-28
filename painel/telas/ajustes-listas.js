// As listas da tela de Ajustes: destinatários permitidos, destinos de aviso e aparelhos com acesso.
import { api, ErroDaApi } from '../api.js'
import { botao, campo, el, esqueleto, falha, fraseDoErro, lista, recado, trocar, vazio } from '../componentes.js'
import { plural, quando } from '../lib.js'
import { fila, gravarLista, lugarDaPergunta } from './ajustes-campos.js'
import { descreverGrupo, lerNumero, mesmoNumero, nomeDoAparelho, nomeDoNumero, numeroDoContato } from './ajustes-lib.js'

/** Linha com um botão no fim. O botão diz a mesma palavra em todas: `sobre` completa para o leitor de tela. */
function item(titulo, texto, acao, sobre = titulo) {
  if (acao) acao.setAttribute('aria-label', `${acao.textContent}: ${sobre}`)
  return el('div', { className: 'item' }, el('span', { className: 'linha-titulo' }, titulo), texto && el('span', { className: 'linha-texto' }, texto), acao)
}

/** Campo com botão que procura. `buscar(texto)` devolve os nós do resultado, ou `{ erro }`. `aoComecar`: apaga a resposta da vez anterior. */
function procura({ rotulo, ajuda, acao, buscar, aoComecar }) {
  const resultado = el('div', { 'aria-live': 'polite' })
  const c = campo({ rotulo, ajuda, controle: el('input', { type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search' }) })
  const enviar = botao(acao, () => ir(), { ocupado: 'Um instante…' })
  const linha = el('div', { className: 'ajuste-linha' })
  c.controle.replaceWith(linha)
  linha.append(c.controle, enviar)
  const no = el('form', { className: 'procura', onsubmit: (e) => {
    e.preventDefault()
    enviar.click()
  } }, c.no, resultado)
  async function ir() {
    c.erro('')
    await aoComecar()
    resultado.replaceChildren()
    try {
      const achado = await buscar(c.controle.value.trim())
      if (!achado.erro) return resultado.replaceChildren(...achado)
      c.erro(achado.erro)
    } catch (e) {
      c.erro(fraseDoErro(e))
    }
    c.controle.focus()
  }
  return {
    no,
    limpar() {
      c.controle.value = ''
      c.erro('')
      resultado.replaceChildren()
    },
    focar: () => c.controle.focus(),
  }
}

/** Procura na agenda ou recebe um número digitado. `aoEscolher(numero, nome)`. */
const procuraDeNumero = ({ rotulo, tem, aoEscolher, aoComecar }) =>
  procura({
    rotulo,
    aoComecar,
    ajuda: 'O nome, como está na agenda, ou o número com o código do país.',
    acao: 'Procurar',
    async buscar(texto) {
      if (texto.length < 2) return { erro: 'Escreva um nome ou um número.' }
      const { numero, erro } = lerNumero(texto)
      if (erro) return { erro }
      const escolher = (n, nome, detalhe) => item(nome, detalhe, tem(n) ? undefined : botao('Adicionar', () => aoEscolher(n, nome)))
      if (numero) return [lista(escolher(numero, nomeDoNumero(numero), tem(numero) ? 'Já está na lista.' : 'Confira o número antes de adicionar.'))]
      const contatos = await api(`/api/contatos?busca=${encodeURIComponent(texto)}`)
      if (!contatos.length) return [el('p', { className: 'nota' }, `Ninguém na agenda com “${texto}”. Você também pode digitar o número, começando por + e o código do país.`)]
      return [
        lista(...contatos.map((c) => {
          const n = numeroDoContato(c)
          const nome = c.nome ?? c.apelido ?? nomeDoNumero(n)
          return escolher(n, nome, [n.includes('@') ? 'Sem número conhecido' : nomeDoNumero(n), tem(n) && 'já está na lista'].filter(Boolean).join(', '))
        })),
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
    if (await mudar(paraDentro, li)) (paraDentro ? tirar : desfazer).focus()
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

  /** `onde`: a pergunta e a resposta aparecem ali, junto do que o dono tocou. */
  async function mudar(faz, onde, dizer) {
    await aoComecar()
    onde.append(lugar.no, resposta.no)
    try {
      const ajustes = await gravarLista('allowlist', faz, lugar, dizer)
      if (!ajustes) return false
      receber(ajustes.find((a) => a.chave === 'allowlist'))
      aoSalvar(ajustes)
      return true
    } catch (e) {
      resposta.erro(e)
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
      if (!(await por(numero, nome, daBusca))) return
      busca.limpar()
      busca.focar()
      resposta.certo(`Salvo. O Claude já pode enviar a ${nome}, com a sua aprovação.${primeiro ? ' Os agentes agora só respondem a quem está na lista.' : ''}`)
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
  const tem = (n) => liberados.some((d) => mesmoNumero(d.jid, n))
  const aoComecar = async () => {
    await lugar.cancelar()
    resposta.limpar()
  }

  async function mudarLista(faz, dizer) {
    await aoComecar()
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

  const liberar = (destino, nome, onde) =>
    agir(async () => {
      await aoComecar()
      const dizer = { titulo: `Liberar ${nome}?`, confirmar: 'Mandar teste e liberar', texto: `O servidor manda agora uma mensagem de teste ${onde}. Se ela não sair, nada é liberado.` }
      const feito = await lugar.perguntar(dizer, atual.risco ?? undefined, () =>
        // Pedir de novo mandaria outro teste: se só a resposta se perdeu, a lista diz se valeu.
        semResposta(() => fila.gravar(() => api('/api/destinos', { corpo: { destino }, prazoMs: 60_000 })), () => tem(destino === 'eu' ? conta : destino) && { liberado: true }))
      if (!feito) return
      if (!feito.liberado) throw new ErroDaApi(200, feito.mensagem)
      await carregar()
      return `A mensagem de teste saiu, e ${nome} está liberado. Agora escolha esse destino no agente que vai avisar.`
    })

  const revogar = ({ jid, nome, daLista }) =>
    agir(async () => {
      await aoComecar()
      const dizer = { titulo: `Revogar ${nome}?`, confirmar: 'Revogar', texto: 'Os agentes que avisam aqui param de avisar. Para voltar, você libera de novo.' }
      if (daLista) {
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
      if (texto.length < 2) return { erro: 'Escreva pelo menos duas letras do nome do grupo.' }
      const grupos = await api(`/api/grupos?busca=${encodeURIComponent(texto)}`)
      if (!grupos.length) return [el('p', { className: 'nota' }, `Nenhum grupo seu tem “${texto}” no nome.`)]
      return [
        el('p', { className: 'nota' }, 'Qualquer pessoa pode criar um grupo com o mesmo nome e pôr você nele. Confira os detalhes.'),
        lista(...grupos.map((g) => item(g.nome, `${descreverGrupo(g)}${tem(g.jid) ? '. Já está liberado' : ''}.`, tem(g.jid) ? undefined : botao('Liberar', async () => {
          if (!(await liberar(g.jid, `“${g.nome}”`, 'nesse grupo'))) return
          grupo.limpar()
          grupo.focar()
        }), `${g.nome}, ${descreverGrupo(g)}`))),
        grupos.length >= 8 && el('p', { className: 'nota' }, 'Só os 8 primeiros aparecem. Se o seu não está aqui, escreva o nome completo.'),
      ].filter(Boolean)
    },
  })
  const numero = procuraDeNumero({
    rotulo: 'Quem vai receber os avisos',
    aoComecar,
    tem,
    async aoEscolher(n, nome) {
      const valeu = await agir(async () => (await mudarLista((tinha) => [...tinha.filter((v) => !mesmoNumero(v, n)), n], { titulo: `Liberar ${nome}?`, confirmar: 'Liberar', texto: 'Aqui não há mensagem de teste. Confira o número.' })) && `Salvo. ${nome} está liberado. Agora escolha esse destino no agente que vai avisar.`)
      if (!valeu) return
      numero.limpar()
      numero.focar()
    },
  })

  function desenhar(novos) {
    const agora = JSON.stringify(novos)
    if (agora === mostrados) return
    mostrados = agora
    const nomear = (daLista) => (d) => ({ ...d, daLista, nome: conta && mesmoNumero(d.jid, conta) ? 'Meu número' : (d.nome ?? nomeDoNumero(d.jid)) })
    const comTeste = novos.liberadosNoChat.map(nomear(false))
    liberados = [...comTeste, ...novos.daConfiguracao.filter((d) => !comTeste.some((l) => mesmoNumero(l.jid, d.jid))).map(nomear(true))]
    // Dois grupos de mesmo nome só se distinguem pelo fim do identificador.
    const repetido = (d) => liberados.filter((o) => o.nome === d.nome).length > 1
    const oQueE = (d) => (d.jid.endsWith('@g.us') ? `Grupo${repetido(d) ? `, final ${d.jid.split('@')[0].slice(-4)}` : ''}` : d.nome === nomeDoNumero(d.jid) ? 'Número' : nomeDoNumero(d.jid))
    trocar(
      corpo,
      liberados.length
        ? [el('h2', {}, plural(liberados.length, 'liberado', 'liberados')), lista(...liberados.map((d) => item(d.nome, `${oQueE(d)}${d.daLista ? ', liberado sem mensagem de teste' : ''}`, botao('Revogar', () => revogar(d), { discreto: true }), `${d.nome}, ${oQueE(d)}`)))]
        : vazio({ titulo: 'Nenhum destino liberado', texto: 'Os agentes respondem aos contatos, mas ainda não têm onde avisar você. Comece pelo seu próprio número ou por um grupo seu.' }),
    )
    const falta = !!conta && !tem(conta)
    if (falta !== !!meuNumero.firstChild) trocar(meuNumero, falta && botao('Liberar o meu próprio número', () => liberar('eu', 'o seu número', 'no seu chat com você mesmo')))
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
    no: el('div', { className: 'grupo' }, el('p', {}, 'Além de responder ao contato, um agente pode escrever para estes destinos sem pedir a sua aprovação. Quem usa cada um você escolhe no agente.'), corpo, lugar.no, resposta.no, meuNumero, grupo.no, el('details', { className: 'mais' }, el('summary', {}, 'Liberar o número de outra pessoa'), numero.no)),
    receber(novo) {
      if (novo === atual) return // a mudança saiu daqui, e a lista já foi pedida
      atual = novo
      if (!lugar.aberta()) void carregar()
    },
    fechar: () => (fechada = true),
  }
}

/** Os aparelhos que entraram no painel. */
export function aparelhos({ fuso, sair }) {
  const corpo = el('div', {}, esqueleto(2))
  const lugar = lugarDaPergunta()
  const resposta = recado()
  let fechada = false
  let mostrados
  let acessos = []

  async function tirar({ id, nome, atual }) {
    await lugar.cancelar()
    resposta.limpar()
    try {
      const feito = atual
        ? await lugar.perguntar({ titulo: 'Sair do painel neste aparelho?', confirmar: 'Sair', texto: 'O WhatsApp e os agentes continuam como estão. Para voltar, você vai precisar de um link novo.' }, undefined, sair)
        : await lugar.perguntar({ titulo: `Tirar o acesso de ${nome}?`, confirmar: 'Tirar o acesso', texto: 'O painel fecha nesse aparelho em instantes. Para voltar, ele vai precisar de um link novo.' }, undefined, () => api(`/api/acessos/${id}`, { metodo: 'DELETE' }))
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
    const linhas = novos
      .map((a) => ({ ...a, nome: nomeDoAparelho(a.rotulo) }))
      .sort((a, b) => b.atual - a.atual || b.visto - a.visto)
      .map((a) => {
        const entrou = `Entrou ${quando(a.criado, fuso)}`
        return item(a.atual ? `${a.nome} (este aparelho)` : a.nome, a.atual ? entrou : `${entrou}, usado por último ${quando(a.visto, fuso)}`, botao(a.atual ? 'Sair' : 'Tirar acesso', () => tirar(a), { discreto: true }), `${a.nome}. ${entrou}`)
      })
    trocar(corpo, el('h2', {}, 'Aparelhos com acesso'), el('p', { className: 'nota' }, 'Não reconhece um deles? Tire o acesso.'), lista(...linhas))
  }
  void carregar()
  return { no: el('div', { className: 'grupo' }, corpo, lugar.no, resposta.no), receber: () => mostrados && void carregar(), fechar: () => (fechada = true) }
}
