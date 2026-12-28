// Catálogo de imagens: o que os agentes podem mandar aos clientes. Guardar, mudar a descrição e apagar, tudo na lista.
import { api } from '../api.js'
import { botao, campo, confirmacao, el, esqueleto, falha, focar, fraseDoErro, icone, recado, trocar, vazio } from '../componentes.js'
import { ajustarNome, combina, contagem, erroDaDescricao, erroDoArquivo, erroDoNome, limparDescricao, MAX_DESCRICAO, quemUsa, sugerirNome, tamanho, tipoDaImagem } from './catalogo-lib.js'

const ENVIO_MS = 180_000 // 5 MB viram 7 MB no pedido, e a rede pode ser a do celular
const DEMORA_MS = 10_000 // daqui em diante a tela diz que é normal demorar
const BUSCA_DESDE = 12 // imagens; abaixo disso a lista se lê inteira
const TIPOS = 'image/jpeg,image/png,image/webp'
const caminhoDe = (nome) => `/api/imagens/${encodeURIComponent(nome)}`

/** Falha com frase nossa, pronta para mostrar. */
class Recusa extends Error {}
const frase = (e) => (e instanceof Recusa ? e.message : fraseDoErro(e))

const lerComoUrl = (blob) =>
  new Promise((pronto, falhou) => {
    const leitor = new FileReader()
    leitor.onload = () => pronto(leitor.result)
    leitor.onerror = () => falhou(leitor.error)
    leitor.readAsDataURL(blob)
  })
/** O servidor quer só os bytes, sem o prefixo do endereço `data:`. */
const base64De = (url) => url.slice(url.indexOf(',') + 1)

/**
 * Baixa as miniaturas que estão à vista, poucas de cada vez. Cada uma é o arquivo inteiro, de até 5 MB, e o navegador só
 * abre seis conexões com o servidor: com `loading="lazy"` as imagens tomariam todas, e a tela acusaria falta de contato.
 */
function filaDeMiniaturas(juntas = 3) {
  const espera = new Map() // <img> à vista → endereço
  const enderecos = new WeakMap()
  let baixando = 0
  const olho = new IntersectionObserver((vistas) => {
    for (const { target, isIntersecting } of vistas) isIntersecting ? espera.set(target, enderecos.get(target)) : espera.delete(target)
    andar()
  }, { rootMargin: '200px' })
  function andar() {
    for (const [img, endereco] of espera) {
      if (baixando >= juntas) return
      baixando++
      espera.delete(img)
      olho.unobserve(img)
      const fim = () => {
        baixando--
        andar()
      }
      img.addEventListener('load', fim, { once: true })
      img.addEventListener('error', fim, { once: true })
      img.src = endereco
    }
  }
  return {
    pedir(img, endereco) {
      enderecos.set(img, endereco)
      olho.observe(img)
    },
    parar() {
      espera.clear()
      olho.disconnect()
    },
  }
}

/** Confere o arquivo escolhido e devolve `{ url, nome, bytes }`, com a imagem em `data:` (a CSP não aceita `blob:`). */
async function abrirArquivo(arquivo) {
  let inicio
  try {
    inicio = new Uint8Array(await arquivo.slice(0, 12).arrayBuffer())
  } catch {
    throw new Recusa('Não deu para ler este arquivo. Se ele está na nuvem, baixe para o aparelho e escolha de novo.')
  }
  const erro = erroDoArquivo(arquivo.size, inicio)
  if (erro) throw new Recusa(erro)
  try {
    const url = await lerComoUrl(new Blob([arquivo], { type: tipoDaImagem(inicio) }))
    await el('img', { src: url }).decode() // o servidor confere só o começo do arquivo; aqui se vê se ele abre
    return { url, nome: arquivo.name, bytes: arquivo.size }
  } catch {
    throw new Recusa('Esta imagem não abre: o arquivo pode estar estragado. Escolha outra.')
  }
}

/** O formulário que ficou pela metade ao sair da tela: volta na próxima visita, até recarregar a página. */
let rascunho

/** O nome como está escrito, dentro de um título em caixa alta. */
const comoEscrito = (nome) => el('span', { className: 'catalogo-nome' }, nome)

export const tela = {
  rota: 'catalogo',
  titulo: 'Catálogo de imagens',
  folha: true,
  tarefas: () => [{ ordem: 500, titulo: 'Ver ou guardar imagens para os agentes', texto: 'Cardápio, tabela de preços, mapa: o que eles podem enviar.', href: '#/catalogo' }],
  abrir(raiz, { estado, contato, ouvir, tarefas }) {
    let temContato = contato
    let imagens // undefined = ainda não chegaram
    let teto
    let uso
    let painel // o que está aberto, um por vez: { linha, sujo(), chamar(), fechar(), rascunho() }
    let mudancas = 0 // imagens guardadas, trocadas ou apagadas aqui: lista pedida antes disso já nasceu velha
    let pendente = false // o contato ou a aba voltou com um painel aberto
    let fechada = false
    const linhas = new Map() // nome → linha da lista
    const fila = filaDeMiniaturas()
    const temAgentes = tarefas(estado).some((t) => t.href === '#/agentes')

    const topo = el('div', { className: 'catalogo-topo' })
    const lugar = el('div') // o formulário de imagem nova
    const resposta = recado()
    const corpo = el('div', {}, esqueleto(4))
    const seletor = el('input', { type: 'file', accept: TIPOS, hidden: true, tabIndex: -1, 'aria-label': 'Arquivo da imagem' })
    const escolherNova = botao('Guardar uma imagem', () => vez() && escolher(novaImagem, resposta), { principal: true })
    const risco = el('div', { className: 'quadro de-risco catalogo-risco' }, el('p', { className: 'risco' }, 'O que está aqui pode ir para qualquer contato que um agente atende, sem a sua aprovação. Não guarde documento nem foto pessoal.'))
    raiz.append(risco, topo, lugar, resposta.no, corpo, seletor)

    const busca = el('input', { type: 'search', autocomplete: 'off', oninput: filtrar })
    const semAchado = el('p', { className: 'catalogo-sem-achado', role: 'status' })
    const buscar = el('div', { className: 'catalogo-busca' }, campo({ rotulo: 'Buscar no catálogo', controle: busca }).no, semAchado)
    function filtrar() {
      let achou = 0
      // A linha com um painel aberto ou com o foco fica: esconder levaria junto o que foi escrito.
      for (const linha of linhas.values()) {
        const serve = combina(linha.imagem, busca.value)
        if (serve) achou++
        linha.no.hidden = !serve && linha !== painel?.linha && !linha.no.contains(document.activeElement)
      }
      semAchado.textContent = achou ? '' : 'Nenhuma imagem com estas palavras.'
    }

    // ---- Dados ----

    async function carregar() {
      const antes = mudancas
      try {
        const [lista, agentes, ajustes] = await Promise.all([
          api('/api/imagens'),
          // Sem estes dois a lista ainda serve: some só a frase de quem usa, ou o teto.
          api('/api/agentes').catch(() => undefined),
          api('/api/ajustes').catch(() => undefined),
        ])
        if (fechada) return
        if (painel) return void (pendente = true)
        if (antes !== mudancas) return void carregar()
        imagens = lista
        uso = agentes && quemUsa(agentes.agentes)
        teto = ajustes?.find((a) => a.chave === 'maxImages')?.valor
        desenhar()
        if (rascunho) {
          const { editando, arquivo, ...textos } = rascunho
          rascunho = undefined
          if (!editando) novaImagem(arquivo, textos)
          else if (linhas.has(editando)) abrirEdicao(linhas.get(editando), { arquivo, textos })
        }
      } catch (e) {
        if (!fechada && !imagens) trocar(corpo, falha(e, carregar))
      }
    }

    /** O contato ou a aba voltou: a lista pode ser outra, e a imagem que não abriu pode abrir. Com um painel aberto, espera. */
    function atualizarTudo() {
      pendente = !!painel
      if (painel) return
      for (const l of linhas.values()) if (l.quebrada) l.tentarDeNovo()
      void carregar()
    }

    // ---- Topo e lista ----

    /** Redesenhar tira o nó da página e põe de volta, e o foco do teclado cairia no meio do caminho. */
    function mantendoFoco(faz) {
      const foco = document.activeElement
      faz()
      if (foco === document.activeElement) return
      if (foco.isConnected) foco.focus({ preventScroll: true })
      else focar(topo) // o que tinha o foco saiu da tela
    }

    function desenharTopo() {
      const conta = contagem(imagens.length, teto)
      const cheioDe = conta.cheio && 'Não cabe mais nenhuma. Apague uma para guardar outra.'
      escolherNova.classList.toggle('principal', !painel) // um âmbar por vez: com um formulário aberto, é o dele
      const partes = [
        imagens.length > 0 && el('h2', {}, conta.texto),
        // Sem nada guardado, só interessa saber se falta ligar um agente.
        uso?.alguem && imagens.length > 0 && el('p', { className: 'nota' }, uso.texto),
        uso && !uso.alguem && el('p', { className: 'catalogo-aviso' }, icone('atencao'), el('span', {}, `${uso.texto} `, temAgentes ? el('a', { href: '#/agentes' }, `Falta ${uso.falta}`) : `Falta ${uso.falta}: peça ao assistente, na conversa com você mesmo no WhatsApp.`)),
        cheioDe && el('p', { className: 'catalogo-aviso' }, icone('atencao'), el('span', {}, cheioDe)),
        imagens.length > 0 && !conta.cheio && escolherNova,
      ].filter(Boolean)
      mantendoFoco(() => topo.replaceChildren(...partes))
    }

    function desenhar() {
      desenharTopo()
      if (!imagens.length) {
        linhas.clear()
        if (corpo.contains(escolherNova)) return // o convite já está ali
        corpo.after(resposta.no) // o erro do arquivo sai junto do botão, que aqui está no convite
        return trocar(corpo, vazio({ titulo: 'Nenhuma imagem guardada', texto: 'Guarde o que os clientes mais pedem, como o cardápio do almoço, a tabela de preços ou o mapa de como chegar. O agente envia a imagem quando a conversa pedir.', acao: escolherNova }))
      }
      const nomes = new Set(imagens.map((i) => i.nome))
      for (const nome of linhas.keys()) if (!nomes.has(nome)) linhas.delete(nome)
      // A linha que não mudou fica: refazer a miniatura baixaria a imagem de novo.
      const itens = imagens.map((imagem) => {
        const linha = linhas.get(imagem.nome) ?? novaLinha()
        linhas.set(imagem.nome, linha)
        linha.mostrar(imagem)
        return linha.no
      })
      const lista = corpo.querySelector('.catalogo') ?? el('ul', { className: 'lista catalogo' })
      if (!lista.isConnected) {
        corpo.before(resposta.no)
        trocar(corpo, buscar, lista)
      }
      if (itens.length !== lista.children.length || itens.some((no, i) => no !== lista.children[i])) mantendoFoco(() => lista.replaceChildren(...itens))
      buscar.hidden = imagens.length < BUSCA_DESDE
      if (buscar.hidden) busca.value = ''
      filtrar()
    }

    function novaLinha() {
      const miolo = el('div')
      const dela = recado()
      const no = el('li', {}, miolo, dela.no)
      let imagem
      let versao = 0
      let quebrada = false
      let miniatura // a mesma a cada redesenho: outra baixaria o arquivo de novo
      let ver
      const url = () => `${caminhoDe(imagem.nome)}/arquivo${versao ? `?v=${versao}` : ''}`
      const editar = botao('Editar', () => vez() && abrirEdicao(linha), { discreto: true })
      const apagar = botao('Apagar', () => vez() && perguntarSeApaga(linha), { discreto: true })
      const linha = {
        no,
        miolo,
        recado: dela,
        url,
        editar,
        apagar,
        get imagem() {
          return imagem
        },
        get miniatura() {
          return miniatura
        },
        get quebrada() {
          return quebrada
        },
        mostrar(nova, { arquivoNovo = false } = {}) {
          if (imagem?.descricao === nova.descricao && !arquivoNovo) return
          imagem = nova
          if (arquivoNovo) linha.tentarDeNovo()
          else linha.desenhar()
        },
        desenhar() {
          editar.setAttribute('aria-label', `Editar ${imagem.nome}`)
          apagar.setAttribute('aria-label', `Apagar ${imagem.nome}`)
          if (!miniatura) {
            miniatura = el('img', { decoding: 'async', width: 80, height: 80, onerror: () => {
              quebrada = true
              if (painel?.linha !== linha) linha.desenhar()
            } })
            fila.pedir(miniatura, url())
            ver = el('button', { type: 'button', className: 'catalogo-miniatura', 'aria-label': `Ver ${imagem.nome} inteira`, onclick: () => verInteira(linha) }, miniatura)
          }
          miniatura.alt = imagem.descricao
          const quadro = quebrada ? el('span', { className: 'catalogo-miniatura' }, icone('atencao')) : ver
          const semArquivo = quebrada && el('p', { className: 'catalogo-aviso' }, el('span', {}, temContato ? 'A imagem não abriu. Se continuar assim, use Editar e escolha o arquivo de novo.' : 'A imagem aparece quando o servidor voltar.'))
          mantendoFoco(() => miolo.replaceChildren(el('div', { className: 'catalogo-imagem' }, quadro, el('div', { className: 'catalogo-texto' }, el('h3', {}, imagem.nome), el('p', {}, imagem.descricao), semArquivo), el('div', { className: 'catalogo-acoes' }, editar, apagar))))
        },
        /** Baixa a imagem de novo: ela mudou, ou não tinha aberto. */
        tentarDeNovo() {
          versao++
          quebrada = false
          miniatura = undefined
          linha.desenhar()
        },
      }
      return linha
    }

    function verInteira({ imagem, url, miniatura }) {
      // Com a medida da miniatura, a janela já abre do tamanho certo.
      const medida = miniatura.naturalWidth ? { width: miniatura.naturalWidth, height: miniatura.naturalHeight } : {}
      const titulo = el('h2', { id: 'imagem-inteira', tabIndex: -1 }, imagem.nome)
      const fechar = botao('Fechar', () => janela.close())
      const janela = el('dialog', { className: 'catalogo-inteira', 'aria-labelledby': 'imagem-inteira', onclose: () => janela.remove(), onclick: (e) => e.target === janela && janela.close() },
        el('div', {}, el('header', {}, titulo, fechar), el('img', { alt: imagem.descricao, ...medida, src: url() }), el('p', { className: 'nota' }, imagem.descricao)))
      raiz.append(janela)
      janela.showModal() // Esc e o gesto de voltar fecham, e o foco volta sozinho à miniatura
      titulo.focus()
    }

    /** Depois de a região estar na página: o leitor de tela não lê a que já nasce com texto. */
    const dizer = (onde, texto) => setTimeout(() => onde.certo(texto), 50)

    // ---- Um painel por vez ----

    /** Dá para abrir outro? Fecha o que está aberto, menos se há texto escrito ou pedido a caminho. */
    function vez() {
      resposta.limpar()
      for (const l of linhas.values()) l.recado.limpar()
      if (!painel) return true
      if (painel.sujo()) return painel.chamar()
      painel.fechar()
      return true
    }
    function abrirPainel(novo) {
      painel = novo
      desenharTopo()
    }
    function fecharPainel() {
      painel = undefined
      desenharTopo()
      if (pendente) atualizarTudo()
    }

    // ---- Escolher o arquivo ----

    let aoEscolher
    /** Abre a escolha de arquivo (no celular, a galeria). O erro sai em `onde`, ao lado de quem pediu. */
    function escolher(faz, onde, aoLer) {
      const aberto = painel
      const ler = async (arquivo) => {
        onde.limpar()
        try {
          const lido = await abrirArquivo(arquivo)
          if (!fechada && painel === aberto) faz(lido) // outro painel pode ter aberto durante a leitura
          return true
        } catch (e) {
          onde.erro(frase(e))
          return false
        }
      }
      aoEscolher = (arquivo) => {
        const leitura = ler(arquivo)
        aoLer?.(leitura)
      }
      seletor.value = '' // escolher o mesmo arquivo de novo também conta
      seletor.click()
    }
    seletor.addEventListener('change', () => seletor.files[0] && aoEscolher(seletor.files[0]))

    // ---- Formulário: o mesmo para imagem nova e para editar ----

    /**
     * `linha`: a que está sendo editada; sem ela, imagem nova. `arquivo`: o escolhido. `textos`: o que já foi escrito. `aviso`: frase acima dos botões.
     * `gravar({ nome, descricao, arquivo })` lança o que deu errado. `trocarNaOutra`: o que fazer com nome repetido.
     */
    function formulario({ linha, arquivo, textos = {}, aviso, gravar, trocarNaOutra, aoFechar }) {
      const antiga = linha?.imagem
      const erros = recado()
      const andamento = el('p', { className: 'catalogo-andamento', role: 'status' })
      const previa = el('img', { className: 'catalogo-previa', alt: arquivo ? 'A imagem escolhida' : antiga.descricao, src: arquivo?.url ?? linha.url() })
      previa.hidden = !arquivo && linha.quebrada
      const peso = el('span', { className: 'nota' }, arquivo && tamanho(arquivo.bytes))
      let leitura // a troca de arquivo em andamento: uma foto que está na nuvem demora a abrir
      const pesar = () => (peso.textContent = arquivo ? tamanho(arquivo.bytes) : '')
      const outra = botao(linha ? 'Trocar a imagem' : 'Escolher outra', () => escolher((novo) => {
        arquivo = novo
        previa.src = novo.url
        previa.alt = 'A imagem escolhida'
        previa.hidden = false
      }, erros, (lendo) => {
        leitura = lendo
        peso.textContent = 'Abrindo…'
        void lendo.then(pesar)
      }), { discreto: true })

      const nome = !linha && campo({
        rotulo: 'Nome',
        ajuda: 'É como o agente chama a imagem. Escreva normalmente: “Cardápio almoço” vira cardapio-almoco.',
        controle: el('input', { type: 'text', value: textos.nome ?? sugerirNome(arquivo.nome), autocomplete: 'off', autocapitalize: 'none', spellcheck: false, required: true }),
      })
      const descricao = campo({
        rotulo: 'Descrição',
        ajuda: 'O agente não vê a imagem: escolhe pelo nome e por este texto. Diga o que ela mostra e quando enviar.',
        controle: el('textarea', { rows: 4, value: textos.descricao ?? antiga?.descricao ?? '', placeholder: 'Cardápio do almoço com preços. Enviar quando perguntarem o que tem hoje.', required: true }),
      })
      const conta = el('span', { className: 'nota catalogo-conta' })
      const contar = () => (conta.textContent = `${limparDescricao(descricao.controle.value).length} de ${MAX_DESCRICAO}`)
      contar()
      descricao.no.append(conta)
      descricao.controle.addEventListener('input', () => {
        contar()
        descricao.erro('')
      })
      const conferirNome = () => {
        const erro = erroDoNome(nome.controle.value, imagens.map((i) => i.nome))
        errarNome(erro)
        return !erro
      }
      const outraImagem = el('div', { className: 'catalogo-outra' })
      function errarNome(erro) {
        nome.erro(erro)
        const repetido = erro && imagens.some((i) => i.nome === nome.controle.value) && nome.controle.value
        outraImagem.replaceChildren(...(repetido ? [botao(`Trocar a imagem de ${repetido}`, () => trocarNaOutra(repetido, arquivo, descricao.controle.value))] : []))
      }
      if (nome) nome.no.append(outraImagem)
      // O teclado do celular põe maiúscula e espaço: a tela arruma em vez de reclamar.
      nome && nome.controle.addEventListener('input', () => errarNome(''))
      nome && nome.controle.addEventListener('change', () => {
        nome.controle.value = ajustarNome(nome.controle.value)
        if (nome.controle.value) conferirNome()
      })

      let enviando = false
      const mudou = () => !linha || !!arquivo || limparDescricao(descricao.controle.value) !== antiga.descricao
      const cancelar = botao('Cancelar', () => enviando || aoFechar())
      const salvar = botao(linha ? 'Salvar' : 'Guardar no catálogo', enviar, { principal: true, ocupado: linha ? 'Salvando…' : 'Guardando…' })
      salvar.type = 'submit' // Enter no nome também guarda

      async function enviar() {
        // Salvar no meio da leitura guardaria a imagem antiga.
        const abriu = await leitura
        leitura = undefined
        if (abriu === false || !no.isConnected) return
        erros.limpar()
        if (!mudou()) return aoFechar()
        const texto = limparDescricao(descricao.controle.value)
        const erroTexto = erroDaDescricao(texto)
        descricao.erro(erroTexto)
        const nomeServe = !nome || conferirNome()
        if (!nomeServe) return nome.controle.focus()
        if (erroTexto) return descricao.controle.focus()
        enviando = true
        for (const c of [nome?.controle, descricao.controle]) if (c) c.readOnly = true
        for (const b of [cancelar, outra]) b.setAttribute('aria-disabled', 'true')
        andamento.replaceChildren(arquivo ? `Enviando ${tamanho(arquivo.bytes)}…` : 'Enviando…', el('span', { className: 'catalogo-barra', 'aria-hidden': 'true' }))
        const demora = setTimeout(() => andamento.firstChild.replaceWith('Ainda enviando. Numa rede lenta pode levar alguns minutos.'), DEMORA_MS)
        try {
          await gravar({ nome: nome ? nome.controle.value : antiga.nome, descricao: texto, arquivo })
        } catch (e) {
          if (fechada) rascunho = comoRascunho() // saiu da tela no meio do envio, e ele falhou
          else if (nome && e.noNome) {
            errarNome(e.message)
            nome.controle.focus()
          } else erros.erro(frase(e))
        } finally {
          clearTimeout(demora)
          enviando = false
          for (const c of [nome?.controle, descricao.controle]) if (c) c.readOnly = false
          for (const b of [cancelar, outra]) b.removeAttribute('aria-disabled')
          andamento.replaceChildren()
        }
      }

      const titulo = el('h2', { tabIndex: -1 }, linha ? ['Editar ', comoEscrito(antiga.nome)] : 'Nova imagem')
      const no = el(
        'form',
        { className: 'quadro catalogo-form', noValidate: true, onsubmit: (e) => e.preventDefault(), onkeydown: (e) => e.key === 'Escape' && !enviando && !mudou() && aoFechar() },
        titulo,
        el('div', { className: 'catalogo-form-imagem' }, previa, el('div', { className: 'catalogo-form-troca' }, outra, peso)),
        el('div', { className: 'catalogo-form-campos' }, nome && nome.no, descricao.no),
        el('div', { className: 'catalogo-form-fim' }, aviso && el('p', { className: 'nota' }, aviso), erros.no, andamento, el('div', { className: 'acoes' }, salvar, cancelar)),
      )
      const comoRascunho = () => ({ editando: antiga?.nome, arquivo, nome: nome ? nome.controle.value : undefined, descricao: descricao.controle.value })
      return {
        no,
        linha,
        sujo: () => enviando || mudou(), // na imagem nova, a escolha do arquivo já é trabalho feito
        fechar: aoFechar,
        /** Outro botão da tela foi tocado com este formulário no meio: leva de volta a ele. */
        chamar() {
          if (!enviando) erros.erro('Salve ou cancele aqui antes de mexer em outra imagem.')
          titulo.focus({ preventScroll: true })
          salvar.scrollIntoView({ block: 'center' }) // a recusa e a saída estão ali
          return false
        },
        rascunho: () => (enviando || !mudou() ? undefined : comoRascunho()),
      }
    }

    // ---- Guardar ----

    const noNome = (texto) => Object.assign(new Recusa(texto), { noNome: true })

    /** Manda ao servidor. O nome repetido é trocado em silêncio lá: quem confere na hora é esta tela. */
    async function mandar({ nome, descricao, base64, arquivoNovo }, conferir) {
      conferir(await api('/api/imagens'))
      try {
        await api('/api/imagens', { corpo: { nome, descricao, base64 }, prazoMs: ENVIO_MS })
      } catch (e) {
        if (/^Catálogo cheio/.test(e.message)) throw new Recusa('O catálogo encheu. Apague uma imagem para guardar outra.')
        // Pode ter chegado e só a resposta se perdido: vale o que está no servidor.
        if (e.status !== 0 || !(await chegou({ nome, descricao, base64, arquivoNovo }).catch(() => false))) throw e
      }
      mudancas++
    }
    async function chegou({ nome, descricao, base64, arquivoNovo }) {
      const lista = await api('/api/imagens')
      if (!lista.some((i) => i.nome === nome && i.descricao === descricao)) return false
      // Trocar só o arquivo não muda a lista: aí quem diz é o próprio arquivo.
      return !arquivoNovo || base64De(await lerComoUrl(await api(`${caminhoDe(nome)}/arquivo`, { como: 'blob', prazoMs: ENVIO_MS }))) === base64
    }

    function novaImagem(arquivo, textos) {
      const form = formulario({
        arquivo,
        textos,
        async gravar({ nome, descricao, arquivo: { url } }) {
          let atuais
          await mandar({ nome, descricao, base64: base64De(url), arquivoNovo: true }, (lista) => {
            atuais = lista
            if (lista.some((i) => i.nome === nome)) {
              imagens = lista
              throw noNome(erroDoNome(nome, [nome]))
            }
            if (contagem(lista.length, teto).cheio) throw new Recusa('O catálogo encheu. Apague uma imagem para guardar outra.')
          })
          if (fechada) return
          busca.value = '' // a imagem nova não pode nascer escondida
          imagens = [...atuais, { nome, descricao }].sort((a, b) => (a.nome < b.nome ? -1 : 1))
          fecharNova()
          // A lista é por nome: a imagem nova pode ter entrado longe daqui.
          const nova = linhas.get(nome)
          dizer(nova.recado, `Salvo. A imagem está no catálogo${uso?.alguem === false ? ', mas nenhum agente está enviando imagens' : ''}.`)
          nova.editar.focus({ preventScroll: true })
          nova.no.scrollIntoView({ block: 'center' })
        },
        trocarNaOutra(outra, novo, descricao) {
          busca.value = ''
          fecharNova()
          const linha = linhas.get(outra)
          const aviso = `Ao salvar, esta imagem entra no lugar da que está lá, e não dá para desfazer.${descricao.trim() ? ` A descrição de hoje também sai: “${linha.imagem.descricao}”` : ''}`
          abrirEdicao(linha, { arquivo: novo, textos: descricao.trim() ? { descricao } : {}, aviso })
        },
        aoFechar: fecharNova,
      })
      lugar.replaceChildren(form.no)
      topo.hidden = true
      corpo.hidden = !imagens.length // o convite do catálogo vazio já foi aceito
      abrirPainel(form)
      focar(lugar)
      risco.scrollIntoView({ block: 'start' }) // o aviso fica à vista na hora de guardar
    }
    function fecharNova() {
      lugar.replaceChildren()
      topo.hidden = corpo.hidden = false
      painel = undefined
      desenhar()
      if (pendente) atualizarTudo()
      if (escolherNova.isConnected) escolherNova.focus({ preventScroll: true })
      else focar(topo)
    }

    function abrirEdicao(linha, comeco) {
      const { nome } = linha.imagem
      const fechar = () => {
        linha.desenhar()
        fecharPainel()
        linha.editar.focus()
      }
      const form = formulario({
        ...comeco,
        linha,
        async gravar({ descricao, arquivo }) {
          const url = arquivo?.url ?? (await lerComoUrl(await api(`${caminhoDe(nome)}/arquivo`, { como: 'blob', prazoMs: ENVIO_MS }).catch((e) => {
            throw e.status === 404 ? new Recusa('O arquivo desta imagem não está mais no servidor. Use Trocar a imagem e salve de novo.') : e
          })))
          await mandar({ nome, descricao, base64: base64De(url), arquivoNovo: !!arquivo }, (lista) => {
            if (!lista.some((i) => i.nome === nome)) throw new Recusa('Esta imagem foi apagada em outro lugar. Cancele e guarde como imagem nova.')
          })
          if (fechada) return
          const nova = { nome, descricao }
          imagens = imagens.map((i) => (i.nome === nome ? nova : i))
          linha.mostrar(nova, { arquivoNovo: !!arquivo })
          fechar()
          linha.recado.certo('Salvo. Vale a partir da próxima resposta.')
        },
        aoFechar: fechar,
      })
      linha.miolo.replaceChildren(form.no)
      abrirPainel(form)
      focar(linha.miolo)
      form.no.scrollIntoView({ block: 'nearest' })
    }

    // ---- Apagar ----

    function perguntarSeApaga(linha) {
      const { nome } = linha.imagem
      let apagando = false
      const fechar = () => {
        linha.desenhar()
        fecharPainel()
        linha.apagar.focus()
      }
      const pergunta = confirmacao({
        titulo: el('span', {}, 'Apagar ', comoEscrito(nome), '?'),
        texto: 'Os agentes deixam de poder enviar esta imagem, e o arquivo sai do servidor. Não dá para desfazer.',
        confirmar: 'Apagar a imagem',
        ocupado: 'Apagando…',
        principal: false,
        async aoConfirmar() {
          apagando = true
          try {
            await api(caminhoDe(nome), { metodo: 'DELETE' }).catch(async (e) => {
              if (e.status === 404) return // outra aba ou o Claude já apagou: é o que o dono queria
              const depois = e.status === 0 && (await api('/api/imagens').catch(() => undefined))
              if (!depois || depois.some((i) => i.nome === nome)) throw e
            })
            if (!fechada) await tirar(linha)
          } catch (e) {
            if (fechada) return
            fechar()
            linha.recado.erro(frase(e))
          } finally {
            apagando = false
          }
        },
        aoCancelar: fechar,
      })
      const lugarDela = el('div', {}, pergunta)
      linha.miolo.append(lugarDela)
      abrirPainel({ linha, sujo: () => apagando, chamar: () => focar(lugarDela) ?? false, fechar })
      focar(lugarDela)
      pergunta.scrollIntoView({ block: 'nearest' })
    }

    async function tirar({ no, imagem: { nome } }) {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        no.classList.add('catalogo-saindo')
        await no.animate([{ blockSize: `${no.offsetHeight}px`, opacity: 1 }, { blockSize: 0, opacity: 0 }], { duration: 200, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }).finished.catch(() => {})
        if (fechada) return
      }
      const posicao = imagens.findIndex((i) => i.nome === nome)
      imagens = imagens.filter((i) => i.nome !== nome)
      mudancas++
      painel = undefined
      desenhar()
      if (pendente) atualizarTudo()
      // No lugar de onde ela saiu: o topo pode estar longe. Com a busca ligada, só vale vizinha à vista.
      const perto = [...imagens.slice(posicao), ...imagens.slice(0, posicao).reverse()]
      const vizinha = perto.map((i) => linhas.get(i.nome)).find((l) => !l.no.hidden)
      dizer(vizinha?.recado ?? resposta, `${nome} foi apagada. Nenhum agente envia mais essa imagem.`)
      if (vizinha) vizinha.editar.focus()
      else if (imagens.length) busca.focus()
      else focar(corpo)
    }

    // ---- Vida da tela ----

    let caiu = false
    ouvir('contato', (tem) => {
      temContato = tem
      for (const l of linhas.values()) if (l.quebrada && l !== painel?.linha) l.desenhar()
      if (!tem || !caiu) return void (caiu = !tem) // a primeira conexão também avisa, e a lista já está a caminho
      caiu = false
      atualizarTudo()
    })
    // O Claude também guarda imagem: na volta à aba, a lista pode ser outra.
    const voltou = () => document.hidden || atualizarTudo()
    document.addEventListener('visibilitychange', voltou)
    void carregar()
    return {
      fechar() {
        fechada = true
        rascunho = painel?.rascunho?.() ?? rascunho // sem formulário aberto, o que já estava guardado continua
        fila.parar()
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
