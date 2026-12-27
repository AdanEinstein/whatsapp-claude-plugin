// Início: a linha que pede o dono, quando existe, e a lista de tarefas. As linhas vêm das telas
// (telas.js), pelo contexto: importar telas.js aqui faria um arquivo esperar pelo outro para sempre.
import { api } from '../api.js'
import { botao, confirmacao, el, focar, linha, lista, recado, trocar } from '../componentes.js'
import { plural } from '../lib.js'

export const tela = {
  rota: 'inicio',
  titulo: 'Início',
  area: { rotulo: 'Início', icone: 'inicio', ordem: 0 },
  semTitulo: true,
  // A tela de Atividade, quando existir, é para onde esta linha leva.
  pedidos: ({ pedemODono: n }, temTela) =>
    n > 0
      ? [{
          ordem: 50,
          titulo: `${plural(n, 'conversa', 'conversas')} sem resposta`,
          texto: temTela('atividade') ? undefined : 'Responda pelo celular ou peça ao Claude.',
          href: temTela('atividade') && '#/atividade?situacao=sem-resposta',
        }]
      : [],
  abrir(raiz, { estado, pedidos, tarefas, sair }) {
    const topo = el('div', { id: 'pedido' })
    const corpo = el('div')
    const lugar = el('div')
    const resposta = recado()
    const versao = el('span')
    const pedirSaida = botao('Sair do painel', perguntar, { discreto: true })
    raiz.append(topo, el('h1', { 'aria-describedby': 'pedido' }, 'O que você quer fazer?'), corpo, el('footer', { className: 'rodape' }, versao, pedirSaida), lugar, resposta.no)

    function fechar() {
      lugar.replaceChildren()
      pedirSaida.focus()
    }
    function perguntar() {
      resposta.limpar()
      const pergunta = confirmacao({
        titulo: 'Sair do painel neste aparelho?',
        texto: 'O WhatsApp e os agentes continuam como estão. Para voltar, você vai precisar de um link novo.',
        confirmar: 'Sair',
        ocupado: 'Saindo…',
        principal: false,
        aoConfirmar: async () => {
          try {
            await api('/api/sair', { metodo: 'POST' })
            sair()
          } catch (e) {
            fechar()
            resposta.erro(e)
          }
        },
        aoCancelar: fechar,
      })
      lugar.replaceChildren(pergunta)
      focar(pergunta)
      pergunta.scrollIntoView({ block: 'nearest' })
    }

    let antes = ''
    const atualizar = (novo) => {
      const fazer = tarefas(novo)
      // Uma lâmpada por vez: com uma tarefa em âmbar, a outra linha âmbar espera.
      const pedido = fazer.some((t) => t.pede) ? undefined : pedidos(novo)[0]
      const agora = JSON.stringify([fazer, pedido, novo.versao])
      if (agora === antes) return
      antes = agora
      trocar(topo, pedido && linha({ ...pedido, pede: true }))
      trocar(corpo, lista(...fazer.map(linha)))
      versao.textContent = `Versão ${novo.versao}`
    }
    atualizar(estado)
    return { atualizar }
  },
}
