// A casca: sessão, faixa de situação, navegação e troca de tela.
import { api, ErroDaApi, quandoPerderSessao } from './api.js'
import { botao, el, falha, focar, icone } from './componentes.js'
import { mostrarEntrada } from './entrar.js'
import { desligarEventos, ligarEventos, ouvir, tentarContato } from './eventos.js'
import { lerRota, letreiros } from './lib.js'
import { linhaDePalhetas } from './palheta.js'
import { areas, naoChegou, pedidos, tarefas, TELAS, telaDa } from './telas.js'

const COLUNAS = 18 // "AUTÔNOMO DESLIGADO"
const raiz = document.getElementById('conteudo')
const aviso = document.getElementById('sem-contato')
const anuncio = document.getElementById('anuncio')

const insistencia = el('span', { role: 'status' })

let estado
let contato = true
let aberta // { tela, atualizar, fechar }
let naEntrada = false

// ---- Faixa de situação ----

const faixa = Object.fromEntries(
  ['conexao', 'autonomo'].map((nome) => {
    const palhetas = linhaDePalhetas(COLUNAS)
    document.getElementById(`faixa-${nome}`).replaceChildren(palhetas.no, icone('seta'))
    return [nome, palhetas]
  }),
)

function mostrarFaixa() {
  const novos = letreiros(estado, contato)
  for (const nome of ['conexao', 'autonomo']) faixa[nome].mostrar(novos[nome].texto, novos[nome])
  const dito = `${novos.conexao.dito}. ${novos.autonomo.dito}.`
  // Sem contato, quem fala é o aviso da página; vazia, a região volta a ser lida quando o contato volta.
  if (!contato) anuncio.textContent = ''
  else if (estado && anuncio.textContent !== dito) anuncio.textContent = dito
}

// ---- Navegação e telas ----

const lugares = areas()
const itens = lugares.map(({ rota, area }) => el('a', { href: `#/${rota}` }, icone(area.icone), el('span', {}, area.rotulo)))
document.getElementById('areas').append(...itens)
document.body.classList.toggle('uma-area', lugares.length < 2)

const folhas = Promise.all(
  TELAS.filter((t) => t.folha).map(
    (t) =>
      new Promise((pronta) => {
        const folha = el('link', { rel: 'stylesheet', href: `/painel/telas/${t.rota}.css`, onload: pronta, onerror: pronta })
        document.head.append(folha)
      }),
  ),
)

const voltar = () => el('a', { className: 'voltar', href: '#/inicio' }, icone('voltar'), 'Início')

function abrirTela({ focarTitulo = true } = {}) {
  if (naEntrada || !estado) return
  aberta?.fechar()
  const { rota, parametros } = lerRota(location.hash)
  if (naoChegou(rota)) {
    aberta = undefined
    document.title = 'Tela não carregada · Painel do WhatsApp'
    const erro = new ErroDaApi(0, 'O arquivo desta tela não chegou. Confira a sua internet.')
    raiz.replaceChildren(el('div', { className: 'tela' }, voltar(), el('h1', {}, 'Tela não carregada'), falha(erro, () => location.reload())))
    return focar(raiz)
  }
  const tela = telaDa(rota) ?? telaDa('inicio')
  if (tela.rota !== rota) history.replaceState(null, '', '#/inicio')
  const desligar = []
  const conteudo = el('div', { className: 'tela' })
  if (!tela.semTitulo) conteudo.append(el('header', { className: 'tela-topo' }, !tela.area && voltar(), el('h1', {}, tela.titulo)))
  raiz.replaceChildren(conteudo)
  aberta = { fechar: () => desligar.forEach((d) => d()) }
  try {
    const feita = tela.abrir(conteudo, { estado, contato, parametros, pedidos, tarefas, sair, ouvir: (tipo, faz) => void desligar.push(ouvir(tipo, faz)) }) ?? {}
    if (feita.fechar) desligar.push(() => feita.fechar())
    aberta.atualizar = (novo) => feita.atualizar?.(novo)
  } catch (e) {
    raiz.replaceChildren(falha(e, () => abrirTela()))
  }
  document.title = `${tela.titulo} · Painel do WhatsApp`
  // Tela fora das três áreas pertence ao Início, de onde se chega nela.
  const atual = tela.area ? tela.rota : 'inicio'
  lugares.forEach((l, i) => (l.rota === atual ? itens[i].setAttribute('aria-current', 'page') : itens[i].removeAttribute('aria-current')))
  if (focarTitulo) {
    scrollTo(0, 0)
    focar(raiz)
  }
}

// ---- Sessão e contato ----

let saindo = false
async function sair() {
  saindo = true // os eventos podem notar a sessão encerrada antes de a resposta chegar
  try {
    await api('/api/sair', { metodo: 'POST' })
    entrada('saiu')
  } catch (e) {
    saindo = false
    throw e
  }
}

function entrada(motivo) {
  if (naEntrada) return
  naEntrada = true
  desligarEventos()
  aberta?.fechar()
  aberta = undefined
  document.body.className = 'na-entrada'
  document.querySelector('.marca').removeAttribute('href')
  document.title = 'Entrar · Painel do WhatsApp'
  mostrarEntrada(raiz, motivo)
}

function receberEstado(novo) {
  const primeira = !estado
  estado = novo
  mostrarFaixa()
  if (primeira) abrirTela({ focarTitulo: false })
  else aberta?.atualizar?.(novo)
}

function mudarContato(tem) {
  if (tem === contato) return
  contato = tem
  const tinhaFoco = aviso.contains(document.activeElement)
  aviso.hidden = tem
  document.getElementById('pode-ter-mudado').hidden = !estado
  insistencia.textContent = ''
  if (tinhaFoco) focar(raiz)
  mostrarFaixa()
}

const linkRecusado = new URLSearchParams(location.search).get('entrada') === 'invalida'
if (location.search) history.replaceState(null, '', location.pathname + location.hash)

quandoPerderSessao(() => entrada(saindo ? 'saiu' : estado ? 'vencida' : linkRecusado ? 'recusado' : 'nova'))
ouvir('estado', receberEstado)
ouvir('contato', mudarContato)
aviso.append(
  botao('Tentar agora', async () => {
    insistencia.textContent = ''
    if (!(await tentarContato()) && !contato) insistencia.textContent = 'Ainda sem contato.'
  }, { ocupado: 'Tentando…' }),
  insistencia,
)
document.querySelector('.pular').addEventListener('click', (e) => {
  e.preventDefault() // o endereço guarda a tela aberta
  raiz.focus()
})
addEventListener('hashchange', () => abrirTela())

async function comecar() {
  mostrarFaixa()
  try {
    const [atual] = await Promise.all([api('/api/estado'), folhas])
    receberEstado(atual)
  } catch (e) {
    if (naEntrada) return
    mudarContato(false)
    raiz.replaceChildren(el('div', { className: 'tela' }, el('p', {}, 'O painel abre assim que o servidor responder.')))
  }
  ligarEventos()
}
void comecar()
