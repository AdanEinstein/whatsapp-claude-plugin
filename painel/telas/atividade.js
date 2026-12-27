// Atividade: o que os agentes fizeram com cada conversa, e por quê; e as conversas de que eles estão fora.
// Nenhum texto de conversa passa por aqui: só nome, hora, agente, situação e motivo.
import { api } from '../api.js'
import { botao, campo, confirmacao, el, esqueleto, falha, focar, icone, recado, trocar, vazio } from '../componentes.js'
import { formatarConta, plural } from '../lib.js'
import { linhaDePalhetas } from '../palheta.js'
import { duracao, enderecoDoFiltro, horaDe, juntar, lerFiltro, lerMinutos, letreiroDa, minutosAteAmanhaCedo, motivoDa, pausadaAte, porDia, quemE, SITUACOES, voltaDaPausa } from './atividade-lib.js'

const COLUNAS = 14 // "FORA DO ESCOPO"
const PAUSAS_A_VISTA = 3
const BUSCA_MS = 250

export const tela = {
  rota: 'atividade',
  titulo: 'Atividade',
  area: { rotulo: 'Atividade', icone: 'atividade', ordem: 10 },
  folha: true,
  tarefas: () => [
    { ordem: 100, titulo: 'Por que o agente não respondeu?', texto: 'O motivo de cada mensagem que ficou sem resposta.', href: '#/atividade?situacao=sem-resposta' },
    { ordem: 110, titulo: 'Pausar uma conversa', texto: 'O agente sai da conversa pelo tempo que você escolher.', href: '#/atividade?pausar=sim' },
  ],
  abrir(raiz, { estado, parametros, ouvir }) {
    let atual = estado
    let filtro = lerFiltro(parametros.get('situacao'))
    let linhas // `undefined` enquanto a primeira página não chega
    let proximo = null // de onde o servidor continua em "Carregar mais"
    let pausas = []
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
    raiz.append(secaoPausas, filtros.no, aviso, anuncio, el('div', {}, novas, corpo, pe))

    const fuso = () => atual.fuso

    // ---- Pausar e retomar ----

    function receberPausas(lista) {
      pausas = lista
      desenharPausas()
      for (const l of linhas ?? []) nos.get(l.id)?.mostrarPausa()
    }
    const buscarPausas = () => api('/api/pausas').then((lista) => fechada || receberPausas(lista), () => undefined) // sem ela, a lista segue útil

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
      const escolha = el(
        'select',
        {},
        [['padrao', rotuloDoPadrao()], ['120', '2 horas'], ['amanha', 'Até amanhã às 8h'], ['outro', 'Outro tempo']].map(([value, rotulo]) => el('option', { value }, rotulo)),
      )
      const tempo = campo({ rotulo: 'Por quanto tempo?', controle: escolha })
      const digitado = campo({ rotulo: 'Quantos minutos?', ajuda: 'De 1 a 43.200, que são 30 dias.', controle: el('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off' }) })
      const volta = el('p', { className: 'nota', 'aria-live': 'polite' })
      const erro = recado()
      const minutos = () => ({ padrao: minutosPadrao, 120: 120, amanha: minutosAteAmanhaCedo(fuso()), outro: lerMinutos(digitado.controle.value) })[escolha.value]
      const mostrar = () => {
        digitado.no.hidden = escolha.value !== 'outro'
        digitado.erro('')
        const m = minutos()
        volta.textContent = m ? `O agente volta ${voltaDaPausa(Date.now() + m * 60_000, fuso())}.` : ''
      }
      escolha.addEventListener('change', mostrar)
      digitado.controle.addEventListener('input', mostrar)
      const pergunta = confirmacao({
        titulo: `Pausar a conversa com ${quem.nome}?`,
        texto: el('div', {}, el('div', { className: 'pausa-tempo' }, el('p', {}, 'O agente para de responder nela, e você assume. Depois ele volta sozinho.'), tempo.no, digitado.no, volta), erro.no),
        confirmar: 'Pausar',
        ocupado: 'Pausando…',
        async aoConfirmar() {
          erro.limpar()
          const m = minutos()
          if (escolha.value === 'outro' && !m) {
            digitado.erro('Digite um número inteiro de 1 a 43.200.')
            return digitado.controle.focus()
          }
          try {
            await mudarPausa({ chat: quem.enderecos[0], pausado: true, ...(escolha.value !== 'padrao' && { minutos: m }) })
          } catch (e) {
            return dizerErro(erro, e)
          }
          quadro?.fechar()
          dizer.certo(`Pausada. O agente volta à conversa com ${quem.nome} ${voltaDaPausa(pausadaAte(quem.enderecos, pausas), fuso())}.`)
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
            escolha.options[0].textContent = rotuloDoPadrao()
            mostrar()
          },
          () => undefined, // sem o número, "tempo padrão" ainda funciona
        )
    }
    /** O recado de erro sai acima dos botões: no celular, pode estar atrás da barra de baixo. */
    function dizerErro(erro, e) {
      erro.erro(e)
      erro.no.scrollIntoView({ block: 'nearest' })
    }
    const rotuloDoPadrao = () => (minutosPadrao ? `Tempo padrão (${duracao(minutosPadrao)})` : 'Tempo padrão')

    function perguntarRetomada({ quem, lugar, gatilho, dizer }) {
      const erro = recado()
      const texto = atual.modoAutonomo ? 'O agente volta a responder nela agora, sem pedir a sua aprovação.' : 'A pausa acaba agora. O modo autônomo está desligado: quando você ligar, o agente responde nela sem pedir a sua aprovação.'
      abrirQuadro(
        lugar,
        gatilho,
        confirmacao({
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
        }),
      )
    }

    // ---- Conversas em pausa ----

    const dizerDasPausas = recado()
    const listaDePausas = el('ul', { className: 'lista lista-pausas' })
    const lugarDaNova = el('div')
    const pausarOutra = el('button', { type: 'button', className: 'botao', 'aria-expanded': 'false', onclick: () => (quadro?.lugar === lugarDaNova ? quadro.fechar() : escolherContato()) }, 'Pausar uma conversa')
    const tituloDasPausas = el('h2')
    const verTodas = el('button', { type: 'button', className: 'botao discreto', onclick: () => ((todasAsPausas = !todasAsPausas), desenharPausas()) })
    let todasAsPausas = false
    secaoPausas.append(el('div', { className: 'pausas-topo' }, tituloDasPausas, pausarOutra), lugarDaNova, listaDePausas, verTodas, dizerDasPausas.no)

    const nosDasPausas = new Map() // conversa → { no, mostrar }
    /** A mesma conversa pode estar em pausa pelos dois endereços: uma linha só, com a volta mais tardia. */
    function conversasEmPausa() {
      const juntas = []
      for (const p of pausas) {
        const conhecida = (linhas ?? []).find((l) => l.enderecos.includes(p.chat))
        const enderecos = conhecida?.enderecos ?? [p.chat]
        const mesma = juntas.find((j) => j.enderecos.includes(p.chat))
        if (mesma) mesma.ate = Math.max(mesma.ate, p.ate)
        else juntas.push({ chat: p.chat, ate: p.ate, enderecos: [p.chat, ...enderecos.filter((e) => e !== p.chat)], nome: quemE(p.nome ?? conhecida?.nome, enderecos) })
      }
      return juntas.sort((a, b) => a.ate - b.ate)
    }
    function desenharPausas() {
      const todas = conversasEmPausa().filter((p) => p.ate > Date.now())
      const visiveis = todasAsPausas ? todas : todas.slice(0, PAUSAS_A_VISTA)
      tituloDasPausas.textContent = todas.length ? `${plural(todas.length, 'conversa', 'conversas')} em pausa` : ''
      tituloDasPausas.hidden = !todas.length
      const tinhaFoco = listaDePausas.contains(document.activeElement)
      const querem = visiveis.map((p) => {
        if (!nosDasPausas.has(p.chat)) nosDasPausas.set(p.chat, linhaDePausa(p))
        nosDasPausas.get(p.chat).mostrar(p)
        return nosDasPausas.get(p.chat).no
      })
      for (const [chat, { no }] of nosDasPausas)
        if (!querem.includes(no)) {
          if (quadro && no.contains(quadro.lugar)) quadro.fechar()
          nosDasPausas.delete(chat)
        }
      arrumar(listaDePausas, querem)
      if (tinhaFoco && !listaDePausas.contains(document.activeElement)) pausarOutra.focus() // a linha acabou com o foco nela
      listaDePausas.hidden = !visiveis.length
      verTodas.hidden = todas.length <= PAUSAS_A_VISTA
      verTodas.textContent = todasAsPausas ? 'Mostrar menos' : `Ver as ${todas.length} conversas em pausa`
      verTodas.setAttribute('aria-expanded', String(todasAsPausas))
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
      const busca = campo({ rotulo: 'Com quem?', ajuda: 'O nome na sua agenda ou o número com DDI.', controle: el('input', { type: 'search', autocomplete: 'off', enterKeyHint: 'search' }) })
      const achados = el('div', { 'aria-live': 'polite' })
      const id = 'escolher-contato'
      let espera
      let pedido = 0
      const escolher = (quem) => {
        clearTimeout(espera)
        perguntarPausa({ quem, lugar: lugarDaNova, gatilho: pausarOutra, dizer: dizerDasPausas })
      }
      const opcoes = (titulo, quens) =>
        achados.replaceChildren(
          el('p', { className: 'nota' }, titulo),
          el('ul', { className: 'lista contatos' }, quens.map((q) => el('li', {}, el('button', { type: 'button', className: 'contato', onclick: () => escolher(q) }, el('span', { className: 'linha-titulo' }, q.nome), q.numero && q.numero !== q.nome && el('span', { className: 'linha-texto' }, q.numero), icone('seta'))))),
        )
      const comNumero = (nome, enderecos) => {
        const numero = enderecos.find((e) => e.endsWith('@s.whatsapp.net'))
        return { nome: quemE(nome, enderecos), enderecos: numero ? [numero, ...enderecos.filter((e) => e !== numero)] : enderecos, numero: numero && formatarConta(numero) }
      }
      function recentes() {
        const vistos = new Map()
        for (const l of linhas ?? []) if (l.agente && !pausadaAte(l.enderecos, pausas)) vistos.set(quemE(l.nome, l.enderecos), l.enderecos)
        const quens = [...vistos].slice(0, 5).map(([nome, enderecos]) => comNumero(nome, enderecos))
        if (quens.length) opcoes('Conversas recentes', quens)
        else achados.replaceChildren()
      }
      async function procurar(texto) {
        const este = ++pedido
        const digitos = texto.replace(/\D/g, '')
        if (/^[+\d\s().-]+$/.test(texto) && digitos.length >= 10 && digitos.length <= 15) return opcoes('Usar este número', [comNumero(null, [`${digitos}@s.whatsapp.net`])])
        if (texto.length < 2) return recentes()
        try {
          const contatos = await api(`/api/contatos?${new URLSearchParams({ busca: texto })}`)
          if (este !== pedido) return
          const quens = contatos.slice(0, 8).map((c) => comNumero(c.nome ?? c.apelido, c.jids))
          if (quens.length) opcoes(contatos.length > 8 ? 'Os 8 primeiros. Digite mais para achar outro.' : plural(quens.length, 'contato', 'contatos'), quens)
          else achados.replaceChildren(el('p', { className: 'nota' }, 'Ninguém na agenda com esse nome. Você também pode digitar o número com DDI, como 55 11 90000-0000.'))
        } catch (e) {
          if (este !== pedido) return
          const r = recado()
          r.erro(e)
          achados.replaceChildren(r.no)
        }
      }
      busca.controle.addEventListener('input', () => {
        clearTimeout(espera)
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
      if (quadro && corpo.contains(quadro.lugar)) quadro.fechar()
      geracao++
      linhas = undefined
      fila.clear()
      mostrarFila()
      explicarFiltro()
      pe.replaceChildren()
      corpo.replaceChildren(esqueleto(4))
      void carregar()
    }

    /** "Sem resposta" aqui é do agente; a conta do Início é das conversas que esperam o dono, e inclui outras situações. */
    function explicarFiltro() {
      const n = filtro === 'sem_resposta' ? atual.pedemODono : 0
      const texto = n > 0 && `${plural(n, 'conversa espera', 'conversas esperam')} você. Responda pelo celular ou peça ao Claude. Se alguma não estiver aqui, veja em Todas: ela pode estar em pausa, calada ou fora do escopo.`
      if (aviso.textContent !== (texto || '')) aviso.replaceChildren(...(texto ? [el('p', { className: 'nota' }, texto)] : []))
    }

    // ---- Lista ----

    const buscar = (antes) => api(`/api/atividade?${new URLSearchParams({ limite: 50, ...(filtro && { situacao: filtro }), ...(antes && { antes }) })}`)

    /** A primeira página: na abertura, na troca de filtro e quando o contato volta. */
    async function carregar() {
      const esta = geracao
      try {
        const pagina = await buscar()
        if (esta !== geracao || fechada) return
        // Ficou fora por muito tempo: sem linha em comum haveria um buraco no meio, então a lista recomeça.
        const emenda = linhas && (!pagina.proximo || pagina.linhas.some((l) => nos.has(l.id)))
        if (emenda) for (const l of [...pagina.linhas].reverse()) receber(l)
        else {
          linhas = pagina.linhas
          proximo = pagina.proximo
          fila.clear()
          for (const l of cedo.splice(0)) if (serve(l)) linhas = juntar(linhas, l)
          desenhar()
          sugerir?.()
        }
      } catch (e) {
        if (esta === geracao && !fechada && !linhas) trocar(corpo, falha(e, carregar))
      }
    }

    async function carregarMais(dizer) {
      const esta = geracao
      dizer.limpar()
      try {
        const pagina = await buscar(proximo)
        if (esta !== geracao || fechada) return
        const primeira = pagina.linhas.find((l) => !nos.has(l.id))
        for (const l of pagina.linhas) if (!fila.has(l.id)) linhas = juntar(linhas, l)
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
    const lendo = () => corpo.getBoundingClientRect().top < 0 || (!!quadro && corpo.contains(quadro.lugar))

    /** Uma decisão que chegou ao vivo, ou que a volta do contato trouxe. */
    function receber(l) {
      if (!linhas) return void cedo.push(l)
      if (l.situacao === 'respondida')
        for (const antiga of linhas)
          if (antiga.situacao === 'sem_resposta' && antiga.ts < l.ts && !antiga.respondidaDepois && antiga.enderecos.includes(l.chat)) {
            antiga.respondidaDepois = true
            nos.get(antiga.id)?.mostrar(antiga)
          }
      const antiga = linhas.find((x) => x.id === l.id)
      if (antiga?.ts === l.ts) {
        if (JSON.stringify(antiga) === JSON.stringify(l)) return
        linhas = juntar(linhas, l)
        return nos.get(l.id)?.mostrar(l, true) // mudou de situação onde está: vira na palheta
      }
      if (!antiga && !serve(l)) return
      if (lendo()) {
        fila.set(l.id, l)
        return mostrarFila()
      }
      linhas = juntar(linhas, l)
      desenhar(new Set([l.id]))
      anuncio.textContent = `Linha nova: ${quemE(l.nome, l.enderecos)}, ${letreiroDa(l).texto.toLocaleLowerCase('pt-BR')}.`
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
      for (const l of fila.values()) linhas = juntar(linhas, l)
      const chegaram = new Set(fila.keys())
      fila.clear()
      corpo.focus({ preventScroll: true })
      mostrarFila()
      corpo.scrollIntoView({ block: 'start' })
      desenhar(chegaram)
    }

    /** Põe na tela o que está em `linhas`. `chegaram`: ids que entram virando a palheta. */
    function desenhar(chegaram = new Set()) {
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
          if (!nos.has(l.id)) nos.set(l.id, criarLinha(l, chegaram.has(l.id)))
          else if (chegaram.has(l.id)) nos.get(l.id).mostrar(l)
          return nos.get(l.id).no
        }))
        return dia.no
      })
      arrumar(corpo, secoes)
      for (const id of chegaram) nos.get(id)?.chegar()
      desenharPe()
    }

    function semLinhas() {
      if (filtro) return vazio({ titulo: 'Nada nesta situação', texto: `Nenhuma decisão está como "${SITUACOES[filtro].palheta}".`, acao: botao('Ver todas', () => (filtrar(''), filtros.no.querySelector(':checked').focus())) })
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

    function criarLinha(inicial, chegando) {
      let l = inicial
      let resposta // criado quando o dono age nesta linha
      const quando = el('time')
      const nome = el('span', { className: 'linha-titulo' })
      const agente = el('span', { className: 'linha-texto' })
      const motivo = el('p', { className: 'nota motivo' })
      const lugar = el('div', { className: 'quadro-da-linha' })
      const acao = el('button', { type: 'button', className: 'botao discreto', 'aria-expanded': 'false', onclick: agir })
      let palhetas = linhaDePalhetas(COLUNAS)
      const situacao = el('div', { className: 'situacao' }, palhetas.no)
      const no = el('li', { className: 'decisao', tabIndex: -1 }, quando, el('div', { className: 'quem' }, nome, agente), acao, situacao, motivo, lugar)

      const virar = () => {
        const { texto, tom } = letreiroDa(l)
        palhetas.mostrar(texto, { tom })
      }
      const pausada = () => pausadaAte(l.enderecos, pausas)
      function mostrarPausa() {
        // Sem agente nesta conversa não há o que pausar.
        acao.hidden = !l.agente && !pausada()
        acao.textContent = pausada() ? 'Retomar' : 'Pausar'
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
        quando.textContent = horaDe(l.ts, fuso())
        nome.textContent = quemE(l.nome, l.enderecos)
        agente.textContent = l.agente && `agente ${l.agente}`
        motivo.textContent = motivoDa(l)
        motivo.hidden = !motivo.textContent
        const { top, bottom } = no.getBoundingClientRect()
        // Fora da tela ninguém vê a palheta virar: uma nova já aparece pronta.
        if (!girar || bottom < 0 || top > innerHeight) situacao.replaceChildren((palhetas = linhaDePalhetas(COLUNAS)).no)
        virar()
        mostrarPausa()
      }
      mostrar(inicial)
      if (chegando) apagar()
      /** Deixa as palhetas em branco, para a palavra entrar virando. */
      function apagar() {
        situacao.replaceChildren((palhetas = linhaDePalhetas(COLUNAS)).no)
        palhetas.mostrar(' ', { dito: letreiroDa(l).texto })
      }
      return {
        no,
        mostrar,
        mostrarPausa,
        chegar() {
          apagar()
          virar()
        },
      }
    }

    // ---- Ligar tudo ----

    ouvir('atividade', receber)
    ouvir('pausas', receberPausas)
    ouvir('contato', (tem) => {
      if (!tem) return
      void carregar()
      void buscarPausas()
    })
    desenharPausas()
    corpo.append(esqueleto(4))
    explicarFiltro()
    void carregar()
    void buscarPausas()
    // Depois de a casca pôr o foco no título da tela.
    queueMicrotask(() => {
      filtros.marcar(filtro)
      if (!parametros.get('pausar')) return
      history.replaceState(null, '', enderecoDoFiltro(filtro)) // recarregar a página não reabre o quadro
      escolherContato()
    })

    return {
      atualizar(novo) {
        const mudouModo = novo.modoAutonomo !== atual.modoAutonomo
        atual = novo
        explicarFiltro()
        if (mudouModo && linhas && !linhas.length) desenhar()
      },
      fechar: () => void (fechada = true),
    }
  },
}

/** Deixa em `pai` exatamente `querem`, nesta ordem, sem tirar do lugar quem já está certo (o foco e a rolagem ficam). */
function arrumar(pai, querem) {
  const ficam = new Set(querem)
  for (const no of [...pai.children]) if (!ficam.has(no)) no.remove()
  let vez = pai.firstChild
  for (const no of querem) {
    if (no === vez) vez = vez.nextSibling
    else pai.insertBefore(no, vez)
  }
}
