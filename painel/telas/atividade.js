// Atividade: o que os agentes fizeram com cada conversa, e por quê; e as conversas de que eles estão fora.
// Nenhum texto de conversa passa por aqui: só nome, hora, agente, situação e motivo.
import { api } from '../api.js'
import { arrumar, botao, campo, confirmacao, el, esqueleto, falha, focar, fraseDoErro, icone, recado, trocar, vazio } from '../componentes.js'
import { formatarConta, plural } from '../lib.js'
import { linhaDePalhetas } from '../palheta.js'
import { conversasEmPausa, diaCurto, duracao, enderecoDoFiltro, esperaSemDecisao, horaDe, juntar, lerFiltro, lerMinutos, letreiroDa, minutosAteAmanhaCedo, motivoDa, numeroDigitado, passadaAoDono, ondePausar, pausadaAte, porDia, quemE, SITUACOES, UNIDADES, voltaDaPausa } from './atividade-lib.js'

const COLUNAS = 14 // "FORA DO ESCOPO"
const BUSCA_MS = 250
const PAUSAS_MS = 1_500 // quanto a lista espera pelas pausas, para o topo não a empurrar depois
const estreita = matchMedia('(max-width: 40rem)')

export const tela = {
  rota: 'atividade',
  titulo: 'Atividade',
  area: { rotulo: 'Atividade', icone: 'atividade', ordem: 10 },
  folha: true,
  tarefas: () => [
    // A lista inteira, e não o filtro "Sem resposta": fora do horário, pausa e agente desligado também são motivos.
    { ordem: 100, titulo: 'Por que o agente não respondeu?', texto: 'O motivo de cada mensagem que ficou sem resposta.', href: '#/atividade' },
    { ordem: 110, titulo: 'Pausar uma conversa', texto: 'O agente sai da conversa pelo tempo que você escolher.', href: '#/atividade?pausar=sim' },
  ],
  abrir(raiz, { estado, parametros, ouvir }) {
    let atual = estado
    let filtro = lerFiltro(parametros.get('situacao'))
    let linhas // `undefined` enquanto a primeira página não chega
    let proximo = null // de onde o servidor continua em "Carregar mais"
    let pausas // `undefined` enquanto não se sabe
    let esperam = [] // as conversas que o Início conta como sem resposta
    let abrindo = true
    let filtrou = false // o dono trocou o filtro nesta visita: o resultado é dito ao leitor de tela
    let geracao = 0 // muda com o filtro: a resposta pedida antes é descartada
    let fechada = false
    let sugerir // refaz as sugestões do quadro de escolher contato, quando a lista chega depois dele
    let quadro // o quadro de pausa aberto: { lugar, fechar }. Um por vez.
    let minutosPadrao // o tempo de pausa do servidor
    const cedo = [] // decisões que chegaram antes da primeira página
    const fila = new Map() // linhas novas esperando o dono acabar de ler
    const nos = new Map() // id → { no, mostrar }
    const dias = new Map() // dia → { no, titulo, lista }

    const secaoPausas = el('section', { className: 'pausas', 'aria-label': 'Conversas em pausa' })
    const filtros = filtroDeSituacao()
    const aviso = el('div')
    const novas = el('div', { className: 'novas' })
    const anuncio = el('span', { className: 'so-leitor', role: 'status' })
    const corpo = el('div', { className: 'decisoes', tabIndex: -1, role: 'region', 'aria-label': 'Decisões dos agentes' })
    const pe = el('div')
    // Até se saber das pausas, só o esqueleto: elas ficam no topo, e empurrariam o que já estivesse na tela.
    const chegando = esqueleto(4)
    const tudo = el('div', { hidden: true }, secaoPausas, filtros.no, aviso, el('div', {}, novas, corpo, pe))
    raiz.classList.add('tela-atividade')
    raiz.append(chegando, anuncio, tudo)

    const fuso = () => atual.fuso

    // ---- Pausar e retomar ----

    function receberPausas(lista) {
      vezDasPausas++
      pausas = lista
      semPausas.replaceChildren()
      desenharPausas()
      for (const n of [...nos.values(), ...deQuem]) n.mostrarPausa()
    }
    let vezDasPausas = 0 // a resposta pedida antes de uma mudança mais nova é velha
    function buscarPausas() {
      const vez = vezDasPausas
      return api('/api/pausas').then(
        (lista) => fechada || vez !== vezDasPausas || receberPausas(lista),
        (e) => {
          if (fechada || pausas) return // a lista que já está na tela continua valendo
          semPausas.replaceChildren(el('p', {}, `Não deu para ver as conversas em pausa. ${fraseDoErro(e)}`), botao('Tentar de novo', buscarPausas, { ocupado: 'Tentando…' }))
        },
      )
    }
    const emPausa = (enderecos) => pausadaAte(enderecos, pausas ?? [])

    /** Põe `conteudo` em `lugar`, no lugar do quadro que estiver aberto; ao fechar, o foco volta a `gatilho`. */
    function abrirQuadro(lugar, gatilho, conteudo) {
      quadro?.fechar()
      const este = {
        lugar,
        fechar() {
          const tinhaFoco = lugar.contains(document.activeElement)
          lugar.replaceChildren()
          gatilho?.setAttribute('aria-expanded', 'false')
          if (quadro === este) quadro = undefined
          if (tinhaFoco) (gatilho?.isConnected ? gatilho : secaoPausas.querySelector('button'))?.focus()
          if (adiado) explicarFiltro()
        },
      }
      quadro = este
      gatilho?.setAttribute('aria-expanded', 'true')
      lugar.replaceChildren(conteudo)
      focar(lugar)
      lugar.scrollIntoView({ block: 'nearest' })
    }

    const mudarPausa = async (corpoDoPedido) => receberPausas(await api('/api/pausas', { metodo: 'PUT', corpo: corpoDoPedido }))

    /** Escolher o tempo e pausar. `quem`: { nome, enderecos }. `dizer`: recado que fica depois de fechar. */
    function perguntarPausa({ quem, lugar, gatilho, dizer }) {
      const ateAntes = emPausa(quem.enderecos)
      const jaVolta = voltaDaPausa(ateAntes, fuso())
      const escolha = el(
        'select',
        {},
        [...(jaVolta ? [['', 'Escolha o novo tempo']] : []), ['padrao', rotuloDoPadrao()], ['120', '2 horas'], ['amanha', 'Até amanhã às 8h'], ['outro', 'Outro tempo']].map(([value, rotulo]) => el('option', { value }, rotulo)),
      )
      const tempo = campo({ rotulo: 'Por quanto tempo?', controle: escolha })
      const digitado = campo({ rotulo: 'Quanto tempo?', ajuda: 'No máximo 30 dias.', controle: el('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off' }) })
      const unidade = el('select', { 'aria-label': 'Unidade de tempo' }, Object.keys(UNIDADES).map((u) => el('option', { value: u, selected: u === 'horas' }, u)))
      const par = el('div', { className: 'tempo-e-unidade' })
      digitado.controle.replaceWith(par)
      par.append(digitado.controle, unidade)
      const volta = el('p', { className: 'nota', 'aria-live': 'polite' })
      const erro = recado()
      const minutos = () => ({ padrao: minutosPadrao, 120: 120, amanha: minutosAteAmanhaCedo(fuso()), outro: lerMinutos(digitado.controle.value, unidade.value) })[escolha.value]
      const mostrar = () => {
        digitado.no.hidden = escolha.value !== 'outro'
        digitado.erro('')
        tempo.erro('')
        const m = minutos()
        const ate = Date.now() + (m ?? 0) * 60_000
        volta.textContent = m ? `${ate < ateAntes ? 'Isto encurta a pausa: o' : 'O'} agente volta ${voltaDaPausa(ate, fuso())}.` : ''
      }
      escolha.addEventListener('change', mostrar)
      unidade.addEventListener('change', mostrar)
      digitado.controle.addEventListener('input', mostrar)
      const pergunta = confirmacao({
        titulo: jaVolta ? `Mudar a pausa com ${quem.nome}?` : `Pausar a conversa com ${quem.nome}?`,
        texto: el('div', {}, el('div', { className: 'pausa-tempo' }, el('p', {}, jaVolta ? `O agente já está fora desta conversa, e volta ${jaVolta}. O tempo novo vale no lugar deste.` : 'O agente para de responder nela, e você assume. Depois ele volta sozinho.'), tempo.no, digitado.no, volta), erro.no),
        confirmar: jaVolta ? 'Mudar a pausa' : 'Pausar',
        ocupado: 'Pausando…',
        async aoConfirmar() {
          erro.limpar()
          const m = minutos()
          if (!escolha.value) {
            tempo.erro('Escolha por quanto tempo.')
            return escolha.focus()
          }
          if (escolha.value === 'outro' && !m) {
            digitado.erro('Digite um número inteiro, de no máximo 30 dias.')
            digitado.controle.focus()
            return pergunta.querySelector('.acoes').scrollIntoView({ block: 'nearest' })
          }
          try {
            for (const chat of ondePausar(quem.enderecos, pausas ?? [])) await mudarPausa({ chat, pausado: true, ...(escolha.value !== 'padrao' && { minutos: m }) })
          } catch (e) {
            return dizerErro(erro, e)
          }
          quadro?.fechar()
          dizer.certo(`Pausada. O agente volta à conversa com ${quem.nome} ${voltaDaPausa(emPausa(quem.enderecos), fuso())}.`)
        },
        aoCancelar: () => quadro?.fechar(),
      })
      digitado.controle.addEventListener('keydown', (e) => e.key === 'Enter' && pergunta.querySelector('.acoes .botao').click())
      mostrar()
      abrirQuadro(lugar, gatilho, pergunta)
      if (minutosPadrao === undefined)
        api('/api/ajustes').then(
          (ajustes) => {
            minutosPadrao = ajustes.find((a) => a.chave === 'agentPauseMinutes')?.valor
            escolha.querySelector('[value=padrao]').textContent = rotuloDoPadrao()
            mostrar()
          },
          () => undefined, // sem o número, "tempo padrão" ainda funciona
        )
    }
    /** O recado empurra os botões para baixo: no celular, para trás da barra. */
    function dizerErro(erro, e) {
      erro.erro(e)
      erro.no.closest('.quadro').querySelector('.acoes').scrollIntoView({ block: 'nearest' })
    }
    const rotuloDoPadrao = () => (minutosPadrao ? `Tempo padrão (${duracao(minutosPadrao)})` : 'Tempo padrão')

    function perguntarRetomada({ quem, lugar, gatilho, dizer }) {
      const erro = recado()
      const texto = atual.modoAutonomo ? 'O agente volta a responder nela agora, sem pedir a sua aprovação.' : 'A pausa acaba agora. O modo autônomo está desligado: quando você ligar, o agente responde nela sem pedir a sua aprovação.'
      const pergunta = confirmacao({
        titulo: `Devolver a conversa com ${quem.nome} ao agente?`,
        texto: el('div', {}, el('p', {}, texto), erro.no),
        confirmar: 'Retomar agora',
        ocupado: 'Retomando…',
        async aoConfirmar() {
          erro.limpar()
          try {
            await mudarPausa({ chat: quem.enderecos[0], pausado: false })
          } catch (e) {
            return dizerErro(erro, e)
          }
          quadro?.fechar()
          dizer.certo(`A conversa com ${quem.nome} voltou para o agente.`)
        },
        aoCancelar: () => quadro?.fechar(),
      })
      pergunta.querySelector('.acoes').append(botao('Mudar o tempo', () => perguntarPausa({ quem, lugar, gatilho, dizer }), { discreto: true }))
      abrirQuadro(lugar, gatilho, pergunta)
    }

    // ---- Conversas em pausa ----

    const dizerDasPausas = recado()
    const listaDePausas = el('ul', { className: 'lista lista-pausas' })
    const lugarDaNova = el('div')
    const pausarOutra = el('button', { type: 'button', className: 'botao', 'aria-expanded': 'false', onclick: () => (quadro?.lugar === lugarDaNova ? quadro.fechar() : escolherContato()) }, 'Pausar uma conversa')
    const tituloDasPausas = el('h2')
    const semPausas = el('div', { className: 'sem-pausas', role: 'status' })
    const verTodas = el('button', { type: 'button', className: 'botao discreto', onclick: () => ((todasAsPausas = !todasAsPausas), desenharPausas()) })
    let todasAsPausas = false
    secaoPausas.append(el('div', { className: 'pausas-topo' }, tituloDasPausas, pausarOutra), semPausas, lugarDaNova, listaDePausas, verTodas, dizerDasPausas.no)

    const nosDasPausas = new Map() // contato → { no, mostrar }
    function desenharPausas() {
      const todas = conversasEmPausa(pausas ?? [], linhas).filter((p) => p.ate > Date.now())
      // No celular a lista de decisões não pode sair da primeira tela: só a pausa que acaba antes fica à vista.
      const aVista = estreita.matches ? (todas.length > 2 ? 1 : 2) : 3
      const visiveis = todasAsPausas ? todas : todas.slice(0, aVista)
      tituloDasPausas.textContent = todas.length ? `${todas.length} em pausa` : ''
      tituloDasPausas.hidden = !todas.length
      secaoPausas.classList.toggle('sem-nenhuma', !todas.length)
      pausarOutra.textContent = todas.length ? 'Pausar outra' : 'Pausar uma conversa'
      const tinhaFoco = listaDePausas.contains(document.activeElement) || document.activeElement === verTodas
      const querem = visiveis.map((p) => {
        if (!nosDasPausas.has(p.chave)) nosDasPausas.set(p.chave, linhaDePausa(p))
        nosDasPausas.get(p.chave).mostrar(p)
        return nosDasPausas.get(p.chave).no
      })
      for (const [chave, { no }] of nosDasPausas)
        if (!querem.includes(no)) {
          if (quadro && no.contains(quadro.lugar)) quadro.fechar()
          nosDasPausas.delete(chave)
        }
      arrumar(listaDePausas, querem)
      listaDePausas.hidden = !visiveis.length
      verTodas.hidden = todas.length <= aVista
      verTodas.textContent = todasAsPausas ? 'Mostrar menos' : `Ver as ${todas.length} conversas em pausa`
      verTodas.setAttribute('aria-expanded', String(todasAsPausas))
      // A linha acabou, ou o botão sumiu, com o foco ali.
      if (tinhaFoco && !listaDePausas.contains(document.activeElement) && (verTodas.hidden || document.activeElement !== verTodas)) pausarOutra.focus()
    }
    function linhaDePausa(p) {
      let desta = p
      const nome = el('span', { className: 'linha-titulo' })
      const volta = el('span', { className: 'linha-texto' })
      const lugar = el('div', { className: 'quadro-da-linha' })
      const retomar = el('button', { type: 'button', className: 'botao discreto', 'aria-expanded': 'false', onclick: () => {
        dizerDasPausas.limpar()
        if (quadro?.lugar === lugar) quadro.fechar()
        else perguntarRetomada({ quem: desta, lugar, gatilho: retomar, dizer: dizerDasPausas })
      } }, 'Retomar')
      return {
        no: el('li', { className: 'pausa' }, nome, volta, retomar, lugar),
        mostrar(nova) {
          desta = nova
          nome.textContent = nova.nome
          volta.textContent = `O agente volta ${voltaDaPausa(nova.ate, fuso())}`
          retomar.setAttribute('aria-label', `Retomar a conversa com ${nova.nome}`)
        },
      }
    }

    /** Pausar quem não está na lista: procura na agenda, ou usa o número digitado. */
    function escolherContato() {
      dizerDasPausas.limpar()
      const busca = campo({ rotulo: 'Com quem?', ajuda: 'O nome na sua agenda ou o número com DDD.', controle: el('input', { type: 'search', autocomplete: 'off', enterKeyHint: 'search' }) })
      const achados = el('div', { 'aria-live': 'polite' })
      const id = 'escolher-contato'
      let espera
      let pedido = 0
      const escolher = (quem) => {
        clearTimeout(espera)
        perguntarPausa({ quem, lugar: lugarDaNova, gatilho: pausarOutra, dizer: dizerDasPausas })
      }
      const subtitulo = (q) => {
        const volta = voltaDaPausa(emPausa(q.enderecos), fuso())
        return [q.numero !== q.nome && q.numero, volta && `em pausa, volta ${volta}`].filter(Boolean).join(', ')
      }
      const opcoes = (titulo, quens) =>
        achados.replaceChildren(
          el('p', { className: 'nota' }, titulo),
          el('ul', { className: 'lista contatos' }, quens.map((q) => el('li', {}, el('button', { type: 'button', className: 'achado', onclick: () => escolher(q) }, el('span', { className: 'linha-titulo' }, q.nome), subtitulo(q) && el('span', { className: 'linha-texto' }, subtitulo(q)), icone('seta'))))),
        )
      const comNumero = (nome, enderecos) => {
        const numero = enderecos.find((e) => e.endsWith('@s.whatsapp.net'))
        return { nome: quemE(nome, enderecos), enderecos: numero ? [numero, ...enderecos.filter((e) => e !== numero)] : enderecos, numero: numero && formatarConta(numero) }
      }
      function recentes() {
        const vistos = new Map()
        for (const l of linhas ?? []) if (l.agente && !emPausa(l.enderecos)) vistos.set(quemE(l.nome, l.enderecos), l.enderecos)
        const quens = [...vistos].slice(0, estreita.matches ? 3 : 5).map(([nome, enderecos]) => comNumero(nome, enderecos))
        if (quens.length) opcoes('Conversas recentes', quens)
        else achados.replaceChildren()
      }
      async function procurar(texto) {
        const este = ++pedido
        const numero = numeroDigitado(texto)
        if (texto.length < 2) return recentes()
        try {
          const contatos = await api(`/api/contatos?${new URLSearchParams({ busca: numero?.busca ?? texto })}`)
          if (este !== pedido) return
          const quens = contatos.slice(0, 8).map((c) => comNumero(c.nome ?? c.apelido, c.jids))
          // Número inteiro: primeiro quem já está na agenda; fora dela, diz isso antes de o dono escolher.
          const digitado = numero?.jid && !quens.some((q) => q.enderecos.includes(numero.jid)) && comNumero(null, [numero.jid])
          if (digitado && !quens.length) opcoes('Este número não está na sua agenda. Confira antes de escolher.', [digitado])
          else if (numero && !numero.jid && !quens.length) achados.replaceChildren(el('p', { className: 'nota' }, 'Não dá para saber de que país é este número. Comece com + e o código do país, como +55 11 90000-0000.'))
          else if (digitado) opcoes('Com final parecido na sua agenda, e o número que você digitou:', [...quens, digitado])
          else if (quens.length) opcoes(contatos.length > 8 ? 'Os 8 primeiros. Digite mais para achar outro.' : plural(quens.length, 'contato', 'contatos'), quens)
          else achados.replaceChildren(el('p', { className: 'nota' }, 'Ninguém na agenda com esse nome. Você também pode digitar o número com DDD, como 11 90000-0000.'))
        } catch (e) {
          if (este !== pedido) return
          const r = recado()
          r.erro(e)
          achados.replaceChildren(r.no)
        }
      }
      busca.controle.addEventListener('input', () => {
        clearTimeout(espera)
        pedido++
        if (busca.controle.value.trim().length > 1) achados.replaceChildren(el('p', { className: 'nota' }, 'Procurando…')) // o que estava ali já não vale
        espera = setTimeout(procurar, BUSCA_MS, busca.controle.value.trim())
      })
      recentes()
      sugerir = () => busca.controle.isConnected && !busca.controle.value && recentes()
      abrirQuadro(
        lugarDaNova,
        pausarOutra,
        el(
          'section',
          { className: 'quadro confirmacao', 'aria-labelledby': id, onkeydown: (e) => e.key === 'Escape' && quadro?.fechar() },
          el('h2', { id, tabIndex: -1 }, 'Pausar uma conversa'),
          busca.no,
          achados,
          el('div', { className: 'acoes' }, botao('Cancelar', () => quadro?.fechar())),
        ),
      )
      busca.controle.focus()
    }

    // ---- Filtro ----

    function filtroDeSituacao() {
      const opcoes = [['', 'Todas'], ...Object.entries(SITUACOES).map(([valor, { palheta }]) => [valor, palheta])]
      const controles = opcoes.map(([value]) => el('input', { type: 'radio', name: 'situacao', value, checked: value === filtro, onchange: () => filtrar(value) }))
      return {
        no: el('fieldset', { className: 'filtro' }, el('legend', { className: 'so-leitor' }, 'Mostrar'), el('div', { className: 'filtro-opcoes' }, opcoes.map(([, rotulo], i) => el('label', {}, controles[i], el('span', {}, rotulo))))),
        marcar(valor) {
          for (const c of controles) c.checked = c.value === valor
          const marcado = controles.find((c) => c.checked).parentElement
          const trilho = marcado.parentElement
          trilho.scrollTo({ left: marcado.offsetLeft - (trilho.clientWidth - marcado.offsetWidth) / 2 })
        },
      }
    }
    function filtrar(situacao) {
      filtro = situacao
      history.replaceState(null, '', enderecoDoFiltro(filtro)) // sem `hashchange`: a tela não reabre e o foco fica no filtro
      filtros.marcar(filtro)
      if (quadro && !secaoPausas.contains(quadro.lugar)) quadro.fechar()
      geracao++
      filtrou = true
      anuncio.textContent = ''
      linhas = undefined
      fila.clear()
      mostrarFila()
      explicarFiltro()
      pe.replaceChildren()
      corpo.replaceChildren(esqueleto(4))
      void carregar()
    }

    /**
     * O que o filtro mostra, quando o nome dele não basta. O Início conta toda conversa que espera o dono; "Sem resposta"
     * é só o que o agente tentou. Quem espera por outro motivo aparece aqui em cima, com ele.
     */
    let explicado = ''
    let adiado = false // há um quadro aberto numa destas linhas: refaz quando ele fechar
    let todosOsQueEsperam = false
    let deQuem = [] // as linhas daqui de cima
    const outros = () => esperam.filter((e) => e.ultima?.situacao !== 'sem_resposta')
    function explicarFiltro() {
      adiado = !!quadro && aviso.contains(quadro.lugar)
      if (adiado) return
      const n = filtro === 'sem_resposta' ? esperam.length : 0
      const quens = n ? outros() : []
      const agora = JSON.stringify([filtro === 'em_pausa', n, quens, todosOsQueEsperam])
      if (agora === explicado) return
      explicado = agora
      const aVista = todosOsQueEsperam || quens.length <= 4 ? quens : quens.slice(0, 3)
      const comDecisao = aVista.filter((e) => e.ultima).map((e) => [e, criarLinha({ ...e.ultima, nome: e.nome }, { comDia: true })])
      deQuem = comDecisao.map(([, feita]) => feita)
      const linhasDeQuem = aVista.map((e) => {
        const feita = comDecisao.find(([x]) => x === e)?.[1].no
        return feita ?? el('li', { className: 'decisao' }, el('span'), el('div', { className: 'quem' }, el('span', { className: 'linha-titulo' }, quemE(e.nome, e.enderecos))), el('p', { className: 'nota motivo' }, esperaSemDecisao(e.enderecos)))
      })
      const abre = quens.length > 4 && el('button', { type: 'button', className: 'botao discreto', 'aria-expanded': String(todosOsQueEsperam), onclick: () => ((todosOsQueEsperam = !todosOsQueEsperam), explicarFiltro()) }, todosOsQueEsperam ? 'Mostrar menos' : `Ver as ${quens.length} que o agente não tentou responder`)
      const tinhaFoco = aviso.contains(document.activeElement)
      aviso.replaceChildren(
        ...[
          n && el('h2', {}, `${plural(n, 'conversa espera', 'conversas esperam')} você`),
          n && el('p', { className: 'nota' }, 'Responda pelo celular ou peça ao Claude.'),
          filtro === 'em_pausa' && el('p', { className: 'nota' }, 'O que chegou enquanto o agente estava fora da conversa.'),
          linhasDeQuem.length && el('div', { className: 'decisoes' }, el('ul', { className: 'lista' }, linhasDeQuem)),
          abre,
        ].filter(Boolean),
      )
      if (tinhaFoco) (abre || filtros.no.querySelector(':checked')).focus()
    }
    function receberEsperam(quem) {
      const antes = outros().length
      esperam = quem
      explicarFiltro()
      if (linhas && !linhas.length && !antes !== !outros().length) desenhar()
      for (const l of linhas ?? []) if (l.situacao === 'sem_resposta' || l.situacao === 'passou_ao_dono') nos.get(l.id)?.mostrarEspera()
      for (const feita of deQuem) feita.mostrarEspera()
    }
    const espera = (l) => esperam.some((e) => l.enderecos.includes(e.chat))

    // ---- Lista ----

    const buscar = (antes) => api(`/api/atividade?${new URLSearchParams({ limite: 50, ...(filtro && { situacao: filtro }), ...(antes && { antes }) })}`)

    /** A primeira página: na abertura, na troca de filtro e quando o contato volta. */
    async function carregar() {
      const esta = geracao
      try {
        const pagina = await buscar()
        if (abrindo) await pronta
        if (esta !== geracao || fechada) return
        abrindo = false
        esperam = pagina.esperam
        for (const l of cedo) atualizarUltima(l)
        explicarFiltro()
        // Ficou fora por muito tempo: sem linha em comum haveria um buraco no meio, então a lista recomeça.
        const emenda = linhas?.length && (!pagina.proximo || pagina.linhas.some((l) => linhas.some((x) => x.id === l.id && x.ts === l.ts)))
        if (emenda) {
          receber(pagina.linhas)
          return receberEsperam(esperam)
        }
        const primeira = !linhas
        linhas = juntar(pagina.linhas, ...cedo.splice(0).filter(serve))
        proximo = pagina.proximo
        fila.clear()
        mostrarFila()
        desenhar()
        sugerir?.()
        if (primeira && filtrou) anuncio.textContent = linhas.length ? `${plural(linhas.length, 'linha', 'linhas')}${proximo ? ' ou mais' : ''}: ${filtro ? SITUACOES[filtro].palheta : 'Todas'}.` : 'Nada nesta situação.'
      } catch (e) {
        abrindo = false
        if (esta !== geracao || fechada || linhas) return
        trocar(corpo, falha(e, carregar))
        anuncio.textContent = `Não deu para carregar. ${fraseDoErro(e)}`
      }
    }

    async function carregarMais(dizer) {
      const esta = geracao
      dizer.limpar()
      try {
        const pagina = await buscar(proximo)
        if (esta !== geracao || fechada) return
        const primeira = pagina.linhas.find((l) => !nos.has(l.id))
        linhas = juntar(linhas, ...pagina.linhas.filter((l) => !fila.has(l.id)))
        proximo = pagina.proximo
        const tinhaFoco = pe.contains(document.activeElement)
        desenhar()
        // Quem chegou pelo teclado continua de onde estava: na primeira linha que entrou.
        if (tinhaFoco && primeira) nos.get(primeira.id).no.focus({ preventScroll: true })
      } catch (e) {
        if (esta === geracao) dizer.erro(e)
      }
    }

    const serve = (l) => !filtro || l.situacao === filtro
    /** O dono está lendo ou decidindo mais abaixo: a linha nova espera, em vez de empurrar. */
    const lendo = () => corpo.getBoundingClientRect().top < 0 || (corpo.contains(document.activeElement) && document.activeElement !== corpo) || (!!quadro && !secaoPausas.contains(quadro.lugar))

    /** A decisão nova passa a ser o motivo de a conversa esperar. */
    function atualizarUltima(l) {
      const quem = esperam.find((e) => e.enderecos.includes(l.chat))
      if (quem && l.ts >= (quem.ultima?.ts ?? 0)) quem.ultima = l
    }

    /** Decisões que chegaram ao vivo, ou que a volta do contato trouxe. */
    function receber(chegaram) {
      if (!linhas) return void cedo.push(...chegaram)
      chegaram.forEach(atualizarUltima)
      explicarFiltro()
      const entram = []
      for (const l of chegaram) {
        const antiga = linhas.find((x) => x.id === l.id)
        if (antiga?.ts === l.ts) {
          if (JSON.stringify(antiga) === JSON.stringify(l)) continue
          linhas = juntar(linhas, l)
          nos.get(l.id)?.mostrar(l, true) // mudou de situação onde está: vira na palheta
        } else if (antiga || serve(l)) entram.push(l)
      }
      if (!entram.length) return
      if (lendo()) {
        for (const l of entram) fila.set(l.id, l)
        return mostrarFila()
      }
      linhas = juntar(linhas, ...entram)
      desenhar(new Set(entram.map((l) => l.id)))
      const [l] = entram
      anuncio.textContent = entram.length > 1 ? `${plural(entram.length, 'linha nova', 'linhas novas')} no topo.` : `Linha nova: ${quemE(l.nome, l.enderecos)}, ${letreiroDa(l).texto.toLocaleLowerCase('pt-BR')}.`
    }

    function mostrarFila() {
      const n = fila.size
      if (!n) return novas.replaceChildren()
      const rotulo = `Mostrar ${plural(n, 'linha nova', 'linhas novas')}`
      if (novas.firstChild) novas.firstChild.lastChild.textContent = rotulo
      else novas.append(el('button', { type: 'button', className: 'botao', onclick: soltarFila }, rotulo))
      anuncio.textContent = `${plural(n, 'linha nova', 'linhas novas')} no topo.`
    }
    function soltarFila() {
      if (quadro && corpo.contains(quadro.lugar)) quadro.fechar()
      linhas = juntar(linhas, ...fila.values())
      const chegaram = new Set(fila.keys())
      fila.clear()
      corpo.focus({ preventScroll: true })
      mostrarFila()
      corpo.scrollIntoView({ block: 'start' })
      desenhar(chegaram)
    }

    /** Põe na tela o que está em `linhas`. `chegaram`: ids que entram virando a palheta. */
    function desenhar(chegaram = new Set()) {
      const tinhaFoco = corpo.contains(document.activeElement)
      if (!linhas.length) {
        nos.clear()
        dias.clear()
        const noFiltro = filtros.no.contains(document.activeElement)
        filtros.no.hidden = !filtro
        pe.replaceChildren()
        trocar(corpo, semLinhas())
        return void (noFiltro && !filtro && focar(corpo))
      }
      filtros.no.hidden = false
      const vivos = new Set(linhas.map((l) => l.id))
      for (const id of nos.keys()) if (!vivos.has(id)) nos.delete(id)
      const grupos = porDia(linhas, fuso())
      for (const chave of dias.keys()) if (!grupos.some((g) => g.chave === chave)) dias.delete(chave)
      const secoes = grupos.map(({ chave, titulo, linhas: doDia }) => {
        if (!dias.has(chave)) {
          const id = `dia-${chave}`
          const [h, lista] = [el('h2', { id }), el('ul', { className: 'lista' })]
          dias.set(chave, { no: el('section', { className: 'dia', 'aria-labelledby': id }, h, lista), titulo: h, lista })
        }
        const dia = dias.get(chave)
        dia.titulo.textContent = titulo
        arrumar(dia.lista, doDia.map((l) => {
          if (!nos.has(l.id)) nos.set(l.id, criarLinha(l))
          else if (chegaram.has(l.id) || nos.get(l.id).ts() !== l.ts) nos.get(l.id).mostrar(l)
          return nos.get(l.id).no
        }))
        return dia.no
      })
      arrumar(corpo, secoes)
      if (tinhaFoco && !corpo.contains(document.activeElement)) focar(corpo) // era o botão de "Tentar de novo"
      // Só a linha que está à vista vira; e as medidas vêm antes das mudanças, para a lista longa não travar.
      for (const no of [...chegaram].map((id) => nos.get(id)).filter((n) => n?.aVista())) no.chegar()
      desenharPe()
    }

    function semLinhas() {
      const verTodas = () => botao('Ver todas', () => (filtrar(''), filtros.no.querySelector(':checked').focus()))
      if (filtro === 'sem_resposta' && outros().length) return el('div', { className: 'vazio' }, el('p', {}, 'Fora essas, nenhuma tentativa de resposta do agente falhou.'), verTodas())
      if (filtro) return vazio({ titulo: 'Nada nesta situação', texto: `Nenhuma decisão está como "${SITUACOES[filtro].palheta}".`, acao: verTodas() })
      const desligado = !atual.modoAutonomo
      return vazio({
        titulo: 'Nenhuma decisão ainda',
        texto: `Cada mensagem que chegar a um agente aparece aqui, com o que ele fez e por quê.${desligado ? ' O modo autônomo está desligado: por enquanto, nenhum agente responde.' : ''}`,
        acao: desligado && el('a', { className: 'botao', href: '#/autonomo' }, 'Ver o modo autônomo'),
      })
    }

    const dizerDoPe = recado()
    const maisAntigas = botao('Carregar mais', () => carregarMais(dizerDoPe), { ocupado: 'Carregando…' })
    let paginou = false
    function desenharPe() {
      paginou ||= !!proximo
      if (proximo) maisAntigas.isConnected || pe.replaceChildren(el('div', { className: 'acoes' }, maisAntigas), dizerDoPe.no)
      else pe.replaceChildren(...(paginou ? [el('p', { className: 'nota fim' }, 'Não há nada mais antigo que isto.')] : []))
    }

    function criarLinha(inicial, { comDia = false } = {}) {
      let l = inicial
      let resposta // criado quando o dono age nesta linha
      const quando = el('time')
      const nome = el('span', { className: 'linha-titulo' })
      const agente = el('span', { className: 'linha-texto agente' })
      const motivo = el('p', { className: 'nota motivo' })
      const lugar = el('div', { className: 'quadro-da-linha' })
      const acao = el('button', { type: 'button', className: 'botao discreto', 'aria-expanded': 'false', onclick: agir })
      // Só na conversa que um agente passou ao dono, enquanto ela espera: ele resolveu por fora e tira a pendência daqui.
      const resolver = botao('Já resolvi', resolverPassagem, { discreto: true, ocupado: 'Marcando…' })
      const passagem = el('div', { className: 'passagem', hidden: true }, resolver)
      let palhetas = linhaDePalhetas(COLUNAS)
      const situacao = el('div', { className: 'situacao' }, palhetas.no)
      const no = el('li', { className: 'decisao', tabIndex: -1 }, quando, el('div', { className: 'quem' }, nome, agente), acao, situacao, motivo, passagem, lugar)

      const virar = () => {
        const { texto, tom } = letreiroDa(l, espera(l))
        palhetas.mostrar(texto, { tom })
      }
      function mostrarEspera() {
        virar()
        motivo.textContent = motivoDa(l, espera(l))
        motivo.hidden = !motivo.textContent
        passagem.hidden = !(l.situacao === 'passou_ao_dono' && passadaAoDono(l.enderecos, esperam))
      }
      async function resolverPassagem() {
        if (!resposta) no.append((resposta = recado()).no)
        resposta.limpar()
        try {
          const tinhaFoco = passagem.contains(document.activeElement)
          receberEsperam(await api('/api/passagens', { metodo: 'PUT', corpo: { chat: l.chat, aberta: false } }))
          resposta.certo('Esta conversa já não espera você.')
          if (tinhaFoco) no.focus() // o botão some com a pendência: o foco fica na linha
        } catch (e) {
          resposta.erro(e)
        }
      }
      const aVista = () => {
        const { top, bottom } = no.getBoundingClientRect()
        return bottom > 0 && top < innerHeight
      }
      const pausada = () => emPausa(l.enderecos)
      function mostrarPausa() {
        // Sem agente nesta conversa não há o que pausar.
        const ate = pausada()
        acao.hidden = !pausas || (!l.agente && !ate)
        acao.textContent = ate ? 'Retomar' : 'Pausar'
        const volta = ate && `em pausa até ${voltaDaPausa(ate, fuso()).replace('hoje às ', '')}`
        agente.textContent = [l.agente && `agente ${l.agente}`, volta].filter(Boolean).join(', ')
        agente.hidden = !agente.textContent
        acao.setAttribute('aria-label', `${acao.textContent} a conversa com ${quemE(l.nome, l.enderecos)}`)
      }
      function agir() {
        if (quadro?.lugar === lugar) return quadro.fechar()
        if (!resposta) no.append((resposta = recado()).no)
        resposta.limpar()
        const pedido = { quem: { nome: quemE(l.nome, l.enderecos), enderecos: [l.chat, ...l.enderecos.filter((e) => e !== l.chat)] }, lugar, gatilho: acao, dizer: resposta }
        if (pausada()) perguntarRetomada(pedido)
        else perguntarPausa(pedido)
      }
      function mostrar(nova, girar = false) {
        l = nova
        quando.dateTime = new Date(l.ts).toISOString()
        quando.textContent = [comDia && diaCurto(l.ts, fuso()), horaDe(l.ts, fuso())].filter(Boolean).join(' ')
        nome.textContent = quemE(l.nome, l.enderecos)
        // Fora da tela ninguém vê a palheta virar: uma nova já aparece pronta.
        if (!girar || !aVista()) situacao.replaceChildren((palhetas = linhaDePalhetas(COLUNAS)).no)
        mostrarEspera()
        mostrarPausa()
      }
      mostrar(inicial)
      return {
        no,
        ts: () => l.ts,
        mostrar,
        mostrarPausa,
        mostrarEspera,
        aVista,
        /** Linha que acabou de chegar: as palhetas em branco viram até a palavra. */
        chegar() {
          situacao.replaceChildren((palhetas = linhaDePalhetas(COLUNAS)).no)
          palhetas.mostrar(' ', { dito: letreiroDa(l).texto })
          virar()
        },
      }
    }

    // ---- Ligar tudo ----

    ouvir('atividade', (l) => receber([l]))
    ouvir('esperam', receberEsperam)
    ouvir('pausas', receberPausas)
    ouvir('contato', (tem) => {
      if (!tem || abrindo) return // na abertura, a primeira carga já está a caminho
      void carregar()
      void buscarPausas()
    })
    desenharPausas()
    corpo.append(esqueleto(4))
    const pronta = Promise.race([buscarPausas(), new Promise((r) => setTimeout(r, PAUSAS_MS))]).then(() => {
      if (fechada) return
      chegando.remove()
      tudo.hidden = false
      filtros.marcar(filtro)
      if (!parametros.get('pausar')) return
      history.replaceState(null, '', enderecoDoFiltro(filtro)) // recarregar a página não reabre o quadro
      escolherContato()
    })
    void carregar()

    return {
      atualizar(novo) {
        const mudouModo = novo.modoAutonomo !== atual.modoAutonomo
        atual = novo
        if (mudouModo && linhas && !linhas.length) desenhar()
      },
      fechar: () => void (fechada = true),
    }
  },
}
