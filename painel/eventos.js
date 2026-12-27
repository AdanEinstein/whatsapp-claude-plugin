// Uma conexão só com /api/eventos para a página inteira, que volta sozinha quando cai.
import { api } from './api.js'
import { esperaDeContato } from './lib.js'

const ouvintes = new Map([['qr', new Set()]]) // tipo do evento → funções
let ultimoQr // o servidor só manda o QR quando ele muda: a tela que abre depois precisa do que já chegou
let fonte
let tentativa = 0
let relogio
let carencia
let sono
let ligada = false

const avisar = (tipo, dado) => {
  for (const faz of ouvintes.get(tipo) ?? []) faz(dado)
}
const receber = (e) => {
  const dado = JSON.parse(e.data)
  if (e.type === 'qr') ultimoQr = dado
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
  clearTimeout(relogio)
  fonte?.close()
  ultimoQr = undefined
  fonte = new EventSource('/api/eventos')
  for (const tipo of ouvintes.keys()) if (tipo !== 'contato') fonte.addEventListener(tipo, receber)
  fonte.onopen = () => {
    tentativa = 0
    clearTimeout(carencia)
    carencia = undefined
    avisar('contato', true)
  }
  const esta = fonte
  fonte.onerror = async () => {
    // Uma queda de um instante não merece alarde: só avisa se não voltar logo.
    carencia ??= setTimeout(() => avisar('contato', false), 1_500)
    if (esta.readyState !== EventSource.CLOSED) return // o navegador está tentando de novo
    // Fechada de vez: ele não diz por quê. Uma sessão vencida responde 401, e `api` mostra a entrada.
    const vencida = await api('/api/estado').then(() => false, (e) => e.status === 401)
    if (vencida || esta !== fonte) return
    relogio = setTimeout(abrir, esperaDeContato(tentativa++))
  }
}

export function ligarEventos() {
  if (ligada) return
  ligada = true
  abrir()
}

/** Para de ouvir o servidor de vez (sessão vencida). */
export function desligarEventos() {
  ligada = false
  dormir()
}

function dormir() {
  clearTimeout(relogio)
  clearTimeout(carencia)
  carencia = undefined
  fonte?.close()
  fonte = undefined
}

/** Tenta agora, sem esperar a próxima vez. */
export function tentarContato() {
  if (!ligada) return
  tentativa = 0
  abrir()
}

if (globalThis.document) {
  // Aba escondida há um minuto não precisa do servidor, que consulta o estado a cada segundo por aba aberta.
  // E o celular corta a rede dela sem avisar: na volta, a conexão é refeita.
  document.addEventListener('visibilitychange', () => {
    clearTimeout(sono)
    if (document.hidden) sono = setTimeout(dormir, 60_000)
    else if (fonte?.readyState !== EventSource.OPEN) tentarContato()
  })
  addEventListener('online', tentarContato)
}
