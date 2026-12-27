// A linha de palhetas: a situação em letras de célula fixa, que viram quando ela muda.
// Só a faixa de situação e a situação de cada linha de atividade usam. A letra fica em `data-c` e o CSS a
// desenha: para leitor de tela existe só o texto de verdade, num `span.so-leitor`.
import { celulas } from './lib.js'

const LETRAS = 'ABCDEFGHIJKLMNOPRSTUVZ'
const parado = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Uma linha de `colunas` palhetas.
 * `mostrar(texto, { dito, tom })`: `dito` é o que o leitor de tela lê (padrão: o texto); `tom: 'apagado'` ou 'ambar'.
 * A primeira vez aparece pronta; depois, só as letras que mudaram viram.
 */
export function linhaDePalhetas(colunas) {
  const no = document.createElement('span')
  no.className = 'palhetas'
  const leitor = Object.assign(document.createElement('span'), { className: 'so-leitor' })
  const linha = Object.assign(document.createElement('span'), { className: 'celulas' })
  linha.setAttribute('aria-hidden', 'true')
  const quadros = Array.from({ length: colunas }, () => linha.appendChild(Object.assign(document.createElement('span'), { className: 'celula' })))
  no.append(leitor, linha)
  const relogios = new Map()
  let usada = false

  function virar(quadro, letra, atraso) {
    clearTimeout(relogios.get(quadro))
    if ((quadro.dataset.c ?? '') === letra) return
    if (!usada || parado()) return void (quadro.dataset.c = letra)
    const passo = (c, resta) => {
      quadro.dataset.c = c
      quadro.animate([{ transform: 'rotateX(-88deg)', filter: 'brightness(0.5)' }, { transform: 'none', filter: 'none' }], { duration: 90, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
      if (resta) relogios.set(quadro, setTimeout(passo, 80, letra, false))
    }
    // Uma letra ao acaso no caminho, como no painel de verdade; a palheta que esvazia vai direto.
    relogios.set(quadro, setTimeout(passo, atraso, letra ? LETRAS[Math.floor(Math.random() * LETRAS.length)] : '', !!letra))
  }

  return {
    no,
    mostrar(texto, { dito = texto, tom } = {}) {
      if (leitor.textContent !== dito) leitor.textContent = dito
      if (tom) no.dataset.tom = tom
      else delete no.dataset.tom
      celulas(texto, colunas).forEach((letra, i) => virar(quadros[i], letra, i * 5))
      if (texto) usada = true
    },
  }
}
