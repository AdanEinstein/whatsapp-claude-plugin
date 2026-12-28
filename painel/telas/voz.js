// Voz: qual voz os agentes usam nas respostas em áudio, como ela soa e por que não saiu.
// Nos textos, "servidor de voz" é o programa que grava a fala (o VoiceStudio); "servidor" sozinho é o deste painel.
import { api, mudarAjustes } from '../api.js'
import { botao, campo, confirmacao, dados, el, esqueleto, falha, focar, fraseDoErro, icone, opcao, recado, trocar } from '../componentes.js'
import { quando } from '../lib.js'
import { cronometro, explicarFalha, FRASE, linhasDeVoz, MAX_TEXTO, mudancasDoServidor, pedeArquivo, perderiaArquivo, recusaDoArquivo, semCrases, situacaoDaVoz, vozEmUso } from './voz-lib.js'

const VIGIA_MS = 4_000
const LINHAS = 12 // vozes à vista antes de "Mostrar todas"
// Conferir se o servidor de voz está lá leva até 3 s, e listar as vozes, até 60 s; ligá-lo, até 3 minutos.
const PRAZO = { olhar: 75_000, escolher: 140_000, enviar: 15 * 60_000, amostra: (segundos) => (180 + 120 + segundos + 30) * 1_000 }

const GUARDADO = 'painel:voz'
/** O nome da voz em uso, guardado neste aparelho: com o servidor de voz fechado, só o id dela é conhecido. */
const nomeGuardado = (id) => {
  try {
    const voz = JSON.parse(localStorage.getItem(GUARDADO))
    return voz?.id === id ? voz.nome : undefined
  } catch {
    return undefined
  }
}
const guardarNome = ({ id, nome }) => {
  try {
    localStorage.setItem(GUARDADO, JSON.stringify({ id, nome }))
  } catch {
    // navegador sem armazenamento: a tela mostra o id
  }
}
const frase = (e) => semCrases(fraseDoErro(e))

/** Espera longa: o que está acontecendo, o tempo passando e o lugar do que vem. Devolve `{ no, parar() }`. */
function espera(texto, nota, acao) {
  const inicio = Date.now()
  const tempo = el('span', { className: 'voz-tempo', 'aria-hidden': 'true' }, cronometro(0))
  const relogio = setInterval(() => (tempo.textContent = cronometro((Date.now() - inicio) / 1_000)), 1_000)
  const no = el(
    'div',
    { className: 'voz-espera' },
    el('p', { className: 'voz-espera-linha' }, el('span', {}, texto), tempo),
    el('div', { className: 'esqueleto', 'aria-hidden': 'true' }, el('span')),
    el('p', { className: 'nota' }, nota),
    acao,
  )
  return { no, parar: () => clearInterval(relogio) }
}

/** Uma parte da tela: título e conteúdo. */
const parte = (id, titulo, classe, ...conteudo) => el('section', { className: `voz-parte ${classe}`, 'aria-labelledby': id }, el('h2', { id }, titulo), conteudo)

export const tela = {
  rota: 'voz',
  titulo: 'Voz',
  folha: true,
  tarefas: () => [{ ordem: 400, titulo: 'Trocar a voz', texto: 'A voz das respostas em áudio. Dá para ouvir uma amostra.', href: '#/voz' }],
  abrir(raiz, { estado, tarefas, ouvir }) {
    let geral = estado
    let voz // o que o servidor contou da voz por último
    let ajustes // { url, urlPadrao, padrao, temChave, segundos }; indefinido enquanto não chegou
    let pedido = 0 // número da última leitura ou gravação: resposta de uma anterior é velha
    let ocupada = 0 // envios e amostras em curso
    let fechada = false
    let vigia
    let relogioDaPausa
    const esperas = []
    const dito = el('p', { className: 'so-leitor', role: 'status' }) // o que o leitor de tela ouve durante uma espera longa

    // ---- As partes fixas: nascem uma vez, e cada atualização só mexe no que mudou ----

    const titulo = el('h2')
    const texto = el('p', { 'aria-live': 'polite' })
    const motivo = el('div')
    const lugarDaAcao = el('div', { className: 'acoes' })
    const respostaDaSituacao = recado()
    const situacao = el('div', { className: 'bloco voz-situacao' }, titulo, texto, motivo, lugarDaAcao, respostaDaSituacao.no)

    const opcoes = el('div', { className: 'voz-opcoes', role: 'radiogroup', 'aria-labelledby': 'voz-escolher' })
    const busca = campo({ rotulo: 'Procurar pelo nome', controle: el('input', { type: 'search', autocomplete: 'off', oninput: () => mostrarLista() }) })
    const contagem = el('p', { className: 'nota', role: 'status' })
    const todas = botao('Mostrar todas', () => {
      limite = Infinity
      mostrarLista()
      radios()[LINHAS]?.focus() // o botão some; o foco segue para a primeira voz nova
    }, { discreto: true })
    const lugarDaEscolha = el('div')
    const respostaDaEscolha = recado()
    const escolher = parte('voz-escolher', 'Escolha a voz', 'voz-escolher', busca.no, opcoes, contagem, todas, lugarDaEscolha, respostaDaEscolha.no)
    escolher.hidden = true

    const fala = campo({ rotulo: 'Frase da amostra', ajuda: `Até ${MAX_TEXTO} caracteres.`, controle: el('textarea', { rows: 3, maxLength: MAX_TEXTO, value: FRASE, placeholder: FRASE }) })
    const pedirAmostra = botao('Ouvir amostra', gravarAmostra, { ocupado: 'Gravando…' })
    const lugarDaAmostra = el('div')
    const respostaDaAmostra = recado()
    const amostra = parte('voz-ouvir', 'Ouça como fica', 'voz-amostra', fala.no, el('div', { className: 'acoes' }, pedirAmostra), lugarDaAmostra, respostaDaAmostra.no)

    let enviando = false
    const arquivo = el('input', { type: 'file', hidden: true, onchange: () => void enviar() })
    // Celular pode apagar na lista o arquivo de extensão que não conhece: lá, quem confere é só a tela.
    if (!matchMedia('(pointer: coarse)').matches) arquivo.accept = '.ovsvoice,.omnivoice'
    const pedirArquivo = botao('Enviar arquivo de voz', () => arquivo.click())
    const lugarDoEnvio = el('div')
    const respostaDoEnvio = recado()
    const envio = parte(
      'voz-enviar',
      'Traga uma voz nova',
      'voz-envio',
      el('p', { className: 'nota' }, 'No VoiceStudio, exporte a voz com "Include voice clip" marcado e envie aqui o arquivo .ovsvoice. Ele leva a gravação da sua voz: guarde-o como uma senha.'),
      el('div', { className: 'acoes' }, pedirArquivo, arquivo),
      lugarDoEnvio,
      respostaDoEnvio.no,
    )

    const lugarDaFalha = el('div')
    const falhaAnterior = parte('voz-falha', 'Última falha', '', lugarDaFalha)
    const lugarDoServidor = el('div')
    const respostaDoServidor = recado()
    const servidor = parte('voz-servidor', 'Servidor de voz', '', lugarDoServidor, respostaDoServidor.no)
    const temAgentes = tarefas(estado).some((t) => String(t.href).startsWith('#/agentes'))
    const uso = parte(
      'voz-uso',
      'Quando sai em áudio',
      '',
      el('p', {}, 'Quem manda áudio recebe áudio, e quem escreve recebe texto. Resposta com mais de 500 caracteres sai sempre em texto.'),
      el('p', { className: 'nota' }, 'Para um agente fazer diferente, escreva isso nas instruções dele. ', temAgentes && el('a', { href: '#/agentes' }, 'Ver os agentes')),
    )

    // ---- Ler do servidor ----

    async function carregar() {
      const este = ++pedido
      const novo = await api('/api/voz', { prazoMs: PRAZO.olhar })
      if (este === pedido && !fechada) receber(novo)
    }
    /** Com a tela já de pé, falta de contato é assunto da faixa da página. */
    const olhar = () => carregar().catch(() => {})

    const lerAjustes = async () => guardarAjustes(await api('/api/ajustes'))
    function guardarAjustes(lista) {
      const de = (chave) => lista.find((a) => a.chave === chave)
      ajustes = { url: de('ttsUrl').valor, urlPadrao: de('ttsUrl').padrao, padrao: de('ttsUrl').origem === 'padrao', temChave: de('ttsApiKey').definido, segundos: de('ttsTimeoutSeconds').valor }
    }

    function receber(novo) {
      voz = novo
      const emUso = vozEmUso(voz.vozes, voz.vozAtual)
      if (emUso) guardarNome({ id: voz.vozAtual, nome: emUso.nome })
      mostrarSituacao()
      mostrarLista()
      mostrarFalha()
      amostra.hidden = !voz.ligada
      if (!voz.ligada && som) calar()
      if (avisoDaPausa && voz.pausadaAte <= Date.now()) {
        avisoDaPausa = false
        respostaDaAmostra.limpar()
      }
      vigiar(VIGIA_MS)
      clearTimeout(relogioDaPausa)
      const falta = voz.pausadaAte - Date.now()
      if (falta > 0) relogioDaPausa = setTimeout(olhar, falta + 500)
    }
    /** A pausa era por causa do arquivo da voz anterior, e a voz já é outra: a pausa perdeu o motivo. */
    async function despausar() {
      if (voz.pausadaAte <= Date.now() || !voz.ligada || !pedeArquivo(voz.ultimaFalha)) return
      const este = ++pedido
      const novo = await api('/api/voz/tentar', { metodo: 'POST', prazoMs: PRAZO.olhar }).catch(() => undefined)
      if (novo && este === pedido && !fechada) receber(novo)
    }
    /** Olha de novo só enquanto algo está para mudar: perguntar sempre manteria o VoiceStudio acordado à toa. */
    function vigiar(ms) {
      clearTimeout(vigia)
      if (voz.ligando || (ocupada && !voz.alcancavel)) vigia = setTimeout(() => (document.hidden ? vigiar(ms) : void olhar()), ms)
    }

    /** `undefined`: a tela só sabe o id, que não diz nada a ninguém. */
    const nomeEmUso = () => vozEmUso(voz.vozes, voz.vozAtual)?.nome ?? nomeGuardado(voz.vozAtual)

    // ---- Situação e última falha ----

    const tentar = botao('Tentar de novo agora', async () => {
      respostaDaSituacao.limpar()
      const este = ++pedido
      try {
        const novo = await api('/api/voz/tentar', { metodo: 'POST', prazoMs: PRAZO.olhar })
        if (este === pedido && !fechada) receber(novo)
        respostaDaSituacao.certo('A voz saiu da pausa. A próxima resposta em áudio tenta de novo.')
      } catch (e) {
        respostaDaSituacao.erro(frase(e))
      }
    }, { ocupado: 'Tirando da pausa…' })
    const conferir = botao('Conferir de novo', async () => {
      respostaDaSituacao.limpar()
      const antes = situacaoAntes
      try {
        await carregar()
        if (situacaoAntes !== antes) return // a situação nova já diz o que é
        if (!voz.alcancavel) respostaDaSituacao.erro('O servidor de voz continua sem responder.')
        else if (!voz.vozes) respostaDaSituacao.erro('O servidor de voz respondeu com o mesmo erro.')
      } catch (e) {
        respostaDaSituacao.erro(frase(e))
      }
    }, { ocupado: 'Conferindo…' })

    const irAoServidor = botao('Mudar endereço ou chave', () => {
      if (!ajustes) return servidor.scrollIntoView({ block: 'start' })
      if (!formulario) editarServidor()
      lugarDoServidor.querySelector('input').focus()
    })

    const enviarOutro = botao('Enviar outro arquivo', () => enviando || arquivo.click())

    let ambar
    let formulario = false // com o formulário do servidor de voz aberto, a lâmpada é do botão dele
    function acender() {
      for (const [nome, no] of [['tentar', tentar], ['amostra', pedirAmostra], ['enviar', pedirArquivo], ['outro', enviarOutro], ['endereco', irAoServidor]]) no.classList.toggle('principal', ambar === nome && !formulario)
    }

    let situacaoAntes = ''
    function mostrarSituacao() {
      const s = situacaoDaVoz(voz, { fuso: geral.fuso, nome: nomeEmUso() })
      const falhou = s.chave === 'pausa' && voz.ultimaFalha
      ambar = s.ambar
      acender()
      const agora = JSON.stringify([s, falhou])
      if (agora === situacaoAntes) return
      situacaoAntes = agora
      titulo.replaceChildren(...(s.pede ? [icone('atencao')] : []), s.titulo)
      texto.textContent = semCrases(s.texto)
      trocar(motivo, falhou && detalhar(falhou))
      const acoes = [s.ambar === 'outro' && enviarOutro, s.ambar === 'endereco' && irAoServidor, s.chave === 'pausa' && tentar, s.conferir && conferir, s.endereco && s.ambar !== 'endereco' && irAoServidor].filter(Boolean)
      if (acoes.length !== lugarDaAcao.children.length || acoes.some((no, i) => no !== lugarDaAcao.children[i])) trocar(lugarDaAcao, acoes)
    }

    const detalhar = (falhou) => {
      const { texto, erro } = explicarFalha(falhou)
      return el('div', { className: 'voz-motivo' }, el('p', {}, texto), el('details', {}, el('summary', {}, 'Erro completo'), el('p', { className: 'nota' }, erro)))
    }
    let falhaAntes = ''
    function mostrarFalha() {
      // Durante a pausa ela já está no alto da tela.
      const falhou = voz.ligada && voz.pausadaAte > Date.now() ? null : voz.ultimaFalha
      falhaAnterior.hidden = !falhou
      const agora = JSON.stringify([falhou, voz.pausadaAte > Date.now()])
      if (agora === falhaAntes) return
      falhaAntes = agora
      trocar(lugarDaFalha, falhou && [el('p', { className: 'nota' }, `Foi ${quando(falhou.quando, geral.fuso)}, e aquela resposta saiu em texto.${voz.pausadaAte > Date.now() ? '' : ' A pausa já acabou.'}`), detalhar(falhou)])
    }

    // ---- Escolher ----

    let limite = LINHAS
    let linhasAntes = ''
    let primeira // a voz em uso quando a lista apareceu: fica na frente, e a lista não pula a cada escolha
    let fora // com o servidor de voz fechado, a voz que estava em uso: dá para voltar a ela
    const radios = () => [...opcoes.querySelectorAll('input')]

    function mostrarLista() {
      const atual = vozEmUso(voz.vozes, voz.vozAtual)?.id ?? voz.vozAtual
      const emUso = nomeEmUso() ? { nome: nomeEmUso(), detalhe: '' } : voz.arquivo ? { nome: 'Voz do arquivo enviado', detalhe: '' } : { nome: 'Voz em uso', detalhe: atual }
      if (!voz.vozes && atual) fora = { id: atual, ...emUso }
      const vozes = voz.vozes ?? (fora ? [fora] : [])
      primeira ??= atual || undefined
      const muitas = vozes.length > LINHAS
      const procura = muitas ? busca.controle.value.trim() : ''
      const { linhas, total } = linhasDeVoz(vozes, { primeira, busca: procura, limite })
      // Arquivo que o servidor de voz não tem ainda não está na lista, mas é a voz em uso.
      const valor = atual || 'arquivo'
      if (voz.arquivo && !vozes.some((v) => v.id === atual)) linhas.unshift({ id: valor, ...emUso })
      else if (!voz.vozes && fora) linhas[0] = fora
      // Só "Nenhuma" não é escolha. Depois de aparecer, a lista fica: o recado dela é lido ali.
      escolher.hidden &&= !vozes.length && !voz.ligada
      if (!procura) linhas.push({ id: '', nome: 'Nenhuma, só texto', detalhe: '' })
      busca.no.hidden = !muitas
      contagem.textContent = !muitas ? '' : total ? `${Math.min(total, limite)} de ${vozes.length} vozes` : 'Nenhuma voz com esse nome.'
      todas.hidden = total <= limite

      const agora = JSON.stringify(linhas)
      if (agora !== linhasAntes) {
        linhasAntes = agora
        const comFoco = opcoes.contains(document.activeElement) && document.activeElement.value
        opcoes.replaceChildren(...linhas.map(linhaDaVoz))
        if (comFoco !== false) (radios().find((r) => r.value === comFoco) ?? radios()[0])?.focus()
      }
      if (!gravando) for (const r of radios()) r.checked = r.value === (voz.ligada ? valor : '')
    }
    function linhaDaVoz(v) {
      const rotulo = el('span', { className: 'voz-linha' }, el('span', { className: 'voz-nome' }, v.nome, v.detalhe && el('span', { className: 'voz-detalhe' }, v.detalhe)), el('span', { className: 'voz-marca', 'aria-hidden': 'true' }))
      const { no, controle } = opcao({ tipo: 'radio', nome: 'voz', rotulo, aoMudar: () => void escolherVoz(v) })
      controle.value = v.id
      return no
    }
    /** "Salvando…" e "Salvo" na própria linha: em lista longa, o recado de baixo fica fora da tela. */
    const marcar = (id, texto) => {
      for (const r of radios()) r.closest('label').querySelector('.voz-marca').textContent = r.value === id ? texto : ''
    }

    // A seta do teclado passa por várias vozes: uma gravação por vez, e só a última escolha importa.
    let querida
    let gravando = false
    function escolherVoz(v) {
      respostaDaEscolha.limpar()
      if (v.id === 'arquivo') {
        // Só mostra a voz em uso: não é um id que o servidor conheça, e nunca sai daqui.
        lugarDaEscolha.replaceChildren()
        return mostrarLista()
      }
      // Voz de arquivo que ainda não entrou no servidor de voz só volta com outro envio: pergunta antes.
      if (!gravando && perderiaArquivo(voz)) return perguntarAntes(v)
      querida = v
      if (!gravando) void gravarEscolha()
    }
    function perguntarAntes(v) {
      const fechar = () => {
        lugarDaEscolha.replaceChildren()
        mostrarLista()
        radios().find((r) => r.checked)?.focus()
      }
      mostrarLista() // a marca volta para a voz em uso até a resposta
      const pergunta = confirmacao({
        titulo: 'Parar de usar a voz do arquivo?',
        texto: 'O servidor de voz não tem essa voz agora. Para usá-la de novo, você vai precisar enviar o arquivo outra vez.',
        confirmar: 'Parar de usar',
        ocupado: 'Salvando…',
        principal: false,
        aoConfirmar: async () => {
          querida = v
          await gravarEscolha()
          fechar()
        },
        aoCancelar: fechar,
      })
      lugarDaEscolha.replaceChildren(pergunta)
      focar(pergunta)
      pergunta.scrollIntoView({ block: 'nearest' })
    }
    async function gravarEscolha() {
      gravando = true
      let novo
      let esta
      let este
      let erro
      try {
        while (querida) {
          esta = querida
          querida = undefined
          este = ++pedido
          const demora = setTimeout(marcar, 150, esta.id, 'Salvando…')
          novo = await api('/api/voz', { metodo: 'PUT', corpo: { voz: esta.id }, prazoMs: PRAZO.escolher }).finally(() => clearTimeout(demora))
        }
      } catch (e) {
        erro = e
        querida = undefined
      }
      gravando = false
      if (fechada) return
      if (erro) {
        respostaDaEscolha.erro(frase(erro))
        respostaDaEscolha.no.scrollIntoView({ block: 'nearest' })
        marcar()
        mostrarLista()
        return olhar() // só a resposta pode ter se perdido: vale o que o servidor disser agora
      }
      const conhecida = voz.vozes?.some((v) => v.id === esta.id) // sem a lista, o nome da linha pode ser só um rótulo
      if (conhecida) guardarNome(esta)
      if (este === pedido) receber(novo)
      else await olhar()
      await despausar()
      marcar(esta.id, 'Salvo')
      if (conhecida) respostaDaEscolha.certo(`Salvo. A próxima resposta em áudio sai com "${esta.nome}".`)
      else if (esta.id) respostaDaEscolha.certo('Salvo. A voz de antes voltou a valer.')
      else respostaDaEscolha.certo('Salvo. As respostas saem só em texto.')
    }

    // ---- Enviar um arquivo ----

    async function enviar() {
      const [escolhido] = arquivo.files
      arquivo.value = '' // o mesmo arquivo, escolhido de novo, também conta
      if (!escolhido || enviando) return
      respostaDoEnvio.limpar()
      const recusa = recusaDoArquivo(escolhido)
      if (recusa) {
        respostaDoEnvio.erro(recusa)
        return respostaDoEnvio.no.scrollIntoView({ block: 'nearest' })
      }
      // Arquivo que está só na nuvem do celular falha aqui, e não como falta de contato.
      if (!(await escolhido.slice(0, 1).arrayBuffer().catch(() => undefined))) return respostaDoEnvio.erro('Este aparelho não conseguiu ler o arquivo. Baixe-o para o aparelho e envie de novo.')
      enviando = true
      ocupada++
      for (const no of [pedirArquivo, enviarOutro]) no.setAttribute('aria-disabled', 'true')
      const antes = voz.arquivo
      const aviso = espera(`Enviando ${escolhido.name}`, 'Deixe esta tela aberta. Se o VoiceStudio estiver fechado, ligá-lo leva até 3 minutos.')
      esperas.push(aviso)
      lugarDoEnvio.replaceChildren(aviso.no)
      lugarDoEnvio.scrollIntoView({ block: 'nearest' }) // o pedido pode ter vindo do alto da tela
      dito.textContent = `Enviando ${escolhido.name}`
      vigiar(1_000)
      let erro
      try {
        await api(`/api/voz/arquivo?nome=${encodeURIComponent(escolhido.name)}`, { corpo: escolhido, prazoMs: PRAZO.enviar })
      } catch (e) {
        erro = e
      }
      aviso.parar()
      if (fechada) return
      primeira = undefined // a voz nova vai para a frente da lista
      const leu = await carregar().then(() => true, () => false)
      if (!erro) await despausar()
      dito.textContent = ''
      enviando = false
      ocupada--
      lugarDoEnvio.replaceChildren()
      for (const no of [pedirArquivo, enviarOutro]) no.removeAttribute('aria-disabled')
      const valeu = voz.arquivo && voz.arquivo !== antes && voz.vozAtual
      if (!erro) respostaDoEnvio.certo(leu && nomeEmUso() ? `Pronto. "${nomeEmUso()}" já é a voz das respostas em áudio.` : 'Pronto. A voz do arquivo já é a das respostas em áudio.')
      else if (erro.status === 0 && valeu) respostaDoEnvio.certo('A resposta do servidor se perdeu, mas a voz nova já está em uso.')
      else respostaDoEnvio.erro(`${frase(erro)}${voz.ligada && erro.status ? ' A voz de antes continua em uso.' : ''}`)
    }

    // ---- Ouvir ----

    let som // endereço do áudio na memória do navegador
    let avisoDaPausa = false // o recado da amostra fala da pausa, e some com ela
    const soltarSom = () => {
      if (som) URL.revokeObjectURL(som)
      som = undefined
    }
    function calar() {
      lugarDaAmostra.querySelector('audio').pause()
      lugarDaAmostra.replaceChildren()
      soltarSom()
    }
    /** Só termina quando o servidor de voz termina, mesmo que o dono desista: até lá ele recusaria outra amostra. */
    async function gravarAmostra() {
      respostaDaAmostra.limpar()
      soltarSom()
      let desistiu = false
      ocupada++
      const desistir = botao('Parar de esperar', () => {
        desistiu = true
        aviso.parar()
        pedirAmostra.focus()
        const nota = 'O servidor de voz ainda termina esta gravação antes de aceitar outra.'
        lugarDaAmostra.replaceChildren(el('p', { className: 'nota voz-depois' }, nota))
        dito.textContent = nota
      }, { discreto: true })
      const aviso = espera('Gravando a amostra', 'Deixe esta tela aberta. Sem placa de vídeo, uma frase leva minutos.', desistir)
      esperas.push(aviso)
      lugarDaAmostra.replaceChildren(aviso.no)
      dito.textContent = 'Gravando a amostra'
      vigiar(1_000)
      const nome = nomeEmUso()
      let gravacao
      let erro
      try {
        gravacao = await api('/api/voz/amostra', { corpo: { texto: fala.controle.value.trim() }, como: 'blob', prazoMs: PRAZO.amostra(ajustes?.segundos ?? 300) })
      } catch (e) {
        erro = e
      }
      aviso.parar()
      ocupada--
      if (fechada) return
      dito.textContent = ''
      lugarDaAmostra.replaceChildren()
      if (desistiu) respostaDaAmostra.certo('A gravação anterior terminou. Já dá para pedir outra.')
      else if (erro) respostaDaAmostra.erro(frase(erro))
      // Desligou a voz enquanto gravava: não há onde tocar.
      else if (voz.ligada) tocar(gravacao, `Amostra com ${nome ? `"${nome}"` : 'a voz em uso'}`)
      void olhar()
    }
    function tocar(gravacao, legenda) {
      som = URL.createObjectURL(gravacao)
      const tocador = el('audio', { controls: true, src: som, 'aria-label': legenda })
      lugarDaAmostra.replaceChildren(el('figure', { className: 'voz-som' }, tocador, el('figcaption', { className: 'nota' }, `${legenda}. É assim que o contato vai ouvir.`)))
      dito.textContent = `${legenda} pronta.`
      avisoDaPausa = voz.pausadaAte > Date.now()
      if (avisoDaPausa) respostaDaAmostra.certo('A amostra saiu, mas a voz dos agentes continua em pausa. Use "Tentar de novo agora", no alto da tela.')
      // Nem todo navegador deixa tocar tanto tempo depois do toque no botão; o controle continua ali.
      tocador.play().catch(() => {})
    }

    // ---- Servidor de voz ----

    const mudar = botao('Mudar endereço ou chave', editarServidor)
    const relerAjustes = botao('Tentar de novo', async () => {
      respostaDoServidor.limpar()
      try {
        await lerAjustes()
        mostrarServidor()
      } catch (e) {
        respostaDoServidor.erro(frase(e))
      }
    }, { ocupado: 'Tentando…' })

    function mostrarServidor() {
      formulario = false
      acender()
      trocar(
        lugarDoServidor,
        ajustes
          ? [dados([['Endereço', `${ajustes.url}${ajustes.padrao ? ' (na máquina do servidor)' : ''}`], ['Chave', ajustes.temChave ? 'Definida' : 'Não definida']]), el('div', { className: 'acoes' }, mudar)]
          : [el('p', {}, 'Não deu para ler o endereço e a chave.'), el('div', { className: 'acoes' }, relerAjustes)],
      )
    }

    function editarServidor() {
      respostaDoServidor.limpar()
      formulario = true
      acender()
      const { url, urlPadrao, padrao, temChave } = ajustes
      const endereco = campo({
        rotulo: 'Endereço',
        ajuda: 'Vazio, vale o VoiceStudio da máquina do servidor.',
        controle: el('input', { type: 'text', inputMode: 'url', autocapitalize: 'none', autocomplete: 'off', spellcheck: false, value: padrao ? '' : url, placeholder: urlPadrao }),
      })
      const chave = campo({
        rotulo: temChave ? 'Chave nova' : 'Chave',
        ajuda: temChave ? 'Já há uma chave definida, que não aparece aqui. Vazio, ela continua.' : 'Só se o servidor de voz pedir. Depois de salva, ela não aparece mais.',
        controle: el('input', { type: 'password', autocomplete: 'off', maxLength: 500 }),
      })
      const apagar = opcao({ rotulo: 'Apagar a chave guardada' })
      const lugar = el('div')
      const sair = () => {
        mostrarServidor()
        mudar.focus()
      }
      const salvar = botao('Salvar', async () => {
        endereco.erro('')
        chave.erro('')
        respostaDoServidor.limpar()
        const { mudancas, campo: errado, erro } = mudancasDoServidor({ atual: url, urlPadrao, padrao, digitado: endereco.controle.value, chave: chave.controle.value, apagarChave: apagar.controle.checked, temChave, arquivo: voz.arquivo })
        if (erro) {
          const onde = errado === 'chave' ? chave : endereco
          onde.erro(erro)
          return onde.controle.focus()
        }
        if (!Object.keys(mudancas).length) return sair()
        await gravar(mudancas)
      }, { principal: true, ocupado: 'Salvando…' })
      salvar.type = 'submit' // Enter em qualquer campo salva
      const acoes = el('div', { className: 'acoes' }, salvar, botao('Cancelar', sair))
      /** Durante a pergunta os campos não mudam: o que se confirma é o que foi mandado. */
      const travar = (sim) => {
        endereco.controle.readOnly = chave.controle.readOnly = apagar.controle.disabled = sim
      }
      const voltarAosCampos = () => {
        travar(false)
        lugar.replaceChildren()
        acoes.hidden = false
        endereco.controle.focus()
      }

      async function gravar(mudancas) {
        try {
          // Se afrouxa uma trava, o servidor pergunta: `perguntar` abre a pergunta, e quem conclui é a confirmação.
          const lista = await mudarAjustes(api, mudancas, perguntar)
          if (lista) await concluir(lista)
        } catch (e) {
          respostaDoServidor.erro(frase(e))
        }
      }
      async function concluir(lista) {
        guardarAjustes(lista)
        if (fechada) return
        sair()
        respostaDoServidor.certo('Salvo. Já está valendo.')
        await olhar()
      }
      function perguntar(risco, repetir) {
        const aoConfirmar = async () => {
          let lista
          try {
            lista = await repetir()
          } catch (e) {
            voltarAosCampos()
            return respostaDoServidor.erro(frase(e))
          }
          await concluir(lista)
        }
        const pergunta = confirmacao({ titulo: 'Trocar o servidor de voz?', texto: risco, confirmar: 'Trocar servidor', ocupado: 'Trocando…', aoConfirmar, aoCancelar: voltarAosCampos })
        acoes.hidden = true
        travar(true)
        lugar.replaceChildren(pergunta)
        focar(pergunta)
        pergunta.scrollIntoView({ block: 'nearest' })
      }

      lugarDoServidor.replaceChildren(
        el(
          'form',
          { className: 'voz-formulario', noValidate: true, onsubmit: (e) => e.preventDefault() },
          endereco.no,
          chave.no,
          temChave && apagar.no,
          acoes,
          lugar,
        ),
      )
      endereco.controle.focus()
    }

    // ---- Abrir ----

    const corpo = el('div', {}, esqueleto(4))
    raiz.append(corpo)
    async function comecar() {
      try {
        // Sem os ajustes, o resto da tela ainda serve.
        await Promise.all([carregar(), lerAjustes().catch(() => {})])
      } catch (e) {
        if (!fechada) trocar(corpo, falha(e, comecar))
        return
      }
      if (fechada) return
      trocar(corpo, dito, situacao, el('div', { className: 'voz-partes' }, escolher, amostra, envio), el('div', { className: 'voz-fim' }, falhaAnterior, uso, servidor))
      mostrarServidor()
    }
    void comecar()

    const voltou = () => document.hidden || !voz || void olhar()
    document.addEventListener('visibilitychange', voltou)
    let caiu = false
    ouvir('contato', (tem) => {
      if (tem && caiu && voz) void olhar()
      caiu = !tem
    })
    return {
      atualizar: (novo) => void (geral = novo),
      fechar() {
        fechada = true
        clearTimeout(vigia)
        clearTimeout(relogioDaPausa)
        for (const e of esperas) e.parar()
        soltarSom()
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
