// Avisos e lembranças: o que os agentes devem saber, até quando e para quem. Guardar é a tarefa da tela; a lista vem abaixo.
// O servidor grava a lista inteira de uma vez, e o chat de configuração mexe na mesma lista: toda gravação relê antes.
import { api, ErroDaApi } from '../api.js'
import { botao, campo, confirmacao, el, esqueleto, falha, focar, fraseDoErro, icone, recado, trocar, vazio } from '../componentes.js'
import { aindaVale, ATALHOS, emOrdem, endereco, escopoPorExtenso, igual, MAX_AVISOS, MAX_ENDERECOS, MAX_TEXTO, mesmoRelogio, montar, novoId, pessoa, pessoasDe, somarMinutos, validadePorExtenso, validar } from './avisos-lib.js'

const CONFERIR_MS = 15_000 // aviso que vence com a tela aberta sai dela
const ESPERA_NOMES_MS = 1_000 // a lista não espera a agenda mais do que isto
const ESPERA_BUSCA_MS = 300
const MOSTRAR = 8 // contatos achados de uma vez

const semMovimento = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const maiuscula = (texto) => texto[0].toLocaleUpperCase('pt-BR') + texto.slice(1)

/** Uma opção com caixa ou bolinha. `detalhe` em letra de apoio. */
function opcao({ tipo, grupo, rotulo, detalhe, marcada, aoMudar }) {
  const controle = el('input', { type: tipo, name: grupo, checked: marcada, onchange: () => aoMudar(controle.checked) })
  return { controle, no: el('label', { className: 'aviso-opcao' }, controle, el('span', {}, rotulo, detalhe && el('span', { className: 'nota' }, detalhe))) }
}

/** Busca na agenda: digite, toque no nome. `aoEscolher(contato)` devolve a frase do que houve. */
function buscaDeContato({ aoEscolher, jaEscolhido }) {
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
  function mostrar(contatos, dito) {
    const novos = contatos.filter((contato) => !jaEscolhido(contato))
    achados.replaceChildren(
      ...novos.slice(0, MOSTRAR).map((contato) => {
        const { titulo, detalhe } = pessoa(contato)
        const no = el('button', { type: 'button', className: 'aviso-achado', onclick: () => escolher(contato) }, el('span', {}, titulo), detalhe && el('span', { className: 'nota' }, detalhe))
        return el('li', {}, no)
      }),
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
    clearTimeout(espera)
    vez++
    if (dito.length < 2) return limpar()
    espera = setTimeout(() => procurar(dito), ESPERA_BUSCA_MS)
  })
  entrada.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault() // Enter aqui procura; não guarda o aviso
    clearTimeout(espera)
    const dito = entrada.value.trim()
    if (dito.length >= 2) void procurar(dito)
  })
  return { no: el('div', { className: 'aviso-busca' }, c.no, situacao, achados), entrada }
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
    let fila = Promise.resolve()
    let editando // a linha com o formulário aberto
    const conhecidos = new Map() // endereço → contato da agenda
    const linhas = new Map() // id → linha

    const agora = () => somarMinutos(relogio.agora, Math.floor((Date.now() - relogio.em) / 60_000))
    const validade = (expira) => validadePorExtenso(expira, agora()) + (expira && outroFuso ? ', no horário do servidor' : '')
    const nomesDe = (contatos) => pessoasDe(contatos, conhecidos).map((p) => p.nomeNaFrase)

    const desdeJa = (feito, { expira }) => `${feito}. Vale desde já, ${expira ? validade(expira) : 'até você tirar'}.`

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
      const faltam = [...new Set(lista.flatMap((a) => a.para.contatos.map(endereco)))].filter((jid) => !conhecidos.has(jid))
      const levar = async () => {
        for (let jid; (jid = faltam.pop()); ) {
          if (conhecidos.has(jid)) continue // veio com o outro endereço da mesma pessoa
          const achados = await api(`/api/contatos?busca=${encodeURIComponent(jid.split('@')[0])}`).catch(() => [])
          const contato = achados.find((c) => c.jids.includes(jid))
          if (contato) guardarContato(contato)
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

    /** `aviso`: o que está sendo editado; sem ele, o formulário guarda um novo. */
    function formulario({ aviso, aoSalvar, aoCancelar }) {
      let original = aviso
      let id = aviso?.id ?? novoId()
      let atalho = aviso ? undefined : 'nunca'
      let contatos = aviso?.para.contatos ?? []
      let marcados = aviso?.para.agentes ?? []
      const grupo = `escopo-${id}`

      // Texto
      const texto = campo({
        rotulo: 'O que os agentes devem saber',
        ajuda: 'Eles leem exatamente isto. Em vez de “hoje” ou “amanhã”, escreva a data.',
        controle: el('textarea', { rows: 2, value: aviso?.texto ?? '' }),
      })
      const conta = el('span', { className: 'nota aviso-conta', id: `${texto.controle.id}-conta` })
      texto.controle.setAttribute('aria-describedby', `${texto.controle.getAttribute('aria-describedby')} ${conta.id}`)
      texto.no.classList.add('aviso-campo-texto')
      texto.no.append(conta)
      const contar = () => (conta.textContent = `${texto.controle.value.trim().length} de ${MAX_TEXTO}`)

      // Validade
      const expira = campo({ rotulo: 'Vale até', controle: el('input', { type: 'datetime-local', max: '9999-12-31T23:59', value: aviso?.expira ?? '' }) })
      const botoes = Object.entries({ hora: 'Por 1 hora', dia: 'Fim do dia', nunca: 'Sem prazo' }).map(([nome, rotulo]) => {
        const no = botao(rotulo, () => usarAtalho(nome))
        no.dataset.atalho = nome
        return no
      })
      const eco = el('p', { className: 'nota', 'aria-live': 'polite' })
      expira.controle.before(el('div', { className: 'aviso-atalhos', role: 'group', 'aria-label': 'Atalhos da validade' }, botoes))
      expira.controle.after(eco)
      function dizerValidade() {
        const { value, validity } = expira.controle
        const base = validity.badInput
          ? 'Falta completar o dia ou a hora.'
          : !value
            ? 'Sem prazo: fica guardado até você tirar.'
            : aindaVale(value, agora())
              ? `Vale ${validadePorExtenso(value.slice(0, 16), agora())}.`
              : 'Esse horário já passou.'
        eco.hidden = expira.controle.hasAttribute('aria-invalid')
        const dito = outroFuso ? `${base} A hora é a do servidor, onde agora são ${agora().slice(11)}.` : base
        if (eco.textContent !== dito) eco.textContent = dito
        const ativo = validity.badInput ? undefined : value ? atalho : 'nunca'
        for (const no of botoes) no.setAttribute('aria-pressed', String(no.dataset.atalho === ativo))
      }
      function usarAtalho(nome) {
        atalho = nome
        expira.erro('')
        expira.controle.value = '' // apaga também o que ficou pela metade
        expira.controle.value = ATALHOS[nome](agora())
        dizerValidade()
      }

      // Para quem
      const resumo = el('span', { className: 'nota' })
      const erroAgentes = el('p', { className: 'campo-erro', role: 'status' })
      const erroContatos = el('p', { className: 'campo-erro', role: 'status' })
      const caixas = el('div', { className: 'aviso-dentro' })
      const escolhidos = el('ul', { className: 'lista aviso-escolhidos' })
      const dentroContatos = el('div', { className: 'aviso-dentro' })
      const mostrarErro = (no, dito) => no.replaceChildren(...(dito ? [icone('atencao'), dito] : []))

      const alternar = (todos, alguns, dentro, erro) => {
        const mudar = () => {
          dentro.hidden = !alguns.controle.checked
          mostrarErro(erro, '')
          dizerEscopo()
        }
        for (const o of [todos, alguns]) o.controle.addEventListener('change', mudar)
        return mudar
      }
      const nada = () => {}
      const todosAgentes = opcao({ tipo: 'radio', grupo: `${grupo}-agentes`, rotulo: 'Todos os agentes', marcada: !marcados.length, aoMudar: nada })
      const algunsAgentes = opcao({ tipo: 'radio', grupo: `${grupo}-agentes`, rotulo: 'Só alguns agentes', marcada: marcados.length > 0, aoMudar: nada })
      const todasConversas = opcao({ tipo: 'radio', grupo: `${grupo}-conversas`, rotulo: 'Todas as conversas', marcada: !contatos.length, aoMudar: nada })
      const algumasConversas = opcao({ tipo: 'radio', grupo: `${grupo}-conversas`, rotulo: 'Só com certos contatos', marcada: contatos.length > 0, aoMudar: nada })

      function desenharAgentes() {
        const nomes = agentes?.map((a) => a.nome) ?? []
        const sumidos = marcados.filter((nome) => !nomes.includes(nome))
        const caixa = (nome, detalhe) =>
          opcao({
            tipo: 'checkbox',
            rotulo: nome,
            detalhe,
            marcada: marcados.includes(nome),
            aoMudar(sim) {
              marcados = sim ? [...marcados, nome] : marcados.filter((n) => n !== nome)
              mostrarErro(erroAgentes, '')
              dizerEscopo()
            },
          }).no
        trocar(caixas, [
          !agentes && el('p', { className: 'nota' }, 'A lista de agentes não carregou.'),
          !agentes && botao('Carregar os agentes', async () => {
            await lerAgentes()
            desenharAgentes()
          }, { ocupado: 'Carregando…' }),
          agentes?.length === 0 && !sumidos.length && el('p', { className: 'nota' }, 'Você ainda não criou nenhum agente. Guarde para todos: vale para os que você criar.'),
          ...(agentes ?? []).map((a) => caixa(a.nome, !a.ativo && 'desligado')),
          ...sumidos.map((nome) => caixa(nome, agentes && 'não existe mais')),
        ])
      }

      const busca = buscaDeContato({
        jaEscolhido: (contato) => contato.jids.some((jid) => contatos.some((dito) => endereco(dito) === jid)),
        aoEscolher(contato) {
          const { titulo } = pessoa(contato)
          if (contatos.length + contato.jids.length > MAX_ENDERECOS) return `${titulo} não coube: este aviso já tem o máximo de contatos. Guarde outro aviso para os demais.`
          guardarContato(contato)
          contatos = [...contatos, ...contato.jids]
          mostrarErro(erroContatos, '')
          desenharContatos()
          return `${titulo} entrou na lista.`
        },
      })
      function desenharContatos() {
        const pessoas = pessoasDe(contatos, conhecidos)
        escolhidos.hidden = !pessoas.length
        escolhidos.replaceChildren(
          ...pessoas.map(({ titulo, detalhe, jids }, i) => {
            const tirar = botao('Remover', () => {
              contatos = contatos.filter((jid) => !jids.includes(jid))
              desenharContatos()
              ;(escolhidos.querySelectorAll('button')[Math.min(i, pessoas.length - 2)] ?? busca.entrada).focus()
            }, { discreto: true })
            tirar.setAttribute('aria-label', `Remover ${titulo}`)
            return el('li', { className: 'aviso-escolhido' }, el('span', {}, titulo, detalhe && el('span', { className: 'nota' }, detalhe)), tirar)
          }),
        )
        dizerEscopo()
      }
      dentroContatos.append(escolhidos, busca.no)

      function dizerEscopo() {
        const a = algunsAgentes.controle.checked
        const c = algumasConversas.controle.checked
        resumo.textContent = (a && !marcados.length) || (c && !contatos.length) ? 'Falta escolher.' : a || c ? escopoPorExtenso(a ? marcados : [], c ? nomesDe(contatos) : []) : 'Todos os agentes, com qualquer contato'
      }
      const paraQuem = el(
        'details',
        { className: 'aviso-escopo' },
        el('summary', {}, el('span', {}, 'Para quem serve'), resumo, icone('seta')),
        el('div', { className: 'aviso-filtros' },
          el('fieldset', {}, el('legend', {}, 'Quais agentes sabem disto'), todosAgentes.no, algunsAgentes.no, caixas, erroAgentes),
          el('fieldset', {}, el('legend', {}, 'Em quais conversas eles usam'), todasConversas.no, algumasConversas.no, dentroContatos, erroContatos)),
      )
      const mudarAgentes = alternar(todosAgentes, algunsAgentes, caixas, erroAgentes)
      const mudarContatos = alternar(todasConversas, algumasConversas, dentroContatos, erroContatos)

      // Enviar
      const rascunho = () => ({
        texto: texto.controle.value.trim(),
        expira: expira.controle.value.slice(0, 16),
        incompleta: expira.controle.validity.badInput,
        soAgentes: algunsAgentes.controle.checked,
        agentes: marcados,
        soContatos: algumasConversas.controle.checked,
        contatos,
      })
      const mudou = () => {
        const r = rascunho()
        return r.incompleta || !igual(montar(r, id), original ?? { texto: '', expira: '', para: { agentes: [], contatos: [] } })
      }
      /** Mostra os erros junto dos campos e leva o foco ao primeiro. Devolve se havia algum. */
      function mostrarErros(erros) {
        texto.erro(erros.texto)
        expira.erro(erros.expira)
        // O erro já diz o que o eco diria.
        eco.hidden = !!erros.expira
        mostrarErro(erroAgentes, erros.agentes)
        mostrarErro(erroContatos, erros.contatos)
        if (erros.agentes || erros.contatos) paraQuem.open = true
        const primeiro = erros.texto ? texto.controle : erros.expira ? expira.controle : erros.agentes ? (caixas.querySelector('input') ?? algunsAgentes.controle) : erros.contatos ? busca.entrada : undefined
        primeiro?.focus()
        return !!primeiro
      }

      const resposta = recado()
      const enviar = botao(aviso ? 'Salvar' : 'Guardar', guardar, { principal: true, ocupado: aviso ? 'Salvando…' : 'Guardando…' })
      enviar.type = 'submit'

      /** A mudança na lista relida, ou a recusa com o que fazer. */
      function mudar(lista) {
        const item = montar(rascunho(), id)
        const atual = lista.find((a) => a.id === id)
        if (atual && igual(atual, item)) return // já está lá: a resposta de antes se perdeu, ou nada mudou
        if (original && !atual) {
          original = undefined
          throw new ErroDaApi(409, 'Este aviso foi tirado ou venceu enquanto você editava. Para guardar como novo, toque em Salvar outra vez.')
        }
        if (original && !igual(atual, original)) {
          original = atual
          throw new ErroDaApi(409, `Este aviso mudou em outro lugar enquanto você editava. Agora ele diz: “${atual.texto}” Para ficar com a sua versão, toque em Salvar outra vez.`)
        }
        if (!atual && lista.length >= MAX_AVISOS) throw new ErroDaApi(409, `Já há ${MAX_AVISOS} avisos guardados. Tire um da lista e tente de novo: o que você escreveu continua aqui.`)
        return atual ? lista.map((a) => (a === atual ? item : a)) : [...lista, item]
      }
      async function guardar() {
        resposta.limpar()
        if (mostrarErros(validar(rascunho(), agora(), agentes?.map((a) => a.nome)))) return
        try {
          const lista = await gravar((atuais) => {
            if (mostrarErros(validar(rascunho(), agora()))) throw new ErroDaApi(400, '') // o relógio do servidor andou
            return mudar(atuais)
          })
          if (fechada) return
          const salvo = lista.find((a) => a.id === id)
          if (salvo) concluir(salvo)
          else mostrarErros({ expira: 'Esse horário passou antes de o servidor guardar. Escolha outro.' })
        } catch (e) {
          if (fechada) return
          pintar()
          if (e.message || !(e instanceof ErroDaApi)) resposta.erro(e)
        }
      }
      function concluir(salvo) {
        if (!aviso) limpar()
        aoSalvar(salvo)
      }
      function limpar() {
        id = novoId()
        texto.controle.value = ''
        contatos = []
        marcados = []
        todosAgentes.controle.checked = todasConversas.controle.checked = true
        paraQuem.open = false
        usarAtalho('nunca')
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
        if (texto.controle.hasAttribute('aria-invalid')) texto.erro(validar(rascunho(), agora()).texto)
        if (resposta.no.dataset.tom === 'certo') resposta.limpar()
      })
      expira.controle.addEventListener('input', () => {
        atalho = undefined
        expira.erro('')
        dizerValidade()
      })
      // Data pela metade não gera `input`: sem isto a tela diria "sem prazo" com o dia já digitado.
      for (const tipo of ['keyup', 'blur']) expira.controle.addEventListener(tipo, dizerValidade)
      const no = el(
        'form',
        { className: 'aviso-formulario', noValidate: true, onsubmit: (e) => e.preventDefault() },
        aviso && el('h3', { className: 'aviso-titulo' }, 'Editar aviso'),
        texto.no,
        expira.no,
        paraQuem,
        el('div', { className: 'acoes' }, enviar, aoCancelar && botao('Cancelar', aoCancelar)),
        resposta.no,
      )
      no.addEventListener('keydown', (e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && enviar.click())
      desenharTudo()
      return {
        no,
        resposta,
        enviar,
        texto: texto.controle,
        mudou,
        /** O relógio ou a agenda mudaram: refaz o que é dito, sem tocar no que o dono digitou. */
        conferir() {
          dizerValidade()
          dizerEscopo()
        },
        agentesChegaram: desenharAgentes,
        /** O atalho foi tocado antes de o relógio do servidor chegar. */
        acertarAtalho: () => atalho && usarAtalho(atalho),
        /** Um pedido sem resposta pode ter valido: se o aviso apareceu na lista, está guardado. */
        chegou(lista) {
          const salvo = !aviso && lista.find((a) => a.id === id)
          if (salvo && enviar.getAttribute('aria-disabled') !== 'true') concluir(salvo)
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
      const editar = botao('Editar', abrirEdicao, { discreto: true })
      const tirar = botao('Tirar', perguntar, { discreto: true })
      for (const b of [editar, tirar]) b.setAttribute('aria-describedby', id)
      const miolo = el('div', { className: 'aviso-miolo' }, texto, el('p', { className: 'nota aviso-dados' }, ate, quem), el('div', { className: 'aviso-acoes' }, editar, tirar))
      const no = el('li', { className: 'aviso' }, miolo, lugar, resposta.no)
      const esta = { no, resposta, editar, pintar: pintarLinha, fechar }
      let atual = aviso

      function pintarLinha(novo) {
        atual = novo
        texto.textContent = novo.texto
        ate.textContent = novo.expira ? `Vale ${validade(novo.expira)}` : 'Sem prazo'
        quem.textContent = escopoPorExtenso(novo.para.agentes, nomesDe(novo.para.contatos), agentes?.map((a) => a.nome))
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
      function abrirEdicao() {
        if (editando?.formulario.mudou()) {
          editando.formulario.resposta.erro('Salve ou cancele esta edição antes de abrir outra.')
          editando.formulario.texto.focus()
          return
        }
        editando?.fechar()
        limparRecados()
        esta.formulario = formulario({
          aviso: atual,
          aoCancelar: () => {
            fechar()
            pintar()
          },
          aoSalvar: (salvo) => {
            fechar()
            pintar()
            const linha = linhas.get(salvo.id) ?? esta
            linha.resposta.certo(desdeJa('Salvo', salvo))
            linha.no.scrollIntoView({ block: 'nearest' })
            linha.editar.focus({ preventScroll: true })
          },
        })
        editando = esta
        miolo.hidden = true
        lugar.replaceChildren(esta.formulario.no)
        umAmbar()
        esta.formulario.texto.focus()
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
            try {
              await gravar((lista) => (lista.some((a) => a.id === atual.id) ? lista.filter((a) => a.id !== atual.id) : undefined))
              if (fechada) return
              pintar({ focarDepoisDe: esta })
              recadoDaLista.certo('Aviso tirado.')
            } catch (e) {
              if (fechada) return
              fecharPergunta()
              pintar()
              resposta.erro(e)
            }
          },
          aoCancelar: fecharPergunta,
        })
        function fecharPergunta() {
          lugar.replaceChildren()
          tirar.focus({ preventScroll: true })
        }
        lugar.replaceChildren(pergunta)
        focar(pergunta)
        pergunta.scrollIntoView({ block: 'nearest' })
      }
      return esta
    }

    const novo = formulario({
      aoSalvar(salvo) {
        pintar()
        recadoDaLista.limpar()
        novo.resposta.certo(desdeJa('Guardado', salvo))
      },
    })
    const cheio = el('div', { className: 'quadro', hidden: true }, el('p', {}, `Já há ${MAX_AVISOS} avisos guardados, e é o máximo. Para guardar outro, tire um da lista.`))
    const contagem = el('span', { className: 'nota' })
    const topoDaLista = el('div', { className: 'aviso-topo' }, el('h2', { tabIndex: -1 }, 'Guardados'), contagem)
    const recadoDaLista = recado()
    const ul = el('ul', { className: 'lista' })
    const semNada = vazio({
      titulo: 'Nenhum aviso guardado',
      texto: 'O que você guardar aparece aqui, e os agentes usam nas respostas. Por exemplo:',
      acao: el('ul', { className: 'aviso-exemplos' }, el('li', {}, '“Na véspera de Natal, 24/12, fecho às 15h.”'), el('li', {}, '“Não faço entrega aos domingos.”')),
    })
    const quadroDaLista = el('section', { className: 'aviso-lista', 'aria-label': 'Avisos guardados' })
    const corpo = el('div', { className: 'aviso-colunas' }, el('div', { className: 'aviso-novo' }, cheio, novo.no), quadroDaLista)
    const problema = el('div')
    raiz.append(problema, corpo)

    /** Uma lâmpada por tela: com uma edição aberta, o âmbar é do botão dela. */
    const umAmbar = () => novo.enviar.classList.toggle('principal', !editando)
    function limparRecados() {
      recadoDaLista.limpar()
      for (const l of linhas.values()) l.resposta.limpar()
    }

    function sair(linha) {
      if (semMovimento() || document.hidden) return linha.no.remove()
      linha.no.inert = true
      linha.no.dataset.saindo = ''
      linha.no.animate([{ blockSize: `${linha.no.offsetHeight}px`, opacity: 1 }, { opacity: 0, offset: 0.5 }, { blockSize: 0, opacity: 0 }], { duration: 220, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }).finished.finally(() => linha.no.remove())
    }

    /** Acerta a tela com `avisos` e o relógio. A linha que está sendo editada fica, mesmo que o aviso tenha saído. */
    function pintar({ focarDepoisDe } = {}) {
      if (!avisos) return
      const vivos = emOrdem(avisos.filter((a) => aindaVale(a.expira, agora())))
      const ids = new Set(vivos.map((a) => a.id))
      const seguinte = focarDepoisDe?.no.nextElementSibling ?? focarDepoisDe?.no.previousElementSibling
      for (const [id, linha] of linhas) {
        if (ids.has(id) || linha === editando) continue
        const tinhaFoco = linha !== focarDepoisDe && linha.no.contains(document.activeElement)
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
      ordem.forEach((no, i) => {
        const nosLugares = [...ul.children].filter((c) => !('saindo' in c.dataset))
        if (nosLugares[i] !== no) ul.insertBefore(no, nosLugares[i] ?? null)
      })
      const mostrar = linhas.size ? [topoDaLista, recadoDaLista.no, ul] : [recadoDaLista.no, semNada]
      if (mostrar.some((no, i) => quadroDaLista.children[i] !== no) || quadroDaLista.children.length !== mostrar.length) quadroDaLista.replaceChildren(...mostrar)
      contagem.textContent = `${vivos.length} de ${MAX_AVISOS}`
      cheio.hidden = vivos.length < MAX_AVISOS
      novo.no.classList.toggle('aviso-fechado', !cheio.hidden && !novo.mudou())
      novo.conferir()
      if (focarDepoisDe) {
        const linha = [...linhas.values()].find((l) => l.no === seguinte)
        if (linha) linha.editar.focus({ preventScroll: true })
        else focar(quadroDaLista)
      }
    }

    // ---- Leitura ----

    async function carregar() {
      const primeira = !avisos
      const antes = JSON.stringify(agentes)
      if (primeira && !problema.firstChild) quadroDaLista.replaceChildren(esqueleto(3))
      try {
        const [lida] = await Promise.all([api('/api/avisos'), lerRelogio(), lerAgentes()])
        const nomes = lerNomes(lida.avisos)
        if (primeira) await Promise.race([nomes, new Promise((r) => setTimeout(r, ESPERA_NOMES_MS))])
        if (fechada) return
        avisos = lida.avisos
        problema.replaceChildren()
        corpo.hidden = false
        if (primeira) novo.acertarAtalho()
        if (JSON.stringify(agentes) !== antes) novo.agentesChegaram()
        pintar()
        novo.chegou(avisos)
        void nomes.then(() => fechada || pintar())
      } catch (e) {
        if (fechada || !primeira) return // com a lista na tela, a casca já avisa que não há contato
        corpo.hidden = true // o que o dono digitou fica guardado, só não aparece
        trocar(problema, falha(e, carregar))
      }
    }
    /** Relê sem alarde, na mesma fila das gravações: uma leitura atrasada não desfaz o que acabou de ser gravado. */
    const reler = () => void (fila = fila.then(carregar))

    const voltou = () => document.hidden || reler()
    document.addEventListener('visibilitychange', voltou)
    ouvir('contato', (tem) => tem && reler())
    const conferir = setInterval(() => pintar(), CONFERIR_MS)
    reler()
    return {
      fechar() {
        fechada = true
        clearInterval(conferir)
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
