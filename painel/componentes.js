// As peças comuns das telas. Cada função devolve um nó pronto; a aparência está em estilo.css.
// Texto entra sempre como texto, nunca como HTML: nome de contato e de grupo é escrito por terceiros.
import { ErroDaApi } from './api.js'

let contador = 0
const novoId = (nome) => `${nome}-${++contador}`

/** Cria um elemento: `el('p', { className: 'nota' }, 'texto', outroNo)`. Atributo com hífen vai por setAttribute. */
export function el(nome, props = {}, ...filhos) {
  const no = document.createElement(nome)
  for (const [chave, valor] of Object.entries(props)) {
    if (valor === undefined || valor === false) continue
    if (chave.startsWith('on')) no.addEventListener(chave.slice(2), valor)
    else if (chave.includes('-') || chave === 'role' || chave === 'for') no.setAttribute(chave, valor === true ? '' : valor)
    else no[chave] = valor
  }
  no.append(...filhos.flat().filter((f) => f !== undefined && f !== null && f !== false))
  return no
}

/** Um desenho de icones.svg: "inicio", "atividade", "ajustes", "seta", "voltar", "certo", "atencao". */
export function icone(nome) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('class', 'icone')
  svg.setAttribute('aria-hidden', 'true')
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  use.setAttribute('href', `/painel/icones.svg#${nome}`)
  svg.append(use)
  return svg
}

/** Botão. `principal`: âmbar, um por tela. `discreto`: só texto, para o que é raro. `aoClicar` pode ser async: o botão espera, com `ocupado` no rótulo. */
export function botao(rotulo, aoClicar, { principal = false, discreto = false, ocupado } = {}) {
  const no = el('button', { type: 'button', className: `botao${principal ? ' principal' : discreto ? ' discreto' : ''}` }, rotulo)
  no.addEventListener('click', async () => {
    if (no.getAttribute('aria-disabled') === 'true') return
    // `aria-disabled`, e não `disabled`: o foco do teclado não some no meio da espera.
    no.setAttribute('aria-disabled', 'true')
    const espera = ocupado && setTimeout(() => (no.textContent = ocupado), 150)
    try {
      await aoClicar()
    } finally {
      clearTimeout(espera)
      no.textContent = rotulo
      no.removeAttribute('aria-disabled')
    }
  })
  return no
}

/**
 * Linha de lista que leva a outra tela (ou, sem `href`, só informa).
 * `pede`: a linha âmbar, a única por tela, para o que só o dono resolve.
 */
export function linha({ titulo, texto, href, pede = false }) {
  const miolo = [el('span', { className: 'linha-titulo' }, titulo), texto && el('span', { className: 'linha-texto' }, texto), href && icone('seta')]
  return el(href ? 'a' : 'div', { className: pede ? 'linha pede' : 'linha', href }, miolo)
}

/** Lista com fios entre as linhas. */
export const lista = (...linhas) => el('ul', { className: 'lista' }, linhas.map((l) => el('li', {}, l)))

/**
 * Chave liga e desliga. `aoMudar(ligar)` devolve `false` para não mudar nada agora, ou uma promessa com o valor que
 * ficou valendo de verdade: até ela responder, a chave fica como estava e diz "Ligando…" ou "Desligando…".
 * Devolve `{ no, controle, marcar(ligado) }`.
 */
export function chave({ rotulo, texto, ligado, aoMudar }) {
  const id = novoId('chave')
  const controle = el('input', { type: 'checkbox', role: 'switch', id, checked: ligado, 'aria-labelledby': `${id}-rotulo`, 'aria-describedby': texto ? `${id}-texto` : undefined })
  const situacao = el('span', { className: 'chave-situacao', 'aria-hidden': 'true' })
  const marcar = (valor) => {
    controle.checked = valor
    situacao.textContent = valor ? 'Ligado' : 'Desligado'
  }
  marcar(ligado)
  controle.addEventListener('change', async () => {
    const querLigar = controle.checked
    controle.checked = !querLigar
    if (controle.getAttribute('aria-busy')) return
    const resposta = aoMudar(querLigar)
    if (resposta === false) return
    controle.setAttribute('aria-busy', 'true')
    situacao.textContent = querLigar ? 'Ligando…' : 'Desligando…'
    marcar(await resposta)
    controle.removeAttribute('aria-busy')
  })
  const no = el(
    'label',
    { className: 'chave', htmlFor: id },
    el('span', { className: 'chave-rotulo', id: `${id}-rotulo` }, rotulo),
    el('span', { className: 'chave-controle' }, situacao, controle),
    texto && el('span', { className: 'chave-texto', id: `${id}-texto` }, texto),
  )
  return { no, controle, marcar }
}

/**
 * Campo com rótulo, ajuda e erro ligados ao controle. `controle`: um <input>, <select> ou <textarea>.
 * Devolve `{ no, controle, erro(texto) }`; `erro('')` limpa.
 */
export function campo({ rotulo, ajuda, controle }) {
  controle.id ||= novoId('campo')
  const erro = el('span', { className: 'campo-erro', id: `${controle.id}-erro`, 'aria-live': 'polite' })
  const partes = [ajuda && `${controle.id}-ajuda`, erro.id].filter(Boolean)
  controle.setAttribute('aria-describedby', partes.join(' '))
  const no = el('div', { className: 'campo' }, el('label', { htmlFor: controle.id }, rotulo), ajuda && el('span', { className: 'campo-ajuda', id: `${controle.id}-ajuda` }, ajuda), controle, erro)
  return {
    no,
    controle,
    erro(texto) {
      erro.replaceChildren(...(texto ? [icone('atencao'), texto] : []))
      if (texto) controle.setAttribute('aria-invalid', 'true')
      else controle.removeAttribute('aria-invalid')
    },
  }
}

/**
 * Caixa de marcar ou bolinha de escolha, com texto. `tipo`: "checkbox" ou "radio" (este com `nome`, que junta o grupo).
 * `texto`: uma linha de apoio. `rotulo`: frase ou nó. `aoMudar(marcada)`. Devolve `{ no, controle }`.
 */
export function opcao({ tipo = 'checkbox', nome, rotulo, texto, marcada, aoMudar }) {
  const controle = el('input', { type: tipo, name: nome, checked: marcada, onchange: () => aoMudar?.(controle.checked) })
  return { controle, no: el('label', { className: 'opcao' }, controle, el('span', {}, rotulo, texto && el('span', { className: 'opcao-texto' }, texto))) }
}

/** Algo que o dono precisa saber sobre o que está logo acima, com o ícone de atenção. `filhos`: texto ou nós. */
export const aviso = (...filhos) => el('p', { className: 'aviso' }, icone('atencao'), el('span', {}, ...filhos))

/** O risco de verdade, que fica à vista enquanto existe: vermelho, sobre o preto. `filhos`: o que fazer a respeito. */
export const avisoDeRisco = (frase, ...filhos) => el('div', { className: 'quadro de-risco risco-a-vista' }, el('p', { className: 'risco' }, icone('atencao'), el('span', {}, frase)), ...filhos)

/** A frase de um erro qualquer: a da API vem pronta; o resto é falha nossa. */
export const fraseDoErro = (e) => {
  if (e instanceof ErroDaApi) return e.message
  console.error(e)
  return 'Algo deu errado nesta tela. Recarregue a página e tente de novo.'
}

/**
 * Lugar fixo para a resposta de uma ação: "salvo", ou o que deu errado. O leitor de tela lê o que entra.
 * Devolve `{ no, certo(texto), erro(eOuTexto), limpar() }`.
 */
export function recado() {
  const no = el('p', { className: 'recado', role: 'status' })
  const mostrar = (tom, texto) => {
    no.dataset.tom = tom
    no.replaceChildren(icone(tom === 'certo' ? 'certo' : 'atencao'), el('span', {}, texto))
  }
  return {
    no,
    certo: (texto = 'Salvo') => mostrar('certo', texto),
    erro: (e) => mostrar('erro', typeof e === 'string' ? e : fraseDoErro(e)),
    limpar() {
      no.replaceChildren()
      delete no.dataset.tom
    },
  }
}

/**
 * Confirmação na própria tela, para o que expõe o dono a um risco. `risco` sai em vermelho.
 * Nó pronto para pôr logo abaixo do controle; o foco vai para o título. Esc cancela. `texto`: frase ou nó.
 * `principal: false` tira o âmbar do botão. Depois de confirmar não há mais o que cancelar: o pedido já saiu.
 */
export function confirmacao({ titulo, risco, texto, confirmar, ocupado, principal = true, aoConfirmar, aoCancelar }) {
  const id = novoId('confirmacao')
  let confirmando = false
  const cancelar = botao('Cancelar', () => confirmando || aoCancelar())
  const confirma = botao(confirmar, async () => {
    confirmando = true
    cancelar.setAttribute('aria-disabled', 'true')
    try {
      await aoConfirmar()
    } finally {
      confirmando = false
      cancelar.removeAttribute('aria-disabled')
    }
  }, { principal, ocupado })
  return el(
    'section',
    { className: risco ? 'quadro confirmacao de-risco' : 'quadro confirmacao', 'aria-labelledby': id, onkeydown: (e) => e.key === 'Escape' && !confirmando && aoCancelar() },
    el('h2', { id, tabIndex: -1 }, titulo),
    risco && el('p', { className: 'risco' }, risco),
    typeof texto === 'string' ? el('p', {}, texto) : texto,
    el('div', { className: 'acoes' }, confirma, cancelar),
  )
}

/** Lista sem nada: diz o que vai aparecer aqui e o próximo passo. */
export const vazio = ({ titulo, texto, acao }) => el('div', { className: 'vazio' }, el('h2', {}, titulo), texto && el('p', {}, texto), acao)

/** A tela não carregou: o que houve e um botão que tenta de novo. */
export const falha = (e, tentar) => el('div', { className: 'vazio' }, el('h2', {}, 'Não deu para carregar'), el('p', {}, fraseDoErro(e)), botao('Tentar de novo', tentar, { principal: true, ocupado: 'Tentando…' }))

/** Linhas cinzentas no lugar do que ainda não chegou. */
export const esqueleto = (linhas = 3) => el('div', { className: 'esqueleto', role: 'status', 'aria-label': 'Carregando' }, Array.from({ length: linhas }, () => el('span')))

/** Pares de rótulo e valor: `dados([['Conta', '+55...'], ...])`. Valor vazio fica de fora. */
export const dados = (pares) => el('dl', { className: 'dados' }, pares.filter(([, valor]) => valor).map(([rotulo, valor]) => el('div', {}, el('dt', {}, rotulo), el('dd', {}, valor))))

/** Troca o conteúdo de `raiz`. Se o foco estava ali dentro, vai para o título novo em vez de se perder. */
export function trocar(raiz, ...nos) {
  const tinhaFoco = raiz.contains(document.activeElement)
  raiz.replaceChildren(...nos.flat().filter(Boolean))
  if (tinhaFoco) focar(raiz)
}

/** Leva o foco ao título de `raiz`; sem um ali dentro, ao da tela. */
export function focar(raiz) {
  const daTela = raiz.closest('.tela')
  const titulo = raiz.querySelector('h1, h2') ?? daTela?.querySelector('h2') ?? daTela?.querySelector('h1')
  if (!titulo) return
  titulo.tabIndex = -1
  titulo.focus({ preventScroll: true })
}

/** Deixa em `pai` exatamente `querem`, nesta ordem, sem tirar do lugar quem já está certo (o foco e a rolagem ficam). */
export function arrumar(pai, querem) {
  const ficam = new Set(querem)
  for (const no of [...pai.children]) if (!ficam.has(no)) no.remove()
  let vez = pai.firstChild
  for (const no of querem) {
    if (no === vez) vez = vez.nextSibling
    else pai.insertBefore(no, vez)
  }
}
