// Conexão com o WhatsApp: o QR ao vivo, o que houve quando caiu e como voltar.
import { api } from '../api.js'
import { botao, dados, el, esqueleto, recado, trocar } from '../componentes.js'
import { formatarConta, motivoDaQueda, proximaTentativa, quando, situacaoDaConexao } from '../lib.js'

// O servidor mostra alguns QR e, se ninguém lê, para. A tela pede outra leva sozinha, com limite: conta parada no
// QR por horas é tráfego à toa com o WhatsApp.
const LEVAS = 5
const DEMORA_MS = 20_000

const PASSOS = ['Abra o WhatsApp no celular.', 'Toque em Dispositivos conectados e depois em Conectar dispositivo.', 'Aponte a câmera para o QR code desta tela.']

export const tela = {
  rota: 'conexao',
  titulo: 'Conexão',
  folha: true,
  tarefas({ conexao }) {
    const s = situacaoDaConexao(conexao)
    return s.chave === 'conectado' ? [] : [{ ordem: 0, titulo: 'Conectar o WhatsApp', texto: s.resumo, href: '#/conexao', pede: s.pede }]
  },
  abrir(raiz, { estado, ouvir }) {
    const titulo = el('h2')
    const texto = el('p', { 'aria-live': 'polite' })
    const corpo = el('div', { className: 'conexao-corpo' })
    const resposta = recado()
    raiz.append(el('div', { className: 'bloco' }, titulo, texto), corpo, resposta.no)

    const imagem = el('img', { className: 'qr', alt: 'QR code para ler com o WhatsApp do celular', width: 288, height: 288 })
    let temQr = false
    let pediu = false // o dono quer ler um QR nesta visita
    let levas = 0
    let recemConectado = false // conectou com esta tela aberta
    let demora
    let antes = ''
    let atual = estado

    async function parear() {
      pediu = true
      resposta.limpar()
      try {
        await api('/api/conexao/parear', { metodo: 'POST' })
      } catch (e) {
        pediu = false
        resposta.erro(e)
      }
    }
    const pedirQr = () => {
      levas = 0
      return parear()
    }
    async function retomar() {
      resposta.limpar()
      recemConectado = false
      try {
        const { conectado } = await api('/api/conexao/retomar', { metodo: 'POST' })
        if (!conectado) resposta.erro('Ainda não conectou. Confira a internet da máquina do servidor e tente de novo.')
      } catch (e) {
        resposta.erro(e)
      }
    }

    /** A leva de QR acabou sem leitura: pede outra, se alguém está olhando. */
    function renovar() {
      if (!pediu || document.hidden || levas >= LEVAS) return
      levas++
      void parear()
    }

    const passos = () => el('ol', { className: 'passos' }, PASSOS.map((p) => el('li', {}, p)))
    const outroAparelho = () => el('p', { className: 'nota so-estreito' }, 'O celular não consegue ler o QR da própria tela. Abra este painel no computador.')

    function desenhar(s) {
      const { conexao, fuso } = atual
      if (s.acao === 'parear') {
        const esgotou = pediu && levas >= LEVAS
        const pronto = s.chave === 'qr' && temQr
        const quadro = pronto ? imagem : s.chave === 'qr' || s.chave === 'preparando' || (pediu && !esgotou) ? esqueleto(1) : botao(esgotou ? 'Mostrar outro QR code' : 'Mostrar o QR code', pedirQr, { principal: true, ocupado: 'Preparando…' })
        return [
          el('div', { className: 'parear' }, el('div', { className: 'parear-qr' }, quadro, pronto && el('p', { className: 'nota' }, 'O código se renova sozinho.'), esgotou && s.chave !== 'qr' && s.chave !== 'preparando' && el('p', { className: 'nota' }, 'Ninguém leu o código, e a tela parou de pedir outro.')), el('div', {}, passos(), outroAparelho())),
        ]
      }
      if (s.chave === 'conectado')
        return [
          recemConectado && el('p', { className: 'pronto' }, 'O servidor já recebe as mensagens desta conta. ', el('a', { href: '#/inicio' }, 'Ver o que dá para fazer')),
          dados([['Conta', formatarConta(conexao.conta)], ['Conectado desde', quando(conexao.conectadoDesde, fuso)]]),
          el('p', { className: 'nota' }, 'Para desconectar, abra Dispositivos conectados no celular e remova este aparelho.'),
        ]
      if (!s.acao) return []
      return [
        dados([['Motivo', s.chave === 'queda' && motivoDaQueda(conexao.ultimoErro)], ['Fora do ar desde', quando(conexao.foraDesde, fuso)], ['Próxima tentativa', !conexao.parado && proximaTentativa(conexao.proximaTentativa, fuso)]]),
        el('div', { className: 'acoes' }, botao(s.rotulo, retomar, { principal: s.pede, ocupado: 'Conectando…' })),
      ]
    }

    function atualizar(novo) {
      atual = novo
      const s = situacaoDaConexao(novo.conexao)
      if (s.chave === 'qr' || s.chave === 'preparando') pediu = true
      if (s.chave === 'conectado') {
        recemConectado ||= pediu
        pediu = false
      }
      if (s.chave === 'nunca' || s.chave === 'revogada') renovar()
      const agora = JSON.stringify([novo.conexao, temQr, pediu, levas >= LEVAS])
      if (agora === antes) return
      antes = agora
      titulo.textContent = s.titulo
      texto.textContent = s.texto
      texto.hidden = !s.texto
      trocar(corpo, desenhar(s))
      clearTimeout(demora)
      if (s.chave === 'preparando' || s.chave === 'conectando')
        demora = setTimeout(() => (texto.textContent = 'Está demorando mais que o normal. Confira a internet da máquina do servidor. Esta tela continua tentando.'), DEMORA_MS)
      if (s.chave === 'conectado') resposta.limpar()
    }

    ouvir('qr', ({ svg }) => {
      temQr = !!svg
      if (svg) imagem.src = `data:image/svg+xml,${encodeURIComponent(svg)}`
      atualizar(atual)
    })
    const voltou = () => !document.hidden && atualizar(atual)
    document.addEventListener('visibilitychange', voltou)
    atualizar(estado)
    return {
      atualizar,
      fechar() {
        clearTimeout(demora)
        document.removeEventListener('visibilitychange', voltou)
      },
    }
  },
}
