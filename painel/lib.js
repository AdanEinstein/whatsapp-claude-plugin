// Lógica pura do painel: não toca no DOM nem na rede. É o que test/painel.test.js confere.

/** Lê `#/tela?chave=valor`. Rota vazia ou estragada é o Início. */
export function lerRota(hash) {
  const [caminho, busca = ''] = String(hash ?? '').replace(/^#\//, '').split('?', 2)
  return { rota: /^[a-z][a-z0-9-]*$/.test(caminho) ? caminho : 'inicio', parametros: new URLSearchParams(busca) }
}

/** As letras de uma linha de `colunas` palhetas: sobra vira palheta vazia, excesso é cortado. */
export function celulas(texto, colunas) {
  const letras = [...String(texto ?? '').toLocaleUpperCase('pt-BR')]
  return Array.from({ length: colunas }, (_, i) => (letras[i] ?? '').trim())
}

export const plural = (n, um, muitos) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : muitos}`

/**
 * A situação da conexão, com o que dizer e o que oferecer.
 * `acao`: "parear" (ler um QR), "retomar" ou nenhuma. `pede`: só o dono resolve.
 * `tarefa` e `resumo`: a linha dela no Início. `semSucesso`: o que dizer se retomar não conectou.
 * Quem decide é `pareado` e `causa`; a frase de `ultimoErro` só é mostrada.
 */
export function situacaoDaConexao(conexao) {
  const { status, pareado, causa } = conexao ?? {}
  if (status === 'conectado') return { chave: 'conectado', palheta: 'Conectado', titulo: 'WhatsApp conectado', texto: '', pede: false }
  if (status === 'aguardando_qr')
    return { chave: 'qr', palheta: 'Aguardando QR', titulo: 'Leia o QR code no celular', texto: '', pede: true, tarefa: 'Conectar o WhatsApp', resumo: 'O QR code está pronto para ser lido.', acao: 'parear' }
  if (status === 'conectando')
    return pareado
      ? { chave: 'conectando', palheta: 'Conectando', titulo: 'Conectando ao WhatsApp', texto: 'Costuma levar alguns segundos. Esta tela muda sozinha.', pede: false, tarefa: 'Acompanhar a conexão', resumo: 'Conectando agora.' }
      : { chave: 'preparando', palheta: 'Conectando', titulo: 'Preparando o QR code', texto: 'Ele aparece aqui em alguns segundos.', pede: true, tarefa: 'Conectar o WhatsApp', resumo: 'Preparando o QR code.', acao: 'parear' }
  if (status !== 'desconectado')
    return { chave: 'desconhecida', palheta: 'Sem informação', titulo: 'Situação desconhecida', texto: 'O servidor respondeu algo que esta tela não conhece. Recarregue a página. Se continuar, atualize o plugin.', pede: false, tarefa: 'Ver a conexão', resumo: 'Situação desconhecida.' }

  const fora = { palheta: 'Desconectado', pede: true }
  if (!pareado)
    return causa === 'revogada'
      ? { ...fora, chave: 'revogada', titulo: 'A conexão foi encerrada no celular', texto: 'O servidor foi removido de Dispositivos conectados. Leia um QR code novo para conectar de novo.', tarefa: 'Conectar o WhatsApp', resumo: 'A conexão foi encerrada no celular.', acao: 'parear' }
      : { ...fora, chave: 'nunca', titulo: 'Conecte o seu WhatsApp', texto: 'Você faz isso uma vez. Depois o servidor conecta sozinho.', tarefa: 'Conectar o WhatsApp', resumo: 'Falta ler o QR code com o celular.', acao: 'parear' }
  switch (causa) {
    case 'tomada':
      return { ...fora, chave: 'tomada', titulo: 'Outro programa está com a conexão', texto: 'Só um programa por vez pode usar esta conexão. Ao retomar, este servidor volta a receber as mensagens e o outro para.', tarefa: 'Retomar a conexão', resumo: 'Outro programa está com ela.', acao: 'retomar', rotulo: 'Retomar a conexão', semSucesso: 'O outro programa ainda está com a conexão. Feche-o e tente de novo.' }
    case 'recusada':
      return { ...fora, chave: 'recusada', titulo: 'O WhatsApp recusou a conexão', texto: 'Abra o WhatsApp no celular e veja se há aviso de bloqueio. Só depois tente de novo.', tarefa: 'Ver por que a conexão foi recusada', resumo: 'Pode haver um aviso no celular.', acao: 'retomar', rotulo: 'Já olhei, tentar de novo', semSucesso: 'O WhatsApp recusou de novo. Veja o que o celular diz antes de insistir.' }
    case 'desatualizado':
      return { ...fora, chave: 'desatualizado', titulo: 'O plugin precisa ser atualizado', texto: 'O WhatsApp pede uma versão mais nova. Atualize o plugin na máquina do servidor e tente de novo.', tarefa: 'Atualizar o plugin', resumo: 'O WhatsApp pede uma versão mais nova.', acao: 'retomar', rotulo: 'Já atualizei, tentar de novo', semSucesso: 'O servidor ainda usa a versão antiga. Atualize o plugin, ligue o servidor de novo e tente outra vez.' }
    default:
      return { ...fora, chave: 'queda', titulo: 'A conexão caiu', texto: 'O servidor tenta de novo sozinho.', tarefa: 'Ver por que a conexão caiu', resumo: 'O servidor tenta de novo sozinho.', pede: false, acao: 'retomar', rotulo: 'Tentar agora', semSucesso: 'Ainda não conectou. Confira a internet da máquina do servidor e tente de novo.' }
  }
}

/** Os dois letreiros da faixa de situação. Sem contato com o servidor, o que se sabia não vale mais. */
export function letreiros(estado, contato = true) {
  if (!contato || !estado)
    return {
      conexao: contato ? { texto: '', dito: 'Consultando a conexão' } : { texto: 'Sem contato', dito: 'Sem contato com o servidor' },
      autonomo: { texto: '', dito: 'Modo autônomo: sem informação' },
    }
  const { palheta } = situacaoDaConexao(estado.conexao)
  return {
    conexao: { texto: palheta, dito: `Conexão: ${palheta.toLocaleLowerCase('pt-BR').replace('qr', 'QR')}` },
    autonomo: estado.modoAutonomo ? { texto: 'Autônomo ligado', dito: 'Modo autônomo: ligado' } : { texto: 'Autônomo desligado', dito: 'Modo autônomo: desligado', tom: 'apagado' },
  }
}

/** O motivo da queda, como o servidor o disse, com maiúscula e ponto e sem o código; sem motivo, uma frase neutra. */
export function motivoDaQueda(ultimoErro) {
  const texto = String(ultimoErro ?? '').replace(/\s*\(código \d+\)/, '').trim()
  if (!texto) return 'O servidor não informou o motivo.'
  return texto[0].toLocaleUpperCase('pt-BR') + texto.slice(1) + (/[.!?…]$/.test(texto) ? '' : '.')
}

/** O número entre parênteses na frase do servidor, para quem for pedir ajuda. */
export const codigoDaQueda = (ultimoErro) => /\(código (\d+)\)/.exec(String(ultimoErro ?? ''))?.[1] ?? ''

/** "5511900000001:7@s.whatsapp.net" vira "+55 11 90000-0001". O que não é número volta sem o domínio. */
export function formatarConta(jid) {
  const conta = String(jid ?? '').split('@')[0].split(':')[0]
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(conta)
  if (br) return `+55 ${br[1]} ${br[2]}-${br[3]}`
  return /^\d{8,15}$/.test(conta) ? `+${conta}` : conta
}

/** Um instante no horário do servidor: "hoje às 14:20", "ontem às 9:05", "em 3 de dez. às 14:20". */
export function quando(iso, fuso, agora = new Date()) {
  const data = new Date(iso)
  if (!iso || Number.isNaN(data.getTime())) return ''
  const dia = (d) => d.toLocaleDateString('sv-SE', { timeZone: fuso })
  const hora = data.toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' })
  if (dia(data) === dia(agora)) return `hoje às ${hora}`
  if (dia(data) === dia(new Date(agora.getTime() - 86_400_000))) return `ontem às ${hora}`
  const outroAno = dia(data).slice(0, 4) !== dia(agora).slice(0, 4)
  return `em ${data.toLocaleDateString('pt-BR', { timeZone: fuso, day: 'numeric', month: 'short', ...(outroAno && { year: 'numeric' }) })} às ${hora}`
}

/** Quando o servidor tenta de novo. Perto demais para olhar o relógio, só "em instantes". */
export function proximaTentativa(iso, fuso, agora = new Date()) {
  const em = new Date(iso).getTime() - agora.getTime()
  if (!iso || Number.isNaN(em)) return ''
  return em < 60_000 ? 'em instantes' : quando(iso, fuso, agora)
}

/** Quanto esperar antes da próxima tentativa de contato: 1, 2, 4... até 30 s. */
export const esperaDeContato = (tentativa) => Math.min(1_000 * 2 ** tentativa, 30_000)
