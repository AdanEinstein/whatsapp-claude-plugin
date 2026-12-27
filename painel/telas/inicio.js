// Início: a linha que pede o dono, quando existe, e a lista de tarefas. As linhas vêm das telas
// (telas.js), pelo contexto: importar telas.js aqui faria um arquivo esperar pelo outro para sempre.
import { api } from '../api.js'
import { botao, el, linha, lista, recado, trocar } from '../componentes.js'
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
  abrir(raiz, { estado, pedidos, tarefas }) {
    const topo = el('div')
    const corpo = el('div')
    const resposta = recado()
    const sair = botao('Sair do painel', async () => {
      try {
        await api('/api/sair', { metodo: 'POST' })
        location.reload()
      } catch (e) {
        resposta.erro(e)
      }
    }, { discreto: true, ocupado: 'Saindo…' })
    const versao = el('span')
    raiz.append(topo, el('h1', {}, 'O que você quer fazer?'), corpo, el('footer', { className: 'rodape' }, versao, sair), resposta.no)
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
