// As listas da tela de Ajustes: destinatários permitidos, destinos de aviso e aparelhos com acesso.
import { api } from '../api.js'
import { botao, campo, el, esqueleto, falha, focar, fraseDoErro, lista, recado, trocar, vazio } from '../componentes.js'
import { plural, quando } from '../lib.js'
import { gravar, lugarDaPergunta } from './ajustes-campos.js'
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
    aoComecar()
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

/**
 * Uma lista de números em /api/ajustes (`allowlist`, `agentTargets`). A mudança parte sempre da lista que o servidor
 * tem agora: a da tela pode estar velha, e mandá-la inteira desfaria o que mudou pelo chat.
 * `depois(lista)` recebe os ajustes novos.
 */
function mudancaDeNumeros(chave, lugar, resposta, depois) {
  return async function mudar(faz, { certo, ...dizer }) {
    lugar.cancelar()
    resposta.limpar()
    try {
      const ajuste = (await api('/api/ajustes')).find((a) => a.chave === chave)
      const novo = faz(ajuste.valor)
      const ajustes = await gravar(ajuste, novo, lugar, dizer)
      if (!ajustes) return false
      await depois(ajustes)
      resposta.certo(certo)
      return true
    } catch (e) {
      resposta.erro(e)
      return false
    }
  }
}

/** Procura na agenda ou recebe um número digitado. `aoEscolher(numero, nome)`. */
const procuraDeNumero = ({ rotulo, tem, aoEscolher, aoComecar }) =>
  procura({
    aoComecar,
    rotulo,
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

/** Linha de um número da lista. O nome da agenda entra quando chega: sem ele, a lista já serve. */
function comNome(n, acao) {
  const numero = nomeDoNumero(n)
  const no = item(numero, undefined, acao)
  const mostrar = (nome) => {
    if (!nome) return
    no.querySelector('.linha-titulo').textContent = nome
    acao.before(el('span', { className: 'linha-texto' }, numero))
    acao.setAttribute('aria-label', `${acao.textContent}: ${nome}`)
  }
  if (nomes.has(n)) mostrar(nomes.get(n))
  else
    api(`/api/contatos?busca=${encodeURIComponent(n.split('@')[0].replace(/\D/g, ''))}`).then(
      (contatos) => {
        const c = contatos.find(({ jids }) => jids.some((j) => mesmoNumero(j, n)))
        nomes.set(n, c?.nome ?? c?.apelido ?? '')
        mostrar(nomes.get(n))
      },
      () => {},
    )
  return no
}

/** Destinatários permitidos. Devolve `{ no, receber(ajuste) }`. */
export function destinatarios(ajuste, { aoSalvar }) {
  let atual = ajuste
  const corpo = el('div')
  const lugar = lugarDaPergunta()
  const resposta = recado()
  const mudar = mudancaDeNumeros('allowlist', lugar, resposta, (ajustes) => {
    receber(ajustes.find((a) => a.chave === 'allowlist'))
    aoSalvar(ajustes)
  })
  const aoComecar = () => (lugar.cancelar(), resposta.limpar())
  const busca = procuraDeNumero({
    rotulo: 'Adicionar destinatário',
    aoComecar,
    tem: (n) => atual.valor.some((v) => mesmoNumero(v, n)),
    async aoEscolher(numero, nome) {
      const valeu = await mudar((tinha) => [...tinha.filter((v) => !mesmoNumero(v, numero)), numero], { titulo: `Adicionar ${nome}?`, confirmar: 'Adicionar', certo: `Salvo. O Claude já pode enviar a ${nome}, com a sua aprovação.` })
      if (valeu) busca.limpar()
      busca.focar()
    },
  })
  function receber(novo) {
    atual = novo
    const { valor } = novo
    trocar(
      corpo,
      valor.length
        ? [
            el('h2', {}, plural(valor.length, 'permitido', 'permitidos')),
            lista(...valor.map((n) => comNome(n, botao('Tirar', () => mudar((tinha) => tinha.filter((v) => !mesmoNumero(v, n)), { certo: `Salvo. ${nomeDoNumero(n)} saiu da lista.` }), { discreto: true })))),
          ]
        : vazio({ titulo: 'Ninguém na lista', texto: 'O Claude não envia mensagens a ninguém. Os agentes não são limitados por ela: respondem a qualquer contato que o próprio agente atende.' }),
    )
  }
  receber(ajuste)
  return { no: el('div', { className: 'grupo' }, el('p', {}, 'O Claude só envia a quem está aqui, e sempre com a sua aprovação. Com alguém na lista, os agentes também só respondem a ela.'), busca.no, lugar.no, resposta.no, corpo), receber }
}

/** Destinos de aviso: os liberados com mensagem de teste e os da lista de ajustes, numa lista só. */
export function destinos(ajuste, { conta, aoSalvar }) {
  let atual = ajuste
  let liberados = []
  let fechada = false
  const corpo = el('div', {}, esqueleto(2))
  const lugar = lugarDaPergunta()
  const resposta = recado()
  const meuNumero = el('div')
  const tem = (n) => liberados.some((d) => mesmoNumero(d.jid, n))
  const mudarLista = mudancaDeNumeros('agentTargets', lugar, resposta, async (ajustes) => {
    atual = ajustes.find((a) => a.chave === 'agentTargets')
    aoSalvar(ajustes)
    await carregar()
  })

  async function liberar(destino, nome, onde) {
    lugar.cancelar()
    resposta.limpar()
    try {
      const feito = await lugar.perguntar(`Liberar ${nome}?`, atual.risco ?? undefined, () => api('/api/destinos', { corpo: { destino }, prazoMs: 60_000 }), 'Mandar teste e liberar', `O servidor manda agora uma mensagem de teste ${onde}. Se ela não sair, nada é liberado.`)
      if (!feito) return false
      if (!feito.liberado) return resposta.erro(feito.mensagem), false
      await carregar()
      resposta.certo(`A mensagem de teste saiu, e ${nome} está liberado. Agora escolha esse destino no agente que vai avisar.`)
      return true
    } catch (e) {
      resposta.erro(e)
      return false
    }
  }

  async function revogar({ jid, nome }) {
    resposta.limpar()
    try {
      const feito = await lugar.perguntar(`Revogar ${nome}?`, undefined, () => api(`/api/destinos/${encodeURIComponent(jid)}`, { metodo: 'DELETE' }), 'Revogar', 'Os agentes que avisam aqui param de avisar. Para voltar, você libera de novo.')
      if (!feito) return
      await carregar()
      resposta.certo(feito.mensagem.replace(`Destino ${jid}`, nome))
    } catch (e) {
      resposta.erro(e)
    }
  }

  const aoComecar = () => (lugar.cancelar(), resposta.limpar())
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
          const valeu = await liberar(g.jid, `“${g.nome}”`, 'nesse grupo')
          if (valeu) grupo.limpar()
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
      const valeu = await mudarLista((tinha) => [...tinha.filter((v) => !mesmoNumero(v, n)), n], { titulo: `Liberar ${nome}?`, confirmar: 'Liberar', texto: 'Aqui não há mensagem de teste. Confira o número.', certo: `Salvo. ${nome} está liberado. Agora escolha esse destino no agente que vai avisar.` })
      if (valeu) numero.limpar()
      numero.focar()
    },
  })

  function desenhar({ liberadosNoChat, daConfiguracao }) {
    const eu = (jid) => conta && formatada(jid) === formatada(conta)
    const nomear = (d) => ({ ...d, nome: eu(d.jid) ? 'Meu número' : (d.nome ?? nomeDoNumero(d.jid)) })
    const comTeste = liberadosNoChat.map(nomear)
    const daLista = daConfiguracao.filter((d) => !comTeste.some((l) => mesmoNumero(l.jid, d.jid))).map(nomear)
    liberados = [...comTeste, ...daLista]
    // Dois grupos de mesmo nome só se distinguem pelo fim do identificador.
    const repetido = (d) => liberados.filter((o) => o.nome === d.nome).length > 1
    const detalhe = (d) => (d.jid.endsWith('@g.us') ? `Grupo${repetido(d) ? `, final ${d.jid.split('@')[0].slice(-4)}` : ''}` : d.nome === nomeDoNumero(d.jid) ? 'Número' : nomeDoNumero(d.jid))
    trocar(
      corpo,
      liberados.length
        ? [
            el('h2', {}, plural(liberados.length, 'liberado', 'liberados')),
            lista(
              ...comTeste.map((d) => item(d.nome, detalhe(d), botao('Revogar', () => revogar(d), { discreto: true }))),
              ...daLista.map((d) => item(d.nome, `${detalhe(d)}, liberado sem mensagem de teste`, botao('Revogar', () => mudarLista((tinha) => tinha.filter((v) => !mesmoNumero(v, d.jid)), { certo: `Salvo. ${d.nome} saiu dos destinos.` }), { discreto: true }))),
            ),
          ]
        : vazio({ titulo: 'Nenhum destino liberado', texto: 'Os agentes respondem aos contatos, mas ainda não têm onde avisar você. Comece pelo seu próprio número ou por um grupo seu.' }),
    )
    const falta = conta && !tem(conta)
    if (falta === !!meuNumero.firstChild) return
    trocar(meuNumero, falta && botao('Liberar o meu próprio número', () => liberar('eu', 'o seu número', 'no seu chat com você mesmo')))
  }
  async function carregar() {
    try {
      const novos = await api('/api/destinos')
      if (!fechada) desenhar(novos)
    } catch (e) {
      if (!fechada) trocar(corpo, falha(e, carregar))
    }
  }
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
const formatada = (jid) => String(jid).split('@')[0].split(':')[0]

/** Os aparelhos que entraram no painel. */
export function aparelhos({ fuso, sair }) {
  const corpo = el('div', {}, esqueleto(2))
  const lugar = lugarDaPergunta()
  const resposta = recado()
  let fechada = false

  async function tirar({ id, nome, atual }) {
    lugar.cancelar()
    resposta.limpar()
    try {
      const feito = atual
        ? await lugar.perguntar('Sair do painel neste aparelho?', undefined, sair, 'Sair', 'O WhatsApp e os agentes continuam como estão. Para voltar, você vai precisar de um link novo.')
        : await lugar.perguntar(`Tirar o acesso de ${nome}?`, undefined, () => api(`/api/acessos/${id}`, { metodo: 'DELETE' }), 'Tirar o acesso', 'O painel fecha nesse aparelho em instantes. Para voltar, ele vai precisar de um link novo.')
      if (!feito) return
      await carregar()
      resposta.certo(`${nome} não entra mais no painel.`)
    } catch (e) {
      if (e.status === 404) await carregar()
      resposta.erro(e)
    }
  }

  async function carregar() {
    let acessos
    try {
      acessos = await api('/api/acessos')
    } catch (e) {
      return fechada || trocar(corpo, falha(e, carregar))
    }
    if (fechada) return
    const linhas = acessos
      .map((a) => ({ ...a, nome: nomeDoAparelho(a.rotulo) }))
      .sort((a, b) => b.atual - a.atual || b.visto - a.visto)
      .map((a) => item(a.atual ? `${a.nome} (este aparelho)` : a.nome, `Entrou ${quando(a.criado, fuso)}${a.atual ? '' : `, usado por último ${quando(a.visto, fuso)}`}`, botao(a.atual ? 'Sair' : 'Tirar acesso', () => tirar(a), { discreto: true })))
    trocar(corpo, el('h2', {}, 'Aparelhos com acesso'), el('p', { className: 'nota' }, 'Não reconhece um deles? Tire o acesso.'), lista(...linhas))
  }
  void carregar()
  return { no: el('div', { className: 'grupo' }, corpo, lugar.no, resposta.no), receber() {}, fechar: () => (fechada = true) }
}
