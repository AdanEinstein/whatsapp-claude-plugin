// Uma conexão só com /api/eventos para a página inteira, que volta sozinha quando cai.
import { api } from './api.js'
import { esperaDeContato } from './lib.js'

const ouvintes = new Map() // tipo do evento → funções
let fonte
let tentativa = 0
let relogio
let carencia
let escondidaDesde = 0
let ligada = false

const avisar = (tipo, dado) => {
  for (const faz of ouvintes.get(tipo) ?? []) faz(dado)
}
const receber = (e) => avisar(e.type, JSON.parse(e.data))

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
  return () => void ouvintes.get(tipo).delete(faz)
}

function abrir() {
  clearTimeout(relogio)
  fonte?.close()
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

/** Para de ouvir o servidor (na saída e na sessão vencida). */
export function desligarEventos() {
  ligada = false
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
  // O celular corta a rede de aba escondida sem avisar: na volta, conexão velha é trocada.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) escondidaDesde = Date.now()
    else if (Date.now() - escondidaDesde > 30_000 || fonte?.readyState !== EventSource.OPEN) tentarContato()
  })
  addEventListener('online', tentarContato)
}
