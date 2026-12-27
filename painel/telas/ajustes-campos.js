// Um desenhador por tipo de ajuste: texto, número, escolha, liga e desliga, segredo e só leitura.
// Cada um salva sozinho. `desenharAjuste` devolve `{ no, receber(ajuste) }`; `receber` traz o valor que mudou por
// outro lugar, sem passar por cima do que o dono está escrevendo.
import { api } from '../api.js'
import { botao, campo, chave, confirmacao, el, focar, fraseDoErro, recado } from '../componentes.js'
import { EFEITO, lerCampo, mostrarValor, mudarAjustes, OPCOES, pergunta, textoDaOrigem } from './ajustes-lib.js'

/**
 * Lugar da pergunta de uma trava. `perguntar(titulo, frase, repetir, confirmar)` devolve o que `repetir()` devolver, ou
 * `undefined` se o dono cancelar. Uma pergunta nova, ou `cancelar()`, desiste da que estava aberta.
 * `aoMudar(aberta)`: a pergunta abriu ou fechou.
 */
export function lugarDaPergunta(aoMudar = () => {}) {
  const no = el('div')
  let desistir
  const fechar = () => {
    no.replaceChildren()
    desistir = undefined
    aoMudar(false)
  }
  return {
    no,
    aberta: () => !!desistir,
    cancelar: () => desistir?.(),
    perguntar(titulo, frase, repetir, confirmar = 'Confirmar', texto) {
      desistir?.()
      return new Promise((pronto, falhou) => {
        const quadro = confirmacao({
          titulo,
          risco: frase,
          texto,
          confirmar,
          ocupado: 'Salvando…',
          async aoConfirmar() {
            try {
              pronto(await repetir())
            } catch (e) {
              falhou(e)
            }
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
        focar(quadro)
        quadro.scrollIntoView({ block: 'nearest' })
      })
    },
  }
}

/** Se só a resposta se perdeu, a mudança pode ter valido: pergunta ao servidor antes de dizer que falhou. */
async function conferir(erro, nome, valor) {
  if (erro.status !== 0) throw erro
  const ajustes = await api('/api/ajustes', { prazoMs: 5_000 }).catch(() => undefined)
  const agora = ajustes?.find((a) => a.chave === nome)
  if (!agora || agora.segredo) throw erro
  const valeu = valor === null || valor === '' ? agora.origem === 'padrao' : JSON.stringify(agora.valor) === JSON.stringify(valor)
  if (!valeu) throw erro
  return ajustes
}

/** Grava um ajuste, com a pergunta no `lugar` se o servidor a pedir. Devolve a lista nova, ou `undefined` se cancelado. */
export async function gravar(ajuste, valor, lugar, dizer = {}) {
  const { titulo, confirmar, texto } = { ...pergunta(ajuste, valor), ...dizer }
  try {
    return await mudarAjustes(api, { [ajuste.chave]: valor }, (frase, repetir) => lugar.perguntar(titulo, frase, repetir, confirmar, texto))
  } catch (e) {
    return conferir(e, ajuste.chave, valor)
  }
}

/** De onde veio o valor, e a volta ao padrão, com o valor dele dito antes. */
function origem(voltar) {
  const no = el('div', { className: 'ajuste-origem' })
  return {
    no,
    mostrar(ajuste) {
      const mudado = ajuste.origem !== 'padrao'
      if (ajuste.segredo || ajuste.caminho) return no.replaceChildren(`${mostrarValor(ajuste)}${ajuste.definido && ajuste.origem === 'ambiente' ? ', pelo ambiente' : ''}`)
      no.replaceChildren(el('span', {}, `${textoDaOrigem(ajuste)}.${mudado ? ` Padrão: ${mostrarValor(ajuste, ajuste.padrao)}.` : ''}`), ...(mudado ? [voltar] : []))
    },
  }
}

/** O nome e o efeito de um lado, o controle do outro (um embaixo do outro no celular). */
function aoLado(no, quantos) {
  no.prepend(el('div', { className: 'ajuste-texto' }, [...no.children].slice(0, quantos)))
  return no
}

/**
 * `aoSalvar(lista)`: a tela espalha os valores novos. `salvar(valor, lugar)`: para o que não está em /api/ajustes
 * (o nome do assistente); devolve o ajuste novo.
 */
export function desenharAjuste(ajuste, { aoSalvar, salvar } = {}) {
  let atual = ajuste
  const lugar = lugarDaPergunta((aberta) => peca.pergunta?.(aberta))
  async function gravarNoRegistro(valor) {
    const lista = await gravar(atual, valor, lugar)
    return lista && { lista, novo: lista.find((a) => a.chave === atual.chave) }
  }

  /** Salva e devolve se valeu. `peca`: { ocupar(sim), certo(), erro(texto), limpar(), mostrar(), controle }. */
  async function mudar(valor, peca) {
    lugar.cancelar()
    peca.limpar()
    peca.ocupar(true)
    try {
      const feito = await (salvar ?? gravarNoRegistro)(valor)
      if (feito) {
        receber(feito.novo, true)
        aoSalvar?.(feito.lista)
        peca.certo()
      } else peca.mostrar(true)
      return !!feito
    } catch (e) {
      peca.erro(fraseDoErro(e).replace(`${atual.rotulo}: `, ''))
      return false
    } finally {
      peca.ocupar(false)
    }
  }

  const voltar = botao('Voltar ao padrão', async () => {
    peca.mostrar(true) // o que estava sendo escrito não é o que a pergunta vai citar
    await mudar(null, peca)
    peca.controle.focus()
  }, { discreto: true })
  const dona = origem(voltar)

  const fazer = ajuste.caminho ? soLeitura : ajuste.segredo ? segredo : ajuste.tipo === 'booleano' ? ligaDesliga : OPCOES[ajuste.chave] ? escolha : texto
  const peca = fazer()
  const no = el('div', { className: 'ajuste' }, peca.no, dona.no, lugar.no)

  function receber(novo, forcar = false) {
    if (!novo) return
    atual = novo
    dona.mostrar(novo)
    if (!lugar.aberta() || forcar) peca.mostrar(forcar)
  }
  receber(ajuste, true)
  return { no, receber }

  // ---- Um por tipo ----

  function soLeitura() {
    const efeito = EFEITO[ajuste.chave]
    return { no: el('div', { className: 'campo' }, el('div', { className: 'ajuste-texto' }, el('h2', { className: 'ajuste-nome' }, ajuste.rotulo), el('span', { className: 'campo-ajuda' }, `${efeito ? `${efeito} ` : ''}É um caminho de arquivo, então só muda no ambiente ou pelo comando “ajuste”.`))), mostrar() {} }
  }

  function ligaDesliga() {
    const resposta = recado()
    let soltar
    let perguntou = false
    const c = chave({
      rotulo: ajuste.rotulo,
      texto: EFEITO[ajuste.chave],
      ligado: !!ajuste.valor,
      // A espera acaba também quando a pergunta abre: com ela na tela, nada está sendo ligado.
      aoMudar: (ligar) =>
        new Promise((pronto) => {
          soltar = () => pronto(!!atual.valor)
          perguntou = false
          void mudar(ligar, eu).then(() => {
            soltar()
            c.marcar(!!atual.valor)
            if (perguntou) c.controle.focus()
          })
        }),
    })
    c.no.classList.add('ajuste-chave')
    const eu = {
      no: el('div', { className: 'ajuste-de-chave' }, c.no, resposta.no),
      controle: c.controle,
      ocupar() {},
      certo: () => resposta.certo(),
      erro: resposta.erro,
      limpar: resposta.limpar,
      mostrar: () => c.marcar(!!atual.valor),
      pergunta(aberta) {
        if (!aberta) return
        perguntou = true
        soltar?.()
      },
    }
    return eu
  }

  function escolha() {
    const conhecidas = OPCOES[ajuste.chave]
    const lista = conhecidas.some(([v]) => v === ajuste.valor) ? conhecidas : [...conhecidas, [ajuste.valor, String(ajuste.valor)]]
    const c = campo({ rotulo: ajuste.rotulo, ajuda: EFEITO[ajuste.chave], controle: el('select', {}, lista.map(([value, nome]) => el('option', { value }, nome))) })
    const { eu } = emLinha(c)
    c.controle.addEventListener('change', async () => {
      if (!(await mudar(c.controle.value, eu))) c.controle.value = atual.valor
    })
    return Object.assign(eu, { mostrar: () => (c.controle.value = atual.valor) })
  }

  /** O campo com o botão e o "Salvo" ao lado dele, para nada pular de lugar. */
  function emLinha(c, ...ao_lado) {
    const resposta = recado()
    const linha = el('div', { className: 'ajuste-linha' })
    c.controle.replaceWith(linha)
    linha.append(c.controle, ...ao_lado, resposta.no)
    aoLado(c.no, [...c.no.children].indexOf(linha))
    const eu = {
      no: c.no,
      controle: c.controle,
      ocupar(sim) {
        if (sim) c.controle.setAttribute('aria-busy', 'true')
        else c.controle.removeAttribute('aria-busy')
      },
      certo: () => resposta.certo(),
      erro: c.erro,
      limpar() {
        resposta.limpar()
        c.erro('')
      },
    }
    return { eu, linha }
  }

  function texto() {
    const numero = ajuste.tipo === 'numero'
    const lista = ajuste.tipo === 'lista'
    const escrito = () => (lista ? atual.valor.join(', ') : String(atual.valor ?? ''))
    const c = campo({
      rotulo: ajuste.rotulo,
      ajuda: EFEITO[ajuste.chave] ?? (lista ? 'Separe os itens por vírgula.' : undefined),
      controle: el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, inputMode: numero ? 'numeric' : ajuste.chave === 'painelUrl' ? 'url' : 'text', placeholder: ajuste.chave === 'assistantModel' ? 'O dos agentes' : '', onkeydown: (e) => e.key === 'Enter' && (e.preventDefault(), void enviar()) }),
    })
    if (numero) c.no.classList.add('de-numero')
    const enviar = async () => {
      if (c.controle.value.trim() === escrito()) return
      const { valor, erro } = lerCampo(ajuste, c.controle.value)
      if (erro) {
        eu.limpar()
        c.erro(erro)
        return c.controle.focus()
      }
      await mudar(lista ? valor.split(',').map((v) => v.trim()).filter(Boolean) : valor, eu)
      c.controle.focus()
    }
    const salvar = botao('Salvar', enviar, { ocupado: 'Salvando…' })
    salvar.classList.add('salvar')
    const { eu } = emLinha(c, salvar)
    const conferirMudou = () => (salvar.hidden = c.controle.readOnly || c.controle.value.trim() === escrito())
    c.controle.addEventListener('input', () => {
      eu.limpar()
      conferirMudou()
    })
    let mostrado = escrito()
    return Object.assign(eu, {
      mostrar(forcar) {
        // Valor novo de fora não apaga o que o dono está escrevendo.
        if (forcar || c.controle.value === mostrado) c.controle.value = escrito()
        mostrado = escrito()
        conferirMudou()
      },
      // Com a pergunta aberta o valor em jogo é o que ela mostra: o campo espera.
      pergunta(aberta) {
        c.controle.readOnly = aberta
        conferirMudou()
      },
    })
  }

  /** Nunca mostra nem pede o valor ao servidor: só se existe. O que foi digitado sai da tela ao salvar ou desistir. */
  function segredo() {
    const c = campo({ rotulo: ajuste.rotulo, ajuda: EFEITO[ajuste.chave], controle: el('input', { type: 'password', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'Cole a chave aqui', onkeydown: (e) => e.key === 'Enter' && (e.preventDefault(), void enviar()) }) })
    const { eu, linha } = emLinha(c)
    const resposta = linha.lastChild
    const abrir = (sim) => {
      c.controle.value = ''
      c.controle.hidden = salvar.hidden = desistir.hidden = !sim
      trocar.hidden = sim
      apagar.hidden = sim || !atual.definido
    }
    const enviar = async () => {
      const valor = c.controle.value.trim()
      eu.limpar()
      if (!valor) {
        c.erro('Cole a chave antes de salvar.')
        return c.controle.focus()
      }
      if (await mudar(valor, eu)) trocar.focus()
      else c.controle.focus()
    }
    const salvar = botao('Salvar', enviar, { principal: true, ocupado: 'Salvando…' })
    const desistir = botao('Cancelar', () => {
      eu.limpar()
      abrir(false)
      trocar.focus()
    })
    const trocar = el('button', { type: 'button', className: 'botao', onclick() {
      eu.limpar()
      lugar.cancelar()
      abrir(true)
      c.controle.focus()
    } })
    const apagar = botao('Apagar', async () => {
      eu.limpar()
      let valeu
      try {
        valeu = await lugar.perguntar(`Apagar “${ajuste.rotulo}”?`, undefined, () => mudarApagado(), 'Apagar', 'O valor não volta: para usar de novo, você cola a chave outra vez.')
      } catch (e) {
        eu.erro(fraseDoErro(e))
      }
      ;(valeu ? trocar : apagar).focus()
    })
    async function mudarApagado() {
      const feito = await gravarNoRegistro(null)
      if (!feito) return false
      atual = feito.novo
      dona.mostrar(atual)
      abrir(false)
      aoSalvar?.(feito.lista)
      eu.certo()
      return true
    }
    linha.replaceChildren(c.controle, salvar, desistir, trocar, apagar, resposta)
    linha.classList.add('de-segredo')
    return Object.assign(eu, {
      mostrar(forcar) {
        trocar.replaceChildren(atual.definido ? 'Trocar' : 'Definir')
        if (forcar || c.controle.hidden) abrir(false)
      },
    })
  }
}
