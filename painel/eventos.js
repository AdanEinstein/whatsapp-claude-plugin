// Uma conexão só com /api/eventos para a página inteira, que volta sozinha quando cai.
import { api } from './api.js'
import { esperaDeContato } from './lib.js'

const PRAZO_MS = 10_000 // para a conexão abrir
const CONFERIR_MS = 30_000

const ouvintes = new Map([['estado', new Set()], ['qr', new Set()]]) // tipo do evento → funções
let ultimoQr // o servidor só manda o QR quando ele muda: a tela que abre depois precisa do que já chegou
let ultimoEstado
let fonte
let tentativa = 0
let ligada = false
let relogio // próxima tentativa, ou o prazo da atual; `undefined` = nenhum correndo
let carencia
let sono

const armar = (faz, ms) => {
  clearTimeout(relogio)
  relogio = setTimeout(faz, ms)
}
const desarmar = () => {
  clearTimeout(relogio)
  relogio = undefined
}
const avisar = (tipo, dado) => {
  for (const faz of ouvintes.get(tipo) ?? []) faz(dado)
}
/** O estado sem a hora, que muda sozinha. */
const essencia = ({ agora, ...resto }) => JSON.stringify(resto)
const receber = (e) => {
  const dado = JSON.parse(e.data)
  if (e.type === 'qr') ultimoQr = dado
  if (e.type === 'estado') ultimoEstado = essencia(dado)
  avisar(e.type, dado)
}

/**
 * Ouve um evento do servidor ("estado", "qr", ou outro que ele publicar) e devolve a função que para de ouvir.
 * O tipo "contato" é daqui mesmo: `true` quando a conexão abre, `false` quando ela cai.
 */
export function ouvir(tipo, faz) {
  if (!ouvintes.has(tipo)) {
    ouvintes.set(tipo, new Set())
    if (tipo !== 'contato') fonte?.addEventListener(tipo, receber)
  }
  ouvintes.get(tipo).add(faz)
  if (tipo === 'qr' && ultimoQr) queueMicrotask(() => ouvintes.get(tipo).has(faz) && faz(ultimoQr))
  return () => void ouvintes.get(tipo).delete(faz)
}

function abrir() {
  desarmar()
  fonte?.close()
  ultimoQr = undefined
  const esta = new EventSource('/api/eventos')
  fonte = esta
  for (const tipo of ouvintes.keys()) if (tipo !== 'contato') esta.addEventListener(tipo, receber)
  // Rede que engole o pedido sem recusar: o navegador esperaria para sempre.
  armar(cair, PRAZO_MS)
  esta.onopen = () => {
    desarmar()
    clearTimeout(carencia)
    carencia = undefined
    tentativa = 0
    avisar('contato', true)
  }
  esta.onerror = async () => {
    // Uma queda de um instante não merece alarde: só avisa se não voltar logo.
    carencia ??= setTimeout(() => avisar('contato', false), 1_500)
    if (esta.readyState !== EventSource.CLOSED) {
      // O navegador está tentando de novo, e essa tentativa também precisa de prazo.
      if (relogio === undefined) armar(cair, PRAZO_MS)
      return
    }
    desarmar()
    // Fechada de vez: ele não diz por quê. Uma sessão vencida responde 401, e `api` mostra a entrada.
    const vencida = await api('/api/estado').then(() => false, (e) => e.status === 401)
    if (!vencida && esta === fonte) armar(abrir, esperaDeContato(tentativa++))
  }
}

function cair() {
  avisar('contato', false)
  fonte?.close()
  armar(abrir, esperaDeContato(tentativa++))
}

/** A conexão pode morrer calada (o celular trocou de rede) e continuar parecendo aberta: de tempos em tempos, confere. */
async function conferir() {
  const esta = fonte
  if (!ligada || document.hidden || esta?.readyState !== EventSource.OPEN) return
  const novo = await api('/api/estado', { prazoMs: PRAZO_MS }).catch(() => undefined)
  if (esta !== fonte || !ligada) return
  if (!novo) return cair()
  if (essencia(novo) === ultimoEstado) return
  // Pode ser só o evento ainda a caminho. Se em 3 s ele não chegou, a conexão está morta.
  setTimeout(() => esta === fonte && ligada && essencia(novo) !== ultimoEstado && abrir(), 3_000)
}

export function ligarEventos() {
  if (ligada) return
  ligada = true
  abrir()
}

function dormir() {
  desarmar()
  clearTimeout(carencia)
  carencia = undefined
  fonte?.close()
  fonte = undefined
}

/** Para de ouvir o servidor de vez (sessão vencida). */
export function desligarEventos() {
  ligada = false
  dormir()
}

/** Tenta agora, sem esperar a próxima vez. Devolve se o contato voltou em até 5 s. */
export function tentarContato() {
  if (!ligada) return Promise.resolve(false)
  tentativa = 0
  abrir()
  return new Promise((pronto) => {
    const parar = ouvir('contato', (tem) => tem && terminar(true))
    const prazo = setTimeout(() => terminar(false), 5_000)
    function terminar(tem) {
      clearTimeout(prazo)
      parar()
      pronto(tem)
    }
  })
}

if (globalThis.document) {
  // Aba escondida há um minuto não precisa do servidor, que consulta o estado a cada segundo por aba aberta.
  // Na volta a conexão é sempre refeita: o celular corta a rede da aba escondida sem avisar.
  document.addEventListener('visibilitychange', () => {
    clearTimeout(sono)
    if (document.hidden) sono = setTimeout(dormir, 60_000)
    else void tentarContato()
  })
  addEventListener('online', () => document.hidden || void tentarContato())
  // Ao sair, o navegador pode guardar a página inteira para o botão de voltar, com a conexão aberta. Ele só abre seis por
  // servidor: cinco páginas guardadas assim travavam a seguinte.
  addEventListener('pagehide', dormir)
  addEventListener('pageshow', (e) => e.persisted && void tentarContato())
  setInterval(conferir, CONFERIR_MS)
}
