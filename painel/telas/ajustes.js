// Ajustes: o início lista os grupos com o que está valendo; cada grupo é `#/ajustes?grupo=<id>`.
// Os controles saem do tipo que o servidor informa (ajustes-campos.js); os grupos e os textos, de ajustes-lib.js.
import { api } from '../api.js'
import { el, esqueleto, falha, icone, linha, lista, trocar } from '../componentes.js'
import { desenharAjuste, fila, lerAjustes } from './ajustes-campos.js'
import { ajustesDe, GRUPOS, NA_SUBIDA, resumoDe, resumoDoAssistente, SECOES } from './ajustes-lib.js'
import { aparelhos, destinatarios, destinos, gruposDeAudio } from './ajustes-listas.js'

const OUTRAS = {
  avisos: ['Avisos e lembranças', 'O que os agentes devem saber por um tempo.'],
  autonomo: ['Modo autônomo', 'Ligar ou pausar as respostas sem aprovação.'],
  agentes: ['Agentes', 'Criar, editar, ligar e desligar.'],
  ferramentas: ['Ferramentas', 'O que os agentes podem usar.'],
  voz: ['Voz', 'As respostas em áudio.'],
  catalogo: ['Catálogo de imagens', 'As imagens que os agentes podem enviar.'],
}

/** Pela fila, como os ajustes: uma leitura que cruzou com a gravação traria o nome antigo. */
const lerAssistente = () => fila.ler(() => api('/api/assistente'))

/** A última lista recebida: trocar de grupo não espera o servidor. Não tem segredo nenhum: ele não os manda. */
let guardados

export const tela = {
  rota: 'ajustes',
  titulo: 'Ajustes',
  area: { rotulo: 'Ajustes', icone: 'ajustes', ordem: 90 },
  semTitulo: true,
  folha: true,
  tarefas: () => [{ ordem: 700, titulo: 'Mudar quem pode receber mensagens', texto: 'Os números para quem o Claude pode enviar.', href: '#/ajustes?grupo=destinatarios' }],
  abrir(raiz, contexto) {
    const pedido = contexto.parametros.get('grupo')
    const id = Object.hasOwn(GRUPOS, pedido ?? '') ? pedido : undefined
    const corpo = el('div', { className: 'ajustes' })
    if (id) {
      raiz.append(el('header', { className: 'tela-topo' }, el('a', { className: 'voltar', href: '#/ajustes' }, icone('voltar'), 'Ajustes'), el('h1', {}, GRUPOS[id].titulo)), corpo)
      // A casca põe o título da tela logo depois de `abrir`.
      queueMicrotask(() => (document.title = `${GRUPOS[id].titulo} · Painel do WhatsApp`))
    } else raiz.append(el('header', { className: 'tela-topo' }, el('h1', {}, 'Ajustes')), corpo)

    let fechada = false
    const partes = id ? grupo(id, corpo, contexto) : inicio(corpo, contexto)
    const espalhar = (ajustes) => {
      guardados = ajustes
      if (!fechada) partes.receber(ajustes)
    }
    partes.aoSalvar = espalhar
    if (guardados) partes.receber(guardados)
    async function carregar() {
      try {
        const [ajustes] = await Promise.all([lerAjustes(), partes.carregar?.()])
        espalhar(ajustes)
      } catch (e) {
        if (!fechada && !partes.desenhado()) trocar(corpo, falha(e, carregar))
      }
    }
    if (id !== 'subida') void carregar()
    // O chat do dono e outra aba mudam os mesmos ajustes: na volta, a tela mostra o que vale agora.
    const voltou = () => document.hidden || id === 'subida' || void carregar()
    document.addEventListener('visibilitychange', voltou)
    let caiu = !contexto.contato
    contexto.ouvir('contato', (tem) => {
      if (tem && caiu) voltou()
      caiu = !tem
    })
    return {
      fechar() {
        fechada = true
        partes.fechar?.()
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}

/** O início: todos os grupos já com a descrição; o que está valendo entra no lugar dela quando chega. */
function inicio(corpo, { estado, tarefas }) {
  const existem = new Set(tarefas(estado).map((t) => t.href?.slice(2).split('?')[0]))
  const textos = new Map()
  let outros
  let assistente
  const primeiro = el('div')
  const linhaDo = (id) => {
    const no = linha({ titulo: GRUPOS[id].titulo, texto: GRUPOS[id].texto, href: `#/ajustes?grupo=${id}` })
    textos.set(id, no.querySelector('.linha-texto'))
    return no
  }
  const secoes = SECOES.map(({ titulo, grupos, telas }) => {
    const daqui = lista(
      ...telas.filter((t) => existem.has(t)).map((t) => linha({ titulo: OUTRAS[t][0], texto: OUTRAS[t][1], href: `#/${t}` })),
      ...grupos.map(linhaDo),
    )
    if (grupos.includes('outros')) {
      outros = textos.get('outros').closest('li')
      outros.hidden = true
    }
    return el('section', {}, el('h2', {}, titulo), daqui)
  })
  corpo.append(primeiro, ...secoes)
  return {
    async carregar() {
      assistente = await lerAssistente().catch(() => undefined)
    },
    desenhado: () => true, // sem a resposta do servidor, a lista continua servindo
    receber(ajustes) {
      for (const [id, no] of textos) if (id !== 'assistente') no.textContent = resumoDe(id, ajustes)
      const nome = assistente?.nome && resumoDoAssistente(assistente.nome, ajustes)
      if (nome) textos.get('assistente').textContent = nome
      outros.hidden = !ajustesDe('outros', ajustes).length
      const intocado = ajustes.every((a) => a.origem === 'padrao')
      if (intocado !== !!primeiro.firstChild) trocar(primeiro, intocado && el('div', { className: 'quadro' }, el('p', {}, 'Tudo está no padrão, e o servidor já funciona assim. Se for mudar uma coisa só, comece por ', el('a', { href: '#/ajustes?grupo=destinatarios' }, 'quem pode receber'), ': sem ninguém na lista, o Claude não envia mensagens.')))
    },
  }
}

/** Uma tela de grupo. As peças nascem uma vez; depois só recebem valores novos. */
function grupo(id, corpo, { estado, sair }) {
  if (id === 'subida') {
    corpo.append(
      el('div', { className: 'grupo' },
        el('p', {}, 'O servidor lê estes valores só quando sobe. Eles mudam na configuração do plugin ou no arquivo .env, na máquina do servidor, e passam a valer na próxima subida.'),
        el('p', { className: 'nota' }, 'Ficam fora do painel de propósito: quem roubasse este acesso não consegue trocar um comando que a máquina executa.'),
        variaveis(NA_SUBIDA),
      ),
    )
    return { desenhado: () => true, receber() {} }
  }
  corpo.append(esqueleto(3))
  let pecas // chave do ajuste → peça
  let assistente
  const eu = {
    desenhado: () => !!pecas,
    async carregar() {
      if (id === 'assistente') assistente = comoAjuste(await lerAssistente())
    },
    receber(ajustes) {
      const meus = ajustesDe(id, ajustes)
      if (pecas) {
        for (const a of meus) pecas.get(a.chave)?.receber(a)
        if (assistente) pecas.get('assistente')?.receber(assistente)
        return
      }
      if (id === 'assistente' && !assistente) return // veio da lista guardada: falta o nome
      const aoSalvar = (lista) => eu.aoSalvar(lista)
      pecas = new Map()
      if (assistente) pecas.set('assistente', desenharAjuste(assistente, { salvar: gravarNome }))
      for (const a of meus) {
        if (a.chave === 'allowlist') pecas.set(a.chave, destinatarios(a, { aoSalvar }))
        else if (a.chave === 'agentTargets') pecas.set(a.chave, destinos(a, { conta: estado.conexao.conta, aoSalvar }))
        else if (a.chave === 'audioGroups') pecas.set(a.chave, gruposDeAudio(a, { aoSalvar }))
        else pecas.set(a.chave, desenharAjuste(a, { aoSalvar: id === 'assistente' ? depoisDaPalavra : aoSalvar }))
      }
      if (id === 'acesso') pecas.set('aparelhos', aparelhos({ fuso: estado.fuso, sair }))
      const comVariavel = meus.filter((a) => a.env)
      trocar(corpo, ...[...pecas.values()].map((p) => p.no), comVariavel.length && el('details', { className: 'mais' }, el('summary', {}, 'Nomes no arquivo .env'), el('p', { className: 'nota' }, 'Vale a última mudança: a daqui, a do chat ou a do ambiente.'), variaveis(comVariavel.map((a) => [a.rotulo, a.env]))))
    },
    fechar() {
      for (const p of pecas?.values() ?? []) p.fechar?.()
    },
  }
  /** A palavra que chama é o nome padrão do assistente: mudou uma, o outro pode ter mudado. */
  function depoisDaPalavra(lista) {
    eu.aoSalvar(lista)
    lerAssistente().then((a) => pecas.get('assistente').receber((assistente = comoAjuste(a))), () => {})
  }
  async function gravarNome(nome) {
    const pedido = nome ?? ''
    try {
      assistente = comoAjuste(await fila.gravar(() => api('/api/assistente', { metodo: 'PUT', corpo: { nome: pedido } })))
    } catch (e) {
      // Só a resposta se perdeu? Então o nome já é o novo.
      const agora = e.status === 0 && (await api('/api/assistente', { prazoMs: 5_000 }).catch(() => undefined))
      if (!agora || agora.nome !== (pedido || agora.padrao)) throw e
      assistente = comoAjuste(agora)
    }
    return { novo: assistente }
  }
  return eu
}

const variaveis = (pares) => el('dl', { className: 'dados' }, pares.map(([nome, env]) => el('div', {}, el('dt', {}, nome), el('dd', {}, el('code', {}, env)))))

/** O nome do assistente não é um ajuste do registro, mas se mostra e se muda do mesmo jeito. */
const comoAjuste = ({ nome, padrao }) => ({ chave: 'assistente', rotulo: 'Nome do assistente', tipo: 'texto', valor: nome, padrao, definido: true, origem: nome === padrao ? 'padrao' : 'painel', env: null, trava: false, risco: null, segredo: false, caminho: false })
