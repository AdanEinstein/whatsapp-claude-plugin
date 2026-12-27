// Peças das telas de agentes: aviso, opção de marcar, bloco de campos e a chave que liga um agente.
import { api } from '../api.js'
import { chave, confirmacao, el, focar, icone, recado } from '../componentes.js'
import { pedeConfirmacao } from './agentes-lib.js'

export const rotaDoAgente = (nome) => `/api/agentes/${encodeURIComponent(nome)}`
export const enderecoDoAgente = (nome) => `#/agente?${new URLSearchParams({ nome })}`

/** Algo que o dono precisa saber sobre o que está logo acima. `filhos`: texto ou nós. */
export const aviso = (...filhos) => el('p', { className: 'aviso' }, icone('atencao'), el('span', {}, ...filhos))

/** Caixa de marcar ou botão de escolha, com uma linha dizendo o que muda. `tipo`: "checkbox" ou "radio" (este com `nome`). */
export function opcao({ tipo = 'checkbox', nome, rotulo, texto, marcada, aoMudar }) {
  const controle = el('input', { type: tipo, name: nome, checked: marcada, onchange: () => aoMudar(controle.checked) })
  return el('label', { className: 'opcao' }, controle, el('span', {}, rotulo, texto && el('span', { className: 'opcao-texto' }, texto)))
}

let contador = 0
/** Um assunto do formulário: título, ajuda, controles e o erro deles. Devolve `{ no, erro(texto) }`. */
export function bloco({ titulo, ajuda, filhos }) {
  const id = `bloco-${++contador}`
  const erro = el('p', { id: `${id}-erro`, className: 'aviso bloco-erro', 'aria-live': 'polite' })
  const no = el(
    'fieldset',
    { className: 'bloco-agente', tabIndex: -1, 'aria-describedby': `${ajuda ? `${id}-ajuda ` : ''}${id}-erro` },
    el('legend', {}, el('h2', {}, titulo)),
    ajuda && el('p', { className: 'nota', id: `${id}-ajuda` }, ajuda),
    el('div', { className: 'bloco-corpo' }, ...filhos.flat(), erro),
  )
  return { no, erro: (texto) => erro.replaceChildren(...(texto ? [icone('atencao'), el('span', {}, texto)] : [])) }
}

/** O nó da confirmação quando um agente passa a alcançar qualquer pessoa. `tipo`: o que `pedeConfirmacao` devolveu. */
export const confirmarExposicao = ({ tipo, nome, texto, ...resto }) =>
  confirmacao({
    titulo: tipo === 'responde' ? `"${nome}" vai responder a todos?` : `"${nome}" vai observar todos?`,
    risco: tipo === 'responde' ? 'Este agente responde a qualquer pessoa que escrever. Resposta automática a desconhecidos é o uso que o WhatsApp mais pune com banimento.' : undefined,
    texto: el('p', {}, tipo === 'observa' && 'Ele lê o que qualquer pessoa escrever e avisa nos destinos dele. Não responde a ninguém. ', texto),
    ...resto,
  })

/** Quando a mudança começa a valer: agente ligado não age sem o modo autônomo nem sem WhatsApp. */
export function efeito({ ativo, silencioso }, { modoAutonomo, conexao }) {
  if (!ativo) return 'Salvo. Ele parou agora.'
  const age = silencioso ? 'observa' : 'responde'
  if (!modoAutonomo) return `Salvo. Ele só ${age} quando você ligar o modo autônomo.`
  if (conexao.status !== 'conectado') return `Salvo. Ele só ${age} quando o WhatsApp conectar.`
  return 'Salvo. Ele está ligado a partir de agora.'
}

/**
 * A chave de um agente. Desligar vale na hora; ligar um agente que atende todos pergunta antes, ali mesmo.
 * `agente()` e `estado()`: os de agora. `aoSalvar(agente)`: o que o servidor devolveu. `aoSumir()`: ele não existe mais.
 * `outraLuz()`: já há um botão ou linha âmbar na tela. Devolve `{ no, lugar, ocupado(), limpar() }`.
 */
export function chaveDoAgente({ rotulo, texto, agente, estado, aoComecar = () => {}, aoSalvar, aoSumir, outraLuz = () => false, ressalva = () => '' }) {
  const resposta = recado()
  const pergunta = el('div')
  let gravando = false

  async function gravar(ativo) {
    gravando = true
    controle.controle.setAttribute('aria-busy', 'true')
    try {
      const novo = await api(rotaDoAgente(agente().nome), { metodo: 'PATCH', corpo: { ativo } })
      aoSalvar(novo)
      resposta.certo(efeito(novo, estado()))
    } catch (e) {
      if (e.status === 404) aoSumir()
      else resposta.erro(e)
    } finally {
      gravando = false
      controle.controle.removeAttribute('aria-busy')
    }
    return agente().ativo
  }

  function fechar() {
    const tinhaFoco = pergunta.contains(document.activeElement)
    pergunta.replaceChildren()
    controle.marcar(agente().ativo)
    if (tinhaFoco) controle.controle.focus()
  }

  const controle = chave({
    rotulo,
    texto,
    ligado: agente().ativo,
    aoMudar(ligar) {
      aoComecar()
      resposta.limpar()
      const tipo = pedeConfirmacao(agente(), { ...agente(), ativo: ligar })
      if (!tipo) {
        fechar()
        return gravar(ligar)
      }
      const no = confirmarExposicao({
        tipo,
        nome: agente().nome,
        texto: [estado().modoAutonomo ? '' : 'Ele começa quando você ligar o modo autônomo.', ressalva()].filter(Boolean).join(' '),
        confirmar: 'Ligar assim mesmo',
        ocupado: 'Ligando…',
        principal: !outraLuz(),
        aoConfirmar: async () => {
          await gravar(true)
          fechar()
        },
        aoCancelar: fechar,
      })
      pergunta.replaceChildren(no)
      focar(no)
      no.scrollIntoView({ block: 'nearest' })
      return false
    },
  })
  return {
    no: controle.no,
    lugar: el('div', { className: 'agente-lugar' }, pergunta, resposta.no),
    marcar: controle.marcar,
    ocupado: () => gravando || !!pergunta.firstChild,
    limpar: resposta.limpar,
  }
}
