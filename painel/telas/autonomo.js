// Modo autônomo: uma chave. Ligar pede confirmação com o risco dito; desligar vale na hora.
import { api } from '../api.js'
import { chave, confirmacao, el, focar, recado } from '../componentes.js'
import { plural } from '../lib.js'

export const tela = {
  rota: 'autonomo',
  titulo: 'Modo autônomo',
  tarefas: ({ modoAutonomo }) => [
    { ordem: 10, titulo: 'Ligar ou desligar o modo autônomo', texto: modoAutonomo ? 'Ligado: os agentes respondem sozinhos.' : 'Desligado: nenhum agente responde.', href: '#/autonomo' },
  ],
  abrir(raiz, { estado }) {
    let ligado = estado.modoAutonomo
    const lugar = el('div')
    const resposta = recado()
    const controle = chave({
      rotulo: 'Agentes respondem sozinhos',
      texto: 'Ligado, cada agente ativo responde aos contatos dele sem pedir a sua aprovação. Desligado, nenhum agente responde.',
      ligado,
      // Ao ligar, a chave volta e só muda depois da confirmação.
      aoMudar(ligar) {
        if (!ligar) return gravar(false)
        void perguntar()
        return false
      },
    })
    raiz.append(controle.no, lugar, resposta.no)

    async function gravar(ligar) {
      resposta.limpar()
      try {
        const { modoAutonomo, ativos } = await api('/api/autonomo', { metodo: 'PUT', corpo: { ligado: ligar } })
        ligado = modoAutonomo
        controle.marcar(ligado)
        resposta.certo(ligado ? `Salvo. ${ativos ? `${plural(ativos, 'agente ativo responde', 'agentes ativos respondem')} a partir de agora.` : 'Nenhum agente está ativo, então nada muda por enquanto.'}` : 'Salvo. Nenhum agente responde a partir de agora.')
        return true
      } catch (e) {
        resposta.erro(e)
        return false
      }
    }

    function fechar() {
      if (!lugar.firstChild) return
      lugar.replaceChildren()
      controle.marcar(ligado)
      controle.controle.focus()
    }

    async function perguntar() {
      resposta.limpar()
      // Quantos passam a responder: sem essa conta a pergunta ainda vale.
      const agentes = await api('/api/agentes').then((r) => r.agentes.filter((a) => a.ativo).length, () => undefined)
      const pergunta = confirmacao({
        titulo: 'Ligar o modo autônomo?',
        risco: 'As respostas saem sem a sua aprovação. Resposta automática a desconhecidos é o uso que o WhatsApp mais pune com banimento do número.',
        texto: agentes === undefined ? undefined : agentes ? `${plural(agentes, 'agente ativo vai responder', 'agentes ativos vão responder')}.` : 'Nenhum agente está ativo agora: só responde quem você ativar depois.',
        confirmar: 'Ligar modo autônomo',
        ocupado: 'Ligando…',
        aoConfirmar: async () => {
          await gravar(true)
          fechar()
        },
        aoCancelar: fechar,
      })
      lugar.replaceChildren(pergunta)
      focar(pergunta)
    }

    return {
      atualizar(novo) {
        if (novo.modoAutonomo === ligado) return
        ligado = novo.modoAutonomo
        // Mudou por outro lugar (o chat, uma sessão do Claude): a pergunta aberta perdeu o sentido.
        lugar.replaceChildren()
        controle.marcar(ligado)
      },
    }
  },
}
