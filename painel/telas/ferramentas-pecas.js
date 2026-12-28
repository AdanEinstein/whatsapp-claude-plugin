// A linha de uma ferramenta: fechada, diz a situação; aberta, mostra tudo o que o servidor escreve sobre ela, e só então
// a chave que libera. Nome, descrição e parâmetro são texto de terceiros: passam por `mostrarTexto` e entram como texto.
import { api } from '../api.js'
import { botao, campo, chave, confirmacao, el, focar, icone, recado } from '../componentes.js'
import { alcance, entreAspas, expostos, fixosPerdidos, fraseDoRisco, leDados, lerFixo, mostrarFixos, mostrarTexto, mostrarValor, oQueMudou, parametros, pista, riscoCurto, semOcultos, semPerdidos, situacao, temMais } from './ferramentas-lib.js'

/** Algo que o dono precisa saber sobre o que está logo acima. */
export const aviso = (...filhos) => el('p', { className: 'ferramentas-aviso' }, icone('atencao'), el('span', {}, ...filhos))
/** O risco de verdade: vermelho, sobre o preto. `filhos`: o que fazer. */
export const avisoDeRisco = (frase, ...filhos) => el('div', { className: 'quadro de-risco ferramentas-risco' }, el('p', { className: 'risco' }, icone('atencao'), el('span', {}, frase)), ...filhos)

const linkDoAgente = (nome) => el('a', { href: `#/agente?${new URLSearchParams({ nome })}` }, nome)
const ligados = (nomes, fim = ' e ') => nomes.flatMap((n, i) => [i ? (i === nomes.length - 1 ? fim : ', ') : '', linkDoAgente(n)])
/** `agentes`: os que ainda podem escolhê-la. */
const escolherEm = (agentes) => (agentes.length && agentes.length <= 5 ? ['Escolher em ', ...ligados(agentes.map((a) => a.nome), ' ou '), '.'] : [el('a', { href: '#/agentes' }, 'Escolher em um agente')])
const DITO = { liberada: 'Liberada', bloqueada: 'Bloqueada', mudou: 'Mudou, bloqueada' }
const LONGA = 600 // caracteres da descrição à vista antes de "Mostrar tudo"
const mudar = (corpo) => api('/api/ferramentas', { metodo: 'PATCH', corpo })

let contador = 0
/**
 * `servidor` e `ferramenta`: os objetos lidos, que esta linha atualiza quando o servidor aceita uma mudança.
 * `agentes()`: os de agora. `motorApi`: estão no motor que não usa ferramentas. `versaoLiberada(f)`: como ela era liberada, se esta tela viu. `aoMudar()`: a situação mudou.
 * `escritos`: Map de parâmetro → o que está escrito e ainda não vale; sobrevive à linha ser refeita. `aoGravar()`: o servidor
 * aceitou. `aoPerguntar()`: vai abrir uma pergunta, e as outras da tela têm de fechar. `aoRecusar(frase)`: o servidor não aceitou, e o que está na tela pode estar velho.
 * Devolve `{ no, ocupada(), abrir(), dizer(tom, texto) }`.
 */
export function linhaDaFerramenta({ servidor, ferramenta: f, aberta, agentes, motorApi, escritos: editando, versaoLiberada, aoAlternar, aoGravar, aoMudar, aoPerguntar, aoRecusar }) {
  const id = `ferramenta-${++contador}`
  const nome = mostrarTexto(f.nome)
  const meta = el('span', { className: 'ferramentas-meta' })
  const estado = el('span', { className: 'ferramentas-estado' })
  const abre = el('button', { type: 'button', className: 'ferramentas-abre', 'aria-expanded': 'false', 'aria-controls': id, onclick: () => alternar(painel.hidden) }, el('span', { id: `${id}-nome`, className: 'ferramentas-nome' }, nome), meta, estado, icone('seta'))
  const risco = el('div')
  const painel = el('div', { id, className: 'ferramentas-painel', hidden: true })
  const no = el('li', { className: 'ferramentas-linha' }, el('h3', {}, abre), risco, painel)
  const resposta = recado()
  const lugar = el('div')
  const topo = el('div')
  const texto = el('div')
  const lista = el('div')
  const uso = el('p', { className: 'nota' })
  let controle // nasce quando a linha abre: um servidor pode ter centenas de ferramentas
  let gravando = false

  const titulo = (t) => el('h4', {}, t)
  const comRisco = () => f.liberada && servidor.ligado && !motorApi && expostos(f, agentes())

  function desenharResumo() {
    const s = situacao(f)
    no.dataset.situacao = s
    const parada = s === 'liberada' && (!servidor.alcancavel || motorApi) // liberada, mas nenhum agente consegue usá-la agora
    estado.replaceChildren(...[s !== 'bloqueada' && !parada && icone(s === 'liberada' ? 'certo' : 'atencao'), parada ? 'Liberada, sem efeito' : DITO[s]].filter(Boolean))
    const quem = f.agentes.length > 2 ? `${f.agentes.length} agentes` : entreAspas(f.agentes)
    meta.textContent = [pista(f, servidor.alcancavel, true), f.agentes.length && (f.liberada && !parada ? `usada por ${quem}` : `escolhida em ${quem}, mas não funciona`)].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase())
    const em = comRisco()
    const inteiro = !painel.hidden
    risco.replaceChildren(...(em && em.length ? [avisoDeRisco(inteiro ? fraseDoRisco(em) : riscoCurto(em), inteiro && el('p', {}, 'Para sair do risco, bloqueie a ferramenta ou limite os contatos de ', ligados(em.map((a) => a.nome)), '.'), inteiro && botao('Bloquear', bloquear, { ocupado: 'Bloqueando…' }))] : []))
  }

  // ---- Aberta ----

  function desenharTopo() {
    const perdidos = fixosPerdidos(f)
    topo.replaceChildren(
      ...[
        f.mudou && aviso(`${oQueMudou(versaoLiberada(f), f)} Por isso ela foi bloqueada. Abaixo está como ela é agora.`),
        perdidos.length && aviso(`Você fixou ${mostrarFixos(f.fixos, perdidos)}, e a ferramenta não tem mais esse parâmetro.`),
      ].filter(Boolean),
    )
  }

  let detalhes
  let descricao
  function desenharTexto() {
    const dito = mostrarTexto(f.descricao)
    descricao = el('p', { className: 'ferramentas-descricao' }, dito || 'O servidor não escreveu nada.')
    const longa = dito.length > LONGA || dito.split('\n').length > 12
    const mais = longa && botao('Mostrar a descrição inteira', () => mostrarTudo(), { discreto: true })
    if (longa) descricao.classList.add('ferramentas-corte')
    descricao.mais = mais || undefined
    detalhes = el('details', { className: 'ferramentas-esquema' }, el('summary', {}, 'Definição completa, como o agente a recebe', icone('seta')), el('pre', {}, semOcultos(JSON.stringify(f.esquema, null, 2))))
    texto.replaceChildren(
      ...[
        titulo('O que o servidor diz que ela faz'),
        el('div', { className: 'ferramentas-citado' }, descricao),
        mais,
        f.descricaoCortada && el('p', { className: 'nota' }, 'O servidor mandou um texto maior. O que passa daqui não chega a você nem ao agente.'),
        el('p', { className: 'nota' }, pista(f, servidor.alcancavel)),
      ].filter(Boolean),
    )
  }
  /** Quem vai liberar aprova o texto inteiro: nada fica recolhido na hora da pergunta. */
  function mostrarTudo() {
    descricao.classList.remove('ferramentas-corte')
    if (descricao.mais) {
      if (descricao.mais === document.activeElement) {
        descricao.tabIndex = -1
        descricao.focus({ preventScroll: true })
      }
      descricao.mais.remove()
    }
  }

  function desenharParametros() {
    const todos = parametros(f)
    for (const nome of editando.keys()) if (!todos.some((p) => p.nome === nome)) editando.delete(nome) // o parâmetro acabou
    lista.replaceChildren(...[
      titulo('Parâmetros'),
      ...(todos.length
        ? [el('p', { className: 'nota' }, 'O agente preenche estes valores. O que você fixar, ele não troca: por exemplo, a pasta em que uma busca procura. A descrição de cada um foi escrita pelo servidor.'), el('ul', { className: 'lista' }, todos.map(linhaDoParametro))]
        : [el('p', { className: 'nota' }, 'Ela não tem parâmetros para fixar.')]),
      temMais(f.esquema) && el('p', { className: 'nota' }, 'A definição completa tem partes que a lista acima não mostra. O agente recebe tudo.'),
      detalhes,
    ].filter(Boolean))
  }

  /** O que o servidor escreve sobre um parâmetro: descrição, opções, valor padrão e formato. */
  function citado(p) {
    const escrever = (v) => (typeof v === 'string' ? mostrarTexto(v) : semOcultos(JSON.stringify(v)))
    const linhas = [p.descricao && mostrarTexto(p.descricao), p.opcoes && `Opções: ${p.opcoes.map(escrever).join(', ')}`, p.padrao !== undefined && `Padrão: ${escrever(p.padrao)}`, p.formato && `Formato: ${mostrarTexto(p.formato)}`].filter(Boolean)
    return linhas.length > 0 && el('div', { className: 'nota ferramentas-citado' }, linhas.map((l) => el('p', {}, l)))
  }

  function linhaDoParametro(p) {
    const nomeDele = mostrarTexto(p.nome)
    const corpo = el('div', { className: 'ferramentas-parametro' })
    const dito = recado()
    const li = el('li', {}, corpo, dito.no)
    const fixar = (rotulo) => Object.assign(botao(rotulo, () => editar(), { discreto: true }), { ariaLabel: `${rotulo}: ${nomeDele}` })
    const fechado = (focarBotao) => {
      const acao = fixar(p.fixo ? 'Trocar valor' : 'Fixar valor')
      corpo.replaceChildren(
        el(
          'div',
          { className: 'ferramentas-sobre' },
          el('p', {}, el('span', { className: 'ferramentas-nome' }, nomeDele), el('span', { className: 'nota' }, ` ${p.escrito}${p.obrigatorio ? ', obrigatório' : ''}`)),
          citado(p),
          p.fixo && el('p', { className: 'ferramentas-fixo' }, icone('certo'), el('span', {}, `Fixo em ${mostrarValor(p.valor)}`)),
        ),
        el('div', { className: 'ferramentas-acoes' }, acao, p.fixo && Object.assign(botao('Deixar livre', soltar, { discreto: true }), { ariaLabel: `Deixar livre: ${nomeDele}` })),
      )
      if (focarBotao) acao.focus()
    }
    /** Só esta linha é refeita: outra pode ter um valor escrito e não salvo. */
    const guardar = (fixos) =>
      gravar({ fixos }, () => {
        f.fixos = fixos
        editando.delete(p.nome)
        p = parametros(f).find((x) => x.nome === p.nome)
        desenharTopo()
        fechado(true)
        dito.certo('Salvo.')
      }, dito)

    function editar() {
      fecharPergunta()
      resposta.limpar()
      dito.limpar()
      montarFormulario()
    }
    function montarFormulario(escrito, focarCampo = true) {
      const atual = p.fixo ? p.valor : undefined
      const opcao = (valor, rotulo, marcada) => el('option', { value: valor, selected: marcada }, rotulo)
      const controle = p.opcoes
        ? el('select', {}, opcao('', 'Escolha', !p.fixo), p.opcoes.map((o, i) => opcao(String(i), typeof o === 'string' ? mostrarTexto(o) : JSON.stringify(o), JSON.stringify(o) === JSON.stringify(atual))))
        : p.tipo === 'boolean'
          ? el('select', {}, opcao('', 'Escolha', !p.fixo), opcao('true', 'Sim', atual === true), opcao('false', 'Não', atual === false))
          : ['string', 'integer', 'number'].includes(p.tipo)
            ? el('input', { type: 'text', inputMode: p.tipo === 'string' ? undefined : 'decimal', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, value: atual === undefined ? '' : String(atual) })
            : el('textarea', { rows: 3, autocapitalize: 'none', spellcheck: false, value: atual === undefined ? '' : JSON.stringify(atual) })
      if (escrito !== undefined) controle.value = escrito
      const guardarEscrito = () => editando.set(p.nome, controle.value)
      guardarEscrito()
      controle.addEventListener('input', guardarEscrito)
      const c = campo({ rotulo: `Valor fixo de ${nomeDele}`, ajuda: controle.tagName === 'TEXTAREA' ? 'Em JSON, porque este parâmetro não é um texto simples.' : p.tipo === 'string' && !p.opcoes ? 'Escreva como a ferramenta espera. O painel não tem como conferir se o valor existe.' : undefined, controle })
      const sair = () => {
        editando.delete(p.nome)
        fechado(true)
      }
      const salvar = botao('Salvar', async () => {
        const { valor, erro } = lerFixo(p, controle.value)
        c.erro(erro)
        if (erro) return controle.focus()
        await guardar({ ...semPerdidos(f), [p.nome]: valor })
      }, { ocupado: 'Salvando…' })
      salvar.type = 'submit'
      corpo.replaceChildren(el('form', { className: 'ferramentas-formulario', noValidate: true, onsubmit: (e) => e.preventDefault(), onkeydown: (e) => e.key === 'Escape' && !gravando && sair() }, c.no, el('div', { className: 'acoes' }, salvar, botao('Cancelar', sair))))
      if (focarCampo) controle.focus()
    }

    function soltar(e) {
      dito.limpar()
      const { [p.nome]: _, ...resto } = semPerdidos(f)
      const faz = () => guardar(resto)
      if (!f.liberada) return faz()
      const em = expostos(f, agentes())
      perguntar({
        titulo: `Deixar ${nomeDele} livre?`,
        risco: em.length && servidor.ligado ? fraseDoRisco(em) : undefined,
        texto: `O agente passa a escolher este valor sozinho. Hoje ele está preso em ${mostrarValor(p.valor)}.`,
        confirmar: 'Deixar livre',
        ocupado: 'Salvando…',
        aoConfirmar: faz,
      })
    }
    if (editando.has(p.nome)) montarFormulario(editando.get(p.nome), false)
    else fechado()
    return li
  }

  function desenharUso() {
    const quais = f.agentes
    uso.replaceChildren(
      ...(quais.length
        ? [f.liberada ? 'Escolhida em ' : 'Está escolhida em ', ...ligados(quais), f.liberada ? '.' : ', mas só funciona depois de liberada.']
        : f.liberada
          ? ['Nenhum agente a usa ainda. ', ...escolherEm(agentes())]
          : ['Nenhum agente a escolheu.']),
    )
  }

  function montar() {
    controle = chave({
      rotulo: 'Liberada no servidor',
      texto: 'Funciona nos agentes em que você a escolher. Bloquear vale na hora.',
      ligado: f.liberada,
      aoMudar(ligar) {
        if (gravando) return false
        fecharPergunta()
        resposta.limpar()
        if (ligar) {
          perguntarAntesDeLiberar()
          return false
        }
        return bloquear().then(() => f.liberada)
      },
    })
    controle.controle.setAttribute('aria-labelledby', `${id}-nome ${controle.controle.getAttribute('aria-labelledby')}`)
    desenharTexto()
    desenharTopo()
    desenharParametros()
    desenharUso()
    painel.append(topo, texto, lista, controle.no, lugar, resposta.no, uso)
  }
  async function bloquear() {
    const daCaixa = risco.contains(document.activeElement) // ela some com o risco
    fecharPergunta()
    resposta.limpar()
    await gravar({ liberada: false }, () => {
      f.liberada = false
      situou()
      resposta.certo('Bloqueada. Nenhum agente a usa a partir de agora.')
    })
    // Deu certo ou não, a resposta está junto da chave, longe da caixa de risco.
    if (!daCaixa || !controle.no.isConnected) return
    controle.controle.focus({ preventScroll: true })
    controle.no.scrollIntoView({ block: 'center' })
  }
  function situou() {
    controle?.marcar(f.liberada)
    desenharResumo()
    if (controle) {
      desenharTopo()
      desenharUso()
    }
    aoMudar()
  }

  function perguntarAntesDeLiberar() {
    if (editando.size) return resposta.erro(`Há um valor escrito e não salvo em ${entreAspas([...editando.keys()])}. Salve ou cancele antes de liberar: sem isso, a ferramenta sairia sem esse limite.`)
    const abriu = !!descricao.mais?.isConnected || (temMais(f.esquema) && !detalhes.open)
    mostrarTudo()
    if (temMais(f.esquema)) detalhes.open = true
    const perdidos = fixosPerdidos(f)
    const fixos = semPerdidos(f)
    const em = servidor.ligado ? expostos(f, agentes()) : []
    const abertos = leDados(f) ? [] : agentes().filter((a) => !a.contatos && f.agentes.includes(a.nome)).map((a) => a.nome)
    const partes = [
      `${alcance(f)} Quem escreve pode tentar induzi-lo a isso.`,
      f.agentes.length ? `Já está escolhida em ${entreAspas(f.agentes)}${motorApi ? ', mas o motor de agora não usa ferramentas.' : servidor.alcancavel ? ': vale na próxima resposta.' : servidor.ligado ? ', e vale quando o servidor voltar.' : ', e vale quando você ligar o servidor.'}` : 'Ela só vale nos agentes em que você a escolher.',
      abertos.length ? `${entreAspas(abertos)} ${abertos.length === 1 ? 'atende' : 'atendem'} qualquer pessoa: um desconhecido pode pedir isso.` : '',
      Object.keys(fixos).length ? `Fica com ${mostrarFixos(fixos)}.` : '',
      perdidos.length ? `O limite que você tinha, ${mostrarFixos(f.fixos, perdidos)}, não existe mais nesta versão. Se outro parâmetro serve de limite, cancele e fixe o valor dele antes.` : '',
    ].filter(Boolean)
    perguntar({
      titulo: `Liberar ${nome}?`,
      risco: em.length ? fraseDoRisco(em) : undefined,
      texto: el('div', { className: 'ferramentas-pergunta' }, partes.map((t) => el('p', {}, t)), el('p', { className: 'nota' }, `Você está aprovando o texto e os parâmetros acima${abriu ? ', que acabaram de se abrir inteiros' : ''}. Se o servidor mudar um deles, ela volta a ser bloqueada.`), abriu && botao('Ler do começo', () => {
        descricao.tabIndex = -1
        descricao.focus({ preventScroll: true })
        texto.scrollIntoView({ block: 'start' })
      }, { discreto: true })),
      confirmar: perdidos.length ? 'Liberar sem o limite' : f.mudou ? 'Liberar de novo' : 'Liberar',
      ocupado: 'Liberando…',
      aoConfirmar: () =>
        gravar({ liberada: true, impressao: f.impressao, ...(perdidos.length && { fixos }) }, () => {
          Object.assign(f, { liberada: true, mudou: false, fixos })
          situou()
          if (perdidos.length) desenharParametros()
          fecharPergunta()
          resposta.certo('Liberada.')
        }),
    })
  }

  // ---- Perguntas e gravação ----

  function perguntar(opcoes) {
    aoPerguntar()
    const volta = document.activeElement
    const pergunta = confirmacao({ ...opcoes, aoCancelar: () => fecharPergunta() })
    lugar.volta = volta
    lugar.replaceChildren(pergunta)
    focar(pergunta)
    pergunta.scrollIntoView({ block: 'nearest' })
  }
  function fecharPergunta() {
    if (!lugar.firstChild) return
    const tinhaFoco = lugar.contains(document.activeElement)
    lugar.replaceChildren()
    if (tinhaFoco) (lugar.volta?.isConnected ? lugar.volta : controle.controle).focus()
  }

  /** `onde`: o recado que diz se deu errado; fora da vista, a tela rola até ele. */
  async function gravar(mudanca, deuCerto, onde = resposta) {
    if (gravando) return onde.erro('Outra mudança desta ferramenta ainda está sendo salva. Tente de novo em instantes.')
    gravando = true
    try {
      await mudar({ servidor: servidor.nome, ferramenta: f.nome, ...mudanca })
      aoGravar()
      deuCerto()
      fecharPergunta()
    } catch (e) {
      fecharPergunta()
      onde.erro(e)
      onde.no.scrollIntoView({ block: 'nearest' })
      gravando = false
      // Recusa: a ferramenta mudou ou sumiu enquanto o dono olhava. Sem resposta: pode ter valido. Nos dois, relê.
      if (e.status === 400 || e.status === 0) await aoRecusar(onde.no.textContent)
    } finally {
      gravando = false
    }
  }

  function alternar(abrir) {
    if (abrir && !controle) montar()
    painel.hidden = !abrir
    abre.setAttribute('aria-expanded', String(abrir))
    no.classList.toggle('ferramentas-aberta', abrir)
    desenharResumo()
    aoAlternar(abrir)
  }
  desenharResumo()
  if (aberta) alternar(true)
  return {
    no,
    ocupada: () => editando.size > 0 || gravando || !!lugar.firstChild,
    abrir() {
      alternar(true)
      abre.focus({ preventScroll: true })
      no.scrollIntoView({ block: 'start' })
    },
    calar: () => gravando || fecharPergunta(),
    recusar(frase) {
      resposta.erro(frase)
      resposta.no.scrollIntoView({ block: 'center' })
    },
  }
}
