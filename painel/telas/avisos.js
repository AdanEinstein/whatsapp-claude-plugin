// Avisos e lembranças: o que os agentes devem saber, até quando e para quem. Guardar é a tarefa da tela; a lista vem abaixo.
// O servidor grava a lista inteira de uma vez, e o chat de configuração mexe na mesma lista: toda gravação relê antes.
import { api, ErroDaApi } from '../api.js'
import { botao, campo, confirmacao, el, esqueleto, falha, focar, fraseDoErro, icone, opcao, recado, trocar, vazio } from '../componentes.js'
import { aindaVale, ATALHOS, emOrdem, endereco, escopoPorExtenso, igual, MAX_AVISOS, MAX_ENDERECOS, MAX_TEXTO, mesmoRelogio, montar, novoId, pessoa, pessoasDe, recadoDeGuardado, somarMinutos, validadePorExtenso, validar } from './avisos-lib.js'

const CONFERIR_MS = 15_000 // aviso que vence com a tela aberta sai dela
const ESPERA_NOMES_MS = 1_000 // a lista não espera a agenda mais do que isto
const ESPERA_BUSCA_MS = 300
const LEITURA_MS = 1_000 // toque duplo não responde a uma pergunta que ninguém leu
const MOSTRAR = 8 // contatos achados de uma vez

// Sobrevivem à saída da tela: um toque em "Início" por engano não pode custar o que o dono escreveu.
const conhecidos = new Map() // endereço → contato da agenda
let pendentes = {} // { novo, edicao: { aviso, rascunho } }
let fila = Promise.resolve() // uma gravação por vez, também entre uma visita e outra
let formularios = 0
const VAZIO = { texto: '', expira: '', para: { agentes: [], contatos: [] } }

const trocarTexto = (no, texto) => no.textContent === texto || (no.textContent = texto) // reescrever igual desfaz a seleção do dono
/** O dono ainda está em `no`? Quem já foi mexer em outro lugar não é puxado de volta quando a gravação termina. */
const estaEm = (no) => document.activeElement === document.body || no.contains(document.activeElement)
/** Põe o recado e o deixa à vista. */
function dizer(resposta, tom, oQue) {
  resposta[tom](oQue)
  if (estaEm(resposta.no.closest('li, form') ?? resposta.no)) resposta.no.scrollIntoView({ block: 'nearest' })
}
// Com data de verdade, como a ajuda do campo pede.
const EXEMPLOS = [
  ['Exemplo de aviso com prazo', (agora) => {
    const amanha = somarMinutos(agora, 24 * 60).slice(0, 10)
    const [, mes, dia] = amanha.split('-')
    return { texto: `Dia ${dia}/${mes} estou em reunião até as 15h.`, expira: `${amanha}T15:00` }
  }],
  ['Exemplo de lembrança, sem prazo', () => ({ texto: 'Não faço entrega aos domingos.', expira: '' })],
]
const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Busca na agenda: digite, toque no nome. `aoEscolher(contato)` devolve a frase do que houve. */
function buscaDeContato({ aoEscolher, aoDigitar, jaEscolhido }) {
  const entrada = el('input', { type: 'search', autocomplete: 'off', enterKeyHint: 'search' })
  const c = campo({ rotulo: 'Procurar na agenda', ajuda: 'Pelo nome ou pelo número.', controle: entrada })
  const achados = el('ul', { className: 'lista aviso-achados' })
  const situacao = el('p', { className: 'nota', role: 'status' })
  let espera
  let vez = 0

  const dizer = (texto) => (situacao.textContent = texto)
  function limpar() {
    clearTimeout(espera)
    vez++
    achados.replaceChildren()
    dizer('')
  }
  function linhaDe(contato) {
    const { titulo, detalhe } = pessoa(contato)
    const no = el('button', { type: 'button', className: 'achado', onclick: () => escolher(contato) }, el('span', { className: 'linha-titulo' }, titulo), detalhe && el('span', { className: 'linha-texto' }, detalhe))
    return el('li', {}, no)
  }
  /** Campo vazio: as conversas recentes, para o dono só tocar. `calado`: não troca o recado que está na tela. */
  async function sugerir(calado = false) {
    const esta = ++vez
    const contatos = await api('/api/contatos?sugestoes=1').catch(() => [])
    if (esta !== vez || entrada.value.trim()) return
    const novos = contatos.filter((contato) => !jaEscolhido(contato)).slice(0, MOSTRAR)
    achados.replaceChildren(...novos.map(linhaDe))
    if (!calado) dizer(novos.length ? 'Sugestões das conversas recentes e da agenda. Escreva para procurar.' : '')
  }
  function mostrar(contatos, dito) {
    const novos = contatos.filter((contato) => !jaEscolhido(contato))
    achados.replaceChildren(
      ...novos.slice(0, MOSTRAR).map(linhaDe),
    )
    if (novos.length > MOSTRAR) dizer(`Mostrando ${MOSTRAR}. Escreva mais do nome para achar os outros.`)
    else if (novos.length) dizer(novos.length === 1 ? '1 contato achado.' : `${novos.length} contatos achados.`)
    else if (contatos.length) dizer('Esse contato já está escolhido.')
    else dizer(/^[\d\s()+-]+$/.test(dito) ? 'Nenhum contato com esse número. Escreva pelo menos 4 algarismos seguidos.' : 'Nenhum contato com esse nome. Tente só uma parte, ou o número.')
  }
  function escolher(contato) {
    const dito = aoEscolher(contato)
    entrada.value = ''
    limpar()
    dizer(dito)
    entrada.focus()
    void sugerir(true)
  }
  async function procurar(dito) {
    const esta = ++vez
    const demora = setTimeout(() => esta === vez && dizer('Procurando…'), 300)
    try {
      const contatos = await api(`/api/contatos?busca=${encodeURIComponent(dito)}`)
      if (esta === vez) mostrar(contatos, dito)
    } catch (e) {
      if (esta !== vez) return
      achados.replaceChildren()
      dizer(fraseDoErro(e))
    } finally {
      clearTimeout(demora)
    }
  }
  entrada.addEventListener('input', () => {
    const dito = entrada.value.trim()
    aoDigitar()
    clearTimeout(espera)
    vez++
    if (!dito) return limpar(), void sugerir()
    if (dito.length < 2) return limpar()
    espera = setTimeout(() => procurar(dito), ESPERA_BUSCA_MS)
  })
  entrada.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return
    e.preventDefault() // Enter aqui procura, ou escolhe o único achado; não guarda o aviso
    const unico = achados.children.length === 1 && achados.querySelector('button')
    if (unico) return unico.click()
    clearTimeout(espera)
    const dito = entrada.value.trim()
    if (dito.length >= 2) void procurar(dito)
  })
  entrada.addEventListener('focus', () => !entrada.value.trim() && !achados.firstChild && void sugerir())
  const no = el('div', { className: 'aviso-busca' }, c.no, situacao, achados)
  // Setas andam entre o campo e os achados, como em toda busca.
  no.addEventListener('keydown', (e) => {
    const passo = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!passo) return
    const paradas = [entrada, ...achados.querySelectorAll('button')]
    const proxima = paradas[paradas.indexOf(document.activeElement) + passo]
    if (!proxima) return
    e.preventDefault()
    proxima.focus()
  })
  return {
    no,
    entrada,
    limpar() {
      entrada.value = ''
      limpar()
    },
  }
}

export const tela = {
  rota: 'avisos',
  titulo: 'Avisos e lembranças',
  folha: true,
  tarefas: () => [{ ordem: 200, titulo: 'Guardar um aviso', texto: 'O que os agentes devem saber, até quando e para quem.', href: '#/avisos' }],
  abrir(raiz, { estado, ouvir }) {
    let avisos // a lista do servidor; `undefined` = ainda não veio
    let agentes // [{ nome, ativo }]; `undefined` = não deu para saber
    let relogio = { agora: estado.agora, em: Date.now() }
    let outroFuso = !mesmoRelogio(estado.agora, new Date(relogio.em))
    let fechada = false
    let desenhada = false
    let editando // a linha com o formulário aberto
    let naoCarregou = false
    let lidaEm = 0
    let modoAutonomo = estado.modoAutonomo
    let tirado // o lugar do último aviso tirado, com "Desfazer"
    const semContato = new Set() // endereços que não estão na agenda: não adianta perguntar de novo
    const linhas = new Map() // id → linha

    const agora = () => somarMinutos(relogio.agora, Math.floor((Date.now() - relogio.em) / 60_000))
    const validade = (expira) => validadePorExtenso(expira, agora()) + (expira && outroFuso ? ', no horário do servidor' : '')
    const dizerPrazo = (expira) => (expira ? `Vale ${validade(expira)}` : 'Sem prazo')
    const nomesDe = (contatos) => pessoasDe(contatos, conhecidos).map((p) => p.nomeNaFrase)
    const dizerEscopoDe = ({ agentes: nomes, contatos }) => escopoPorExtenso(nomes, nomesDe(contatos), agentes)

    const guardado = (feito, { expira }) => recadoDeGuardado(feito, expira && validade(expira), { modoAutonomo, agentes })

    // ---- Servidor ----

    async function lerRelogio() {
      const { agora: hora } = await api('/api/estado')
      relogio = { agora: hora, em: Date.now() }
      outroFuso = !mesmoRelogio(hora)
    }
    /** Sem a lista de agentes ainda dá para guardar para todos. */
    async function lerAgentes() {
      agentes = await api('/api/agentes').then((r) => r.agentes, () => agentes)
    }
    const guardarContato = (contato) => contato.jids.forEach((jid) => conhecidos.set(jid, contato))
    /** Acha na agenda o nome de cada endereço gravado. O que falhar fica com o número, e a próxima leitura tenta de novo. */
    async function lerNomes(lista) {
      const faltam = [...new Set(lista.flatMap((a) => a.para.contatos.map(endereco)))].filter((jid) => !conhecidos.has(jid) && !semContato.has(jid))
      const levar = async () => {
        for (let jid; (jid = faltam.pop()); ) {
          if (conhecidos.has(jid)) continue // veio com o outro endereço da mesma pessoa
          const achados = await api(`/api/contatos?busca=${encodeURIComponent(jid.split('@')[0])}`).catch(() => undefined)
          const contato = achados?.find((c) => c.jids.includes(jid))
          if (contato) guardarContato(contato)
          else if (achados) semContato.add(jid)
        }
      }
      await Promise.all([levar(), levar(), levar(), levar()])
    }

    /**
     * Relê a lista, aplica `mudar(lista)` e grava. `mudar` devolve a lista nova, ou nada se não há o que mudar.
     * Uma gravação por vez: duas juntas partiriam da mesma lista, e uma apagaria a outra.
     */
    function gravar(mudar) {
      const vez = fila.then(async () => {
        const [lida] = await Promise.all([api('/api/avisos'), lerRelogio()])
        avisos = lida.avisos
        const nova = mudar(avisos)
        if (nova) avisos = (await api('/api/avisos', { metodo: 'PUT', corpo: { avisos: nova } })).avisos
        return avisos
      })
      fila = vez.catch(() => {})
      return vez
    }

    // ---- Formulário, o mesmo para guardar e para editar ----

    /** `aviso`: o que está sendo editado; sem ele, o formulário guarda um novo. `antes`: o rascunho de uma visita anterior. */
    function formulario({ aviso, antes, aoSalvar, aoCancelar }) {
      const comeco = antes ?? (aviso ? { ...aviso, agentes: aviso.para.agentes, contatos: aviso.para.contatos, soAgentes: aviso.para.agentes.length > 0, soContatos: aviso.para.contatos.length > 0 } : { texto: '', expira: '', agentes: [], contatos: [], id: novoId() })
      // As versões que o dono conhece: a que ele abriu, as que enviou e as de fora que a tela mostrou. O servidor estar noutra
      // é mudança de fora, e a tela pergunta antes de gravar. Vai sempre o que está no formulário, inteiro: juntar partes das duas
      // versões poderia fazer um aviso valer para mais gente do que o dono viu. A lista acompanha o rascunho até a próxima visita.
      const versoes = antes?.versoes ?? (aviso ? [aviso] : [])
      let saiu = false // o dono já soube que o aviso em edição foi tirado por fora
      let lerAte = 0 // até quando um toque ainda é o mesmo que trouxe a pergunta
      let avisado = false // o dono já soube que o aviso novo que ele emendou estava guardado
      let faltaData = !!antes?.incompleta // a data ficou pela metade na visita anterior, e o campo não a guarda
      let { id, contatos, agentes: marcados } = comeco
      let atalho = comeco.expira || faltaData ? undefined : 'nunca'
      const grupo = `escopo-${++formularios}`

      // Texto
      const texto = campo({
        rotulo: 'O que os agentes devem saber',
        ajuda: 'Em vez de “hoje” ou “amanhã”, escreva a data.',
        controle: el('textarea', { rows: 2, value: comeco.texto }),
      })
      const conta = el('span', { className: 'nota aviso-conta', id: `${texto.controle.id}-conta` })
      texto.controle.setAttribute('aria-describedby', `${texto.controle.getAttribute('aria-describedby')} ${conta.id}`)
      texto.no.classList.add('aviso-campo-texto')
      texto.no.append(conta)
      const contar = () => {
        const tamanho = texto.controle.value.trim().length
        conta.classList.toggle('aviso-passou', tamanho > MAX_TEXTO)
        conta.textContent = tamanho > MAX_TEXTO ? `${tamanho - MAX_TEXTO} a mais` : `${tamanho} de ${MAX_TEXTO}`
      }

      // Validade
      const expira = campo({ rotulo: 'Até quando vale', controle: el('input', { type: 'datetime-local', max: '9999-12-31T23:59', value: comeco.expira }) })
      const botoes = Object.entries({ hora: 'Por 1 hora', dia: 'Fim do dia', nunca: 'Sem prazo' }).map(([nome, rotulo]) => {
        const no = botao(rotulo, () => usarAtalho(nome))
        no.dataset.atalho = nome
        return no
      })
      const eco = el('p', { className: 'nota', 'aria-live': 'polite' })
      expira.controle.before(el('div', { className: 'aviso-atalhos', role: 'group', 'aria-label': 'Atalhos da validade' }, botoes))
      // A hora muda a cada minuto: fora da região viva, para o leitor de tela não falar sozinho.
      const horaDeLa = el('p', { className: 'nota' })
      expira.controle.after(eco, horaDeLa)
      function dizerValidade() {
        const { value, validity } = expira.controle
        const metade = validity.badInput || faltaData
        const base = metade
          ? 'Falta completar o dia ou a hora.'
          : !value
            ? 'Sem prazo: fica guardado até você tirar.'
            : aindaVale(value, agora())
              ? `Vale ${validadePorExtenso(value.slice(0, 16), agora())}.`
              : 'Esse horário já passou.'
        eco.hidden = expira.controle.hasAttribute('aria-invalid')
        trocarTexto(eco, base)
        horaDeLa.hidden = !outroFuso || (!value && !metade)
        trocarTexto(horaDeLa, `A hora é a do servidor, onde agora são ${agora().slice(11)}.`)
        const ativo = metade ? undefined : value ? atalho : 'nunca'
        for (const no of botoes) no.setAttribute('aria-pressed', String(no.dataset.atalho === ativo))
      }
      function usarAtalho(nome) {
        atalho = nome
        faltaData = false
        expira.erro('')
        expira.controle.value = '' // apaga também o que ficou pela metade
        expira.controle.value = ATALHOS[nome](agora())
        dizerValidade()
      }

      // Para quem
      const resumo = el('span', { className: 'nota' })
      const erroAgentes = el('p', { className: 'campo-erro', role: 'status', id: `${grupo}-erro-agentes` })
      const erroContatos = el('p', { className: 'campo-erro', role: 'status', id: `${grupo}-erro-contatos` })
      const caixas = el('div')
      const escolhidos = el('ul', { className: 'lista aviso-escolhidos' })
      const dentroContatos = el('div', { className: 'aviso-dentro' })
      const mostrarErro = (no, dito) => no.replaceChildren(...(dito ? [icone('atencao'), dito] : []))

      const alternar = (todos, alguns, dentro, erro) => {
        const mudar = () => {
          dentro.hidden = !alguns.controle.checked
          erro('')
          dizerEscopo()
        }
        for (const o of [todos, alguns]) o.controle.addEventListener('change', mudar)
        return mudar
      }
      const todosAgentes = opcao({ tipo: 'radio', nome: `${grupo}-agentes`, rotulo: 'Todos os agentes', marcada: !comeco.soAgentes })
      const algunsAgentes = opcao({ tipo: 'radio', nome: `${grupo}-agentes`, rotulo: 'Só alguns agentes', marcada: !!comeco.soAgentes })
      const todasConversas = opcao({ tipo: 'radio', nome: `${grupo}-conversas`, rotulo: 'Todas as conversas', marcada: !comeco.soContatos })
      const algumasConversas = opcao({ tipo: 'radio', nome: `${grupo}-conversas`, rotulo: 'Só com certos contatos', marcada: !!comeco.soContatos })

      const semAgentes = el('span', { className: 'opcao-texto' }, 'você ainda não criou nenhum')
      algunsAgentes.no.lastChild.append(semAgentes)

      function desenharAgentes() {
        const nomes = agentes?.map((a) => a.nome) ?? []
        const sumidos = marcados.filter((nome) => !nomes.includes(nome))
        const caixa = (nome, detalhe) =>
          opcao({
            tipo: 'checkbox',
            rotulo: nome,
            texto: detalhe,
            marcada: marcados.includes(nome),
            aoMudar(sim) {
              marcados = sim ? [...marcados, nome] : marcados.filter((n) => n !== nome)
              mostrarErro(erroAgentes, '')
              dizerEscopo()
            },
          }).no
        // Sem nenhum agente não há o que marcar: guardar para todos vale para os que forem criados.
        algunsAgentes.controle.disabled = agentes?.length === 0 && !sumidos.length
        semAgentes.hidden = !algunsAgentes.controle.disabled
        const emUso = caixas.contains(document.activeElement) ? (document.activeElement.closest('.opcao')?.textContent ?? '') : undefined
        caixas.replaceChildren(...[
          !agentes && el('p', { className: 'nota' }, 'A lista de agentes não carregou.'),
          !agentes && botao('Carregar os agentes', async () => {
            await lerAgentes()
            for (const f of [novo, editando?.formulario]) f?.agentesChegaram()
            mostrarErro(erroAgentes, agentes ? '' : 'Ainda não deu para carregar. Tente de novo em instantes.')
          }, { ocupado: 'Carregando…' }),
          ...(agentes ?? []).map((a) => caixa(a.nome, !a.ativo && 'desligado')),
          ...sumidos.map((nome) => caixa(nome, agentes && 'não existe mais')),
        ].filter(Boolean))
        // Redesenhar tira o foco de quem estava aqui: volta para a mesma caixa, ou para a primeira parada.
        if (emUso === undefined) return
        const paradas = [...caixas.querySelectorAll('input, button')]
        ;(paradas.find((p) => p.closest('.opcao')?.textContent === emUso) ?? paradas[0] ?? todosAgentes.controle).focus()
      }

      const busca = buscaDeContato({
        aoDigitar: () => erroDosContatos(''),
        jaEscolhido: (contato) => contato.jids.some((jid) => contatos.some((dito) => endereco(dito) === jid)),
        aoEscolher(contato) {
          const { titulo } = pessoa(contato)
          if (contatos.length + contato.jids.length > MAX_ENDERECOS) return `${titulo} não coube: este aviso já tem o máximo de contatos. Guarde outro aviso para os demais.`
          guardarContato(contato)
          contatos = [...contatos, ...contato.jids]
          erroDosContatos('')
          desenharContatos()
          return `${titulo} entrou na lista.`
        },
      })
      function desenharContatos() {
        const pessoas = pessoasDe(contatos, conhecidos)
        escolhidos.hidden = !pessoas.length
        escolhidos.replaceChildren(
          ...pessoas.map(({ titulo, detalhe, jids }, i) => {
            const tirar = botao('Tirar', () => {
              contatos = contatos.filter((jid) => !jids.includes(jid))
              desenharContatos()
              ;(escolhidos.querySelectorAll('button')[Math.min(i, pessoas.length - 2)] ?? busca.entrada).focus()
            }, { discreto: true })
            tirar.setAttribute('aria-label', `Tirar ${titulo} deste aviso`)
            return el('li', { className: 'achado' }, el('span', { className: 'linha-titulo' }, titulo), detalhe && el('span', { className: 'linha-texto' }, detalhe), tirar)
          }),
        )
        dizerEscopo()
      }
      function erroDosContatos(dito) {
        mostrarErro(erroContatos, dito)
        if (dito) busca.entrada.setAttribute('aria-invalid', 'true')
        else busca.entrada.removeAttribute('aria-invalid')
      }
      busca.entrada.setAttribute('aria-describedby', `${busca.entrada.getAttribute('aria-describedby')} ${erroContatos.id}`)
      dentroContatos.append(escolhidos, erroContatos, busca.no)
      const dentroAgentes = el('div', { className: 'aviso-dentro' }, caixas, erroAgentes)

      function dizerEscopo() {
        const a = algunsAgentes.controle.checked
        const c = algumasConversas.controle.checked
        trocarTexto(resumo, (a && !marcados.length) || (c && !contatos.length) ? 'Falta escolher.' : dizerEscopoDe({ agentes: a ? marcados : [], contatos: c ? contatos : [] }))
      }
      const paraQuem = el(
        'details',
        { className: 'aviso-escopo' },
        el('summary', {}, el('span', {}, 'Para quem serve'), resumo, icone('seta')),
        el('div', { className: 'aviso-filtros' },
          el('fieldset', { 'aria-describedby': erroAgentes.id }, el('legend', {}, 'Quais agentes sabem disto'), todosAgentes.no, algunsAgentes.no, dentroAgentes),
          el('fieldset', { 'aria-describedby': erroContatos.id }, el('legend', {}, 'Em quais conversas eles usam'), todasConversas.no, algumasConversas.no, dentroContatos)),
      )
      const mudarAgentes = alternar(todosAgentes, algunsAgentes, dentroAgentes, (dito) => mostrarErro(erroAgentes, dito))
      const mudarContatos = alternar(todasConversas, algumasConversas, dentroContatos, erroDosContatos)

      // Enviar
      const rascunho = () => ({
        texto: texto.controle.value.trim(),
        expira: expira.controle.value.slice(0, 16),
        incompleta: expira.controle.validity.badInput || faltaData,
        soAgentes: algunsAgentes.controle.checked,
        agentes: marcados,
        soContatos: algumasConversas.controle.checked,
        contatos,
      })
      const mudou = () => {
        const r = rascunho()
        return r.incompleta || [aviso ?? VAZIO, ...versoes].some((v) => !igual(montar(r, id), v))
      }
      /** Mostra os erros junto dos campos e leva o foco ao primeiro. Devolve se havia algum. */
      function mostrarErros(erros) {
        texto.erro(erros.texto)
        expira.erro(erros.expira)
        // O erro já diz o que o eco diria.
        eco.hidden = !!erros.expira
        mostrarErro(erroAgentes, erros.agentes)
        erroDosContatos(erros.contatos)
        if (erros.agentes || erros.contatos) paraQuem.open = true
        const primeiro = erros.texto ? texto.controle : erros.expira ? expira.controle : erros.agentes ? (caixas.querySelector('input') ?? algunsAgentes.controle) : erros.contatos ? busca.entrada : undefined
        primeiro?.focus()
        return !!primeiro
      }

      const resposta = recado()
      const enviar = botao(aviso ? 'Salvar' : 'Guardar', guardar, { principal: true, ocupado: aviso ? 'Salvando…' : 'Guardando…' })
      enviar.type = 'submit'

      /** A mudança na lista relida, ou a recusa com o que fazer. */
      function mudar(lista, item) {
        const atual = lista.find((a) => a.id === id)
        if (atual && igual(atual, item)) return // já está lá: a resposta de antes se perdeu, ou nada mudou
        if (aviso && !atual && !saiu) {
          saiu = true
          versoes.length = 0
          throw new ErroDaApi(409, 'Este aviso foi tirado ou venceu enquanto você editava. Para guardar como novo, toque em Salvar outra vez.')
        }
        if (atual && !versoes.some((v) => igual(v, atual))) {
          if (!fechada) {
            versoes.push(atual) // só conta como vista se a tela ainda está aberta para mostrar
            avisado = true
            lerAte = Date.now() + LEITURA_MS
          }
          throw new ErroDaApi(409, `Este aviso mudou em outro lugar enquanto você escrevia. Lá está assim: “${atual.texto}” ${dizerPrazo(atual.expira)}. ${dizerEscopoDe(atual.para)}. Para trocar por tudo o que está neste formulário, toque em ${aviso ? 'Salvar' : 'Guardar'} outra vez.`)
        }
        if (atual && !aviso && !avisado) {
          avisado = true
          throw new ErroDaApi(409, `O que você escreveu antes já estava guardado: “${atual.texto}” Para trocar pelo que está aqui agora, toque em Guardar outra vez.`)
        }
        if (!atual && lista.length >= MAX_AVISOS) throw new ErroDaApi(409, `Já há ${MAX_AVISOS} avisos guardados. Tire um da lista e tente de novo: o que você escreveu continua aqui.`)
        versoes.push(item) // sem resposta, este pedido pode ter valido ou não
        return atual ? lista.map((a) => (a === atual ? item : a)) : [...lista, item]
      }
      async function guardar() {
        if (Date.now() < lerAte) return
        resposta.limpar()
        const r = rascunho()
        if (mostrarErros(validar(r, agora(), agentes?.map((a) => a.nome)))) return
        // Enquanto grava, nada muda no formulário: o que entrasse agora não iria no pedido e se perderia na volta.
        if (campos.contains(document.activeElement)) enviar.focus({ preventScroll: true })
        campos.inert = true
        cancelar?.setAttribute('aria-disabled', 'true')
        let erros
        try {
          const lista = await gravar((atuais) => {
            erros = validar(r, agora()) // com o relógio do servidor relido
            return Object.keys(erros).length ? undefined : mudar(atuais, montar(r, id))
          })
          if (fechada) return
          campos.inert = false
          if (mostrarErros(erros)) return
          const salvo = lista.find((a) => a.id === id)
          if (salvo) concluir(salvo)
          else mostrarErros({ expira: 'Esse horário passou antes de o servidor guardar. Escolha outro.' })
        } catch (e) {
          if (fechada) return
          pintar()
          dizer(resposta, 'erro', e)
        } finally {
          campos.inert = false
          cancelar?.removeAttribute('aria-disabled')
        }
      }
      function concluir(salvo) {
        if (!aviso) limpar()
        aoSalvar(salvo)
      }
      function limpar() {
        id = novoId()
        versoes.length = 0
        avisado = false
        busca.limpar()
        preencher({ texto: '', expira: '', agentes: [], contatos: [] })
        paraQuem.open = false
      }
      function preencher(r) {
        texto.controle.value = r.texto
        ;({ contatos, agentes: marcados } = r)
        for (const [todos, alguns, so] of [[todosAgentes, algunsAgentes, r.soAgentes], [todasConversas, algumasConversas, r.soContatos]]) (so ? alguns : todos).controle.checked = true
        usarAtalho('nunca') // limpa a data, inclusive a que ficou pela metade
        expira.controle.value = r.expira
        if (r.expira) atalho = undefined
        desenharTudo()
      }
      function desenharTudo() {
        contar()
        dizerValidade()
        desenharAgentes()
        desenharContatos()
        mudarAgentes()
        mudarContatos()
      }

      texto.controle.addEventListener('input', () => {
        contar()
        if (texto.controle.hasAttribute('aria-invalid') && !validar(rascunho(), agora()).texto) texto.erro('')
        if (resposta.no.dataset.tom) resposta.limpar()
      })
      expira.controle.addEventListener('input', () => {
        atalho = undefined
        faltaData = false
        expira.erro('')
        dizerValidade()
      })
      // Data pela metade não gera `input`: sem isto a tela diria "sem prazo" com o dia já digitado.
      expira.controle.addEventListener('keyup', dizerValidade)
      expira.controle.addEventListener('blur', () => {
        const { value } = expira.controle
        if (value && !aindaVale(value, agora())) expira.erro(validar(rascunho(), agora()).expira)
        dizerValidade()
      })
      const campos = el('div', { className: 'aviso-campos' }, texto.no, expira.no, paraQuem)
      const cancelar = aoCancelar && botao('Cancelar', aoCancelar)
      const no = el(
        'form',
        { className: 'aviso-formulario', noValidate: true, onsubmit: (e) => e.preventDefault() },
        aviso && el('h3', { className: 'aviso-titulo' }, 'Editar aviso'),
        aviso && antes && el('p', { className: 'nota' }, 'Você estava editando este aviso. O que mudou ainda não foi salvo.'),
        campos,
        el('div', { className: 'acoes' }, enviar, cancelar),
        resposta.no,
      )
      no.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.repeat || enviar.click()
        // Esc fecha a edição em que nada mudou; no campo de busca, ele só limpa a busca.
        else if (e.key === 'Escape' && cancelar && !campos.inert && !(e.target === busca.entrada && busca.entrada.value)) {
          if (mudou()) dizer(resposta, 'erro', 'Você mudou este aviso. Toque em Salvar, ou em Cancelar para descartar.')
          else aoCancelar()
        }
      })
      desenharTudo()
      return {
        no,
        resposta,
        enviar,
        texto: texto.controle,
        mudou,
        /** O rascunho para a próxima visita, com o `id`: se o pedido que saiu valeu, ele não é guardado duas vezes. */
        exportar: () => ({ ...rascunho(), id, versoes }),
        preencher,
        /** O relógio ou a agenda mudaram: refaz o que é dito, sem tocar no que o dono digitou. */
        conferir() {
          dizerValidade()
          dizerEscopo()
        },
        agentesChegaram: desenharAgentes,
        /** O atalho foi tocado antes de o relógio do servidor chegar. */
        acertarAtalho: () => (atalho === 'hora' || atalho === 'dia') && !expira.controle.validity.badInput && usarAtalho(atalho),
        /** Um pedido sem resposta pode ter valido: se o aviso apareceu na lista, está guardado. */
        chegou(lista) {
          const salvo = !aviso && !campos.inert && lista.find((a) => a.id === id)
          if (!salvo) return
          const r = rascunho()
          // Incompleto não é igual: a data pela metade e o "só alguns" sem ninguém marcado não aparecem no aviso montado.
          if (igual(salvo, montar(r, id)) && !Object.keys(validar(r, agora())).length) return concluir(salvo)
          if (avisado) return
          avisado = true
          resposta.erro('O que você escreveu antes foi guardado. Para trocar pelo que está aqui agora, toque em Guardar.')
        },
      }
    }

    // ---- Lista ----

    function linhaDeAviso(aviso) {
      const id = `aviso-${aviso.id}`
      const texto = el('p', { className: 'aviso-texto', id })
      const ate = el('span')
      const quem = el('span')
      const lugar = el('div')
      const resposta = recado()
      const editar = botao('Editar', () => abrirEdicao(), { discreto: true })
      const tirar = botao('Tirar', perguntar, { discreto: true })
      for (const b of [editar, tirar]) b.setAttribute('aria-describedby', id)
      const acoes = el('div', { className: 'aviso-acoes' }, editar, tirar)
      const miolo = el('div', { className: 'aviso-miolo' }, texto, el('p', { className: 'nota aviso-dados' }, ate, quem), acoes)
      const no = el('li', { className: 'aviso-linha' }, miolo, lugar, resposta.no)
      let tentouTirar = false // um pedido de tirar ficou sem resposta
      const esta = { no, resposta, editar, pintar: pintarLinha, fechar, abrirEdicao, aberto: () => emEdicao }
      let emEdicao // o aviso como estava quando a edição abriu
      let atual = aviso

      function pintarLinha(novo) {
        atual = novo
        trocarTexto(texto, novo.texto)
        trocarTexto(ate, dizerPrazo(novo.expira))
        trocarTexto(quem, dizerEscopoDe(novo.para))
        esta.formulario?.conferir()
      }
      function fechar() {
        const tinhaFoco = lugar.contains(document.activeElement)
        lugar.replaceChildren()
        miolo.hidden = false
        esta.formulario = undefined
        if (editando === esta) editando = undefined
        umAmbar()
        if (tinhaFoco) editar.focus({ preventScroll: true })
      }
      function abrirEdicao(antes) {
        if (editando?.formulario.mudou()) {
          editando.formulario.texto.focus()
          dizer(editando.formulario.resposta, 'erro', 'Salve ou cancele esta edição antes de abrir outra.')
          return
        }
        editando?.fechar()
        limparRecados()
        emEdicao = antes?.aviso ?? atual
        esta.formulario = formulario({
          aviso: emEdicao,
          antes: antes?.rascunho,
          aoCancelar: () => {
            fechar()
            pintar()
            reler() // um pedido sem resposta pode ter mudado o aviso
          },
          aoSalvar: (salvo) => {
            const aqui = estaEm(no)
            fechar()
            pintar()
            const linha = linhas.get(salvo.id) ?? esta
            if (aqui) linha.editar.focus({ preventScroll: true })
            dizer(linha.resposta, 'certo', guardado('Salvo', salvo))
          },
        })
        editando = esta
        miolo.hidden = true
        lugar.replaceChildren(esta.formulario.no)
        umAmbar()
        if (!antes) esta.formulario.texto.focus()
      }
      function perguntar() {
        limparRecados()
        const pergunta = confirmacao({
          titulo: 'Tirar este aviso?',
          texto: 'Os agentes deixam de saber disto a partir de agora.',
          confirmar: 'Tirar aviso',
          ocupado: 'Tirando…',
          principal: false,
          aoConfirmar: async () => {
            let tirada = atual
            try {
              await gravar((lista) => {
                const daqui = lista.find((a) => a.id === atual.id)
                if (!daqui) {
                  // Já não estava lá: ou o pedido anterior valeu, ou alguém o tirou ou trocou por outro. Só no primeiro caso cabe desfazer.
                  if (!tentouTirar) tirada = undefined
                  return
                }
                if (!igual(daqui, atual)) throw new ErroDaApi(409, 'Este aviso mudou em outro lugar. A versão nova está acima: confira e, se for o caso, toque em Tirar de novo.')
                tirada = daqui // o que saiu de verdade: a linha pode estar velha, e o "Desfazer" traria um escopo antigo
                return lista.filter((a) => a !== daqui)
              })
              if (fechada) return
              mostrarTirado(esta, tirada)
            } catch (e) {
              if (fechada) return
              const aqui = estaEm(no)
              tentouTirar ||= e.status !== 409
              fecharPergunta(aqui)
              pintar()
              dizer(resposta, 'erro', e)
            }
          },
          aoCancelar: () => fecharPergunta(true),
        })
        function fecharPergunta(focar) {
          lugar.replaceChildren()
          acoes.hidden = false
          if (focar) tirar.focus({ preventScroll: true })
        }
        acoes.hidden = true // a pergunta tem os botões dela; editar no meio dela perderia a edição
        lugar.replaceChildren(pergunta)
        focar(pergunta)
        pergunta.scrollIntoView({ block: 'nearest' })
      }
      return esta
    }

    /** `aviso`: o que saiu; sem ele, não há o que desfazer. No lugar dele fica o "Desfazer", até a próxima ação: a resposta aparece onde o dono está olhando. */
    function mostrarTirado(linha, aviso) {
      const aqui = estaEm(linha.no)
      const resposta = recado()
      const frase = aviso ? 'Aviso tirado.' : 'Este aviso já tinha saído da lista, ou mudado em outro lugar.'
      const dito = el('p', { id: `tirado-${++formularios}`, tabIndex: -1 }, frase)
      const desfazer = botao('Desfazer', async () => {
        try {
          await gravar((lista) => {
            if (lista.some((a) => a.id === aviso.id)) return
            if (lista.length >= MAX_AVISOS) throw new ErroDaApi(409, `Já há ${MAX_AVISOS} avisos guardados. Tire outro para este voltar.`)
            return [...lista, aviso]
          })
          if (fechada) return
          const aindaAqui = estaEm(este)
          limparRecados()
          pintar()
          const volta = linhas.get(aviso.id)
          if (!volta) return dizer(novo.resposta, 'erro', 'O prazo desse aviso acabou, e ele não voltou.')
          if (aindaAqui) volta.editar.focus({ preventScroll: true })
          anunciar('O aviso voltou.')
          dizer(volta.resposta, 'certo', 'O aviso voltou.')
        } catch (e) {
          // O dono pode ter aberto outra coisa nesse meio-tempo, e este lugar ter saído da tela.
          if (!fechada) dizer(este.isConnected ? resposta : novo.resposta, 'erro', e)
        }
      }, { ocupado: 'Desfazendo…' })
      tirado?.remove()
      desfazer.setAttribute('aria-describedby', dito.id)
      const este = (tirado = el('li', { className: 'aviso-tirado' }, icone('certo'), dito, aviso && desfazer, resposta.no))
      linha.no.before(este)
      pintar()
      anunciar(frase)
      if (!aqui) return
      ;(aviso ? desfazer : dito).focus({ preventScroll: true })
      este.scrollIntoView({ block: 'nearest' })
    }

    const novo = formulario({
      antes: pendentes.novo,
      aoSalvar(salvo) {
        limparRecados()
        pintar()
        dizer(novo.resposta, 'certo', guardado('Guardado', salvo))
      },
    })
    const cheio = el('div', { className: 'quadro', hidden: true, tabIndex: -1 }, el('p', {}, `Já há ${MAX_AVISOS} avisos guardados, e é o máximo. Para guardar outro, tire um da lista.`))
    const contagem = el('span', { className: 'nota' })
    const topoDaLista = el('div', { className: 'aviso-topo' }, el('h2', { tabIndex: -1 }, 'Guardados'), contagem)
    const ul = el('ul', { className: 'lista' })
    const semNada = vazio({
      titulo: 'Nenhum aviso guardado',
      texto: 'O que você guardar aparece aqui, e os agentes usam nas respostas. Toque num exemplo para começar por ele:',
      acao: el('ul', { className: 'lista aviso-exemplos' }, EXEMPLOS.map(([oQue, exemplo]) => el('li', {}, el('button', { type: 'button', className: 'achado', onclick: () => comecarPor(exemplo(agora())) }, el('span', { className: 'linha-titulo' }, `“${exemplo(agora()).texto}”`), el('span', { className: 'linha-texto' }, oQue))))),
    })
    /** O exemplo só enche o formulário vazio: o que o dono já escreveu não se perde. */
    function comecarPor({ texto, expira }) {
      if (!novo.mudou()) novo.preencher({ texto, expira, agentes: [], contatos: [] })
      novo.texto.focus()
    }
    const quadroDaLista = el('section', { className: 'aviso-lista', 'aria-label': 'Avisos guardados' }, esqueleto(3))
    const corpo = el('div', { className: 'aviso-colunas' }, el('div', { className: 'aviso-novo' }, cheio, novo.no), quadroDaLista)
    // Já está na página quando o texto entra: região viva que nasce com ele não é lida.
    const anuncio = el('p', { className: 'so-leitor', role: 'status' })
    const anunciar = (texto) => {
      anuncio.textContent = ''
      setTimeout(() => (anuncio.textContent = texto), 100)
    }
    raiz.append(corpo, anuncio)

    /** Uma lâmpada por tela: com uma edição aberta, o âmbar é do botão dela. */
    const umAmbar = () => novo.enviar.classList.toggle('principal', !editando && !naoCarregou)
    function limparRecados() {
      tirado?.remove()
      tirado = undefined
      for (const l of linhas.values()) l.resposta.limpar()
    }

    function sair(linha) {
      if (semMovimento() || document.hidden) return linha.no.remove()
      linha.no.inert = true
      linha.no.dataset.saindo = ''
      linha.no.animate([{ blockSize: `${linha.no.offsetHeight}px`, opacity: 1 }, { opacity: 0, offset: 0.5 }, { blockSize: 0, opacity: 0 }], { duration: 220, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }).finished.finally(() => linha.no.remove())
    }

    /** Acerta a tela com `avisos` e o relógio. A linha que está sendo editada fica, mesmo que o aviso tenha saído. */
    function pintar() {
      if (!avisos) return
      const primeira = !desenhada
      if (primeira) {
        desenhada = true
        naoCarregou = false
        umAmbar()
      }
      const vivos = emOrdem(avisos.filter((a) => aindaVale(a.expira, agora())))
      const ids = new Set(vivos.map((a) => a.id))
      for (const [id, linha] of linhas) {
        if (ids.has(id) || linha === editando) continue
        const tinhaFoco = linha.no.contains(document.activeElement)
        linhas.delete(id)
        sair(linha)
        if (tinhaFoco) topoDaLista.firstChild.focus({ preventScroll: true })
      }
      vivos.forEach((aviso) => {
        if (!linhas.has(aviso.id)) linhas.set(aviso.id, linhaDeAviso(aviso))
        linhas.get(aviso.id).pintar(aviso)
      })
      // Só mexe no que está fora do lugar: tirar um nó da página tiraria o foco dele.
      const ordem = vivos.map((a) => linhas.get(a.id).no)
      if (editando && !ordem.includes(editando.no)) ordem.splice(Math.max(0, [...ul.children].indexOf(editando.no)), 0, editando.no)
      const fixa = [...ul.children].find((c) => c.contains(document.activeElement)) ?? editando?.no
      const pular = (no) => {
        while (no && (no === tirado || 'saindo' in no.dataset)) no = no.nextElementSibling
        return no
      }
      let vez = pular(ul.firstElementChild)
      for (const no of ordem) {
        // Na vez da linha em uso, quem estava antes dela fora de ordem vai para depois quando chegar a sua vez.
        if (no === vez || (no === fixa && no.parentNode === ul)) vez = pular(no.nextElementSibling)
        else ul.insertBefore(no, vez)
      }
      const mostrar = linhas.size ? [topoDaLista, ul] : tirado ? [ul, semNada] : [semNada]
      if (mostrar.some((no, i) => quadroDaLista.children[i] !== no) || quadroDaLista.children.length !== mostrar.length) trocar(quadroDaLista, mostrar)
      trocarTexto(contagem, `${vivos.length} de ${MAX_AVISOS}`)
      cheio.hidden = vivos.length < MAX_AVISOS
      const fechar = !cheio.hidden && !novo.mudou()
      const perdeFoco = fechar && novo.no.contains(document.activeElement)
      novo.no.classList.toggle('aviso-fechado', fechar)
      if (perdeFoco) cheio.focus({ preventScroll: true })
      novo.conferir()
      if (primeira) retomarEdicao()
      novo.chegou(avisos)
    }

    // ---- Leitura ----

    async function carregar() {
      const primeira = !avisos
      const antes = JSON.stringify(agentes)
      try {
        const [lida] = await Promise.all([api('/api/avisos'), lerRelogio(), lerAgentes()])
        const nomes = lerNomes(lida.avisos)
        if (primeira) await Promise.race([nomes, new Promise((r) => setTimeout(r, ESPERA_NOMES_MS))])
        if (fechada) return
        avisos = lida.avisos
        lidaEm = Date.now()
        if (primeira) novo.acertarAtalho()
        if (JSON.stringify(agentes) !== antes) for (const f of [novo, editando?.formulario]) f?.agentesChegaram()
        pintar()
        void nomes.then(() => fechada || pintar())
      } catch (e) {
        if (fechada || !primeira) return // com a lista na tela, a casca já avisa que não há contato
        naoCarregou = true
        umAmbar()
        trocar(quadroDaLista, falha(e, () => (fila = fila.then(carregar))))
      }
    }
    /** A edição que ficou aberta na visita anterior volta aberta, mesmo que o aviso já tenha saído: aí Salvar explica. */
    function retomarEdicao() {
      const { edicao } = pendentes
      pendentes = {}
      if (!edicao) return
      const { aviso, rascunho } = edicao
      const noServidor = avisos.find((a) => a.id === aviso.id)
      // A gravação que ficou a caminho valeu: não há o que retomar.
      if (noServidor && !Object.keys(validar(rascunho, agora())).length && igual(noServidor, montar(rascunho, aviso.id))) return linhas.get(aviso.id)?.resposta.certo(guardado('Salvo', noServidor))
      if (!linhas.has(aviso.id)) linhas.set(aviso.id, linhaDeAviso(aviso))
      const linha = linhas.get(aviso.id)
      linha.abrirEdicao(edicao)
      pintar()
      if (!novo.no.contains(document.activeElement)) linha.no.scrollIntoView({ block: 'start' })
    }
    /** Relê sem alarde, na mesma fila das gravações: uma leitura atrasada não desfaz o que acabou de ser gravado. */
    const reler = () => void (fila = fila.then(carregar))

    const voltou = () => document.hidden || reler()
    document.addEventListener('visibilitychange', voltou)
    ouvir('contato', (tem) => tem && Date.now() - lidaEm > 2_000 && reler())
    const conferir = setInterval(() => pintar(), CONFERIR_MS)
    reler()
    return {
      atualizar: (agoraE) => void (modoAutonomo = agoraE.modoAutonomo),
      fechar() {
        fechada = true
        // Antes de a lista chegar, a edição da visita anterior ainda não foi retomada: continua pendente.
        const edicao = desenhada ? editando?.formulario.mudou() && { aviso: editando.aberto(), rascunho: editando.formulario.exportar() } : pendentes.edicao
        pendentes = { novo: novo.mudou() ? novo.exportar() : undefined, edicao }
        clearInterval(conferir)
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
