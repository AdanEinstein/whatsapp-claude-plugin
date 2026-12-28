// Ferramentas: os servidores MCP do dono e o que cada um oferece. Uma ferramenta só funciona num agente se estiver
// liberada aqui e escolhida nele. As travas são do servidor do painel (src/bridge.ts); esta tela as mostra e as aciona.
import { api } from '../api.js'
import { aviso, botao, campo, chave, confirmacao, el, esqueleto, falha, focar, fraseDoErro, linha, recado, trocar, vazio } from '../componentes.js'
import { plural } from '../lib.js'
import { campoDaRecusa, emOrdem, entreAspas, expostos, filtrar, fraseDoRisco, mostrarTexto, validarServidor } from './ferramentas-lib.js'
import { linhaDaFerramenta } from './ferramentas-pecas.js'

// Ler a tela pergunta a cada servidor MCP ligado o que ele oferece: subir um programa pode levar 30 s, e responder, 60 s.
const PRAZO_MS = 130_000
const MUITAS = 10 // a partir daqui há busca
const ARQUIVO = 'WHATSAPP_AGENT_MCP_CONFIG' // a variável que diz onde está o arquivo de MCPs
const LINHAS = 12 // à vista antes de "Mostrar todas"

export const tela = {
  rota: 'ferramentas',
  titulo: 'Ferramentas',
  folha: true,
  tarefas: () => [{ ordem: 600, titulo: 'Liberar uma ferramenta', texto: 'O que os agentes podem usar além de conversar.', href: '#/ferramentas' }],
  abrir(raiz, { ouvir }) {
    raiz.classList.add('tela-ferramentas') // o estilo desta tela só vale aqui dentro
    let servidores
    let erroDoArquivo
    let agentes = []
    let motorApi = false
    let pedido = 0 // resposta de uma leitura anterior é velha
    let fechada = false
    let partes = [] // uma por servidor na tela
    const vistas = new Map() // servidor → quantas linhas e que busca
    const abertas = new Set() // ferramentas que o dono abriu nesta visita
    const liberadas = new Map() // como cada ferramenta liberada era, para dizer o que mudou com a tela aberta
    const chaveDe = (servidor, ferramenta) => JSON.stringify([servidor.nome, ferramenta.nome])
    const escritos = new Map() // ferramenta → valores fixos escritos e não salvos
    function escritosDe(servidor, ferramenta) {
      const chave = chaveDe(servidor, ferramenta)
      if (!escritos.has(chave)) escritos.set(chave, new Map())
      return escritos.get(chave)
    }

    const topo = el('div', { className: 'ferramentas-topo' })
    const lista = el('div', { className: 'ferramentas-servidores' })
    const fim = el('div')
    const espera = el('p', { className: 'nota', role: 'status' }, 'Perguntando aos servidores o que eles oferecem…')
    const demora = setTimeout(() => (espera.textContent = 'Um dos servidores está demorando. Pode levar até um minuto e meio.'), 5_000)
    const corpo = el('div', { className: 'ferramentas-corpo' }, espera, esqueleto(4))
    raiz.append(el('p', { className: 'ferramentas-intro' }, 'Um agente só usa uma ferramenta liberada aqui e escolhida nele. Nada vem liberado. Ele só recebe texto: não vê imagem nem arquivo que a ferramenta devolver.'), corpo)

    // ---- O que vale para a tela inteira ----

    let topoAntes = ''
    function desenharTopo() {
      const mudaram = servidores.flatMap((s) => s.ferramentas.filter((f) => f.mudou).map((f) => [s, f]))
      const pede =
        mudaram.length &&
        linha({
          titulo: mudaram.length === 1 ? `${mostrarTexto(mudaram[0][1].nome)} mudou e foi bloqueada` : `${mudaram.length} ferramentas mudaram e foram bloqueadas`,
          texto: 'Leia como ficou antes de liberar de novo.',
          href: '#/ferramentas',
          pede: true,
        })
      if (pede)
        pede.addEventListener('click', (e) => {
          e.preventDefault()
          const [s, f] = servidores.flatMap((x) => x.ferramentas.filter((y) => y.mudou).map((y) => [x, y]))[0]
          partes.find((p) => p.nome === s.nome)?.mostrar(f)
        })
      // Com o mesmo a dizer, o que está na tela fica: refazer tiraria o foco dele.
      const agora = JSON.stringify([mudaram.map(([s, f]) => [s.nome, f.nome]), erroDoArquivo, motorApi])
      if (agora === topoAntes) return
      topoAntes = agora
      const tinhaFoco = topo.contains(document.activeElement)
      topo.replaceChildren(
        ...[
          pede,
          erroDoArquivo && el('div', { className: 'ferramentas-parado' }, aviso(erroDoArquivo, erroDoArquivo.includes(ARQUIVO) ? '' : ` O arquivo é o que ${ARQUIVO} indica.`), botao('Ler de novo', lerArquivoDeNovo, { ocupado: 'Lendo…' })),
          motorApi && aviso('Os agentes estão no motor Claude API, que não usa ferramentas. O que você liberar aqui só passa a valer no motor claude -p.'),
        ].filter(Boolean),
      )
      if (tinhaFoco) (topo.querySelector('a, button') ?? geral.no.closest('.tela')?.querySelector('h1'))?.focus({ preventScroll: true })
    }

    async function lerArquivoDeNovo() {
      geral.limpar()
      const antes = erroDoArquivo
      try {
        await carregar({ sempre: true })
      } catch (e) {
        return geral.erro(e)
      }
      if (erroDoArquivo === antes) geral.erro('O arquivo continua com o mesmo problema.')
      else if (!erroDoArquivo) geral.certo('Arquivo lido.')
      if (document.activeElement === document.body) focar(raiz)
    }

    /** Uma pergunta por vez na tela: duas abertas seriam dois botões âmbar e duas decisões. */
    const calarTodas = () => partes.forEach((p) => p.calar())

    // ---- Um servidor ----

    function parteDoServidor(servidor) {
      const arquivo = servidor.tipo === 'arquivo'
      const id = `servidor-${servidor.nome.replace(/[^\w-]/g, '_')}`
      const nome = mostrarTexto(servidor.nome)
      const conta = el('p', { className: 'nota' })
      const resposta = recado()
      const lugar = el('div')
      const lugarDeTirar = el('div')
      const ul = el('ul', { className: 'lista ferramentas-lista' })
      const achadas = el('p', { className: 'nota', role: 'status' })
      const ordem = emOrdem(servidor.ferramentas) // fixa nesta visita: liberar não faz a linha pular
      const linhas = new Map()
      const vista = vistas.get(servidor.nome) ?? { limite: LINHAS, busca: '' } // sobrevive à parte ser refeita
      vistas.set(servidor.nome, vista)
      const contar = () => {
        const n = servidor.ferramentas.filter((f) => f.liberada).length
        conta.textContent = servidor.ferramentas.length ? `${n ? plural(n, 'liberada', 'liberadas') : 'Nenhuma liberada'} de ${servidor.ferramentas.length.toLocaleString('pt-BR')}` : ''
      }

      const fazerLinha = (f) =>
        linhaDaFerramenta({
          servidor,
          ferramenta: f,
          aberta: abertas.has(chaveDe(servidor, f)),
          agentes: () => agentes,
          motorApi,
          escritos: escritosDe(servidor, f),
          versaoLiberada: () => liberadas.get(chaveDe(servidor, f)),
          aoAlternar: (abriu) => (abriu ? abertas.add(chaveDe(servidor, f)) : abertas.delete(chaveDe(servidor, f))),
          aoGravar: () => void gravacoes++,
          aoMudar() {
            guardarVersoes()
            contar()
            desenharTopo()
          },
          aoPerguntar: calarTodas,
          async aoRecusar(frase) {
            await carregar({ sempre: true }).catch(() => {})
            const parte = partes.find((p) => p.nome === servidor.nome)
            if (parte && parte.no !== no) parte.recusar(f.nome, frase) // a mesma parte já diz o erro onde ele aconteceu
          },
        })
      function desenharLista() {
        const busca = (vista.busca = procura.controle.value.trim())
        const quais = filtrar(ordem, busca)
        const vistas = quais.slice(0, vista.limite)
        for (const f of vistas) if (!linhas.has(f.nome)) linhas.set(f.nome, fazerLinha(f))
        ul.replaceChildren(...vistas.map((f) => linhas.get(f.nome).no))
        ul.hidden = !vistas.length
        achadas.textContent = !busca ? '' : quais.length ? plural(quais.length, 'ferramenta encontrada', 'ferramentas encontradas') : 'Nenhuma ferramenta com esse nome.'
        todas.hidden = quais.length <= vista.limite
        todas.textContent = `Mostrar todas as ${quais.length}`
      }
      const procura = campo({ rotulo: 'Procurar pelo nome', controle: el('input', { type: 'search', autocomplete: 'off', value: vista.busca, oninput: () => desenharLista() }) })
      procura.no.hidden = ordem.length <= MUITAS
      const todas = el('button', {
        type: 'button',
        className: 'botao',
        onclick() {
          const primeira = vista.limite
          vista.limite = Infinity
          desenharLista()
          ul.children[primeira]?.querySelector('button').focus() // o botão some; o foco segue para a primeira linha nova
        },
      })

      const controle = chave({
        rotulo: 'Usar este servidor',
        texto: servidor.ligado ? undefined : `${arquivo ? 'Ligado, o programa dele roda na máquina do painel.' : 'Ligado, o painel fala com ele pela rede.'} Ligar não libera nenhuma ferramenta.`,
        ligado: servidor.ligado,
        aoMudar(ligar) {
          resposta.limpar()
          lugar.replaceChildren()
          const voltam = ligar ? servidor.ferramentas.filter((f) => f.liberada && expostos(f, agentes).length) : []
          if (!voltam.length) return ligarOuNao(ligar)
          perguntar({
            titulo: `Ligar ${nome}?`,
            risco: fraseDoRisco(agentes.filter((a) => voltam.some((f) => expostos(f, [a]).length))),
            texto: `${entreAspas(voltam.map((f) => f.nome))} já ${voltam.length === 1 ? 'está liberada e volta' : 'estão liberadas e voltam'} a valer.`,
            confirmar: 'Ligar assim mesmo',
            ocupado: 'Ligando…',
            aoConfirmar: () => ligarOuNao(true),
          })
          return false
        },
      })
      /** Ligar pergunta ao servidor o que ele oferece: a parte dele é refeita com a resposta. */
      async function ligarOuNao(ligado) {
        try {
          await api('/api/ferramentas', { metodo: 'PATCH', corpo: { servidor: servidor.nome, ligado } })
          gravacoes++
        } catch (e) {
          const tinhaFoco = lugar.contains(document.activeElement)
          lugar.replaceChildren()
          if (tinhaFoco) controle.controle.focus()
          resposta.erro(e)
          return servidor.ligado
        }
        // O que o servidor aceitou já vale, mesmo que a releitura falhe.
        Object.assign(servidor, { ligado, alcancavel: false, erro: ligado ? 'Ele ainda não respondeu.' : null })
        if (!ligado) {
          desenhar({ refazer: servidor.nome })
          partes.find((p) => p.nome === servidor.nome).dizer(() => 'Desligado. Nenhum agente usa as ferramentas dele.')
          return false
        }
        await reler((s) => (!s.alcancavel ? { erro: 'Ligado, mas ele não respondeu.' } : s.ferramentas.some((f) => f.liberada) ? 'Ligado.' : 'Ligado. Agora libere o que os agentes podem usar.'))
        return ligado
      }
      /** Lê tudo de novo, refaz a parte deste servidor e deixa o recado nela. */
      async function reler(dizer) {
        try {
          await carregar({ sempre: true, refazer: servidor.nome })
          partes.find((p) => p.nome === servidor.nome)?.dizer(dizer)
        } catch (e) {
          if (fechada) return
          desenhar({ refazer: servidor.nome })
          partes.find((p) => p.nome === servidor.nome)?.dizer(() => ({ erro: `Não deu para atualizar a tela. ${fraseDoErro(e)}` }))
        }
      }

      function perguntar(opcoes, volta = controle.controle, onde = lugar) {
        calarTodas()
        const fechar = () => {
          onde.replaceChildren()
          volta.focus()
        }
        const pergunta = confirmacao({ ...opcoes, aoCancelar: fechar })
        onde.replaceChildren(pergunta)
        focar(pergunta)
        pergunta.scrollIntoView({ block: 'nearest' })
      }

      const tirar = botao('Tirar este servidor', () => {
        const usam = [...new Set(servidor.ferramentas.flatMap((f) => (f.liberada ? f.agentes : [])))]
        resposta.limpar()
        perguntar({
          titulo: `Tirar ${nome}?`,
          texto: `O endereço, o cabeçalho, as liberações e os valores fixos dele se perdem.${usam.length ? ` ${entreAspas(usam)} ${usam.length === 1 ? 'fica' : 'ficam'} sem as ferramentas dele.` : ''}`,
          confirmar: 'Tirar servidor',
          ocupado: 'Tirando…',
          principal: false,
          async aoConfirmar() {
            try {
              await api(`/api/ferramentas/servidores/${encodeURIComponent(servidor.nome)}`, { metodo: 'DELETE' })
            } catch (e) {
              lugarDeTirar.replaceChildren()
              tirar.focus({ preventScroll: true })
              resposta.no.scrollIntoView({ block: 'center' })
              return resposta.erro(e)
            }
            gravacoes++
            servidores = servidores.filter((s) => s.nome !== servidor.nome)
            for (const f of servidor.ferramentas) for (const lembranca of [abertas, liberadas, escritos]) lembranca.delete(chaveDe(servidor, f))
            vistas.delete(servidor.nome)
            desenhar()
            geral.certo(`O servidor ${nome} foi tirado.`)
            focar(raiz)
            geral.no.scrollIntoView({ block: 'center' })
          },
        }, tirar, lugarDeTirar)
      }, { discreto: true })

      const parado = !servidor.ligado || !servidor.alcancavel
      const guardadas = servidor.ferramentas.some((f) => f.liberada)
      const no = el(
        'section',
        { className: 'ferramentas-servidor', 'aria-labelledby': id },
        el(
          'div',
          { className: 'ferramentas-cabeca' },
          el('h2', { id }, nome),
          el('p', { className: 'nota' }, arquivo ? 'Vem do arquivo de MCPs.' : `Por HTTP. Cabeçalho secreto: ${servidor.cabecalhoDefinido ? 'definido' : 'não definido'}.`),
          controle.no,
          lugar,
          resposta.no,
          servidor.ligado && !servidor.alcancavel && el('div', { className: 'ferramentas-parado' }, aviso(`${servidor.erro} ${/credencial/.test(servidor.erro) ? (arquivo ? 'Corrija a credencial no arquivo de MCPs. ' : 'Para trocar a credencial, tire este servidor e acrescente de novo, com o cabeçalho certo. ') : ''}${guardadas ? 'Até ele voltar, os agentes respondem sem as ferramentas dele.' : ''}`), botao('Tentar de novo', () => reler((s) => (s.alcancavel ? 'O servidor voltou.' : { erro: 'O servidor continua sem responder.' })), { ocupado: 'Tentando…' })),
          !servidor.ligado && guardadas && aviso('Desligado: as ferramentas liberadas só voltam a valer quando você ligar.'),
        ),
        el('div', { className: 'ferramentas-oferta' }, ordem.length ? [conta, procura.no, achadas, ul, todas] : el('p', { className: 'nota' }, parado ? (servidor.ligado ? '' : 'Ligue para ver o que ele oferece.') : 'Este servidor não oferece nenhuma ferramenta.')),
        el('div', { className: 'ferramentas-saida' }, el('p', { className: 'nota' }, arquivo ? `Para mudar ou tirar este servidor, edite o arquivo que ${ARQUIVO} indica e volte aqui.` : 'Para trocar o endereço ou o cabeçalho, tire o servidor e acrescente de novo. As liberações e os valores fixos dele se perdem.'), !arquivo && tirar, lugarDeTirar),
      )
      contar()
      desenharLista()
      return {
        nome: servidor.nome,
        servidor,
        no,
        calar() {
          lugar.replaceChildren()
          lugarDeTirar.replaceChildren()
          for (const l of linhas.values()) l.calar()
        },
        ocupada: () => !!lugar.firstChild || !!lugarDeTirar.firstChild || controle.controle.hasAttribute('aria-busy') || [...linhas.values()].some((l) => l.ocupada()),
        dizer(dizer) {
          const dito = dizer(servidor)
          if (dito?.erro) resposta.erro(dito.erro)
          else if (dito) resposta.certo(dito)
          if (document.activeElement === document.body) controle.controle.focus({ preventScroll: true }) // o foco estava no que saiu
        },
        mostrar(f) {
          if (!filtrar(ordem, vista.busca).includes(f)) procura.controle.value = ''
          if (filtrar(ordem, procura.controle.value).indexOf(f) >= vista.limite) vista.limite = Infinity
          desenharLista()
          linhas.get(f.nome)?.abrir()
        },
        /** A ferramenta pode ter ido parar em outra posição, ou ter sumido do servidor. */
        recusar(nomeDela, frase) {
          const f = ordem.find((x) => x.nome === nomeDela)
          if (!f) return resposta.erro(frase)
          this.mostrar(f)
          linhas.get(f.nome).recusar(frase)
        },
      }
    }

    // ---- Acrescentar ----

    const geral = recado() // o que sobrevive à troca das partes
    const lugarDoNovo = el('div')
    let oferecido // com ou sem servidores na tela
    function oferecer() {
      oferecido = !!servidores.length
      trocar(lugarDoNovo, servidores.length ? el('div', { className: 'acoes' }, botao('Acrescentar servidor por HTTP', preencher)) : vazio({
        titulo: 'Nenhum servidor MCP ainda',
        texto: 'Um servidor MCP é um programa que dá ferramentas ao Claude: consultar uma agenda, procurar num arquivo, anotar um pedido. Acrescente aqui um que tenha endereço na internet ou na sua rede. Os que rodam por comando entram sozinhos quando estão no arquivo indicado em WHATSAPP_AGENT_MCP_CONFIG.',
        acao: botao('Acrescentar servidor por HTTP', preencher, { principal: true }),
      }))
    }
    let preenchendo = false
    function preencher() {
      preenchendo = true
      oferecido = undefined // o formulário toma o lugar do botão
      calarTodas()
      geral.limpar()
      const texto = (mais) => el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, ...mais })
      const campos = {
        nome: campo({ rotulo: 'Nome', ajuda: 'Como ele aparece aqui e para os agentes. Sem espaço nem acento.', controle: texto({ maxLength: 60 }) }),
        url: campo({ rotulo: 'Endereço', ajuda: 'O endereço completo que a documentação do servidor manda usar. Começa por https, ou por http na sua rede.', controle: texto({ inputMode: 'url' }) }),
        cabecalho: campo({ rotulo: 'Nome do cabeçalho', controle: texto({ value: 'Authorization' }) }),
        valor: campo({ rotulo: 'Valor do cabeçalho', ajuda: 'Só se o servidor pedir. Costuma ser Bearer, um espaço e a chave. Depois de salvo, não aparece mais.', controle: el('input', { type: 'password', autocomplete: 'off', maxLength: 4_000 }) }),
      }
      const resposta = recado()
      const sair = () => {
        preenchendo = false
        oferecer()
        lugarDoNovo.querySelector('button').focus()
      }
      const mostrarErros = (erros) => {
        for (const [c, { erro }] of Object.entries(campos)) erro(erros[c] ?? '')
        const primeiro = Object.keys(campos).find((c) => erros[c])
        if (primeiro) campos[primeiro].controle.focus()
        return !!primeiro
      }
      const salvar = botao('Acrescentar', async () => {
        resposta.limpar()
        const dado = Object.fromEntries(Object.entries(campos).map(([c, { controle }]) => [c, controle.value.trim()]))
        if (mostrarErros(validarServidor(dado))) return
        try {
          await api('/api/ferramentas/servidores', { corpo: { nome: dado.nome, url: dado.url, ...(dado.valor && { cabecalho: `${dado.cabecalho}: ${dado.valor}` }) } })
        } catch (e) {
          const qual = e.status === 400 && campoDaRecusa(e.message)
          return qual ? void mostrarErros({ [qual]: e.message }) : resposta.erro(e)
        }
        gravacoes++
        campos.valor.controle.value = ''
        preenchendo = false
        servidores = [...servidores, { nome: dado.nome, tipo: 'http', ligado: false, alcancavel: false, erro: null, cabecalhoDefinido: !!dado.valor, ferramentas: [] }]
        desenhar()
        const nova = partes.find((p) => p.nome === dado.nome)
        nova?.dizer(() => 'Acrescentado, ainda desligado.')
        nova?.no.querySelector('[role=switch]').focus({ preventScroll: true }) // o próximo passo é ligar
        nova?.no.scrollIntoView({ block: 'start' })
      }, { principal: true, ocupado: 'Acrescentando…' })
      salvar.type = 'submit'
      trocar(
        lugarDoNovo,
        el(
          'form',
          { className: 'ferramentas-novo', noValidate: true, onsubmit: (e) => e.preventDefault() },
          el('h2', {}, 'Servidor novo, por HTTP'),
          campos.nome.no,
          campos.url.no,
          el('div', { className: 'ferramentas-segredo' }, campos.cabecalho.no, campos.valor.no),
          el('div', { className: 'acoes' }, salvar, botao('Cancelar', sair)),
          resposta.no,
        ),
      )
      campos.nome.controle.focus()
    }

    // ---- Ler e desenhar ----

    function guardarVersoes() {
      for (const s of servidores) for (const f of s.ferramentas) if (f.liberada) liberadas.set(chaveDe(s, f), { descricao: f.descricao, esquema: f.esquema })
    }

    /** Põe as partes na ordem sem tirar da página as que já estão nela: quem escreve numa delas não perde o foco. */
    function arrumar() {
      for (const velha of [...lista.children]) if (!partes.some((p) => p.no === velha)) velha.remove()
      partes.forEach((p, i) => lista.children[i] === p.no || lista.insertBefore(p.no, lista.children[i] ?? null))
    }
    /** Onde o foco estava dentro de uma parte, para achar o mesmo lugar na que a substitui. */
    function lugarDoFoco() {
      const atual = document.activeElement
      const parte = partes.find((p) => p.no.contains(atual))
      if (!parte) return undefined
      const posicao = (no) => `:nth-child(${[...no.parentNode.children].indexOf(no) + 1})`
      const linhaDele = atual.closest('.ferramentas-linha')
      const escrevendo = atual.closest('.ferramentas-formulario')?.closest('li')
      const seletor = linhaDele
        ? `.ferramentas-linha${posicao(linhaDele)} ${escrevendo ? `li${posicao(escrevendo)} :is(input, select, textarea)` : '.ferramentas-abre'}`
        : atual.matches('.ferramentas-cabeca [role=switch]') ? '[role=switch]' : atual.type === 'search' ? '[type=search]' : 'h2'
      return { nome: parte.nome, seletor }
    }

    let quemAtende = '' // o risco de cada linha depende dos agentes
    /** `refazer`: o servidor cuja parte muda mesmo com os mesmos dados. */
    function desenhar({ refazer } = {}) {
      const agora = JSON.stringify([motorApi, agentes.map((a) => [a.nome, a.contatos, a.silencioso])])
      const mesmosAgentes = agora === quemAtende
      quemAtende = agora
      const foco = lugarDoFoco()
      // Só refaz a parte que mudou: nas outras, o que o dono abriu ou está escrevendo fica como está.
      partes = servidores.map((s) => {
        const antes = partes.find((p) => p.nome === s.nome)
        return mesmosAgentes && s.nome !== refazer && antes && JSON.stringify(antes.servidor) === JSON.stringify(s) ? antes : parteDoServidor(s)
      })
      servidores = partes.map((p) => p.servidor) // as linhas mexem no objeto delas
      arrumar()
      desenharTopo()
      if (!preenchendo && oferecido !== !!servidores.length) oferecer()
      if (!corpo.contains(lista)) trocar(corpo, topo, geral.no, lista, lugarDoNovo, fim)
      if (foco && document.activeElement === document.body) {
        const alvo = partes.find((p) => p.nome === foco.nome)?.no.querySelector(foco.seletor)
        if (alvo?.tagName === 'H2') alvo.tabIndex = -1
        alvo?.focus({ preventScroll: true })
      }
    }

    /** `sempre`: depois de uma mudança do dono. Sem isso, não atropela o que ele está fazendo. */
    let ultima // a leitura em curso
    let gravacoes = 0 // mudanças aceitas: uma leitura que começou antes delas chega velha
    let obrigatorias = 0 // leituras depois de uma mudança, que a volta à aba não pode atropelar
    function carregar({ sempre = false, refazer } = {}) {
      if (!sempre && obrigatorias) return ultima
      obrigatorias += sempre
      return (ultima = ler(sempre, refazer).finally(() => (obrigatorias -= sempre)))
    }
    async function ler(sempre, refazer) {
      const este = ++pedido
      const antes = gravacoes
      const [vista, lidos, ajustes] = await Promise.all([api('/api/ferramentas', { prazoMs: PRAZO_MS }), api('/api/agentes'), api('/api/ajustes').catch(() => undefined)])
      if (fechada) return
      if (este !== pedido) return ultima // outra leitura começou depois: vale a dela
      if (antes !== gravacoes) return ler(sempre, refazer)
      if (!sempre && partes.some((p) => p.ocupada())) return
      ;({ servidores, erroDoArquivo } = vista)
      agentes = lidos.agentes
      motorApi = ajustes?.find((a) => a.chave === 'agentEngine')?.valor === 'api'
      desenhar({ refazer })
      guardarVersoes()
    }
    async function comecar() {
      try {
        await carregar()
      } catch (e) {
        if (fechada) return
        trocar(corpo, e.status === 404 ? vazio({ titulo: 'Este servidor não usa ferramentas', texto: 'Elas funcionam só no servidor único por HTTP, que atende em 127.0.0.1. Do jeito que está ligado agora, os agentes respondem sem ferramentas.' }) : falha(e, comecar))
      }
    }
    void comecar()

    const conferir = () => servidores && !document.hidden && void carregar().catch(() => {}) // sem contato, quem avisa é a casca
    document.addEventListener('visibilitychange', conferir)
    let caiu = false
    ouvir('contato', (tem) => {
      if (tem && caiu) conferir()
      caiu = !tem
    })
    return {
      fechar() {
        fechada = true
        clearTimeout(demora)
        document.removeEventListener('visibilitychange', conferir)
      },
    }
  },
}
