// Quem um agente atende: busca na agenda, e a lista dos escolhidos. Usado por agente.js.
import { api } from '../api.js'
import { botao, campo, el, fraseDoErro, icone } from '../componentes.js'
import { plural } from '../lib.js'
import { mostrarEndereco, numerosDigitados, paraJid, porPessoa } from './agentes-lib.js'

const ESPERA_MS = 250
const DE_CADA_VEZ = 4
export const POUCOS = 5 // com mais escolhidos que isto, a lista começa recolhida
const LIMITE = 20 // quantos `GET /api/contatos` devolve

const quem = (nome, numero) => [el('span', { className: 'linha-titulo' }, nome), numero && el('span', { className: 'linha-texto' }, numero)]
const buscar = (texto) => api(`/api/contatos?${new URLSearchParams({ busca: texto })}`)
const sugerir = () => api('/api/contatos?sugestoes=1')

/** Quem é cada endereço. Só guarda o que a agenda do servidor respondeu nesta visita. */
export function agendaDaTela() {
  const pessoas = new Map() // jid → { nome, apelido, jids }
  const guardar = (pessoa) => pessoa.jids.forEach((jid) => pessoas.set(jid, pessoa))
  return {
    guardar,
    gemeos: (jid) => pessoas.get(jid)?.jids ?? [],
    /** O nome salvo na agenda ganha; o apelido é o contato que escolhe; sem nenhum, o número. */
    descrever(contato) {
      const p = pessoas.get(paraJid(contato))
      const numero = mostrarEndereco(p?.jids.find((j) => j.endsWith('@s.whatsapp.net')) ?? contato)
      const nome = p?.nome || p?.apelido
      return { nome: nome || numero, numero: !nome ? '' : p.nome ? numero : `${numero}, com o nome que a própria pessoa usa` }
    },
    /** Procura na agenda os que ainda não conhece. Quem não estiver lá, ou falhar, continua só com o número. */
    async conhecer(contatos) {
      const fila = [...new Set(contatos.map(paraJid))].filter((jid) => !pessoas.has(jid))
      const andar = async () => {
        for (let jid = fila.shift(); jid; jid = fila.shift()) {
          const achados = await buscar(jid.split('@')[0]).catch(() => undefined)
          if (achados) guardar(achados.find((p) => p.jids.includes(jid)) ?? { nome: null, apelido: null, jids: [jid] })
        }
      }
      await Promise.all(Array.from({ length: DE_CADA_VEZ }, andar))
    },
  }
}

/** `contatos()`: os escolhidos, como estão no agente. `aoMudar(lista)`: a lista nova. Devolve `{ no, desenhar(), focar(), procurando(), pendente() }`. */
export function seletorDeContatos({ contatos, agenda, aoMudar, aoDigitar }) {
  const escolhidos = el('div')
  const achados = el('ul', { className: 'lista', hidden: true })
  const dito = el('p', { className: 'nota', role: 'status' })
  const entrada = el('input', { type: 'search', autocomplete: 'off', enterKeyHint: 'search', oninput: agendar, onfocus: () => !entrada.value.trim() && achados.hidden && void mostrarSugestoes(), onkeydown: (e) => e.key === 'Enter' && (e.preventDefault(), procurar()) })
  const busca = campo({ rotulo: 'Procurar na agenda', ajuda: 'Nome ou número. Quem não está na agenda entra pelo número, com o código do país (55 no Brasil).', controle: entrada })
  let relogio
  let abertos = false // a lista recolhida foi aberta
  let pedido = 0

  /** O número escrito na busca que ainda não entrou na lista; vazio se não há. */
  const pendente = () => {
    const lidos = numerosDigitados(entrada.value.trim())
    return lidos.length && !temAlgum(lidos.map(paraJid)) ? entrada.value.trim() : ''
  }
  const temAlgum = (jids) => contatos().some((c) => jids.includes(paraJid(c)) || agenda.gemeos(paraJid(c)).some((j) => jids.includes(j)))

  function limpar() {
    pedido++
    clearTimeout(relogio)
    achados.replaceChildren()
    achados.hidden = true
  }
  function agendar() {
    limpar()
    aoDigitar()
    dito.textContent = ''
    if (entrada.value.trim()) relogio = setTimeout(procurar, ESPERA_MS)
    else void mostrarSugestoes()
  }

  /** Campo vazio: as conversas recentes, para o dono só tocar. `calado`: não troca o recado que está na tela. */
  async function mostrarSugestoes(calado = false) {
    const este = ++pedido
    const pessoas = await sugerir().catch(() => [])
    if (este !== pedido || entrada.value.trim()) return
    const novas = pessoas.filter((p) => !temAlgum(p.jids))
    achados.replaceChildren(...novas.map(linhaDeAchado))
    achados.hidden = !achados.firstChild
    if (!calado) dito.textContent = novas.length ? 'Sugestões das conversas recentes e da agenda. Escreva para procurar.' : ''
  }

  function acrescentar(jids, nome) {
    // O número diz mais que o LID a quem ler esta lista depois; o servidor reconhece a pessoa pelos dois.
    aoMudar([...contatos(), jids.find((j) => j.endsWith('@s.whatsapp.net')) ?? jids[0]])
    entrada.value = ''
    limpar()
    desenhar()
    dito.textContent = `${nome} entrou na lista.`
    entrada.focus()
    void mostrarSugestoes(true)
  }

  function linhaDeAchado(pessoa) {
    agenda.guardar(pessoa)
    const { nome, numero } = agenda.descrever(pessoa.jids[0])
    const ja = temAlgum(pessoa.jids)
    const miolo = [...quem(nome, numero), el('span', { className: 'achado-acao' }, ja ? 'Já está na lista' : 'Acrescentar')]
    return el('li', {}, ja ? el('div', { className: 'achado' }, miolo) : el('button', { type: 'button', className: 'achado', onclick: () => acrescentar(pessoa.jids, nome) }, miolo))
  }

  async function procurar() {
    clearTimeout(relogio)
    const texto = entrada.value.trim()
    const digitos = texto.replace(/\D/g, '')
    if (!texto) return
    const este = ++pedido
    if (texto.length < 2 && digitos.length < 4) return void (dito.textContent = 'Escreva pelo menos duas letras.')
    try {
      const pessoas = await buscar(texto)
      if (este !== pedido) return
      const conhecidos = pessoas.flatMap((p) => p.jids)
      const novos = numerosDigitados(texto).map((n) => `${n}@s.whatsapp.net`).filter((jid) => !conhecidos.includes(jid))
      achados.replaceChildren(...pessoas.map(linhaDeAchado), ...novos.map((jid) => linhaDeAchado({ nome: null, apelido: null, jids: [jid] })))
      achados.hidden = !achados.firstChild
      if (pessoas.length >= LIMITE) dito.textContent = `Só os ${LIMITE} primeiros aparecem. Escreva mais para achar os outros.`
      else if (pessoas.length) dito.textContent = plural(pessoas.length, 'contato encontrado', 'contatos encontrados')
      else if (novos.length) dito.textContent = 'Este número não está na agenda. Confira o código do país antes de acrescentar.'
      else dito.textContent = `Ninguém na agenda com "${texto}". Você pode acrescentar pelo número, com o código do país.`
    } catch (e) {
      if (este === pedido) dito.textContent = fraseDoErro(e)
    }
  }

  /** Tira a pessoa inteira: todos os endereços dela que estão na lista. */
  function tirar(dela, i) {
    const { nome } = agenda.descrever(dela[0])
    aoMudar(contatos().filter((c) => !dela.includes(c)))
    desenhar()
    dito.textContent = `${nome} saiu da lista.`
    const botoes = escolhidos.querySelectorAll('button')
    ;(botoes[Math.min(i, botoes.length - 1)] ?? entrada).focus()
  }

  /** Os nomes de uma lista comprida só são procurados quando alguém vai olhar. */
  async function ontoggle(e) {
    if (abertos === e.target.open) return
    abertos = e.target.open
    if (!abertos) return
    await agenda.conhecer(contatos())
    if (escolhidos.isConnected && !escolhidos.querySelector('li button:focus')) desenhar()
  }

  function desenhar() {
    const noTitulo = document.activeElement?.closest('.recolhe') && escolhidos.contains(document.activeElement)
    const lista = contatos()
    if (!lista.length) return escolhidos.replaceChildren()
    // Uma linha por pessoa: o número e o LID do mesmo contato estão os dois na lista, e são um só para quem lê.
    const pessoas = porPessoa(lista, agenda.gemeos)
    const ul = el('ul', { className: 'lista' }, pessoas.map((dela, i) => {
      const { nome, numero } = agenda.descrever(dela[0])
      const sai = botao('Tirar', () => tirar(dela, i), { discreto: true })
      sai.setAttribute('aria-label', `Tirar ${nome}`)
      return el('li', { className: 'achado' }, quem(nome, numero), sai)
    }))
    const quantos = plural(pessoas.length, 'contato escolhido', 'contatos escolhidos')
    escolhidos.replaceChildren(
      ...(pessoas.length > POUCOS
        ? [el('details', { open: abertos, ontoggle }, el('summary', { className: 'recolhe' }, quantos, icone('seta')), ul)]
        : [el('p', { className: 'nota' }, quantos), ul]),
    )
    if (noTitulo) escolhidos.querySelector('.recolhe')?.focus()
  }
  desenhar()
  const no = el('div', { className: 'seletor' }, busca.no, dito, achados, escolhidos)
  // Setas andam entre o campo e os achados, como em toda busca.
  no.addEventListener('keydown', (e) => {
    const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    const paradas = [entrada, ...achados.querySelectorAll('button')]
    const proxima = passo && paradas.includes(document.activeElement) && paradas[paradas.indexOf(document.activeElement) + passo]
    if (!proxima) return
    e.preventDefault()
    proxima.focus()
  })
  return { no, desenhar, focar: () => entrada.focus(), procurando: () => entrada.value.trim(), pendente }
}
