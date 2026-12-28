// Peças das telas de agentes: aviso, opção de marcar, bloco de campos e a chave que liga um agente.
import { api } from '../api.js'
import { chave, confirmacao, el, focar, icone, recado } from '../componentes.js'
import { estaFora, horasDe, itens, lerHorario, pedeConfirmacao } from './agentes-lib.js'
import { fraseDoRiscoNoAgente } from './ferramentas-lib.js'

export const rotaDoAgente = (nome) => `/api/agentes/${encodeURIComponent(nome)}`
/** O agente como está no servidor agora; `undefined` se não existe mais. */
export const lerAgente = async (nome) => (await api('/api/agentes')).agentes.find((a) => a.nome === nome)
export const enderecoDoAgente = (nome) => `#/agente?${new URLSearchParams({ nome })}`

/** Algo que o dono precisa saber sobre o que está logo acima. `filhos`: texto ou nós. */
export const aviso = (...filhos) => el('p', { className: 'aviso' }, icone('atencao'), el('span', {}, ...filhos))

/** Caixa de marcar ou botão de escolha, com uma linha dizendo o que muda. `tipo`: "checkbox" ou "radio" (este com `nome`). */
export function opcao({ tipo = 'checkbox', nome, rotulo, texto, marcada, aoMudar }) {
  const controle = el('input', { type: tipo, name: nome, checked: marcada, onchange: () => aoMudar(controle.checked) })
  return el('label', { className: 'opcao' }, controle, el('span', {}, rotulo, texto && el('span', { className: 'opcao-texto' }, texto)))
}

let contador = 0
/**
 * Um assunto do formulário: título, ajuda, controles e o erro deles. Com `resumo()`, ele abre e fecha: fechado, mostra
 * em uma linha o que está escolhido, e continua mostrando avisos e erro. Devolve `{ no, erro(texto), abrir(), resumir(mexido) }`.
 */
export function bloco({ titulo, ajuda, filhos, resumo, aberto = true, aoAlternar = () => {} }) {
  const id = `bloco-${++contador}`
  const erro = el('p', { id: `${id}-erro`, className: 'aviso bloco-erro', 'aria-live': 'polite' })
  const valor = el('span', { className: 'bloco-valor' })
  const alternar = (abrir) => {
    no.classList.toggle('fechado', !abrir)
    botaoDoTitulo?.setAttribute('aria-expanded', String(abrir))
  }
  const botaoDoTitulo = resumo && el('button', {
    type: 'button',
    className: 'bloco-abrir',
    onclick() {
      const abrir = no.classList.contains('fechado')
      alternar(abrir)
      aoAlternar(abrir)
    },
  }, el('span', { id: `${id}-titulo` }, titulo), valor, icone('seta'))
  const no = el(
    'div',
    { className: 'bloco-agente', role: 'group', tabIndex: -1, 'aria-labelledby': `${id}-titulo`, 'aria-describedby': `${ajuda ? `${id}-ajuda ` : ''}${id}-erro` },
    el('h2', { id: resumo ? undefined : `${id}-titulo` }, botaoDoTitulo ?? titulo),
    ajuda && el('p', { className: 'nota bloco-ajuda', id: `${id}-ajuda` }, ajuda),
    el('div', { className: 'bloco-corpo' }, ...filhos.flat(), erro),
  )
  if (resumo) alternar(aberto)
  return {
    no,
    erro: (texto) => erro.replaceChildren(...(texto ? [icone('atencao'), el('span', {}, texto)] : [])),
    abrir: () => resumo && alternar(true),
    resumir(mexido) {
      valor.textContent = resumo ? `${mexido ? 'Não salvo. ' : ''}${resumo()}` : ''
    },
  }
}

/**
 * O nó da confirmação quando um agente passa a alcançar qualquer pessoa. `tipo`: o que `pedeConfirmacao` devolveu; vazio,
 * ele já alcançava. `leitura`: a frase de quem tem ferramenta que lê dados do dono.
 */
export const confirmarExposicao = ({ tipo, nome, leitura, texto, ...resto }) =>
  confirmacao({
    titulo: tipo === 'responde' ? `"${nome}" vai responder a todos?` : tipo ? `"${nome}" vai observar todos?` : `Salvar "${nome}" assim?`,
    risco: [tipo === 'responde' && 'Este agente responde a qualquer pessoa que escrever. Resposta automática a desconhecidos é o uso que o WhatsApp mais pune com banimento.', leitura].filter(Boolean).join(' ') || undefined,
    texto: el('p', {}, tipo === 'observa' && 'Ele lê o que qualquer pessoa escrever e avisa nos destinos dele. Não responde a ninguém. ', texto),
    ...resto,
  })

/** A hora de agora no relógio do servidor, "19:48". */
export const horaDoServidor = (fuso) => parseInt(relogio(fuso))
export const relogio = (fuso) => new Date().toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' })

/** Quando a mudança começa a valer: agente ligado não age sem o modo autônomo, sem WhatsApp nem fora do horário. */
export function efeito({ ativo, silencioso, horario }, { modoAutonomo, conexao, fuso }, disputado) {
  if (!ativo) return 'Desligado. Ele parou agora.'
  const age = silencioso ? 'observa' : 'responde'
  if (!modoAutonomo) return `Ligado. Ele só ${age} quando você ligar o modo autônomo.`
  if (conexao.status !== 'conectado') return `Ligado. Ele só ${age} quando o WhatsApp conectar.`
  if (!horasDe(horario).length) return 'Ligado, mas sem hora nenhuma para atender.'
  if (estaFora(horario, horaDoServidor(fuso))) return `Ligado. Agora está fora do horário dele: ele começa às ${lerHorario(horario)[0]}h.`
  return disputado ? 'Ligado.' : `Ligado. Ele já ${age}.` // o aviso ao lado diz quem age no lugar dele
}

/**
 * A chave de um agente. Desligar vale na hora; ligar um agente que atende todos pergunta antes, ali mesmo.
 * `agente()` e `estado()`: os de agora. `aoSalvar(agente)`: o que o servidor devolveu. `aoSumir()`: ele não existe mais.
 * `aoReler(agente)`: antes de ligar, a tela relê o agente, porque o chat pode ter mudado quem ele atende; o padrão é
 * `aoSalvar`. `outraLuz()`: já há um botão ou linha âmbar na tela. `ressalva()`: frase a mais na pergunta.
 * `disputado()`: há agente mais antigo com os mesmos contatos. `leituras(agente)`: as ferramentas dele que leem dados do
 * dono (ou a promessa delas); sem o catálogo, contam todas.
 * Devolve `{ no, lugar, ocupado(), terminar(), limpar() }`; `terminar` espera a gravação que estiver correndo.
 */
export function chaveDoAgente({ rotulo, texto, agente, estado, aoComecar = () => {}, aoTerminar = () => {}, aoSalvar, aoReler = aoSalvar, aoSumir, outraLuz = () => false, ressalva = () => '', disputado = () => false, leituras = (a) => itens(a.ferramentas) }) {
  const resposta = recado()
  const pergunta = el('div')
  let correndo // a promessa da gravação, ou da releitura antes dela
  const ligado = () => agente()?.ativo ?? false

  /** Um pedido por vez. Devolve o valor que ficou valendo. */
  function correr(faz) {
    controle.controle.setAttribute('aria-busy', 'true')
    correndo = (async () => {
      try {
        await faz()
      } catch (e) {
        if (e.status === 404) aoSumir()
        else resposta.erro(e)
      }
      correndo = undefined
      controle.controle.removeAttribute('aria-busy')
      aoTerminar()
      return ligado()
    })()
    return correndo
  }
  async function enviar(ativo) {
    const novo = await api(rotaDoAgente(agente().nome), { metodo: 'PATCH', corpo: { ativo } })
    aoSalvar(novo)
    resposta.certo(efeito(novo, estado(), disputado()))
  }
  const gravar = (ativo) => correr(() => enviar(ativo))

  function fechar() {
    const tinhaFoco = pergunta.contains(document.activeElement)
    pergunta.replaceChildren()
    controle.marcar(ligado())
    if (tinhaFoco) controle.controle.focus()
  }

  const controle = chave({
    rotulo,
    texto,
    ligado: ligado(),
    aoMudar(ligar) {
      aoComecar()
      limpar()
      if (!ligar) return gravar(false)
      return correr(async () => {
        const novo = await lerAgente(agente().nome)
        if (!novo) return aoSumir()
        aoReler(novo)
        const tipo = pedeConfirmacao(novo, { ...novo, ativo: true })
        if (tipo) return perguntar(tipo, await leituras(novo))
        await enviar(true)
      })
    },
  })

  function perguntar(tipo, leem) {
    const no = confirmarExposicao({
      tipo,
      nome: agente().nome,
      leitura: leem.length ? fraseDoRiscoNoAgente(agente(), leem) : '',
      texto: [estado().modoAutonomo ? '' : 'Ele começa quando você ligar o modo autônomo.', ressalva()].filter(Boolean).join(' '),
      confirmar: 'Ligar assim mesmo',
      ocupado: 'Ligando…',
      principal: !outraLuz(),
      aoConfirmar: async () => {
        await gravar(true)
        fechar()
      },
      aoCancelar() {
        fechar()
        aoTerminar()
      },
    })
    pergunta.replaceChildren(no)
    focar(no)
    no.scrollIntoView({ block: 'nearest' })
  }
  function limpar() {
    resposta.limpar()
    fechar()
  }
  return {
    no: controle.no,
    lugar: el('div', { className: 'agente-lugar' }, pergunta, resposta.no),
    marcar: controle.marcar,
    ocupado: () => !!correndo || !!pergunta.firstChild,
    terminar: () => correndo,
    limpar,
  }
}
