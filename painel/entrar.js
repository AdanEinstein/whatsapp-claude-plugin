// A entrada: quem chega sem sessão, com link gasto ou com a sessão vencida. Não há senha: só link de uso único.
import { botao, el, focar } from './componentes.js'

// A mesma frase de `COMO_ENTRAR` em src/painel.ts; um teste compara as duas.
const COMO_ENTRAR = 'No terminal desta máquina, rode o subcomando "painel"; ou escreva "agente, painel" no seu chat com você mesmo.'

const MOTIVOS = {
  nova: ['Entre com um link', 'O painel não usa senha. Você entra por um link que o seu servidor cria na hora.'],
  recusado: ['Este link não vale mais', 'Ele já foi usado ou passou dos 10 minutos. Peça outro.'],
  saiu: ['Você saiu do painel', 'O WhatsApp e os agentes continuam como estavam. Para voltar, peça um link novo.'],
  vencida: ['Sua sessão terminou', 'O acesso deste aparelho venceu ou foi removido. Peça um link novo para voltar.'],
}

/** Mostra a entrada em `raiz`. `motivo`: "nova", "recusado", "saiu" ou "vencida". */
export function mostrarEntrada(raiz, motivo) {
  const [titulo, texto] = MOTIVOS[motivo]
  raiz.replaceChildren(
    el(
      'div',
      { className: 'tela entrada' },
      el('h1', {}, titulo),
      el('p', {}, texto),
      el('div', { className: 'quadro' }, el('h2', {}, 'Como pedir o link'), el('p', {}, COMO_ENTRAR), el('p', { className: 'nota' }, 'A máquina é aquela onde o servidor está ligado. O pedido pelo chat só chega com o WhatsApp conectado. O link vale por 10 minutos e entra uma vez só, no aparelho que o abrir.')),
      botao('Já entrei, recarregar', () => location.reload()),
    ),
  )
  focar(raiz)
}
