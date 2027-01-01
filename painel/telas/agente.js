// Um agente: criar, editar, ligar, apagar. Salvar manda só o que mudou, e os avisos do servidor aparecem no bloco
// a que se referem. A chave do alto vale na hora; as caixas de marcar entram no Salvar.
import { api } from '../api.js'
import { aviso, avisoDeRisco, botao, campo, confirmacao, el, esqueleto, falha, focar, icone, opcao, recado, trocar, vazio } from '../componentes.js'
import { plural } from '../lib.js'
import { agendaDaTela, POUCOS, seletorDeContatos } from './agente-contatos.js'
import { SUGESTOES } from './ajustes-lib.js'
import { calados, campoDoAviso, conflitos, ENTREGAS, erroDoServidor, estaFora, fraseDaQualidade, fraseDaSobreposicao, fraseDeQuemCala, fraseDoCalado, horarioPorExtenso, horasDe, itens, juntar, lerAviso, MAX_FALAS_DE_TESTE, MAX_INSTRUCOES, MAX_NOME, MAX_TEXTO_DE_TESTE, mostrarEndereco, mudancas, notasDoTeste, notaDoHorario, paraEnvio, pedidoDeTeste, paraFormulario, paraJid, pedeConfirmacao, porPessoa, ROTEIRO, sobreposicoes, validar } from './agentes-lib.js'
import { bloco, chaveDoAgente, confirmarExposicao, enderecoDoAgente, horaDoServidor, lerAgente, relogio, rotaDoAgente } from './agentes-pecas.js'
import { aumentaRisco, emRisco, filtrar, fraseDoRiscoNoAgente, mostrarTexto, opcoesDeFerramenta } from './ferramentas-lib.js'

const ESFORCOS = [['', 'Padrão (baixo)'], ['low', 'Baixo'], ['medium', 'Médio'], ['high', 'Alto'], ['xhigh', 'Muito alto'], ['max', 'Máximo']]
const CHAMAR = { nome: 'nome', instrucoes: 'instruções', contatos: 'contatos', horario: 'horário', destinos: 'para onde ele avisa', modelo: 'modelo', esforco: 'esforço', silencioso: 'se ele responde ou só observa', imagens: 'envio de imagens', ferramentas: 'ferramentas', entregas: 'entrega de arquivos' }
const RASCUNHO = 'rascunho-do-agente'
const PRAZO_DO_TESTE = 150_000 // o motor tem até dois minutos para responder
const ENTREGA = {
  texto: ['Texto', 'O conteúdo de um arquivo de texto, como mensagem.'],
  documento: ['Documento', 'PDF, Word, Excel, PowerPoint, texto e CSV.'],
  imagem: ['Imagem', 'Uma imagem na conversa.'],
  audio: ['Áudio', 'Sai como mensagem de voz.'],
}

const hora = (h, escolhida) => el('option', { value: String(h), selected: h === escolhida }, `${h}h`)
const horas = (de, ate, escolhida) => [...new Set([...Array.from({ length: ate - de + 1 }, (_, i) => de + i), escolhida])].sort((a, b) => a - b).map((h) => hora(h, escolhida))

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
    raiz.classList.add('tela-agentes', 'tela-agente') // o estilo desta tela só vale aqui dentro
    const pedido = parametros.get('nome') ?? undefined
    let atual = estado
    let agentes = []
    let agente // como está no servidor; undefined = novo
    let f = paraFormulario() // o que o dono vê e mexe
    let destinos // [{ jid, nome }] liberados; undefined = não deu para ler
    let modeloPadrao = ''
    let motorApi = false // o motor da Claude API não usa ferramentas
    let catalogo // os servidores de GET /api/ferramentas; undefined = ainda não chegou, ou não deu para ler
    let faltaCatalogo = '' // por que não chegou
    let pronto = false
    let fechada = false
    let salvando = false
    let saindo = false // já confirmou que quer perder o que mudou
    let blocos = {}
    let resumir = [] // a linha de cada bloco fechado
    const abertos = new Map() // blocos que o dono abriu ou fechou nesta visita
    const larga = matchMedia('(min-width: 72rem)').matches // com largura cabe tudo aberto
    let disputados = new Set() // campos mexidos aqui que também mudaram no servidor: salvar por cima pede confirmação
    let ligador
    let seletor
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

    // ---- Testar: o dono escreve como se fosse um contato e vê o que o agente responderia. Nada é enviado. ----
    // Fica fora do formulário: `desenhar()` refaz os blocos a cada salvar, e a conversa de teste não pode sumir com eles.
    let falas = [] // [{ de: 'contato' | 'agente', texto }]
    let largar // desiste de esperar o teste em curso
    const LARGOU = Symbol('largou')
    const falasDoTeste = el('ol', { className: 'agente-teste-falas', 'aria-live': 'polite', hidden: true })
    const notasNoTeste = el('p', { className: 'nota', role: 'status', hidden: true })
    const legendaDoTeste = el('p', { className: 'nota', hidden: true }, 'Teste: nada foi enviado a ninguém.')
    const mensagemDoTeste = campo({
      rotulo: 'Mensagem do contato',
      ajuda: 'Escreva como ele escreveria.',
      controle: el('textarea', { rows: 2, maxLength: MAX_TEXTO_DE_TESTE }),
    })
    const respostaDoTeste = recado()
    const verResposta = botao('Ver a resposta', testar, { ocupado: 'Esperando a resposta…' })
    const desistir = Object.assign(botao('Parar de esperar', () => largar?.(), { discreto: true }), { hidden: true })
    const recomecar = Object.assign(botao('Recomeçar a conversa', () => {
      falas = []
      respostaDoTeste.limpar()
      mostrarTeste()
      mensagemDoTeste.controle.focus()
    }, { discreto: true }), { hidden: true })
    const teste = bloco({
      titulo: 'Testar',
      ajuda: 'Veja o que ele responderia, com o que está na tela agora, mesmo sem salvar. Cada teste é uma chamada ao modelo.',
      filhos: [falasDoTeste, notasNoTeste, legendaDoTeste, mensagemDoTeste.no, el('div', { className: 'acoes' }, verResposta, desistir, recomecar), respostaDoTeste.no],
    })
    teste.no.classList.add('agente-teste')
    teste.no.hidden = true // aparece com o formulário
    function mostrarTeste(notas = []) {
      falasDoTeste.replaceChildren(...falas.map((fala) => el('li', { className: 'agente-teste-fala' }, el('span', { className: 'agente-teste-quem' }, fala.de === 'contato' ? 'Contato' : 'Agente'), el('p', {}, fala.texto))))
      notasNoTeste.textContent = notas.join(' ')
      notasNoTeste.hidden = !notas.length
      falasDoTeste.hidden = legendaDoTeste.hidden = recomecar.hidden = !falas.length
    }
    async function testar() {
      const texto = mensagemDoTeste.controle.value.trim()
      respostaDoTeste.limpar()
      mensagemDoTeste.erro('')
      if (!f.instrucoes.trim()) return respostaDoTeste.erro('Escreva as instruções dele antes de testar.')
      if (!texto) {
        mensagemDoTeste.erro('Escreva a mensagem do contato.')
        return mensagemDoTeste.controle.focus()
      }
      const conversa = [...falas, { de: 'contato', texto }]
      desistir.hidden = false
      try {
        const largou = new Promise((_, recusar) => (largar = () => recusar(LARGOU)))
        const r = await Promise.race([api('/api/agentes/testar', { corpo: pedidoDeTeste(agente?.nome ?? f.nome.trim(), f, conversa), prazoMs: PRAZO_DO_TESTE }), largou])
        // O que ele disse entra na conversa: a próxima mensagem continua dela.
        falas = [...conversa, ...(r.mensagens.length ? [{ de: 'agente', texto: r.mensagens.join('\n\n') }] : [])].slice(-MAX_FALAS_DE_TESTE + 1)
        mensagemDoTeste.controle.value = ''
        mostrarTeste(notasDoTeste(r))
      } catch (e) {
        if (e !== LARGOU) respostaDoTeste.erro(e)
      } finally {
        largar = undefined
        desistir.hidden = true
      }
    }

    raiz.append(el('header', { className: 'tela-topo' }, el('a', { className: 'voltar', href: '#/agentes' }, icone('voltar'), 'Agentes'), titulo), topo, corpo, teste.no, barra)

    // ---- O que mudou ----

    const sujo = () => pronto && (agente ? Object.keys(mudancas(agente, f)).length > 0 : JSON.stringify(f) !== JSON.stringify(paraFormulario()))
    function mostrarSituacao() {
      const mudou = sujo()
      salva.classList.toggle('principal', mudou && !pergunta.firstChild)
      situacao.textContent = mudou ? 'Alterações não salvas' : ''
    }
    /** Todo controle passa por aqui. `campos`: o que limpar de erro. */
    function mudar(novo, ...campos) {
      Object.assign(f, novo)
      resposta.limpar()
      for (const c of campos) blocos[c]?.erro('')
      mostrarSituacao()
      mostrarAvisos()
    }

    // ---- Perguntas, presas à barra de baixo: o dono as vê esteja onde estiver na tela ----

    const parar = (sim) => (corpo.inert = topo.inert = teste.no.inert = sim)
    function perguntar(no, voltarPara = salva) {
      pergunta.replaceChildren(no)
      pergunta.voltarPara = voltarPara
      acoes.hidden = true
      parar(true) // a pergunta é sobre o que está na tela agora: mexer com ela aberta a deixaria velha
      mostrarSituacao()
      focar(no)
    }
    function calar() {
      if (!pergunta.firstChild) return
      const tinhaFoco = pergunta.contains(document.activeElement)
      pergunta.replaceChildren()
      acoes.hidden = false
      parar(false)
      mostrarSituacao()
      if (tinhaFoco) (pergunta.voltarPara?.isConnected ? pergunta.voltarPara : salva).focus()
    }

    /** Um nome por pessoa: dois endereços do mesmo contato não viram dois nomes. */
    const nomes = (contatos) => porPessoa(contatos, agenda.gemeos).map((dela) => agenda.descrever(dela[0]).nome)
    /** Com quem este agente disputa contatos, e quem ele cala, se estiver ligado. */
    function disputas(como) {
      const este = { ...como, ativo: true }
      const lista = agentes.some((a) => a.nome === este.nome) ? agentes.map((a) => (a.nome === este.nome ? este : a)) : [...agentes, este]
      const dele = (d) => d.nome === este.nome
      const mudos = calados(lista, agenda.gemeos)
      return [
        ...sobreposicoes(lista, agenda.gemeos).filter(dele).map((d) => fraseDaSobreposicao(d, nomes(d.contatos))),
        ...mudos.filter(dele).map((d) => fraseDoCalado(d, nomes(d.contatos))),
        ...mudos.filter((d) => d.cala === este.nome).map((d) => fraseDeQuemCala(d, nomes(d.contatos))),
      ]
    }

    /** Um bloco que abre e fecha. No celular a edição começa toda fechada: o agente inteiro cabe na tela, um valor por linha. */
    function montar({ aberto = !agente || larga, campos, ...resto }) {
      const { titulo } = resto
      const b = bloco({ ...resto, aberto: abertos.get(titulo) ?? aberto, aoAlternar: (sim) => abertos.set(titulo, sim) })
      resumir.push((mexidos) => b.resumir(campos.some((c) => c in mexidos)))
      b.erroDe = (mostrar) => (texto) => (texto && b.abrir(), mostrar(texto)) // com o bloco fechado, o foco não chegaria ao campo
      return b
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
        ajuda: 'Escreva como explicaria a um atendente novo: quem ele é para o contato, como fala, o que sabe e o que não pode prometer (preço, prazo, desconto). No roteiro, troque o que está entre parênteses.',
        controle: el('textarea', {
          rows: 8,
          value: f.instrucoes,
          oninput(e) {
            mudar({ instrucoes: e.target.value }, 'instrucoes')
            contar()
            comecar.hidden = !!e.target.value.trim()
          },
        }),
      })
      // Só com o campo vazio: quem não sabe por onde começar ganha as partes que um bom agente precisa ter.
      const comecar = botao('Começar por um roteiro', () => {
        c.controle.value = ROTEIRO
        mudar({ instrucoes: ROTEIRO }, 'instrucoes')
        contar()
        comecar.hidden = true
        c.controle.focus()
      }, { discreto: true })
      comecar.hidden = !!f.instrucoes.trim()
      conta.id = `${c.controle.id}-conta`
      c.controle.setAttribute('aria-describedby', `${c.controle.getAttribute('aria-describedby')} ${conta.id}`)
      contar()
      const lugar = el('div', { className: 'bloco-avisos', role: 'status' })
      const escolher = el('button', { type: 'button', className: 'botao discreto', onclick: () => (blocos.destinos.abrir(), blocos.destinos.focar()) }, 'Escolher onde ele avisa')
      const semLugar = el('div', { className: 'bloco-avisos' }, escolher)
      const b = montar({
        titulo: 'O que ele faz',
        campos: ['instrucoes', 'silencioso', 'imagens'],
        resumo: () => `${f.silencioso ? 'Só observa e avisa. ' : ''}${f.imagens ? 'Envia imagens. ' : ''}${f.instrucoes.trim().slice(0, 160)}`,
        filhos: [
          el('div', {}, c.no, conta, comecar),
          el('div', { role: 'radiogroup', 'aria-label': 'O que ele faz com cada conversa' },
            opcao({ tipo: 'radio', nome: 'modo', rotulo: 'Responde ao contato', marcada: !f.silencioso, aoMudar: () => mudar({ silencioso: false }, 'silencioso') }).no,
            opcao({ tipo: 'radio', nome: 'modo', rotulo: 'Só observa e avisa você', texto: 'Lê as conversas e avisa nos lugares marcados em "Para onde ele avisa". Enquanto ele observa uma pessoa, nenhum agente responde a ela.', marcada: f.silencioso, aoMudar: () => mudar({ silencioso: true }, 'silencioso') }).no,
          ),
          lugar,
          semLugar,
          opcao({ rotulo: 'Pode enviar imagens do catálogo', texto: 'Ele escolhe a imagem pela descrição que você deu.', marcada: f.imagens, aoMudar: (imagens) => mudar({ imagens }) }).no,
        ],
      })
      blocos.instrucoes = { erro: b.erroDe(c.erro), focar: () => c.controle.focus() }
      blocos.silencioso = { erro: b.erroDe(b.erro), lugar, semLugar: (falta) => (semLugar.hidden = !falta) }
      return b.no
    }

    function blocoContatos() {
      const lugar = el('div', { className: 'bloco-avisos', role: 'status' })
      seletor = seletorDeContatos({ contatos: () => f.contatos, agenda, aoMudar: (contatos) => mudar({ contatos }, 'contatos'), aoDigitar: () => blocos.contatos?.erro('') })
      const escolher = (todos) => {
        seletor.no.hidden = todos
        mudar({ todos }, 'contatos')
      }
      seletor.no.hidden = f.todos
      const b = montar({
        titulo: 'Quem ele atende',
        campos: ['contatos'],
        resumo: () => (f.todos ? 'Todos' : !f.contatos.length ? 'Ninguém ainda' : nomes(f.contatos).length > 2 ? plural(nomes(f.contatos).length, 'contato', 'contatos') : nomes(f.contatos).join(' e ')),
        filhos: [
          opcao({ tipo: 'radio', nome: 'quem', rotulo: 'Todos', texto: 'Qualquer pessoa que escrever e não esteja na lista de outro agente.', marcada: f.todos, aoMudar: () => escolher(true) }).no,
          opcao({ tipo: 'radio', nome: 'quem', rotulo: 'Só estes contatos', texto: 'Um agente com lista ganha do agente que atende todos.', marcada: !f.todos, aoMudar: () => escolher(false) }).no,
          seletor.no,
          lugar,
        ],
      })
      blocos.contatos = {
        erro: b.erroDe(b.erro),
        focar: () => (f.todos ? b.no.focus() : seletor.focar()),
        avisos: () => {
          const frases = f.todos || f.contatos.length ? disputas({ nome: agente?.nome ?? '', ...paraEnvio(f) }) : []
          if (f.todos && !f.silencioso) frases.unshift('Ligado, este agente responde a qualquer pessoa que escrever. É o uso que o WhatsApp mais pune com banimento.')
          avisar(lugar, frases)
        },
      }
      const observados = calados(agentes).filter((d) => d.cala === agente?.nome && d.contatos.length <= 2).flatMap((d) => d.contatos)
      void agenda.conhecer([...observados, ...(f.contatos.length > POUCOS ? f.contatos.filter((c) => c.endsWith('@lid')) : f.contatos)]).then(() => {
        if (fechada || !seletor.no.isConnected || seletor.no.contains(document.activeElement)) return
        seletor.desenhar()
        mostrarAvisos()
      })
      return b.no
    }

    function blocoHorario() {
      const nota = el('div', { className: 'bloco-avisos', role: 'status' })
      const seletor = (rotulo, chave, de, ate) => el('label', {}, `${rotulo} `, el('select', { onchange: (e) => mudar({ [chave]: Number(e.target.value) }, 'horario') }, horas(de, ate, f[chave])))
      const faixa = el('div', { className: 'faixa-de-horas', hidden: f.sempre }, seletor('Das', 'das', 0, 23), seletor('às', 'ate', 1, 24))
      const escolher = (sempre) => {
        faixa.hidden = sempre
        mudar({ sempre }, 'horario')
      }
      const b = montar({
        titulo: 'Quando',
        campos: ['horario'],
        resumo() {
          const { horario } = paraEnvio(f)
          return horarioPorExtenso(horario).replace('sempre', 'Sempre') + (agente?.ativo && estaFora(horario, horaDoServidor(atual.fuso)) ? ', fora do horário agora' : '')
        },
        ajuda: `Vale o relógio do servidor, que agora marca ${relogio(atual.fuso)}. Fora do horário ele fica calado.`,
        filhos: [
          opcao({ tipo: 'radio', nome: 'quando', rotulo: 'Sempre', marcada: f.sempre, aoMudar: () => escolher(true) }).no,
          opcao({ tipo: 'radio', nome: 'quando', rotulo: 'Só em um horário', marcada: !f.sempre, aoMudar: () => escolher(false) }).no,
          faixa,
          nota,
        ],
      })
      blocos.horario = { erro: b.erroDe(b.erro), focar: () => faixa.querySelector('select').focus(), avisos() {
        const { horario } = paraEnvio(f)
        const frase = notaDoHorario(horario)
        if (nota.textContent !== frase) nota.replaceChildren(...(frase ? [horasDe(horario).length ? el('p', { className: 'nota' }, frase) : aviso(frase)] : []))
      } }
      return b.no
    }

    /** Os liberados e os que o agente já tem sem estarem liberados: estes continuam marcados, para o dono ver e tirar. */
    function opcoesDeDestino() {
      const liberados = new Map((destinos ?? []).map((d) => [d.jid, d]))
      const gravados = [...new Set([...itens(agente?.destinos), ...f.destinos])]
      const conta = paraJid(String(atual.conexao.conta ?? '').replace(/:\d+@/, '@'))
      const todos = [...gravados.map((valor) => ({ valor, jid: paraJid(valor) })), ...[...liberados.keys()].filter((jid) => !gravados.some((g) => paraJid(g) === jid)).map((jid) => ({ valor: jid, jid }))]
      const marcados = new Set(f.destinos.map(paraJid))
      return todos.map(({ valor, jid }) => {
        const nome = jid === conta ? 'Você, no seu número' : liberados.get(jid)?.nome
        return {
          valor,
          marcado: marcados.has(jid),
          eu: jid === conta,
          rotulo: nome || mostrarEndereco(jid).replace(/^./, (x) => x.toLocaleUpperCase('pt-BR')),
          texto: [nome && mostrarEndereco(jid), destinos && !liberados.has(jid) && 'não está liberado no servidor'].filter(Boolean).join(', '),
        }
      })
    }

    function blocoDestinos() {
      const lista = opcoesDeDestino()
      const lugar = el('div', { className: 'bloco-avisos', role: 'status' })
      const temAjustes = !!document.querySelector('#areas a[href="#/ajustes"]')
      const onde = el('p', { className: 'nota' }, lista.length ? 'Para usar outro lugar, libere antes ' : 'Nenhum lugar liberado ainda. Libere ', temAjustes ? [el('a', { href: '#/ajustes' }, 'em Ajustes'), ' ou '] : '', `pelo chat com você mesmo: "agente, libera ${lista.some((d) => d.eu) ? 'o grupo tal' : 'o meu número'}".`)
      const b = montar({
        titulo: 'Para onde ele avisa',
        campos: ['destinos'],
        resumo() {
          const marcados = lista.filter((d) => d.marcado)
          return !marcados.length ? 'Nenhum lugar' : marcados.length > 2 ? plural(marcados.length, 'lugar', 'lugares') : marcados.map((d) => d.rotulo).join(' e ')
        },
        ajuda: 'Além de falar com o contato, ele pode escrever nestes lugares: um pedido novo, um recado, uma dúvida que só você resolve.',
        filhos: [
          !destinos && aviso('Não deu para ler os lugares liberados: podem faltar opções aqui.'),
          !destinos && botao('Tentar de novo', async () => {
            await lerDestinos()
            if (fechada) return
            const novo = blocoDestinos()
            b.no.replaceWith(novo)
            novo.focus()
            mostrarAvisos()
          }, { ocupado: 'Tentando…' }),
          lista.map((d) =>
            opcao({
              rotulo: d.rotulo,
              texto: d.texto,
              marcada: d.marcado,
              aoMudar(marcar) {
                d.marcado = marcar
                mudar({ destinos: lista.filter((x) => x.marcado).map((x) => x.valor) }, 'destinos')
              },
            }).no,
          ),
          onde,
          lugar,
        ],
      })
      blocos.destinos = { erro: b.erroDe(b.erro), lugar, abrir: b.abrir, focar: () => (b.no.focus(), b.no.scrollIntoView({ block: 'start' })) }
      return b.no
    }

    /** O agente como ficaria com o que está na tela. "Só estes contatos" ainda sem ninguém não é aberto a todos. */
    const naTela = () => ({ ...paraEnvio(f), contatos: f.todos ? '' : f.contatos.join(',') || 'ninguém', ativo: agente?.ativo })

    function blocoFerramentas() {
      const lugar = el('div', { className: 'bloco-avisos', role: 'status' })
      const risco = el('div', { className: 'bloco-avisos', role: 'status' })
      const lista = el('div', { role: 'group', 'aria-label': 'Ferramentas' })
      const nota = el('p', { className: 'nota', role: 'status' })
      const semUso = el('p', { className: 'nota' })
      const tentar = botao('Tentar de novo', () => lerCatalogo(), { ocupado: 'Tentando…' })
      const link = el('a', { href: '#/ferramentas' })
      const onde = el('p', { className: 'nota' }, link)

      const busca = campo({ rotulo: 'Procurar pelo nome', controle: el('input', { type: 'search', autocomplete: 'off', oninput: () => desenhar() }) })
      const semAchado = el('p', { className: 'nota', role: 'status' })

      const marcar = (valor, sim) => {
        // A ordem gravada fica; o que é novo entra no fim. Desmarcar e marcar de novo não vira mudança.
        const ordem = [...new Set([...itens(agente?.ferramentas), ...f.ferramentas, valor])]
        const marcadas = new Set(sim ? [...f.ferramentas, valor] : f.ferramentas.filter((x) => x !== valor))
        mudar({ ferramentas: ordem.filter((x) => marcadas.has(x)) }, 'ferramentas')
      }
      function desenhar() {
        const opcoes = opcoesDeFerramenta([...new Set([...itens(agente?.ferramentas), ...f.ferramentas])], catalogo)
        const comFoco = lista.contains(document.activeElement) && document.activeElement.value
        busca.no.hidden = opcoes.length <= 10
        const linhas = filtrar(opcoes, busca.no.hidden ? '' : busca.controle.value).map((o) => {
          const no = opcao({
            rotulo: mostrarTexto(o.nome),
            texto: [o.servidor && `Do servidor ${mostrarTexto(o.servidor)}`, o.falta || o.pista.replace(/^O servidor/, 'que')].filter(Boolean).join(o.falta ? ': ' : ', '),
            marcada: f.ferramentas.includes(o.valor),
            aoMudar: (sim) => marcar(o.valor, sim),
          }).no
          no.querySelector('input').value = o.valor
          return no
        })
        lista.replaceChildren(...linhas)
        lista.hidden = !linhas.length
        semAchado.textContent = opcoes.length && !linhas.length ? 'Nenhuma ferramenta com esse nome.' : ''
        if (comFoco) [...lista.querySelectorAll('input')].find((x) => x.value === comFoco)?.focus({ preventScroll: true })
        nota.textContent = catalogo ? (opcoes.some((o) => !o.falta) ? '' : 'Nenhuma ferramenta liberada no servidor ainda.') : faltaCatalogo || 'Lendo as ferramentas liberadas…'
        if (!faltaCatalogo && tentar === document.activeElement) b.no.focus({ preventScroll: true })
        tentar.hidden = !faltaCatalogo
        link.textContent = catalogo?.some((s) => s.ferramentas.length) ? 'Liberar outras em Ferramentas' : 'Abrir Ferramentas'
      }
      const b = montar({
        titulo: 'Ferramentas e arquivos',
        campos: ['ferramentas', 'entregas'],
        resumo: () => `${f.ferramentas.length ? plural(f.ferramentas.length, 'ferramenta', 'ferramentas') : 'Nenhuma ferramenta: ele só conversa'}${f.entregas.length ? `, entrega ${new Intl.ListFormat('pt-BR').format(f.entregas.map((e) => ENTREGA[e][0].toLowerCase()))}` : ''}`,
        ajuda: 'O que ele pode usar sozinho além de conversar. Marcar limita o que ele alcança, não quando ele usa: isso ele decide.',
        filhos: [
          motorApi && aviso('Os agentes estão no motor Claude API, que não usa ferramentas. O que você marcar aqui só vale no motor claude -p.'),
          risco,
          busca.no,
          semAchado,
          lista,
          nota,
          tentar,
          lugar,
          onde,
          el('div', { className: 'entregas', role: 'group', 'aria-labelledby': 'entregas-titulo' },
            el('h3', { id: 'entregas-titulo' }, 'Arquivos que ele pode entregar'),
            el('p', { className: 'nota' }, 'Quando uma ferramenta devolve um arquivo, ele pode mandá-lo a quem escreveu, e só a essa pessoa. Ele não vê o que há dentro do arquivo.'),
            ENTREGAS.map((e) => opcao({ rotulo: ENTREGA[e][0], texto: ENTREGA[e][1], marcada: f.entregas.includes(e), aoMudar: (sim) => mudar({ entregas: sim ? [...f.entregas, e] : f.entregas.filter((x) => x !== e) }, 'entregas') }).no),
          ),
          semUso,
        ],
      })
      let riscoAntes = ''
      blocos.ferramentas = {
        erro: b.erroDe(b.erro),
        lugar,
        desenhar,
        focar: () => lista.querySelector('input')?.focus(),
        avisos() {
          semUso.textContent = !f.entregas.length ? '' : f.silencioso ? 'Enquanto ele só observa, não entrega nada ao contato.' : f.ferramentas.length ? '' : 'Sem ferramenta escolhida, não há o que entregar.'
          // Enquanto o catálogo não chega não dá para dizer quais leem; se ele falhar, contam todas.
          const perigosas = !motorApi && (catalogo || faltaCatalogo) ? emRisco(naTela(), catalogo) : []
          const frase = perigosas.length ? fraseDoRiscoNoAgente(naTela(), perigosas) : ''
          if (frase === riscoAntes) return
          riscoAntes = frase
          risco.replaceChildren(...(frase ? [avisoDeRisco(frase, el('p', {}, 'Para sair do risco, desmarque as ferramentas ou escolha "Só estes contatos" em "Quem ele atende".'))] : []))
        },
      }
      blocos.entregas = { erro: b.erroDe(b.erro), focar: () => b.no.focus() }
      desenhar()
      return b.no
    }

    function blocoAvancado() {
      const modelo = campo({
        rotulo: 'Modelo',
        ajuda: `O nome completo, como claude-haiku-5-5. Vazio, vale o padrão do servidor${modeloPadrao ? `: ${modeloPadrao}` : ''}.`,
        controle: el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, value: f.modelo, oninput: (e) => mudar({ modelo: e.target.value }, 'modelo') }),
      })
      // As mesmas sugestões do ajuste "Modelo dos agentes"; o campo continua aceitando qualquer nome.
      const modelos = el('datalist', { id: 'modelos-do-agente' }, SUGESTOES.agentModel.map((value) => el('option', { value })))
      modelo.controle.setAttribute('list', modelos.id)
      modelo.no.append(modelos)
      const esforco = campo({
        rotulo: 'Esforço',
        ajuda: 'Quanto ele pensa antes de responder. Mais esforço é mais lento e mais caro.',
        controle: el('select', { onchange: (e) => mudar({ esforco: e.target.value }, 'esforco') }, ESFORCOS.map(([valor, rotulo]) => el('option', { value: valor, selected: valor === f.esforco }, rotulo))),
      })
      const b = montar({
        titulo: 'Modelo',
        campos: ['modelo', 'esforco'],
        aberto: false,
        resumo: () => `${f.modelo.trim() || 'Modelo padrão'}${f.esforco && f.esforco !== 'low' ? `, esforço ${ESFORCOS.find(([v]) => v === f.esforco)[1].toLowerCase()}` : ''}`,
        filhos: [modelo.no, esforco.no],
      })
      blocos.modelo = { erro: b.erroDe(modelo.erro), focar: () => modelo.controle.focus() }
      blocos.esforco = { erro: b.erroDe(esforco.erro), focar: () => esforco.controle.focus() }
      return b.no
    }

    function blocoApagar() {
      const pedir = botao('Apagar este agente', () => perguntar(
        confirmacao({ titulo: `Apagar "${agente.nome}"?`, texto: 'As instruções e os contatos dele se perdem. Não dá para desfazer.', confirmar: 'Apagar agente', ocupado: 'Apagando…', principal: false, aoConfirmar: apagar, aoCancelar: calar }),
        pedir,
      ), { discreto: true })
      return el('div', { className: 'bloco-agente' }, el('div', { className: 'bloco-corpo' }, pedir))
    }

    /** Só mexe no que mudou: região viva redesenhada a cada tecla seria lida de novo a cada tecla. */
    function avisar(lugar, frases) {
      const agora = JSON.stringify(frases)
      if (lugar.frases === agora) return
      lugar.frases = agora
      lugar.replaceChildren(...frases.map((x) => aviso(x)))
    }

    /** Os avisos do servidor são sobre o que está gravado: com o campo mexido, já não valem. */
    function mostrarAvisos() {
      blocos.contatos?.avisos()
      blocos.horario?.avisos()
      blocos.ferramentas?.avisos()
      const mexidos = agente ? mudancas(agente, f) : {}
      for (const faz of resumir) faz(mexidos)
      blocos.silencioso?.semLugar(f.silencioso && !f.destinos.length)
      const vale = (c) => !(c in mexidos) && !(c === 'silencioso' && 'destinos' in mexidos)
      const porLugar = new Map([blocos.silencioso, blocos.destinos, blocos.ferramentas].filter(Boolean).map((b) => [b.lugar, []]))
      if (f.silencioso && !f.destinos.length) porLugar.get(blocos.silencioso?.lugar)?.push('Sem um lugar marcado em "Para onde ele avisa", ele não responde ao contato nem avisa ninguém.')
      // Como ele anda, junto das instruções: é nelas que se conserta. Com as instruções mexidas, a frase já não vale.
      const anda = !('instrucoes' in mexidos) && fraseDaQualidade(agente?.qualidade)
      if (anda) porLugar.get(blocos.silencioso?.lugar)?.push(anda)
      for (const texto of agente?.avisos ?? []) {
        const c = campoDoAviso(texto)
        if (c === 'silencioso' && !f.destinos.length) continue // já dito acima, com as palavras da tela
        if (!c || vale(c)) porLugar.get((blocos[c] ?? blocos.destinos)?.lugar)?.push(lerAviso(texto))
      }
      for (const [lugar, frases] of porLugar) avisar(lugar, frases)
    }

    // ---- Desenho ----

    function desenharTopo() {
      titulo.textContent = agente?.nome ?? 'Novo agente'
      if (!agente) return trocar(topo, el('p', { className: 'nota' }, 'Ele nasce desligado: só começa depois que você ligar.'))
      ligador = chaveDoAgente({
        rotulo: 'Responder sozinho', // `rotular` acerta
        texto: 'Vale na hora, sem precisar salvar.',
        agente: () => agente,
        estado: () => atual,
        outraLuz: sujo,
        ressalva: () => [...disputas(agente), sujo() && 'Você tem alterações não salvas: até salvar, vale o que estava gravado.'].filter(Boolean).join(' '),
        disputado: () => sobreposicoes(agentes, agenda.gemeos).some((d) => d.nome === agente?.nome),
        // Reler pode redesenhar o formulário: o que fosse digitado nesse meio-tempo cairia no vazio.
        aoComecar: () => (corpo.inert = true),
        aoTerminar: () => (corpo.inert = salvando || !!pergunta.firstChild),
        aoSalvar: receberComMudancas,
        aoSumir: sumiu,
        leituras: async (a) => (a.contatos || !a.ferramentas ? [] : emRisco(a, await catalogoDeAgora())),
      })
      trocar(topo, ligador.no, notaAutonomo, ligador.lugar)
      rotular()
    }
    const falta = el('span')
    const notaAutonomo = el('p', { className: 'nota observacao' }, falta, ' ', el('a', { href: '#/autonomo' }, 'Ver o modo autônomo'))
    /** O que o alto da tela diz do agente gravado e do modo autônomo. */
    function rotular() {
      if (!agente || !ligador) return
      ligador.no.querySelector('.chave-rotulo').textContent = agente.silencioso ? 'Observar sozinho' : 'Responder sozinho'
      notaAutonomo.hidden = atual.modoAutonomo
      falta.textContent = agente.ativo ? 'Ele está ligado, mas só age quando você ligar o modo autônomo.' : 'O modo autônomo também está desligado: para este agente agir, ligue os dois.'
    }

    function desenhar() {
      blocos = {}
      resumir = []
      corpo.replaceChildren(...[!agente && blocoNome(), blocoInstrucoes(), blocoContatos(), blocoHorario(), blocoDestinos(), blocoFerramentas(), blocoAvancado(), agente && blocoApagar()].filter(Boolean))
      teste.no.hidden = false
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

    /** O agente mudou no servidor (a chave, o chat): entra o que veio de lá, e fica o que o dono mexeu aqui. */
    function receberComMudancas(novo) {
      const campos = (a) => JSON.stringify({ ...a, ativo: null, avisos: null })
      const mudou = campos(agente) !== campos(novo)
      for (const c of conflitos(agente, f, novo)) disputados.add(c)
      if (mudou) f = juntar(agente, f, novo)
      receber(novo)
      if (mudou) desenhar()
      mostrarAvisos()
      mostrarSituacao()
      rotular()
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
      const frases = Object.values(erros)
      resposta.erro(frases.length === 1 ? `Não salvei. ${frases[0]}` : primeiro ? `Não salvei. Confira: ${new Intl.ListFormat('pt-BR').format(Object.keys(erros).map((c) => CHAMAR[c] ?? c))}.` : frases[0])
    }

    /** Número escrito na busca e não acrescentado: o dono acha que pôs. */
    const pendente = () => (pronto && !f.todos ? seletor.pendente() : '')

    /** `gravacao`: a que está correndo, para quem quer sair esperar o fim dela. */
    let gravacao
    function salvar() {
      return (gravacao = salvarAgora())
    }

    async function salvarAgora() {
      if (salvando || !pronto) return
      resposta.limpar()
      const erros = validar(f, !agente)
      if (pendente()) erros.contatos = `Falta acrescentar ${pendente()} à lista. Se não é para entrar, apague da busca.`
      if (Object.keys(erros).length) return mostrarErros(erros)
      if (!agente) return enviar('/api/agentes', 'POST', { nome: f.nome.trim(), ...paraEnvio(f) })
      if (!Object.keys(mudancas(agente, f)).length) return resposta.certo('Já está tudo salvo.')
      salvando = true
      parar(true)
      let conferido = catalogo
      try {
        await ligador.terminar()
        ligador.limpar()
        if (!agente || fechada) return
        // O chat pode ter mudado este agente, ou ligado, desde que a tela abriu: a pergunta é sobre como ele está agora.
        const novo = await lerAgente(agente.nome)
        if (fechada) return
        if (!novo) return sumiu()
        receberComMudancas(novo)
        if (f.todos && f.ferramentas.length) conferido = await catalogoDeAgora()
        if (fechada) return
      } catch (e) {
        return resposta.erro(e)
      } finally {
        salvando = false
        parar(false)
      }
      const mudou = mudancas(agente, f)
      if (!Object.keys(mudou).length) return resposta.certo('Já está tudo salvo.')
      const gravar = () => (gravacao = enviar(rotaDoAgente(agente.nome), 'PATCH', mudou))
      const tipo = pedeConfirmacao(agente, { ...agente, ...mudou })
      const conflito = [...disputados].filter((c) => c in mudou).map((c) => CHAMAR[c])
      const mudouLa = conflito.length ? `Enquanto você editava, isto mudou por outro lugar: ${new Intl.ListFormat('pt-BR').format(conflito)}. Salvar troca pelo que está nesta tela.` : ''
      const depois = { ...agente, ...mudou }
      const leitura = tipo || aumentaRisco(agente, depois, conferido) ? emRisco(depois, conferido) : []
      if (!tipo && !leitura.length && !mudouLa) return gravar()
      if (!tipo && !leitura.length) return perguntar(confirmacao({ titulo: 'Trocar pelo seu?', texto: mudouLa, confirmar: 'Salvar o meu', ocupado: 'Salvando…', aoConfirmar: gravar, aoCancelar: calar }))
      perguntar(confirmarExposicao({ tipo, nome: agente.nome, leitura: leitura.length ? fraseDoRiscoNoAgente(depois, leitura) : '', texto: `Ele está ligado: passa a valer assim que você salvar. ${mudouLa}`, confirmar: 'Salvar assim mesmo', ocupado: 'Salvando…', aoConfirmar: gravar, aoCancelar: calar }))
    }

    async function enviar(caminho, metodo, dados) {
      const era = agente
      salvando = true
      parar(true) // o que fosse escrito durante o envio se perderia ao redesenhar
      try {
        receber(await api(caminho, { metodo, corpo: dados }))
        if (fechada) return
        calar()
        disputados = new Set()
        f = paraFormulario(agente)
        if (!era) {
          history.replaceState(null, '', enderecoDoAgente(agente.nome))
          desenharTopo()
        }
        desenhar()
        rotular()
        const n = agente.avisos.length
        resposta.certo(`${era ? 'Salvo' : 'Agente criado. Ele está desligado: ligue quando quiser, no alto desta tela'}.${n ? ` ${plural(n, 'aviso', 'avisos')} para você ver.` : ''}`)
        if (!era) {
          scrollTo(0, 0)
          focar(raiz)
        }
      } catch (e) {
        if (fechada) return
        calar()
        parar(false) // senão o foco não entra no campo com erro
        if (e.status === 404 && era) return sumiu()
        if (e.status === 409) return mostrarErros({ nome: e.message })
        const { campo: qual, texto } = e.status === 400 ? erroDoServidor(e.message) : {}
        if (blocos[qual]) mostrarErros({ [qual]: texto })
        else resposta.erro(e)
      } finally {
        salvando = false
        parar(false)
      }
    }

    async function apagar() {
      const { nome } = agente
      try {
        await api(rotaDoAgente(nome), { metodo: 'DELETE' })
      } catch (e) {
        if (e.status !== 404) {
          if (fechada) return
          calar()
          return resposta.erro(e)
        }
      }
      if (fechada) return
      saindo = true
      location.hash = `#/agentes?${new URLSearchParams({ apagado: nome })}`
    }

    /** Apagado por outro lugar com a tela aberta: o que está escrito aqui ainda pode virar um agente de novo. */
    function sumiu() {
      if (!agente) return
      f = { ...f, nome: agente.nome }
      agentes = agentes.filter((a) => a.nome !== agente.nome)
      agente = undefined
      ligador = undefined
      calar()
      desenharTopo()
      desenhar()
      resposta.erro(`Este agente foi apagado por outro lugar. "Criar agente" o cria de novo, desligado.`)
      focar(raiz)
    }

    // ---- Sair com mudança não salva ----

    function segurar(sair) {
      // A gravação já partiu: "o que você mudou se perde" seria mentira. Espera o fim dela e só pergunta se sobrou algo.
      if (salvando)
        return void gravacao.finally(() => {
          if (fechada || pergunta.firstChild) return
          if (sujo()) return segurar(sair)
          saindo = true
          sair()
        })
      const naTela = document.activeElement
      perguntar(
        confirmacao({
          titulo: 'Sair sem salvar?',
          texto: agente ? 'O que você mudou neste agente se perde.' : 'Este agente ainda não foi criado, e o que você escreveu se perde.',
          confirmar: 'Sair sem salvar',
          principal: false,
          aoConfirmar() {
            saindo = true
            sair()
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
      if (!destino || saindo || !(sujo() || pendente()) || e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      segurar(() => (location.hash = destino))
    }
    /** Botão de voltar do aparelho: o endereço já mudou. Põe o desta tela de volta, antes de a casca trocar de tela. */
    function aoMudarEndereco(e) {
      if (saindo || !(sujo() || pendente())) return
      e.stopImmediatePropagation()
      history.pushState(null, '', endereco())
      segurar(() => history.back()) // a entrada de trás é a do destino
    }
    const aoFechar = (e) => sujo() && !saindo && e.preventDefault()
    document.addEventListener('click', aoClicar, true)
    guarda = aoMudarEndereco
    addEventListener('beforeunload', aoFechar)

    // ---- Chegada dos dados ----

    async function lerDestinos() {
      const lido = await api('/api/destinos').catch(() => undefined)
      if (lido) destinos = [...new Map([...lido.liberadosNoChat, ...lido.daConfiguracao].map((d) => [d.jid, d])).values()]
    }

    /** Devolve se leu. À parte do formulário: pergunta a cada servidor MCP o que ele oferece, e um que não responde leva um minuto. */
    let lidoEm = 0
    async function lerCatalogo(prazoMs = 130_000) {
      try {
        catalogo = (await api('/api/ferramentas', { prazoMs })).servidores
        faltaCatalogo = ''
        lidoEm = Date.now()
      } catch (e) {
        if (catalogo) return false // na tela, vale o que já se sabia
        faltaCatalogo = e.status === 404 ? 'Este servidor não usa ferramentas: elas só funcionam no servidor único por HTTP.' : `Não deu para ler as ferramentas liberadas. ${e.message}`
      }
      if (fechada || !blocos.ferramentas) return
      blocos.ferramentas.desenhar()
      mostrarAvisos()
      return !faltaCatalogo
    }

    /**
     * Antes de perguntar sobre o risco: uma ferramenta pode ter sido liberada em outra aba. `undefined` = não deu para
     * ler, e conta como se todas lessem dados.
     */
    const catalogoDeAgora = async () => ((await lerCatalogo(8_000)) ? catalogo : undefined)

    async function carregar() {
      const [lista, ajustes] = await Promise.allSettled([api('/api/agentes'), api('/api/ajustes'), lerDestinos()])
      if (fechada) return
      if (lista.reason) return trocar(corpo, falha(lista.reason, carregar))
      agentes = lista.value.agentes
      agente = agentes.find((a) => a.nome === pedido)
      if (pedido !== undefined && !agente)
        return trocar(corpo, vazio({ titulo: 'Este agente não existe mais', texto: 'Ele foi apagado, ou o endereço está errado.', acao: el('a', { className: 'botao principal', href: '#/agentes' }, 'Ver os agentes') }))
      modeloPadrao = ajustes.value?.find((a) => a.chave === 'agentModel')?.valor ?? ''
      motorApi = ajustes.value?.find((a) => a.chave === 'agentEngine')?.valor === 'api'
      f = paraFormulario(agente)
      const guardado = pegarRascunho()
      if (guardado && agente) disputados = new Set(conflitos(guardado.base, guardado.f, agente))
      if (guardado) f = agente ? juntar(guardado.base, guardado.f, agente) : guardado.f
      pronto = true
      desenharTopo()
      desenhar()
      void lerCatalogo()
      if (guardado) resposta.certo('Trouxe de volta o que você tinha escrito e não salvou.')
    }
    void carregar()

    /** A sessão pode vencer com o texto na tela, e a entrada toma o lugar dela: o que não foi salvo espera nesta aba. */
    function guardarRascunho() {
      if (!saindo && sujo()) sessionStorage.setItem(RASCUNHO, JSON.stringify({ nome: agente?.nome, base: agente, f }))
    }
    function pegarRascunho() {
      const lido = JSON.parse(sessionStorage.getItem(RASCUNHO) ?? 'null')
      if (!lido || lido.nome !== pedido) return undefined
      sessionStorage.removeItem(RASCUNHO)
      return lido
    }

    /** O chat e as sessões do Claude mudam o mesmo agente. Na volta à tela, se nada foi mexido aqui, mostra como está agora. */
    async function conferir() {
      // Com o foco no formulário não redesenha: salvar e ligar releem o agente de qualquer jeito.
      const ocupado = () => fechada || !agente || document.hidden || salvando || sujo() || pergunta.firstChild || ligador?.ocupado() || corpo.contains(document.activeElement) || seletor?.procurando()
      if (ocupado()) return
      const { agentes: novos } = await api('/api/agentes').catch(() => ({}))
      if (!novos || ocupado()) return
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
    const voltou = () => {
      if (document.hidden || !pronto) return
      void conferir()
      if (Date.now() - lidoEm > 5_000) void lerCatalogo()
    }
    document.addEventListener('visibilitychange', voltou)
    ouvir('contato', (tem) => tem && void conferir())

    return {
      atualizar(novo) {
        atual = novo
        rotular()
      },
      fechar() {
        guardarRascunho()
        fechada = true
        document.removeEventListener('visibilitychange', voltou)
        document.removeEventListener('click', aoClicar, true)
        guarda = undefined
        removeEventListener('beforeunload', aoFechar)
      },
    }
  },
}
