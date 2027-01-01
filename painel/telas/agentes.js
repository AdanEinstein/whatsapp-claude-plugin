// Agentes: a lista, com a chave de cada um. Tocar no nome abre a tela dele (agente.js).
import { api } from '../api.js'
import { aviso, el, esqueleto, falha, linha, recado, trocar, vazio } from '../componentes.js'
import { agendaDaTela } from './agente-contatos.js'
import { avisoCurto, calados, fraseDaQualidade, fraseDaSobreposicao, fraseDoCalado, horasDe, itens, notaDoHorario, porPessoa, resumo, sobreposicoes } from './agentes-lib.js'
import { chaveDoAgente, enderecoDoAgente, horaDoServidor } from './agentes-pecas.js'

const criar = (rotulo, principal) => el('a', { className: principal ? 'botao principal' : 'botao', href: '#/agente' }, rotulo)

export const tela = {
  rota: 'agentes',
  titulo: 'Agentes',
  folha: true,
  tarefas: () => [
    { ordem: 300, titulo: 'Ligar ou desligar um agente', texto: 'Vale na hora.', href: '#/agentes' },
    { ordem: 310, titulo: 'Editar um agente', texto: 'Toque no nome dele: o que faz, quem atende e quando.', href: '#/agentes' },
  ],
  abrir(raiz, { estado, parametros, ouvir }) {
    raiz.classList.add('tela-agentes') // o estilo desta tela só vale aqui dentro
    let atual = estado
    let agentes
    const agenda = agendaDaTela()
    let linhas = [] // as chaves na tela
    let pedido = 0
    let sumiuUm = false // um agente da lista não existe mais: a linha dele tem de sair
    let descartado = false // uma leitura chegou velha, por causa de uma gravação: falta reler
    let fechada = false
    const topo = el('div')
    const corpo = el('div', {}, esqueleto(4))
    const resposta = recado()
    raiz.append(resposta.no, topo, corpo)
    const apagado = parametros.get('apagado')
    if (apagado) {
      history.replaceState(null, '', '#/agentes') // recarregar a página não repete o recado
      resposta.certo(`O agente "${apagado}" foi apagado.`)
    }

    const ligados = () => agentes?.filter((a) => a.ativo).length ?? 0
    const avisaNoTopo = () => !atual.modoAutonomo && ligados() > 0

    let antes
    function desenharTopo() {
      const agora = avisaNoTopo() ? 'pede' : agentes?.length && !atual.modoAutonomo ? 'nota' : ''
      if (agora === antes) return
      antes = agora
      trocar(
        topo,
        agora === 'pede' && linha({ titulo: 'Nenhum agente responde agora', texto: 'O modo autônomo está desligado. Toque para ligar.', href: '#/autonomo', pede: true }),
        agora === 'nota' && el('p', { className: 'nota' }, 'O modo autônomo está desligado: um agente só responde depois que você ligar os dois. ', el('a', { href: '#/autonomo' }, 'Ver o modo autônomo')),
      )
    }

    /** Com quem ele disputa os mesmos contatos, se estiver ligado. */
    /** Um nome por pessoa: dois endereços do mesmo contato não viram dois nomes. */
    const nomes = (contatos) => porPessoa(contatos, agenda.gemeos).map((dela) => agenda.descrever(dela[0]).nome)
    const disputasDe = (nome, lista = agentes) => [
      ...sobreposicoes(lista, agenda.gemeos).filter((d) => d.nome === nome).map((d) => fraseDaSobreposicao(d, nomes(d.contatos), true)),
      ...calados(lista, agenda.gemeos).filter((d) => d.nome === nome).map((d) => fraseDoCalado(d, nomes(d.contatos))),
    ]
    /** Um ou dois contatos aparecem pelo nome. */
    const dizer = (a) => {
      const quem = nomes(itens(a.contatos))
      return resumo(a, { nomes: quem.length <= 2 ? quem : [], pessoas: quem.length, hora: horaDoServidor(atual.fuso) })
    }

    function desenharLinha(nome, avisos) {
      const agente = () => agentes.find((a) => a.nome === nome)
      const trecho = linha({ titulo: nome, texto: dizer(agente()), href: enderecoDoAgente(nome) })
      const controle = chaveDoAgente({
        rotulo: `Agente ${nome}`,
        agente,
        estado: () => atual,
        outraLuz: avisaNoTopo,
        ressalva: () => disputasDe(nome, agentes.map((x) => (x.nome === nome ? { ...x, ativo: true } : x))).join(' '),
        disputado: () => sobreposicoes(agentes, agenda.gemeos).some((d) => d.nome === nome),
        aoComecar() {
          pedido++ // uma lista pedida antes desta mudança chegaria velha
          resposta.limpar()
          for (const outra of linhas) if (outra !== controle) outra.limpar()
        },
        aoTerminar() {
          pedido++
          // Sem `sempre`, não fecha a pergunta que a chave acabou de abrir.
          if (descartado || sumiuUm) void carregar(sumiuUm)
          sumiuUm = false
        },
        aoSalvar(novo) {
          agentes = agentes.map((x) => (x.nome === nome ? novo : x))
          desenharTopo()
          mostrarAvisos()
        },
        aoSumir() {
          resposta.erro(`O agente "${nome}" não existe mais: foi apagado por outro lugar.`)
          agentes = agentes.filter((a) => a.nome !== nome)
          sumiuUm = true // `aoTerminar` relê
        },
      })
      linhas.push(controle)
      textos.set(nome, trecho.querySelector('.linha-texto'))
      const li = el('li', { className: 'agente' }, trecho, controle.no, avisos, controle.lugar)
      li.dataset.nome = nome
      return li
    }

    let mostrarAvisos = () => {}
    const textos = new Map() // nome → a linha que resume o agente
    const comuns = el('div', { className: 'agentes-comuns' })
    function desenhar() {
      linhas = []
      textos.clear()
      comuns.replaceChildren()
      if (!agentes.length)
        return trocar(
          corpo,
          vazio({
            titulo: 'Nenhum agente ainda',
            texto: 'Um agente responde sozinho no seu WhatsApp, como você ensinar: tira dúvidas da loja, passa o horário, anota recado. Você diz o que ele faz, quem ele atende e quando. Ele nasce desligado e só responde depois que você ligar.',
            acao: criar('Criar o primeiro agente', true),
          }),
        )
      const lugares = new Map(agentes.map((a) => [a.nome, el('div', { className: 'agente-avisos' })]))
      mostrarAvisos = () => {
        // O mesmo aviso em vários agentes é sobre o servidor: sobe uma vez só.
        const vezes = new Map()
        for (const x of agentes.flatMap((a) => a.avisos.map(avisoCurto))) vezes.set(x, (vezes.get(x) ?? 0) + 1)
        comuns.replaceChildren(...[...vezes].filter(([, v]) => v > 1).map(([x, v]) => aviso(`${v > 2 ? `Em ${v} agentes` : agentes.filter((a) => a.avisos.map(avisoCurto).includes(x)).map((a) => `"${a.nome}"`).join(' e ')}: ${x}`)))
        for (const a of agentes) {
          textos.get(a.nome).textContent = dizer(a)
          const frases = [...a.avisos.map(avisoCurto).filter((x) => vezes.get(x) === 1), ...(horasDe(a.horario).length ? [] : [notaDoHorario(a.horario)]), ...disputasDe(a.nome), ...[fraseDaQualidade(a.qualidade)].filter(Boolean)]
          lugares.get(a.nome)?.replaceChildren(...frases.map((f) => aviso(f)))
        }
      }
      const ul = el('ul', { className: 'lista agentes' }, agentes.map((a) => desenharLinha(a.nome, lugares.get(a.nome))))
      mostrarAvisos()
      trocar(corpo, comuns, ul, el('div', { className: 'acoes' }, criar('Criar agente')))
    }

    /** Se a lista muda com o foco numa linha, ele continua na mesma linha. */
    function redesenhar() {
      const foco = document.activeElement
      const nome = foco?.closest?.('.agente')?.dataset.nome
      const qual = foco?.matches('input') ? 'input' : 'a'
      desenhar()
      const mesma = nome && [...corpo.querySelectorAll('.agente')].find((l) => l.dataset.nome === nome)
      if (mesma) mesma.querySelector(qual).focus({ preventScroll: true })
    }

    /** A mesma pessoa pode estar num agente pelo número e noutro pelo LID: só a agenda sabe. E o aviso fica melhor com o nome. */
    async function nomear() {
      const doLid = agentes.filter((a) => a.ativo).flatMap((a) => itens(a.contatos)).filter((c) => c.endsWith('@lid'))
      await agenda.conhecer(doLid)
      await agenda.conhecer(sobreposicoes(agentes, agenda.gemeos).flatMap((d) => (d.contatos.length > 2 ? [] : d.contatos)))
      // Até quatro endereços podem ser duas pessoas (número e LID de cada uma), que a linha chama pelo nome.
      await agenda.conhecer(agentes.map((a) => itens(a.contatos)).filter((c) => c.length <= 4).flat())
      if (!fechada) mostrarAvisos()
    }

    /** `sempre`: redesenha mesmo com uma pergunta aberta. Sem isso, não atropela o que o dono está fazendo. */
    async function carregar(sempre = false) {
      const este = ++pedido
      try {
        const { agentes: novos } = await api('/api/agentes')
        if (fechada) return
        if (este !== pedido || (!sempre && linhas.some((l) => l.ocupado()))) return void (descartado = true)
        descartado = false
        if (!sempre && JSON.stringify(novos) === JSON.stringify(agentes)) return
        agentes = novos
        desenharTopo()
        redesenhar()
        void nomear()
      } catch (e) {
        if (fechada || este !== pedido || agentes) return // com a lista na tela, quem avisa é a casca
        trocar(corpo, falha(e, () => carregar()))
      }
    }

    // O chat e as sessões do Claude mudam os mesmos agentes: na volta à tela, confere.
    const voltou = () => !document.hidden && void carregar()
    document.addEventListener('visibilitychange', voltou)
    ouvir('contato', (tem) => tem && void carregar())
    void carregar()
    return {
      atualizar(novo) {
        atual = novo
        desenharTopo()
        if (agentes?.length) mostrarAvisos()
      },
      fechar() {
        fechada = true
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
