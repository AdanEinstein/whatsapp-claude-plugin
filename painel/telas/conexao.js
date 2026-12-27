// Conexão com o WhatsApp: o QR ao vivo, o que houve quando caiu e como voltar.
import { api } from '../api.js'
import { botao, dados, el, esqueleto, recado, trocar } from '../componentes.js'
import { codigoDaQueda, formatarConta, motivoDaQueda, proximaTentativa, quando, situacaoDaConexao } from '../lib.js'

// O servidor mostra alguns QR e, se ninguém lê, para. A tela pede outra leva sozinha, com limite: conta parada no
// QR por horas é tráfego à toa com o WhatsApp.
const LEVAS = 5
const DEMORA_MS = 20_000
const RESPOSTA_MS = 3_000 // do pedido de QR até o servidor dizer que começou

const PASSOS = ['Abra o WhatsApp no celular.', 'Toque em Dispositivos conectados e depois em Conectar dispositivo.', 'Aponte a câmera para o QR code desta tela.']

export const tela = {
  rota: 'conexao',
  titulo: 'Conexão',
  folha: true,
  tarefas({ conexao }) {
    const s = situacaoDaConexao(conexao)
    return s.chave === 'conectado' ? [] : [{ ordem: 0, titulo: s.tarefa, texto: s.resumo, href: '#/conexao', pede: s.pede }]
  },
  abrir(raiz, { estado, contato, ouvir }) {
    const titulo = el('h2')
    const texto = el('p', { 'aria-live': 'polite' })
    const corpo = el('div', { className: 'conexao-corpo' })
    const resposta = recado()
    raiz.append(el('div', { className: 'bloco' }, titulo, texto), corpo, resposta.no)

    const imagem = el('img', { className: 'qr', alt: 'QR code para ler com o WhatsApp do celular', width: 288, height: 288 })
    let atual = estado
    let temContato = contato
    let temQr = false
    let querQr = false // o dono quer ler um QR nesta visita
    let pedido = 0 // pedido de QR a caminho, ou aceito e que o servidor ainda não mostrou ter começado
    let prazo
    let pedidos = 0
    let fechada = false
    let levas = 0
    let recemConectado = false // conectou com esta tela aberta
    let chaveDoRecado // situação de quando o dono clicou: noutra, o recado é velho
    let demora
    let antes = ''

    const encerrarPedido = () => {
      clearTimeout(prazo)
      pedido = 0
    }

    async function parear() {
      querQr = true
      resposta.limpar()
      encerrarPedido()
      const este = (pedido = ++pedidos)
      atualizar(atual) // o esqueleto já responde ao clique
      try {
        await api('/api/conexao/parear', { metodo: 'POST' })
        if (pedido !== este || fechada) return // o servidor já mostrou que começou
        prazo = setTimeout(() => {
          pedido = 0
          atualizar(atual)
        }, RESPOSTA_MS)
      } catch (e) {
        if (fechada || pedido !== este) return // só a resposta se perdeu: o servidor já começou
        querQr = false
        encerrarPedido()
        atualizar(atual)
        chaveDoRecado = situacaoDaConexao(atual.conexao).chave
        resposta.erro(e)
      }
    }
    const pedirQr = () => {
      levas = 0
      void parear()
    }

    async function retomar() {
      const s = situacaoDaConexao(atual.conexao)
      chaveDoRecado = s.chave
      recemConectado = false
      resposta.limpar()
      try {
        const { conectado } = await api('/api/conexao/retomar', { metodo: 'POST' })
        // A situação pode ter mudado durante a espera: o recado é sobre a de agora.
        const agora = situacaoDaConexao(atual.conexao)
        if (conectado || agora.chave === 'conectado') return
        // "Conectando" é passagem: o evento que falta traz a situação de antes, e o recado continua valendo.
        if (agora.semSucesso) chaveDoRecado = agora.chave
        resposta.erro(agora.semSucesso ?? s.semSucesso)
      } catch (e) {
        resposta.erro(e)
      }
    }

    /** A leva de QR acabou sem leitura: pede outra, se alguém está olhando. */
    function renovar() {
      if (!querQr || pedido || !temContato || document.hidden || levas >= LEVAS) return
      levas++
      void parear()
    }

    function desenharQr(s) {
      const correndo = s.chave === 'qr' || s.chave === 'preparando'
      const esgotou = querQr && !correndo && !pedido && levas >= LEVAS
      const pronto = s.chave === 'qr' && temQr && temContato
      let quadro
      let nota
      if (!temContato) [quadro, nota] = [esqueleto(1), 'O código volta quando o servidor responder.']
      else if (pronto) [quadro, nota] = [imagem, 'O código se renova sozinho.']
      else if (correndo || (querQr && !esgotou)) quadro = esqueleto(1)
      else [quadro, nota] = [botao(esgotou ? 'Mostrar outro QR code' : 'Mostrar o QR code', pedirQr, { principal: true }), esgotou && 'Ninguém leu o código, e a tela parou de pedir outro.']
      return el(
        'div',
        { className: 'parear' },
        !pronto && el('p', { className: 'so-estreito' }, 'Vai ler com este celular? Ele não consegue ler a própria tela. Abra o painel no computador: lá você entra com outro link, criado no terminal da máquina do servidor com o subcomando "painel".'),
        el('div', { className: 'parear-qr' }, quadro, nota && el('p', { className: 'nota' }, nota), pronto && el('p', { className: 'nota so-estreito' }, 'Leia com outro aparelho: este não consegue ler a própria tela.')),
        el('ol', { className: 'passos' }, PASSOS.map((p) => el('li', {}, p))),
      )
    }

    function desenhar(s) {
      const { conexao, fuso } = atual
      if (s.acao === 'parear') return [desenharQr(s)]
      if (s.chave === 'conectado')
        return [
          recemConectado && el('p', { className: 'pronto' }, 'O servidor já recebe as mensagens desta conta. ', el('a', { href: '#/inicio' }, 'Ver o que dá para fazer')),
          dados([['Conta', formatarConta(conexao.conta)], ['Conectado desde', quando(conexao.conectadoDesde, fuso)]]),
          el('p', { className: 'nota' }, 'Para desconectar, abra Dispositivos conectados no celular e remova o aparelho que o servidor usa.'),
        ]
      if (!s.acao) return []
      const caiu = s.chave === 'queda'
      return [
        dados([
          ['Motivo', caiu && motivoDaQueda(conexao.ultimoErro)],
          ['Código para suporte', caiu && codigoDaQueda(conexao.ultimoErro)],
          ['Fora do ar desde', quando(conexao.foraDesde, fuso)],
          ['Próxima tentativa', !conexao.parado && proximaTentativa(conexao.proximaTentativa, fuso)],
        ]),
        el('div', { className: 'acoes' }, botao(s.rotulo, retomar, { principal: s.pede, ocupado: 'Conectando…' })),
      ]
    }

    function atualizar(novo) {
      atual = novo
      const s = situacaoDaConexao(novo.conexao)
      if (novo.conexao.status !== 'desconectado') encerrarPedido()
      if (s.chave === 'qr' || s.chave === 'preparando') querQr = true
      if (s.chave === 'conectado') {
        recemConectado ||= querQr
        querQr = false
      }
      if (s.chave !== chaveDoRecado && s.chave !== 'conectando') resposta.limpar()
      const agora = JSON.stringify([novo.conexao, temQr, querQr, !!pedido, temContato, levas >= LEVAS])
      if (agora !== antes) {
        antes = agora
        titulo.textContent = s.titulo
        texto.textContent = s.texto
        texto.hidden = !s.texto
        trocar(corpo, desenhar(s))
        clearTimeout(demora)
        if (s.chave === 'preparando' || s.chave === 'conectando')
          demora = setTimeout(() => (texto.textContent = 'Está demorando mais que o normal. Confira a internet da máquina do servidor. Esta tela continua tentando.'), DEMORA_MS)
      }
      if (s.chave === 'nunca' || s.chave === 'revogada') renovar()
    }

    ouvir('qr', ({ svg }) => {
      temQr = !!svg
      if (svg) imagem.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
      atualizar(atual)
    })
    ouvir('contato', (tem) => {
      temContato = tem
      atualizar(atual)
    })
    const voltou = () => !document.hidden && atualizar(atual)
    document.addEventListener('visibilitychange', voltou)
    atualizar(estado)
    return {
      atualizar,
      fechar() {
        fechada = true
        clearTimeout(demora)
        encerrarPedido()
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
