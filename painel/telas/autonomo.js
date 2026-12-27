// Modo autônomo: uma chave. Ligar pede confirmação com o risco dito; desligar vale na hora.
import { api } from '../api.js'
import { chave, confirmacao, el, focar, recado, trocar } from '../componentes.js'
import { plural } from '../lib.js'

const conectado = ({ conexao }) => conexao.status === 'conectado'

export const tela = {
  rota: 'autonomo',
  titulo: 'Modo autônomo',
  tarefas: (estado) => [
    {
      ordem: 10,
      titulo: 'Ligar ou desligar o modo autônomo',
      texto: !estado.modoAutonomo ? 'Desligado: nenhum agente responde.' : conectado(estado) ? 'Ligado: os agentes respondem sozinhos.' : 'Ligado, mas só responde com o WhatsApp conectado.',
      href: '#/autonomo',
    },
  ],
  abrir(raiz, { estado }) {
    let atual = estado
    let ligado = estado.modoAutonomo
    let gravando = false
    const lugar = el('div')
    const resposta = recado()
    const controle = chave({
      rotulo: 'Agentes respondem sozinhos',
      texto: 'Ligado, cada agente ativo responde aos contatos dele sem pedir a sua aprovação. Desligado, nenhum agente responde.',
      ligado,
      // Ao ligar, a chave só muda depois da confirmação.
      aoMudar(ligar) {
        if (!ligar) return gravar(false)
        perguntar()
        return false
      },
    })
    const semWhatsapp = el('div')
    raiz.append(controle.no, semWhatsapp, lugar, resposta.no)

    /** Ligado sem conexão não atende ninguém: a tela diz, e leva a quem resolve. */
    function explicar() {
      const falta = ligado && !conectado(atual)
      if (falta !== !!semWhatsapp.firstChild) trocar(semWhatsapp, falta && el('p', { className: 'nota observacao' }, 'O WhatsApp ainda não está conectado, então ninguém está respondendo agora. ', el('a', { href: '#/conexao' }, 'Ver a conexão')))
    }
    explicar()

    const resultado = (ativos) => {
      if (!ligado) return 'Salvo. Nenhum agente responde a partir de agora.'
      if (!ativos) return 'Salvo. Nenhum agente está ativo, então nada muda por enquanto.'
      if (!conectado(atual)) return 'Salvo. Os agentes só respondem quando o WhatsApp conectar.'
      return `Salvo. ${plural(ativos, 'agente ativo responde', 'agentes ativos respondem')} a partir de agora.`
    }

    /** Devolve o valor que ficou valendo. */
    async function gravar(ligar) {
      resposta.limpar()
      gravando = true
      controle.controle.setAttribute('aria-busy', 'true') // tocar na chave agora não abre outra pergunta
      try {
        const { modoAutonomo, ativos } = await api('/api/autonomo', { metodo: 'PUT', corpo: { ligado: ligar } })
        ligado = modoAutonomo
        resposta.certo(resultado(ativos))
      } catch (e) {
        // O pedido pode ter valido e só a resposta se perdido: vale o que o servidor contou por último.
        ligado = atual.modoAutonomo
        if (e.status === 0 && ligado === ligar) resposta.certo('A resposta do servidor se perdeu, mas a mudança valeu.')
        else resposta.erro(e)
      } finally {
        gravando = false
        controle.controle.removeAttribute('aria-busy')
      }
      explicar()
      return ligado
    }

    function fechar() {
      const tinhaFoco = lugar.contains(document.activeElement)
      lugar.replaceChildren()
      controle.marcar(ligado)
      if (tinhaFoco) controle.controle.focus()
    }

    function perguntar() {
      resposta.limpar()
      const quantos = el('p', {}, 'Contando os agentes ativos…')
      const pergunta = confirmacao({
        titulo: 'Ligar o modo autônomo?',
        risco: 'As respostas saem sem a sua aprovação. Resposta automática a desconhecidos é o uso que o WhatsApp mais pune com banimento do número.',
        texto: quantos,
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
      pergunta.scrollIntoView({ block: 'nearest' })
      // A pergunta não espera a contagem; sem ela, ainda vale.
      api('/api/agentes').then(
        ({ agentes }) => {
          const ativos = agentes.filter((a) => a.ativo).length
          quantos.textContent = ativos ? `${plural(ativos, 'agente ativo vai responder', 'agentes ativos vão responder')}${conectado(atual) ? '' : ' quando o WhatsApp conectar'}.` : 'Nenhum agente está ativo agora: só responde quem você ativar depois.'
        },
        () => quantos.remove(),
      )
    }

    return {
      atualizar(novo) {
        atual = novo
        if (gravando) return
        if (novo.modoAutonomo === ligado) return explicar()
        ligado = novo.modoAutonomo
        explicar()
        // Mudou por outro lugar (uma sessão do Claude, outra aba): a pergunta e o recado perderam o sentido.
        resposta.limpar()
        fechar()
      },
    }
  },
}
