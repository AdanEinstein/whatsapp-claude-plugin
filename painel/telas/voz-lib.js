// Lógica pura da tela de Voz: não toca no DOM nem na rede. É o que test/painel-voz.test.js confere.

export const FRASE = 'Oi, este é um teste da voz do atendente.'
export const MAX_TEXTO = 200
const MAX_ARQUIVO = 50 * 1024 * 1024

/** O servidor de voz roda na mesma máquina do servidor do painel? */
export const ehLocal = (endereco) => /^(127\.0\.0\.1|localhost|\[::1\])$/.test(URL.parse(endereco)?.hostname ?? '')

/** A voz em uso, procurada na lista pelo id e depois pelo nome: o servidor guarda um ou outro. */
export const vozEmUso = (vozes, atual) => (atual ? (vozes?.find((v) => v.id === atual) ?? vozes?.find((v) => v.nome === atual)) : undefined)

/** Deixar a voz em uso perde um arquivo? Ele está em uso, e o servidor de voz não tem essa voz para escolher de novo. */
export const perderiaArquivo = ({ arquivo, vozAtual, vozes }) => !!arquivo && (!vozAtual || (!!vozes && !vozEmUso(vozes, vozAtual)))

/** 72 vira "1:12". */
export const cronometro = (segundos) => `${Math.floor(segundos / 60)}:${String(Math.floor(segundos % 60)).padStart(2, '0')}`

/** Fim da pausa no horário do servidor: "até as 14:20", "até amanhã às 00:05". */
export function fimDaPausa(ms, fuso, agora = new Date()) {
  const dia = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: fuso })
  const hora = new Date(ms).toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' })
  return dia(ms) === dia(agora) ? `até as ${hora}` : `até amanhã às ${hora}`
}

/** A falha só se resolve com outro arquivo de voz? Tentar de novo com o mesmo falharia igual. */
export const pedeArquivo = (falha) => /clone_ref_too_long|recusou o arquivo de voz/.test(falha?.erro ?? '')

/**
 * A situação da voz: o que dizer e qual é a única ação em âmbar ("tentar", "amostra", "enviar", "outro" arquivo, "endereco" ou nenhuma).
 * `nome`: o da voz em uso, quando a tela sabe. `conferir`: oferece olhar de novo; `endereco`: oferece ir ao endereço e à chave do servidor de voz.
 * `pede`: algo está errado e só o dono resolve.
 */
export function situacaoDaVoz(dados, { fuso, agora = new Date(), nome } = {}) {
  const { ligada, servidor, alcancavel, ligando, vozes, vozAtual, arquivo, pausadaAte, ultimaFalha, oQueFazer } = dados
  const local = ehLocal(servidor)
  if (ligando) return { chave: 'ligando', titulo: 'Ligando o servidor de voz', texto: 'Pode levar até 3 minutos. Esta tela muda sozinha.' }
  if (!ligada) {
    const s = { chave: 'desligada', titulo: 'As respostas saem só em texto' }
    if (!alcancavel)
      return local
        ? { ...s, texto: 'O VoiceStudio, o programa que grava a voz, está fechado na máquina do servidor. Envie um arquivo de voz, que ele liga sozinho. Se a voz já está nele, abra o programa e confira de novo.', ambar: 'enviar', conferir: true }
        : { ...s, texto: `O servidor de voz em ${servidor} não respondeu, e sem ele não há lista de vozes. Veja se ele está ligado e se o endereço está certo.`, conferir: true, endereco: true }
    if (!vozes) return { ...s, texto: oQueFazer ?? 'O servidor de voz não mostrou as vozes dele.', conferir: true, endereco: true }
    if (!vozes.length) return { ...s, texto: 'O servidor de voz ainda não tem nenhuma voz. Envie um arquivo de voz para começar.', ambar: 'enviar' }
    return { ...s, texto: 'Escolha uma voz para responder em áudio. Depois, ouça uma amostra.' }
  }
  if (pausadaAte > agora.getTime())
    return { chave: 'pausa', titulo: `Voz em pausa ${fimDaPausa(pausadaAte, fuso, agora)}`, texto: 'A última resposta em áudio falhou. Durante a pausa, as respostas saem em texto.', ambar: pedeArquivo(ultimaFalha) ? 'outro' : 'tentar', pede: true }
  if (!alcancavel)
    return local
      ? { chave: 'fechado', titulo: 'Servidor de voz fechado', texto: 'O VoiceStudio liga sozinho quando um agente vai falar, em até 3 minutos. Para ligar agora, grave uma amostra.', ambar: 'amostra', conferir: true }
      : { chave: 'fora', titulo: 'Servidor de voz sem resposta', texto: `${servidor} não respondeu. Enquanto isso, as respostas saem em texto. Veja se ele está ligado e se o endereço está certo.`, conferir: true, endereco: true, pede: true }
  if (!vozes) return { chave: 'recusa', titulo: 'O servidor de voz deu um erro', texto: oQueFazer ?? 'Ele não mostrou as vozes que tem.', ambar: /recusou a chave/.test(oQueFazer) ? 'endereco' : undefined, conferir: true, endereco: true, pede: true }
  const emUso = vozEmUso(vozes, vozAtual)
  if (emUso) return { chave: 'pronta', titulo: 'Voz pronta', texto: `Em uso: ${emUso.nome}.`, ambar: 'amostra' }
  // Arquivo se importa de novo sozinho no uso seguinte. Um nome que sumiu, não: o servidor de voz falaria com outra voz.
  if (arquivo) return { chave: 'pronta', titulo: 'Voz pronta', texto: `Em uso: ${nome ?? 'a voz do arquivo enviado'}. Ela entra no servidor de voz na próxima gravação.`, ambar: 'amostra' }
  const sumida = { chave: 'sumida', titulo: 'A voz escolhida não está mais lá', pede: true }
  const oque = `O servidor de voz não tem ${nome ?? `a voz "${vozAtual}"`}, e o contato pode ouvir outra voz no lugar.`
  return vozes.length ? { ...sumida, texto: `${oque} Escolha uma da lista.` } : { ...sumida, texto: `${oque} Envie um arquivo de voz.`, ambar: 'enviar' }
}

/** As frases do servidor marcam nome de programa com crase, que aqui apareceria como texto. */
export const semCrases = (texto) => texto.replaceAll('`', '')

/** O que houve na última falha: a frase do servidor ou, quando ela só repete o erro, uma neutra. O erro vai à parte. */
export function explicarFalha({ erro, oQueFazer }) {
  const conhecida = oQueFazer && !oQueFazer.includes(erro)
  return { texto: conhecida ? semCrases(oQueFazer) : 'O servidor de voz deu um erro que o painel não conhece.', erro }
}

/** Por que este arquivo não serve; vazio se serve. Conferido antes do envio: grande demais, a conexão cairia no meio. */
export function recusaDoArquivo({ name, size }) {
  if (!/\.(ovsvoice|omnivoice)$/i.test(name)) return 'Este não é um arquivo de voz. Envie o arquivo .ovsvoice que o VoiceStudio exporta.'
  if (!size) return 'Este arquivo está vazio. Exporte a voz de novo no VoiceStudio.'
  if (size > MAX_ARQUIVO) return 'Este arquivo passa de 50 MB. No VoiceStudio, corte o trecho de referência para 3 a 10 s e exporte de novo.'
  return ''
}

const semAcento = (texto) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/**
 * As linhas da lista de vozes: as que casam com `busca`, até `limite`, com a de id `primeira` na frente.
 * Nome repetido ganha o id como detalhe, para dar para escolher.
 */
export function linhasDeVoz(vozes, { primeira, busca = '', limite = Infinity } = {}) {
  const procura = semAcento(busca.trim())
  const casam = vozes.filter((v) => semAcento(v.nome).includes(procura)).sort((a, b) => (b.id === primeira) - (a.id === primeira))
  const vezes = new Map()
  for (const { nome } of vozes) vezes.set(nome, (vezes.get(nome) ?? 0) + 1)
  return { total: casam.length, linhas: casam.slice(0, limite).map(({ id, nome }) => ({ id, nome, detalhe: vezes.get(nome) > 1 && id !== nome ? id : '' })) }
}

const origem = (endereco) => {
  const url = URL.parse(endereco)
  return url ? `${url.protocol}//${url.host}` : ''
}
/**
 * O que gravar a partir do formulário do servidor de voz. `atual`: o endereço como a tela o recebeu, e `padrao` se é
 * o de fábrica (`urlPadrao`). Só entra o que o dono mudou: o endereço chega sem usuário e senha, e reenviá-lo os apagaria.
 * Devolve `{ mudancas }` ou `{ campo, erro }`.
 */
export function mudancasDoServidor({ atual, urlPadrao, padrao, digitado, chave, apagarChave, temChave, arquivo }) {
  const mudancas = {}
  const texto = digitado.trim()
  if (texto !== (padrao ? '' : atual)) {
    if (!texto) mudancas.ttsUrl = ''
    else {
      // Sem o esquema, vale http: é como se digita um endereço da rede de casa.
      const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(texto) ? texto : `http:${texto}`)
      if (!url || !/^https?:$/.test(url.protocol)) return { campo: 'endereco', erro: 'Este endereço não funciona. Use o nome ou o número da máquina e a porta, como 192.168.0.10:3900.' }
      mudancas.ttsUrl = url.href.replace(/\/$/, '')
    }
  }
  if (chave.trim()) mudancas.ttsApiKey = chave.trim()
  else if (apagarChave) mudancas.ttsApiKey = ''
  const outro = mudancas.ttsUrl !== undefined && origem(mudancas.ttsUrl || urlPadrao) !== origem(atual)
  if (outro && arquivo) return { campo: 'endereco', erro: 'A voz em uso veio de um arquivo, que iria para o servidor novo. Antes, escolha outra voz na lista ou "Nenhuma". Depois da troca, envie o arquivo de novo.' }
  if (outro && temChave && mudancas.ttsApiKey === undefined) return { campo: 'chave', erro: 'A chave guardada é do servidor atual. Digite a do servidor novo ou marque "Apagar a chave guardada".' }
  return { mudancas }
}
