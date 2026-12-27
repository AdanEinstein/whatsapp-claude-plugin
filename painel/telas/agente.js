// Um agente: criar, editar, ligar, apagar. Salvar manda só o que mudou, e os avisos do servidor aparecem no bloco
// a que se referem. A chave do alto vale na hora; as caixas de marcar entram no Salvar.
import { api } from '../api.js'
import { botao, campo, confirmacao, el, esqueleto, falha, focar, icone, recado, trocar, vazio } from '../componentes.js'
import { plural } from '../lib.js'
import { agendaDaTela, seletorDeContatos } from './agente-contatos.js'
import { campoDoAviso, erroDoServidor, fraseDaSobreposicao, itens, lerAviso, MAX_INSTRUCOES, MAX_NOME, mostrarEndereco, mudancas, notaDoHorario, paraEnvio, paraFormulario, paraJid, pedeConfirmacao, sobreposicoes, validar } from './agentes-lib.js'
import { aviso, bloco, chaveDoAgente, confirmarExposicao, enderecoDoAgente, opcao, rotaDoAgente } from './agentes-pecas.js'

const ESFORCOS = [['', 'Padrão (baixo)'], ['low', 'Baixo'], ['medium', 'Médio'], ['high', 'Alto'], ['xhigh', 'Muito alto'], ['max', 'Máximo']]
const ENTREGAS = { texto: 'texto', documento: 'documento', imagem: 'imagem', audio: 'áudio' }

const hora = (h, escolhida) => el('option', { value: String(h), selected: h === escolhida }, `${h}h`)
const horas = (de, ate, escolhida) => [...new Set([...Array.from({ length: ate - de + 1 }, (_, i) => de + i), escolhida])].sort((a, b) => a - b).map((h) => hora(h, escolhida))
const pares = (rotulo, conteudo) => el('div', { className: 'so-leitura' }, el('h3', {}, rotulo), conteudo)

// ---- Só leitura: o plano 033 troca estas duas funções pelos seletores ----

/** `ferramentas`: "mcp__agenda__criar_evento, ..." */
function campoFerramentas(agente) {
  const nomes = itens(agente?.ferramentas)
  const lista = nomes.map((n) => {
    const [, servidor, ferramenta] = /^mcp__(.+?)__(.+)$/.exec(n) ?? [undefined, '', n]
    return el('li', {}, ferramenta, servidor && el('span', { className: 'nota' }, ` do servidor ${servidor}`))
  })
  return pares('Ferramentas', nomes.length ? el('ul', { className: 'simples' }, lista) : el('p', {}, 'Nenhuma: ele só conversa.'))
}

/** `entregas`: "texto,documento,imagem,audio" */
function campoEntregas(agente) {
  const jeitos = itens(agente?.entregas).map((e) => ENTREGAS[e] ?? e)
  return pares('Entrega de arquivos', el('p', {}, jeitos.length ? `Pode entregar ao contato o que uma ferramenta devolver, como ${new Intl.ListFormat('pt-BR', { type: 'disjunction' }).format(jeitos)}.` : 'Desligada: o que uma ferramenta devolver não vai ao contato.'))
}

// Quem segura a troca de endereço enquanto há mudança não salva. O ouvinte nasce com o módulo, que carrega antes de
// app.js: assim ele é chamado primeiro e pode impedir a casca de trocar de tela.
let guarda
addEventListener('hashchange', (e) => guarda?.(e))

export const tela = {
  rota: 'agente',
  titulo: 'Agente',
  semTitulo: true,
  folha: true,
  abrir(raiz, { estado, parametros, ouvir }) {
    const pedido = parametros.get('nome') ?? undefined
    let atual = estado
    let agentes = []
    let agente // como está no servidor; undefined = novo
    let f = paraFormulario() // o que o dono vê e mexe
    let destinos // [{ jid, nome }] liberados; undefined = não deu para ler
    let modeloPadrao = ''
    let pronto = false
    let fechada = false
    let salvando = false
    let saindo = false // já confirmou que quer perder o que mudou
    let blocos = {}
    let ligador
    const agenda = agendaDaTela()

    const titulo = el('h1', {}, pedido ?? 'Novo agente')
    const topo = el('div')
    const corpo = el('form', { className: 'agente-form', noValidate: true, onsubmit: (e) => (e.preventDefault(), void salvar()) }, esqueleto(5))
    const resposta = recado()
    const situacao = el('p', { className: 'nota' })
    const pergunta = el('div')
    const criarOuSalvar = (rotulo) => Object.assign(botao(rotulo, salvar, { ocupado: 'Salvando…' }), { rotulo })
    let salva = criarOuSalvar('Salvar')
    const acoes = el('div', { className: 'barra-acoes' }, el('div', {}, situacao, resposta.no), salva)
    const barra = el('div', { className: 'barra-salvar', hidden: true }, pergunta, acoes)
    raiz.append(el('header', { className: 'tela-topo' }, el('a', { className: 'voltar', href: '#/agentes' }, icone('voltar'), 'Agentes'), titulo), topo, corpo, barra)

    // ---- O que mudou ----

    const sujo = () => pronto && (agente ? Object.keys(mudancas(agente, f)).length > 0 : JSON.stringify(f) !== JSON.stringify(paraFormulario()))
    function mostrarSituacao() {
      const mudou = sujo()
      salva.classList.toggle('principal', mudou && !pergunta.firstChild)
      situacao.textContent = mudou ? 'Alterações não salvas' : ''
      if (mudou) resposta.limpar()
    }
    /** Todo controle passa por aqui. `campos`: o que limpar de erro. */
    function mudar(novo, ...campos) {
      Object.assign(f, novo)
      for (const c of campos) blocos[c]?.erro('')
      mostrarSituacao()
      mostrarAvisos()
    }

    // ---- Perguntas, presas à barra de baixo: o dono as vê esteja onde estiver na tela ----

    function perguntar(no, voltarPara = salva) {
      pergunta.replaceChildren(no)
      pergunta.voltarPara = voltarPara
      acoes.hidden = true
      mostrarSituacao()
      focar(no)
    }
    function calar() {
      if (!pergunta.firstChild) return
      const tinhaFoco = pergunta.contains(document.activeElement)
      pergunta.replaceChildren()
      acoes.hidden = false
      mostrarSituacao()
      if (tinhaFoco) (pergunta.voltarPara?.isConnected ? pergunta.voltarPara : salva).focus()
    }

    // ---- Blocos do formulário ----

    function blocoNome() {
      const c = campo({
        rotulo: 'Como você vai chamá-lo',
        ajuda: 'Só você vê. Não muda depois: para outro nome, crie outro agente.',
        controle: el('input', { type: 'text', autocomplete: 'off', value: f.nome, oninput: (e) => mudar({ nome: e.target.value }, 'nome') }),
      })
      blocos.nome = { erro: c.erro, focar: () => c.controle.focus() }
      return bloco({ titulo: 'Nome', filhos: [c.no] }).no
    }

    function blocoInstrucoes() {
      const conta = el('p', { className: 'nota contador' })
      const contar = () => (conta.textContent = `${f.instrucoes.length.toLocaleString('pt-BR')} de ${MAX_INSTRUCOES.toLocaleString('pt-BR')} caracteres`)
      const c = campo({
        rotulo: 'Instruções',
        ajuda: 'Escreva como explicaria a um atendente novo: o que ele sabe, como fala e o que não pode prometer (preço, prazo, desconto).',
        controle: el('textarea', {
          rows: 8,
          value: f.instrucoes,
          oninput(e) {
            mudar({ instrucoes: e.target.value }, 'instrucoes')
            contar()
          },
        }),
      })
      contar()
      blocos.instrucoes = { erro: c.erro, focar: () => c.controle.focus() }
      const b = bloco({
        titulo: 'O que ele faz',
        filhos: [
          el('div', {}, c.no, conta),
          opcao({ rotulo: 'Pode enviar imagens do catálogo', texto: 'Ele escolhe a imagem pela descrição que você deu.', marcada: f.imagens, aoMudar: (imagens) => mudar({ imagens }) }),
        ],
      })
      return b.no
    }

    function blocoContatos() {
      const lugar = el('div', { className: 'bloco-avisos' })
      const seletor = seletorDeContatos({ contatos: () => f.contatos, agenda, aoMudar: (contatos) => mudar({ contatos }, 'contatos') })
      const escolher = (todos) => {
        seletor.no.hidden = todos
        mudar({ todos }, 'contatos')
      }
      seletor.no.hidden = f.todos
      const b = bloco({
        titulo: 'Quem ele atende',
        filhos: [
          opcao({ tipo: 'radio', nome: 'quem', rotulo: 'Só estes contatos', texto: 'Um agente com lista ganha do agente que atende todos.', marcada: !f.todos, aoMudar: () => escolher(false) }),
          seletor.no,
          opcao({ tipo: 'radio', nome: 'quem', rotulo: 'Todos', texto: 'Qualquer pessoa que escrever e não esteja na lista de outro agente.', marcada: f.todos, aoMudar: () => escolher(true) }),
          lugar,
        ],
      })
      blocos.contatos = {
        erro: b.erro,
        focar: () => (f.todos ? b.no : seletor).focar?.() ?? b.no.scrollIntoView({ block: 'center' }),
        avisos: () => {
          const este = { nome: agente?.nome ?? '', ...paraEnvio(f), ativo: true }
          const outros = agentes.some((a) => a.nome === agente?.nome) ? agentes.map((a) => (a.nome === agente.nome ? este : a)) : [...agentes, este]
          const disputas = f.todos || f.contatos.length ? sobreposicoes(outros, agenda.gemeos).filter((d) => d.nome === este.nome) : []
          const frases = disputas.map((d) => fraseDaSobreposicao(d, d.contatos.map((c) => agenda.descrever(c).nome)))
          if (f.todos && !f.silencioso) frases.unshift('Ligado, este agente responde a qualquer pessoa que escrever. É o uso que o WhatsApp mais pune com banimento.')
          lugar.replaceChildren(...frases.map((x) => aviso(x)))
        },
      }
      void agenda.conhecer(f.contatos).then(() => {
        if (fechada || !seletor.no.isConnected || seletor.no.contains(document.activeElement)) return
        seletor.desenhar()
        blocos.contatos.avisos()
      })
      return b.no
    }

    function blocoHorario() {
      const nota = el('p', { className: 'nota', role: 'status' })
      const seletor = (rotulo, chave, de, ate) => el('label', {}, `${rotulo} `, el('select', { onchange: (e) => mudar({ [chave]: Number(e.target.value) }, 'horario') }, horas(de, ate, f[chave])))
      const faixa = el('div', { className: 'faixa-de-horas', hidden: f.sempre }, seletor('Das', 'das', 0, 23), seletor('às', 'ate', 1, 24))
      const escolher = (sempre) => {
        faixa.hidden = sempre
        mudar({ sempre }, 'horario')
      }
      const b = bloco({
        titulo: 'Quando',
        ajuda: `Vale o relógio do servidor, que agora marca ${atual.agora?.slice(11, 16) ?? '--:--'}. Fora do horário ele fica calado.`,
        filhos: [
          opcao({ tipo: 'radio', nome: 'quando', rotulo: 'Sempre', marcada: f.sempre, aoMudar: () => escolher(true) }),
          opcao({ tipo: 'radio', nome: 'quando', rotulo: 'Só em um horário', marcada: !f.sempre, aoMudar: () => escolher(false) }),
          faixa,
          nota,
        ],
      })
      blocos.horario = { erro: b.erro, focar: () => faixa.querySelector('select').focus(), avisos: () => (nota.textContent = notaDoHorario(paraEnvio(f).horario)) }
      return b.no
    }

    /** Os liberados e os que o agente já tem sem estarem liberados: estes continuam marcados, para o dono ver e tirar. */
    function opcoesDeDestino() {
      const liberados = new Map((destinos ?? []).map((d) => [d.jid, d]))
      const gravados = itens(agente?.destinos)
      const conta = paraJid(String(atual.conexao.conta ?? '').replace(/:\d+@/, '@'))
      const todos = [...gravados.map((valor) => ({ valor, jid: paraJid(valor) })), ...[...liberados.keys()].filter((jid) => !gravados.some((g) => paraJid(g) === jid)).map((jid) => ({ valor: jid, jid }))]
      const marcados = new Set(f.destinos.map(paraJid))
      return todos.map(({ valor, jid }) => {
        const nome = jid === conta ? 'Você, no seu número' : liberados.get(jid)?.nome
        return {
          valor,
          marcado: marcados.has(jid),
          rotulo: nome || mostrarEndereco(jid).replace(/^./, (x) => x.toLocaleUpperCase('pt-BR')),
          texto: [nome && mostrarEndereco(jid), destinos && !liberados.has(jid) && 'não está liberado no servidor'].filter(Boolean).join(', '),
        }
      })
    }

    function blocoDestinos() {
      const lista = opcoesDeDestino()
      const lugar = el('div', { className: 'bloco-avisos' })
      const temAjustes = !!document.querySelector('#areas a[href="#/ajustes"]')
      const onde = el('p', { className: 'nota' }, lista.length ? 'Para usar outro lugar, libere antes ' : 'Nenhum lugar liberado ainda. Libere ', temAjustes ? [el('a', { href: '#/ajustes' }, 'em Ajustes'), ' ou '] : '', 'pelo chat com você mesmo: "agente, libera o meu número".')
      const b = bloco({
        titulo: 'Para onde ele avisa',
        ajuda: 'Além de falar com o contato, ele pode escrever nestes lugares: um pedido novo, um recado, uma dúvida que só você resolve.',
        filhos: [
          !destinos && aviso('Não deu para ler os lugares liberados. Recarregue a página para ver todos.'),
          lista.map((d) =>
            opcao({
              rotulo: d.rotulo,
              texto: d.texto,
              marcada: d.marcado,
              aoMudar(marcar) {
                d.marcado = marcar
                mudar({ destinos: lista.filter((x) => x.marcado).map((x) => x.valor) }, 'destinos')
              },
            }),
          ),
          onde,
          lugar,
          opcao({ rotulo: 'Só observar', texto: 'Ele lê as conversas e avisa nos lugares marcados acima. Nunca responde ao contato.', marcada: f.silencioso, aoMudar: (silencioso) => mudar({ silencioso }, 'silencioso') }),
        ],
      })
      blocos.destinos = { erro: b.erro, no: b.no, lugar }
      blocos.silencioso = { erro: b.erro, no: b.no, lugar }
      return b.no
    }

    function blocoAvancado(aberto) {
      const modelo = campo({
        rotulo: 'Modelo',
        ajuda: `O nome completo, como claude-haiku-5-5. Vazio, vale o padrão do servidor${modeloPadrao ? `: ${modeloPadrao}` : ''}.`,
        controle: el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, value: f.modelo, oninput: (e) => mudar({ modelo: e.target.value }, 'modelo') }),
      })
      const esforco = campo({
        rotulo: 'Esforço',
        ajuda: 'Quanto ele pensa antes de responder. Mais esforço é mais lento e mais caro.',
        controle: el('select', { onchange: (e) => mudar({ esforco: e.target.value }, 'esforco') }, ESFORCOS.map(([valor, rotulo]) => el('option', { value: valor, selected: valor === f.esforco }, rotulo))),
      })
      const lugar = el('div', { className: 'bloco-avisos' })
      const no = el(
        'details',
        { className: 'bloco-agente avancado', open: aberto },
        el('summary', {}, el('h2', {}, 'Modelo e ferramentas'), icone('seta')),
        el('div', { className: 'avancado-corpo' }, modelo.no, esforco.no, campoFerramentas(agente), campoEntregas(agente), lugar, el('p', { className: 'nota' }, 'Ferramentas e entrega de arquivos ainda não se mudam nesta tela. Peça no chat com você mesmo ou ao Claude.')),
      )
      const abrir = () => (no.open = true)
      blocos.modelo = { erro: (t) => (t && abrir(), modelo.erro(t)), focar: () => modelo.controle.focus() }
      blocos.esforco = { erro: (t) => (t && abrir(), esforco.erro(t)), focar: () => esforco.controle.focus() }
      blocos.ferramentas = { erro() {}, no, lugar, abrir }
      return no
    }

    function blocoApagar() {
      const pedir = botao('Apagar este agente', () => perguntar(
        confirmacao({ titulo: `Apagar "${agente.nome}"?`, texto: 'As instruções e os contatos dele se perdem. Não dá para desfazer.', confirmar: 'Apagar agente', ocupado: 'Apagando…', principal: false, aoConfirmar: apagar, aoCancelar: calar }),
        pedir,
      ), { discreto: true })
      return el('div', { className: 'bloco-agente' }, el('div', { className: 'bloco-corpo' }, pedir))
    }

    /** Os avisos do servidor são sobre o que está gravado: com o campo mexido, já não valem. */
    function mostrarAvisos() {
      blocos.contatos?.avisos()
      blocos.horario?.avisos()
      const mexidos = agente ? mudancas(agente, f) : {}
      const vale = (c) => !(c in mexidos) && !(c === 'silencioso' && 'destinos' in mexidos)
      const porLugar = new Map([blocos.destinos, blocos.ferramentas].filter(Boolean).map((b) => [b.lugar, []]))
      for (const texto of agente?.avisos ?? []) {
        const c = campoDoAviso(texto)
        if (!c || vale(c)) porLugar.get((blocos[c] ?? blocos.destinos)?.lugar)?.push(aviso(lerAviso(texto)))
      }
      for (const [lugar, nos] of porLugar) lugar.replaceChildren(...nos)
    }

    // ---- Desenho ----

    function desenharTopo() {
      titulo.textContent = agente?.nome ?? 'Novo agente'
      if (!agente) return trocar(topo, el('p', { className: 'nota' }, 'Ele nasce desligado: só começa depois que você ligar.'))
      ligador = chaveDoAgente({
        rotulo: agente.silencioso ? 'Observar sozinho' : 'Responder sozinho',
        texto: 'Vale na hora, sem precisar salvar.',
        agente: () => agente,
        estado: () => atual,
        outraLuz: sujo,
        ressalva: () => (sujo() ? 'Você tem alterações não salvas: até salvar, vale o que estava gravado.' : ''),
        aoSalvar(novo) {
          receber(novo)
          mostrarAvisos()
          semAutonomo()
        },
        aoSumir: sumiu,
      })
      trocar(topo, ligador.no, notaAutonomo, ligador.lugar)
      semAutonomo()
    }
    const notaAutonomo = el('p', { className: 'nota observacao' }, 'O modo autônomo está desligado: ligado ou não, este agente só age depois que você ligar os dois. ', el('a', { href: '#/autonomo' }, 'Ver o modo autônomo'))
    const semAutonomo = () => (notaAutonomo.hidden = atual.modoAutonomo)

    function desenhar() {
      const aberto = corpo.querySelector('details')?.open || (agente?.avisos ?? []).some((a) => campoDoAviso(a) === 'ferramentas')
      blocos = {}
      corpo.replaceChildren(...[!agente && blocoNome(), blocoInstrucoes(), blocoContatos(), blocoHorario(), blocoDestinos(), blocoAvancado(aberto), agente && blocoApagar()].filter(Boolean))
      const rotulo = agente ? 'Salvar' : 'Criar agente'
      if (salva.rotulo !== rotulo) {
        const tinhaFoco = salva === document.activeElement
        const nova = criarOuSalvar(rotulo) // o botão guarda o próprio rótulo: outro rótulo é outro botão
        salva.replaceWith(nova)
        salva = nova
        if (tinhaFoco) salva.focus()
      }
      barra.hidden = false
      mostrarAvisos()
      mostrarSituacao()
    }

    /** O agente que o servidor devolveu, também na lista usada para achar sobreposição. */
    function receber(novo) {
      agente = novo
      agentes = agentes.some((a) => a.nome === novo.nome) ? agentes.map((a) => (a.nome === novo.nome ? novo : a)) : [...agentes, novo]
    }

    // ---- Salvar, criar, apagar ----

    function mostrarErros(erros) {
      const primeiro = Object.keys(blocos).find((c) => erros[c])
      for (const [c, texto] of Object.entries(erros)) blocos[c]?.erro(texto)
      if (primeiro) blocos[primeiro].focar?.()
      resposta.erro(primeiro ? 'Não salvei. Confira o campo marcado.' : Object.values(erros)[0])
    }

    async function salvar() {
      if (salvando || !pronto) return
      resposta.limpar()
      const erros = validar(f, !agente)
      if (Object.keys(erros).length) return mostrarErros(erros)
      if (!agente) return enviar('/api/agentes', 'POST', { nome: f.nome.trim(), ...paraEnvio(f) })
      const mudou = mudancas(agente, f)
      if (!Object.keys(mudou).length) return resposta.certo('Já está tudo salvo.')
      const gravar = () => enviar(rotaDoAgente(agente.nome), 'PATCH', mudou)
      const tipo = pedeConfirmacao(agente, { ...agente, ...mudou })
      if (!tipo) return gravar()
      perguntar(confirmarExposicao({ tipo, nome: agente.nome, texto: 'Ele está ligado: passa a valer assim que você salvar.', confirmar: 'Salvar assim mesmo', ocupado: 'Salvando…', aoConfirmar: () => gravar().finally(calar), aoCancelar: calar }))
    }

    async function enviar(caminho, metodo, dados) {
      const era = agente
      salvando = true
      corpo.inert = true // o que fosse escrito durante o envio se perderia ao redesenhar
      try {
        receber(await api(caminho, { metodo, corpo: dados }))
        if (fechada) return
        f = paraFormulario(agente)
        if (!era) {
          history.replaceState(null, '', enderecoDoAgente(agente.nome))
          desenharTopo()
        }
        desenhar()
        const n = agente.avisos.length
        resposta.certo(`${era ? 'Salvo' : 'Agente criado. Ele está desligado: ligue quando quiser, no alto desta tela'}.${n ? ` ${plural(n, 'aviso', 'avisos')} para você ver.` : ''}`)
        if (!era) {
          scrollTo(0, 0)
          focar(raiz)
        }
      } catch (e) {
        if (fechada) return
        corpo.inert = false // senão o foco não entra no campo com erro
        if (e.status === 404 && era) return sumiu()
        if (e.status === 409) return mostrarErros({ nome: e.message })
        const { campo: qual, texto } = e.status === 400 ? erroDoServidor(e.message) : {}
        if (blocos[qual]) mostrarErros({ [qual]: texto })
        else resposta.erro(e)
      } finally {
        salvando = false
        corpo.inert = false
      }
    }

    async function apagar() {
      const { nome } = agente
      try {
        await api(rotaDoAgente(nome), { metodo: 'DELETE' })
      } catch (e) {
        if (e.status !== 404) {
          calar()
          return resposta.erro(e)
        }
      }
      saindo = true
      location.hash = `#/agentes?${new URLSearchParams({ apagado: nome })}`
    }

    /** Apagado por outro lugar com a tela aberta: o que está escrito aqui ainda pode virar um agente de novo. */
    function sumiu() {
      f = { ...f, nome: agente.nome }
      agentes = agentes.filter((a) => a.nome !== agente.nome)
      agente = undefined
      calar()
      desenharTopo()
      desenhar()
      resposta.erro('Este agente foi apagado por outro lugar. "Criar agente" o cria de novo.')
    }

    // ---- Sair com mudança não salva ----

    function segurar(destino) {
      const naTela = document.activeElement
      perguntar(
        confirmacao({
          titulo: 'Sair sem salvar?',
          texto: agente ? 'O que você mudou neste agente se perde.' : 'Este agente ainda não foi criado, e o que você escreveu se perde.',
          confirmar: 'Sair sem salvar',
          principal: false,
          aoConfirmar() {
            saindo = true
            location.hash = destino
          },
          aoCancelar: calar,
        }),
        corpo.contains(naTela) ? naTela : salva,
      )
    }
    const aqui = location.href
    const endereco = () => (agente ? new URL(enderecoDoAgente(agente.nome), aqui).href : aqui)
    /** Clique em ligação do painel: pergunta antes de o endereço mudar. */
    function aoClicar(e) {
      const destino = e.target.closest?.('a[href^="#/"]')?.getAttribute('href')
      if (!destino || saindo || !sujo() || e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      segurar(destino)
    }
    /** Botão de voltar do aparelho: o endereço já mudou. Põe o desta tela de volta, antes de a casca trocar de tela. */
    function aoMudarEndereco(e) {
      if (saindo || !sujo()) return
      e.stopImmediatePropagation()
      const destino = location.hash
      history.pushState(null, '', endereco())
      segurar(destino)
    }
    const aoFechar = (e) => sujo() && !saindo && e.preventDefault()
    document.addEventListener('click', aoClicar, true)
    guarda = aoMudarEndereco
    addEventListener('beforeunload', aoFechar)

    // ---- Chegada dos dados ----

    async function carregar() {
      const [lista, ajustes, liberados] = await Promise.allSettled([api('/api/agentes'), api('/api/ajustes'), api('/api/destinos')])
      if (fechada) return
      if (lista.reason) return trocar(corpo, falha(lista.reason, carregar))
      agentes = lista.value.agentes
      agente = agentes.find((a) => a.nome === pedido)
      if (pedido !== undefined && !agente)
        return trocar(corpo, vazio({ titulo: 'Este agente não existe mais', texto: 'Ele foi apagado, ou o endereço está errado.', acao: el('a', { className: 'botao principal', href: '#/agentes' }, 'Ver os agentes') }))
      modeloPadrao = ajustes.value?.find((a) => a.chave === 'agentModel')?.valor ?? ''
      if (liberados.value) destinos = [...new Map([...liberados.value.liberadosNoChat, ...liberados.value.daConfiguracao].map((d) => [d.jid, d])).values()]
      f = paraFormulario(agente)
      pronto = true
      desenharTopo()
      desenhar()
    }
    void carregar()

    /** O chat e as sessões do Claude mudam o mesmo agente. Na volta à tela, se nada foi mexido aqui, mostra como está agora. */
    async function conferir() {
      if (!agente || document.hidden || salvando || sujo() || pergunta.firstChild || ligador?.ocupado()) return
      const { agentes: novos } = await api('/api/agentes').catch(() => ({}))
      if (!novos || fechada || !agente || salvando || sujo() || pergunta.firstChild || ligador?.ocupado()) return
      const novo = novos.find((a) => a.nome === agente.nome)
      const igual = JSON.stringify(novo) === JSON.stringify(agente)
      agentes = novos
      if (!novo) return sumiu()
      if (igual) return
      agente = novo
      f = paraFormulario(agente)
      desenharTopo()
      desenhar()
    }
    const voltou = () => void conferir()
    document.addEventListener('visibilitychange', voltou)
    ouvir('contato', (tem) => tem && void conferir())

    return {
      atualizar(novo) {
        atual = novo
        semAutonomo()
      },
      fechar() {
        fechada = true
        document.removeEventListener('visibilitychange', voltou)
        document.removeEventListener('click', aoClicar, true)
        guarda = undefined
        removeEventListener('beforeunload', aoFechar)
      },
    }
  },
}
