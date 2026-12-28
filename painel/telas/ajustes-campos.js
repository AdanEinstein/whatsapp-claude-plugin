// Um desenhador por tipo de ajuste: texto, número, escolha, liga e desliga, segredo e só leitura.
// Cada um salva sozinho. `desenharAjuste` devolve `{ no, receber(ajuste) }`; `receber` traz o valor que mudou por
// outro lugar, sem passar por cima do que o dono está escrevendo.
import { api, ErroDaApi, mudarAjustes } from '../api.js'
import { botao, campo, chave, confirmacao, el, focar, fraseDoErro, recado } from '../componentes.js'
import { EFEITO, fazerFila, lerCampo, mostrarValor, OPCOES, pergunta, SUGESTOES, textoDaOrigem } from './ajustes-lib.js'

// Toda gravação da tela passa por aqui, uma de cada vez: duas ao mesmo tempo chegariam trocadas ou uma desfaria a outra.
export const fila = fazerFila()
const gravarAjustes = (caminho, opcoes) => fila.gravar(() => api(caminho, opcoes))
/** A lista de ajustes. Lida junto com uma gravação, pode ser a de antes dela: `fila.ler` pede de novo. */
export const lerAjustes = () => fila.ler(() => api('/api/ajustes'))

/** O dono ainda está aqui? Quem já passou para outro campo não perde o foco quando uma resposta chega. */
export const estaAqui = (no) => document.activeElement === document.body || !!no?.contains(document.activeElement)

/**
 * Lugar da pergunta de uma trava. `perguntar({ titulo, confirmar, texto, onde }, frase, repetir)` devolve o que `repetir()`
 * devolver, ou `undefined` se o dono cancelar. Uma pergunta nova desiste da que estava aberta; se ela já foi
 * confirmada, espera o servidor. `onde`: muda o lugar para dentro desse nó. Ao fechar, o foco volta a quem perguntou. `aoMudar(aberta)`: abriu ou fechou.
 */
export function lugarDaPergunta(aoMudar = () => {}) {
  const no = el('div')
  let desistir
  let enviando // a confirmação que já saiu
  const cancelar = async () => {
    await enviando
    desistir?.()
  }
  return {
    no,
    aberta: () => !!desistir,
    cancelar,
    async perguntar({ titulo, confirmar = 'Confirmar', texto, onde }, frase, repetir) {
      await cancelar()
      onde?.append(no)
      const quem = document.activeElement
      let aviso
      return new Promise((pronto, falhou) => {
        const fechar = () => {
          const tinhaFoco = estaAqui(no)
          no.replaceChildren()
          aviso?.remove()
          desistir = undefined
          aoMudar(false)
          if (tinhaFoco && quem.isConnected) quem.focus()
          if (tinhaFoco && document.activeElement === document.body) focar(no)
        }
        const quadro = confirmacao({
          titulo,
          risco: frase,
          texto,
          confirmar,
          ocupado: 'Salvando…',
          async aoConfirmar() {
            const pedido = repetir()
            enviando = pedido.catch(() => {})
            await pedido.then(pronto, falhou)
            enviando = undefined
            fechar()
          },
          aoCancelar: () => desistir?.(),
        })
        desistir = () => {
          fechar()
          pronto(undefined)
        }
        no.replaceChildren(quadro)
        aoMudar(true)
        const ver = () => {
          focar(quadro)
          quadro.scrollIntoView({ block: 'nearest' })
        }
        if (estaAqui(no.closest('.ajuste, .grupo'))) return ver()
        // O dono já foi para outro campo: a pergunta não o tira de lá, mas ele precisa saber que falta responder.
        aviso = el('div', { className: 'falta-confirmar', role: 'status' })
        document.activeElement.closest('.ajuste, .grupo')?.append(aviso)
        setTimeout(() => aviso.append(el('p', {}, `Falta confirmar: ${titulo}`), botao('Ver a pergunta', ver)), 50) // região viva que nasce com texto não é lida
      })
    },
  }
}

/** Se só a resposta se perdeu, a mudança pode ter valido: pergunta ao servidor antes de dizer que falhou. */
async function conferir(erro, antes, valor) {
  if (erro.status !== 0) throw erro
  const ajustes = await api('/api/ajustes', { prazoMs: 5_000 }).catch(() => undefined)
  const agora = ajustes?.find((a) => a.chave === antes.chave)
  if (!agora) throw erro
  const vazio = valor === null || valor === ''
  if (agora.segredo && !vazio && antes.definido) throw new ErroDaApi(0, 'A resposta se perdeu, e não dá para saber se a chave trocou. Salve de novo.')
  // O servidor guarda só a origem do endereço: a barra do fim e as maiúsculas somem.
  const igual = (v) => JSON.stringify(agora.chave === 'painelUrl' ? URL.parse(v)?.origin : v)
  const valeu = agora.segredo ? agora.definido === !vazio : vazio ? agora.origem === 'padrao' : igual(agora.valor) === igual(valor)
  if (!valeu) throw erro
  return ajustes
}

/** Grava um ajuste, com a pergunta no `lugar` se o servidor a pedir. Devolve a lista nova, ou `undefined` se cancelado. */
async function gravar(ajuste, valor, lugar) {
  try {
    return await mudarAjustes(gravarAjustes, { [ajuste.chave]: valor }, (frase, repetir) => lugar.perguntar(pergunta(ajuste, valor), frase, repetir))
  } catch (e) {
    return conferir(e, ajuste, valor)
  }
}

/**
 * Muda uma lista de números partindo da que o servidor tem agora: a da tela pode estar velha, e mandá-la inteira
 * desfaria o que mudou pelo chat. O mesmo vale ao confirmar: a pergunta pode ter ficado aberta um tempo, e o que o dono
 * confirmou foi pôr ou tirar um número, não a lista inteira. `faz(valor)` devolve a lista nova; `dizer(valor)`, o que a
 * pergunta diz.
 */
export async function gravarLista(nome, faz, lugar, dizer = () => ({})) {
  let ajuste
  let corpo
  const chamar = (caminho, { metodo }) =>
    fila.gravar(async () => {
      const antes = ajuste
      const pedido = corpo?.[nome]
      ajuste = (await api('/api/ajustes')).find((a) => a.chave === nome)
      const novo = faz(ajuste.valor)
      // Lista vazia ou não muda o que está em risco: aí a pergunta respondida não é mais a mesma.
      if (antes && (!antes.valor.length !== !ajuste.valor.length || !pedido.length !== !novo.length)) throw new ErroDaApi(409, 'A lista mudou enquanto a pergunta estava aberta. Confira e tente de novo.')
      corpo = { [nome]: novo }
      return api(caminho, { metodo, corpo })
    })
  try {
    return await mudarAjustes(chamar, undefined, (frase, repetir) => lugar.perguntar({ ...pergunta(ajuste, corpo[nome]), ...dizer(ajuste.valor) }, frase, repetir))
  } catch (e) {
    if (!corpo) throw e
    return conferir(e, ajuste, corpo[nome])
  }
}

/** O que foi digitado e não salvo, para quem sai do grupo e volta. Segredo nunca entra aqui. */
const rascunhos = new Map()

/** De onde veio o valor, e a volta ao padrão, com o valor dele dito antes. */
function origem(voltar) {
  const no = el('div', { className: 'ajuste-origem' })
  return {
    no,
    mostrar(ajuste) {
      const mudado = ajuste.origem !== 'padrao'
      if (ajuste.segredo || ajuste.caminho) return no.replaceChildren(`${mostrarValor(ajuste)}${ajuste.definido && ajuste.origem === 'ambiente' ? ', pelo ambiente' : ''}`)
      const padrao = mostrarValor(ajuste, ajuste.padrao)
      const dito = mudado ? `${textoDaOrigem(ajuste)}. Padrão: ${padrao}.` : `${textoDaOrigem(ajuste)}${ajuste.valor === '' && !OPCOES[ajuste.chave] ? `: ${padrao}` : ''}.`
      no.replaceChildren(el('span', {}, ajuste.detalhe ? `${dito} ${ajuste.detalhe}` : dito), ...(mudado ? [voltar] : []))
    },
  }
}

/**
 * `aoSalvar(lista)`: a tela espalha os valores novos. `salvar(valor)`: para o que não está em /api/ajustes
 * (o nome do assistente); devolve `{ novo }`.
 */
export function desenharAjuste(ajuste, { aoSalvar, salvar } = {}) {
  let atual = ajuste
  const lugar = lugarDaPergunta((aberta) => peca.pergunta?.(aberta))
  async function gravarNoRegistro(valor) {
    const lista = await gravar(atual, valor, lugar)
    return lista && { lista, novo: lista.find((a) => a.chave === atual.chave) }
  }

  const focarEm = (controle) => estaAqui(no) && controle.focus()

  /** Salva e devolve se valeu. */
  let ultima = 0
  async function mudar(valor) {
    const esta = ++ultima // só a última mexe no estado do campo
    await lugar.cancelar()
    peca.limpar()
    peca.ocupar(true)
    try {
      const feito = await (salvar ?? gravarNoRegistro)(valor)
      if (feito) {
        receber(feito.novo, true)
        if (feito.lista) aoSalvar?.(feito.lista)
        peca.certo()
      } else if (esta === ultima) peca.mostrar(true)
      return !!feito
    } catch (e) {
      const frase = fraseDoErro(e).replace(`${atual.rotulo}: `, '')
      peca.erro(frase[0].toLocaleUpperCase('pt-BR') + frase.slice(1))
      return false
    } finally {
      if (esta === ultima) peca.ocupar(false)
    }
  }

  const voltar = botao('Voltar ao padrão', async () => {
    const escrevendo = !lugar.aberta() && peca.controle.value // com a pergunta aberta, o valor é o dela, e ela acaba aqui
    peca.mostrar(true) // o que estava sendo escrito não é o que a pergunta vai citar
    if (!(await mudar(null)) && escrevendo !== false) peca.repor?.(escrevendo)
    focarEm(peca.controle)
  }, { discreto: true })
  const dona = origem(voltar)

  const fazer = ajuste.caminho ? soLeitura : ajuste.segredo ? segredo : ajuste.tipo === 'booleano' ? ligaDesliga : texto
  const peca = fazer()
  if (peca.lado) peca.lado.append(dona.no)
  const no = el('div', { className: 'ajuste' }, peca.no, !peca.lado && dona.no, lugar.no)
  // As mesmas palavras se repetem em cada ajuste: o leitor de tela ouve também de qual é o botão.
  const nome = no.querySelector('.chave-rotulo, .ajuste-texto > :first-child')
  nome.id ||= `ajuste-${ajuste.chave}`
  for (const b of [voltar, ...no.querySelectorAll('.botao')]) b.setAttribute('aria-describedby', nome.id)

  function receber(novo, forcar = false) {
    if (!novo) return
    atual = novo
    dona.mostrar(novo)
    if (!lugar.aberta() || forcar) peca.mostrar(forcar)
  }
  const rascunho = rascunhos.get(ajuste.chave)
  receber(ajuste, true)
  if (rascunho !== undefined) {
    rascunhos.set(ajuste.chave, rascunho)
    peca.retomar?.()
  }
  return { no, receber }

  // ---- Um por tipo ----

  function soLeitura() {
    const efeito = EFEITO[ajuste.chave]
    const texto = el('div', { className: 'ajuste-texto' }, el('h2', { className: 'ajuste-nome' }, ajuste.rotulo), el('span', { className: 'campo-ajuda' }, `${efeito ? `${efeito} ` : ''}É um caminho de arquivo, e não muda por aqui: use ${ajuste.env ? `a variável ${ajuste.env}` : 'o ambiente'} ou, no terminal do servidor, o comando “ajuste ${ajuste.chave}” com o caminho.`))
    const lado = el('div')
    return { no: el('div', { className: 'campo' }, texto, lado), lado, mostrar() {} }
  }

  function ligaDesliga() {
    const resposta = recado()
    let aoPerguntar
    const c = chave({
      rotulo: ajuste.rotulo,
      texto: EFEITO[ajuste.chave],
      ligado: !!ajuste.valor,
      // A espera acaba também quando a pergunta abre: com ela na tela, nada está sendo ligado.
      aoMudar: (ligar) =>
        new Promise((pronto) => {
          const soltar = () => pronto(!!atual.valor)
          let perguntou = false
          const minha = () => {
            perguntou = true
            soltar()
          }
          // Se havia outra pergunta aberta, ela fecha antes: só a deste toque solta a chave.
          void lugar.cancelar().then(() => {
            aoPerguntar = minha
            return mudar(ligar)
          }).then(() => {
            soltar()
            if (aoPerguntar !== minha) return
            c.marcar(!!atual.valor)
            if (perguntou) focarEm(c.controle)
          })
        }),
    })
    return {
      no: el('div', { className: 'ajuste-de-chave' }, c.no, resposta.no),
      controle: c.controle,
      ocupar() {},
      certo: () => resposta.certo(),
      erro: resposta.erro,
      limpar: resposta.limpar,
      mostrar: () => c.marcar(!!atual.valor),
      pergunta(aberta) {
        if (aberta) aoPerguntar?.()
      },
    }
  }

  /**
   * O controle com os botões e o "Salvo" ao lado dele, para nada pular de lugar. O nome e o efeito ficam num bloco à
   * parte: de um lado no computador, em cima no celular.
   */
  function emLinha(controle, ajuda, ...ao_lado) {
    const c = campo({ rotulo: ajuste.rotulo, ajuda, controle })
    const resposta = recado()
    const linha = el('div', { className: 'ajuste-linha' })
    controle.replaceWith(linha)
    linha.append(controle, ...ao_lado.filter(Boolean), resposta.no)
    const partes = [...c.no.children]
    const lado = el('div', {}, partes.splice(ajuda ? 2 : 1))
    c.no.replaceChildren(el('div', { className: 'ajuste-texto' }, partes), lado)
    return {
      no: c.no,
      lado,
      linha,
      controle,
      certo: () => resposta.certo(),
      erro: c.erro,
      limpar() {
        resposta.limpar()
        c.erro('')
      },
    }
  }

  /** Texto, número, lista desconhecida ou escolha. Só grava no botão (ou no Enter), nunca a cada tecla. */
  function texto() {
    const numero = ajuste.tipo === 'numero'
    const lista = ajuste.tipo === 'lista'
    const opcoes = OPCOES[ajuste.chave]
    const escrito = () => (lista ? atual.valor.join(', ') : String(atual.valor ?? ''))
    const sugestoes = SUGESTOES[ajuste.chave]
    const deSugestoes = sugestoes && el('datalist', { id: `sugestoes-${ajuste.chave}` }, sugestoes.map((value) => el('option', { value })))
    const controle = opcoes
      ? el('select', {}, (opcoes.some(([v]) => v === ajuste.valor) ? opcoes : [...opcoes, [ajuste.valor, String(ajuste.valor)]]).map(([value, nome]) => el('option', { value }, nome)))
      : el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, inputMode: numero ? 'numeric' : ajuste.chave === 'painelUrl' ? 'url' : 'text' })
    if (sugestoes) controle.setAttribute('list', deSugestoes.id)
    const enviar = botao('Salvar', async () => {
      if (controle.value.trim() === escrito()) return
      const { valor, erro } = lerCampo(ajuste, controle.value)
      if (erro) {
        eu.limpar()
        eu.erro(erro)
      } else await mudar(lista ? valor.split(',').map((v) => v.trim()).filter(Boolean) : valor)
      focarEm(controle)
    }, { ocupado: 'Salvando…' })
    enviar.classList.add('salvar')
    const eu = emLinha(controle, EFEITO[ajuste.chave] ?? (lista ? 'Separe os itens por vírgula.' : undefined), enviar, deSugestoes)
    if (numero) eu.no.classList.add('de-numero')

    let salvando = false
    let avisado = false // o aviso de rascunho está na tela
    let mostrado = escrito()
    const conferirMudou = () => {
      // Enquanto o servidor não responde, ou com a pergunta aberta, o valor em jogo é o que já saiu: o campo espera.
      const parado = salvando || lugar.aberta()
      if (opcoes) controle.inert = parado
      else controle.readOnly = parado
      enviar.hidden = lugar.aberta() || controle.value.trim() === escrito()
    }
    const guardar = () => {
      if (controle.value.trim() === escrito()) rascunhos.delete(ajuste.chave)
      else rascunhos.set(ajuste.chave, controle.value)
    }
    controle.addEventListener('input', () => {
      eu.limpar()
      conferirMudou()
      guardar()
    })
    if (!opcoes) controle.addEventListener('keydown', (e) => e.key === 'Enter' && enviar.click())
    return Object.assign(eu, {
      ocupar(sim) {
        salvando = sim
        conferirMudou()
      },
      mostrar(forcar) {
        // Valor novo de fora não apaga o que o dono está escrevendo.
        if (forcar || controle.value === mostrado) controle.value = escrito()
        mostrado = escrito()
        if (forcar || controle.value.trim() === escrito()) {
          rascunhos.delete(ajuste.chave)
          if (avisado) eu.erro('')
          avisado = false
        }
        conferirMudou()
      },
      /** Desistiu de voltar ao padrão: o que estava sendo escrito continua ali. */
      repor(valor) {
        controle.value = valor
        conferirMudou()
        guardar()
      },
      retomar() {
        if (!rascunhos.has(ajuste.chave)) return
        controle.value = rascunhos.get(ajuste.chave)
        guardar()
        conferirMudou()
        if (!rascunhos.has(ajuste.chave)) return // já foi salvo
        avisado = true
        eu.erro('Você mudou isto e não salvou.')
        controle.removeAttribute('aria-invalid')
      },
      pergunta: conferirMudou,
    })
  }

  /** Nunca mostra nem pede o valor ao servidor: só se existe. O que foi digitado sai da tela ao salvar ou desistir. */
  function segredo() {
    const controle = el('input', { type: 'password', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'Cole a chave aqui' })
    const enviar = botao('Salvar', async () => {
      const valor = controle.value.trim()
      eu.limpar()
      if (!valor) {
        eu.erro('Cole a chave antes de salvar.')
        return controle.focus()
      }
      focarEm((await mudar(valor)) ? trocar : controle)
    }, { principal: true, ocupado: 'Salvando…' })
    const desistir = botao('Cancelar', () => {
      eu.limpar()
      abrir(false)
      trocar.focus()
    })
    const trocar = el('button', { type: 'button', className: 'botao', async onclick() {
      if (trocar.getAttribute('aria-disabled')) return
      await lugar.cancelar()
      eu.limpar()
      abrir(true)
      controle.focus()
    } })
    const apagar = botao('Apagar', async () => {
      eu.limpar()
      const sim = await lugar.perguntar({ titulo: `Apagar “${ajuste.rotulo}”?`, confirmar: 'Apagar', texto: 'O valor não volta: para usar de novo, você cola a chave outra vez.' }, undefined, async () => true)
      if (sim && (await mudar(null))) focarEm(trocar)
    })
    const eu = emLinha(controle, EFEITO[ajuste.chave], enviar, desistir, trocar, apagar)
    const abrir = (sim) => {
      controle.value = ''
      controle.hidden = enviar.hidden = desistir.hidden = !sim
      trocar.hidden = sim
      apagar.hidden = sim || !atual.definido
    }
    controle.addEventListener('keydown', (e) => e.key === 'Enter' && enviar.click())
    eu.linha.classList.add('de-segredo')
    return Object.assign(eu, {
      ocupar(sim) {
        controle.readOnly = sim
        // Depois que a chave saiu, não há mais o que cancelar.
        for (const b of [desistir, trocar]) sim ? b.setAttribute('aria-disabled', 'true') : b.removeAttribute('aria-disabled')
      },
      mostrar(forcar) {
        trocar.textContent = atual.definido ? 'Trocar' : 'Definir'
        if (forcar || controle.hidden) abrir(false)
      },
    })
  }
}
