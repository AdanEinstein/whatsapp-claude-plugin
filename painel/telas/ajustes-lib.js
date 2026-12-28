// Lógica pura da tela de Ajustes: não toca no DOM nem na rede. É o que test/painel-ajustes.test.js confere.
// O que afrouxa uma trava, e a frase de risco, são do servidor (o 409 de PATCH /api/ajustes). Nada disso se decide aqui.
import { formatarConta, plural } from '../lib.js'

const numero = (n) => Number(n).toLocaleString('pt-BR')

/** O início da tela, por assunto. `telas`: rotas de outras telas que entram ali, se existirem. */
export const SECOES = [
  { titulo: 'Para quem vai', grupos: ['destinatarios', 'destinos'], telas: ['avisos'] },
  { titulo: 'Agentes', grupos: ['limites', 'motor', 'assistente'], telas: ['autonomo', 'agentes', 'ferramentas', 'voz', 'catalogo'] },
  { titulo: 'Servidor', grupos: ['audio', 'guarda', 'acesso', 'outros', 'subida'], telas: [] },
]

/** Cada grupo é uma tela em `#/ajustes?grupo=<id>`. `resumo` recebe os ajustes por chave e diz o que está valendo. */
export const GRUPOS = {
  destinatarios: {
    titulo: 'Quem pode receber',
    texto: 'Os números para quem o Claude pode enviar.',
    chaves: ['allowlist'],
    resumo: ({ allowlist }) => (allowlist.valor.length ? plural(allowlist.valor.length, 'destinatário permitido', 'destinatários permitidos') : 'Lista vazia: o Claude não envia a ninguém, e os agentes não têm este limite.'),
  },
  destinos: { titulo: 'Destinos de aviso', texto: 'Grupos e números onde um agente pode avisar você.', chaves: ['agentTargets'] },
  limites: {
    titulo: 'Limites e pausas',
    texto: 'Quanto sai daqui por conta própria, e quando os agentes se calam.',
    chaves: ['maxPerMinute', 'agentPerChatHour', 'agentPerDay', 'agentPauseMinutes', 'agentDebounceSeconds', 'agentEnabled'],
    resumo: ({ agentPerChatHour: hora, agentPerDay: dia }) => `Até ${numero(hora.valor)} respostas por conversa a cada hora e ${numero(dia.valor)} por dia.`,
  },
  motor: {
    titulo: 'Motor e modelo',
    texto: 'Quem escreve as respostas dos agentes.',
    chaves: ['agentEngine', 'agentModel', 'anthropicApiKey'],
    resumo: ({ agentEngine, agentModel, anthropicApiKey }) => `${motorEmUso(agentEngine, anthropicApiKey)}, com ${agentModel.valor}.`,
  },
  assistente: { titulo: 'Assistente de configuração', texto: 'O nome dele e o modelo que ele usa no seu chat com você mesmo.', chaves: ['agentWakeWord', 'assistantModel', 'assistantEffort'] },
  audio: {
    titulo: 'Áudios recebidos',
    texto: 'A transcrição dos áudios que chegam.',
    chaves: ['whisperModel', 'whisperLang', 'audioMaxSeconds'],
    resumo: ({ whisperModel, audioMaxSeconds }) => (whisperModel.definido ? `Transcritos até ${numero(audioMaxSeconds.valor)} segundos.` : 'Não são transcritos: falta o modelo.'),
  },
  guarda: {
    titulo: 'O que fica guardado',
    texto: 'Por quanto tempo ficam as mensagens, e quantas imagens cabem.',
    chaves: ['retentionDays', 'maxImages'],
    resumo: ({ retentionDays: d, maxImages: i }) => `Mensagens por ${plural(d.valor, 'dia', 'dias')} e até ${plural(i.valor, 'imagem', 'imagens')}.`,
  },
  acesso: {
    titulo: 'Acesso ao painel',
    texto: 'Os aparelhos que entram aqui, e o endereço de fora de casa.',
    chaves: ['painelUrl'],
    resumo: ({ painelUrl }) => (painelUrl.valor ? `Abre também por ${painelUrl.valor.replace(/^https:\W+/, '')}.` : 'Só abre na máquina do servidor.'),
  },
  outros: { titulo: 'Outros', texto: 'Ajustes que o servidor tem e esta tela ainda não conhece.', chaves: [] },
  subida: { titulo: 'Definidos na subida', texto: 'Pasta de dados, porta e comandos: não mudam pelo painel.', chaves: [] },
}

/** Os da tela de Voz: aqui não se repetem. */
const DA_VOZ = ['ttsUrl', 'ttsVoice', 'ttsApiKey', 'ttsModel', 'ttsLang', 'ttsTimeoutSeconds']

/** Em qual grupo aparece um ajuste. Desconhecido vai para "outros"; `undefined`: é de outra tela. */
export const grupoDe = (chave) => (DA_VOZ.includes(chave) ? undefined : (Object.keys(GRUPOS).find((id) => GRUPOS[id].chaves.includes(chave)) ?? 'outros'))

/** O motor que vale de verdade: no automático, quem decide é haver chave ou não. */
const motorEmUso = (motor, chave) => (motor.valor ? mostrarValor(motor) : chave.definido ? 'Claude API' : 'Claude Code')

/** Os ajustes de um grupo, na ordem desenhada; em "outros", na do servidor. `detalhe`: o que o valor sozinho não diz. */
export function ajustesDe(id, ajustes) {
  if (id === 'outros') return ajustes.filter((a) => grupoDe(a.chave) === 'outros')
  const meus = GRUPOS[id].chaves.flatMap((chave) => ajustes.find((a) => a.chave === chave) ?? [])
  const chave = meus.find((a) => a.chave === 'anthropicApiKey')
  return meus.map((a) => (a.chave === 'agentEngine' && !a.valor && chave ? { ...a, detalhe: `Agora é ${motorEmUso(a, chave)}, porque ${chave.definido ? 'há' : 'não há'} chave.` } : a))
}

/** O que está valendo no grupo, em uma linha. Servidor que não mandou o que ela usa: fica a descrição do grupo. */
export function resumoDe(id, ajustes) {
  const { resumo, texto } = GRUPOS[id]
  try {
    return resumo?.(Object.fromEntries(ajustes.map((a) => [a.chave, a]))) ?? texto
  } catch {
    return texto
  }
}

export function resumoDoAssistente(nome, ajustes) {
  const esforco = ajustes.find((a) => a.chave === 'assistantEffort')
  return `Atende por “${nome}”${esforco ? `, com esforço ${mostrarValor(esforco).toLowerCase()}` : ''}.`
}

/** O efeito de cada ajuste, na língua do dono. */
export const EFEITO = {
  maxPerMinute: 'Vale para tudo o que sai daqui, do Claude e dos agentes. Passou disso, o agente espera a vez, e o envio do Claude é recusado.',
  agentPerChatHour: 'Conta os últimos 60 minutos. Passou disso, o agente se cala naquela conversa por um tempo.',
  agentPerDay: 'Somando todas as conversas de todos os agentes.',
  agentPauseMinutes: 'Você respondeu pelo celular: os agentes ficam em silêncio naquela conversa por esse tempo.',
  agentDebounceSeconds: 'Quanto o agente espera o cliente parar de escrever, para responder uma vez só.',
  agentEnabled: 'Desligado, nenhum agente responde e o Claude não consegue ligar o modo autônomo. Para pausar no dia a dia, use a tela Modo autônomo.',
  agentEngine: 'Automático usa a Claude API quando há chave e, sem ela, o Claude Code desta máquina. A Claude API cobra por uso e não usa os destinos nem as ferramentas dos agentes.',
  agentModel: 'Vale para o agente que não tem modelo próprio. Com um nome errado, ele fica sem responder.',
  anthropicApiKey: 'Só é usada com a Claude API. Você cria uma no console da Anthropic. O painel nunca mostra a chave guardada.',
  assistente: 'Comece a mensagem por ele, no seu chat com você mesmo, para falar com o assistente.',
  agentWakeWord: 'Continua chamando o assistente mesmo quando ele tem outro nome.',
  assistantModel: 'Vazio, usa o mesmo modelo dos agentes. Com um nome errado, o assistente não responde.',
  assistantEffort: 'Quanto ele pensa antes de responder. Mais esforço demora mais e gasta mais.',
  whisperModel: 'Sem ele, os áudios que chegam não viram texto.',
  whisperLang: 'O código do idioma falado nos áudios, como pt, en ou es.',
  audioMaxSeconds: 'Áudio mais longo que isso não é transcrito.',
  retentionDays: 'Mensagens mais antigas são apagadas deste servidor uma vez por dia. No seu celular, nada muda.',
  maxImages: 'O máximo de imagens que os agentes podem ter para enviar.',
  painelUrl: 'O endereço da sua VPN ou do seu túnel, começando por https e só com o nome, como maquina.rede.ts.net. Vazio, o painel só abre na máquina do servidor.',
}

/** Ajustes de texto que só aceitam alguns valores. */
export const OPCOES = {
  agentEngine: [['', 'Automático'], ['api', 'Claude API'], ['claude', 'Claude Code']],
  assistantEffort: [['low', 'Baixo'], ['medium', 'Médio'], ['high', 'Alto'], ['xhigh', 'Muito alto'], ['max', 'Máximo']],
}
/** Nomes que o campo oferece; outros também valem. */
const MODELOS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']
export const SUGESTOES = { agentModel: MODELOS, assistantModel: MODELOS }
const VAZIO = { assistantModel: 'o dos agentes', painelUrl: 'nenhum' }

/** Um valor como o dono o lê. `valor` ausente: o que está em uso. De segredo e caminho, só se está definido. */
export function mostrarValor(ajuste, valor = ajuste.valor) {
  if (ajuste.segredo) return ajuste.definido ? 'Definida' : 'Não definida' // todo segredo do registro é uma chave
  if (ajuste.caminho) return ajuste.definido ? 'Definido' : 'Não definido'
  const opcao = OPCOES[ajuste.chave]?.find(([v]) => v === valor)
  if (opcao) return opcao[1]
  if (typeof valor === 'boolean') return valor ? 'ligado' : 'desligado'
  if (typeof valor === 'number') return numero(valor)
  if (Array.isArray(valor)) return valor.length ? valor.join(', ') : 'lista vazia'
  return String(valor ?? '') || (VAZIO[ajuste.chave] ?? 'vazio')
}

/** De onde veio o valor em uso. O chat e o comando `ajuste` contam como você. */
export const textoDaOrigem = ({ origem }) => ({ padrao: 'No padrão', ambiente: 'Veio do ambiente', painel: 'Alterado por você' })[origem] ?? 'Origem desconhecida'

/** O texto digitado vira o valor do pedido: `{ valor }` ou `{ erro }`. Sem isto, um número estragado viraria `null`, que é "volte ao padrão". */
export function lerCampo({ tipo, chave }, digitado) {
  const texto = digitado.trim()
  // Só o nome da máquina, sem o começo do endereço: o começo é sempre o mesmo.
  if (chave === 'painelUrl' && texto && !texto.includes(':')) return { valor: `https:${'//'}${texto}` }
  if (tipo !== 'numero') return { valor: texto }
  const valor = Number(texto.replace(/\.(?=\d{3}(\D|$))/g, ''))
  if (!texto || !Number.isSafeInteger(valor) || valor < 1) return { erro: 'Escreva um número inteiro maior que zero.' }
  return { valor }
}

/** A pergunta antes de confirmar: `{ titulo, confirmar, texto }`. O risco vem do servidor; aqui só o que muda. */
export function pergunta(ajuste, valor) {
  const novo = valor === null ? ajuste.padrao : valor
  const nome = `“${ajuste.rotulo}”`
  if (Array.isArray(novo)) return { titulo: novo.length ? 'Mudar a lista?' : 'Deixar a lista vazia?', confirmar: novo.length ? 'Mudar' : 'Esvaziar' }
  if (typeof novo === 'boolean') return { titulo: `${novo ? 'Ligar' : 'Desligar'} ${nome}?`, confirmar: novo ? 'Ligar' : 'Desligar' }
  if (typeof novo === 'number') return { titulo: `Mudar ${nome} de ${mostrarValor(ajuste)} para ${mostrarValor(ajuste, novo)}?`, confirmar: 'Mudar' }
  // Texto livre (um endereço) vai no corpo: o título é em caixa alta, e nele as letras mudariam.
  return { titulo: `Mudar ${nome}?`, confirmar: 'Mudar', texto: `De ${mostrarValor(ajuste)} para ${mostrarValor(ajuste, novo)}.` }
}

/**
 * Gravações uma de cada vez, na ordem dos cliques. `ler(pedir)`: resposta que cruzou com uma gravação pode ser a de
 * antes dela, então pede de novo.
 */
export function fazerFila() {
  let cauda = Promise.resolve()
  let marcas = 0 // muda quando uma gravação começa e quando acaba
  return {
    gravar(pedir) {
      const vez = cauda.then(async () => {
        marcas++
        try {
          return await pedir()
        } finally {
          marcas++
        }
      })
      cauda = vez.catch(() => {})
      return vez
    },
    async ler(pedir) {
      for (;;) {
        await cauda
        const antes = marcas
        const lido = await pedir()
        if (antes === marcas) return lido
      }
    },
  }
}

/**
 * Muda ajustes. Sem confirmação primeiro; se o servidor responde 409 (afrouxa uma trava), chama
 * `perguntar(frase, repetir)`: `repetir()` manda o mesmo corpo confirmado. Devolve o que `perguntar` devolver, ou a
 * lista de ajustes. `chamar` é a `api` de api.js.
 */
export async function mudarAjustes(chamar, corpo, perguntar) {
  const pedir = (busca = '') => chamar(`/api/ajustes${busca}`, { metodo: 'PATCH', corpo })
  try {
    return await pedir()
  } catch (e) {
    if (e?.status !== 409) throw e
    return perguntar(e.message, () => pedir('?confirma=1'))
  }
}

// ---- Números, grupos e aparelhos ----

/** O endereço de um número, sem o aparelho, como o servidor o compara: "+55 11 90000-0001" e "5511900000001" são o mesmo. */
const endereco = (n) => (n.includes('@') ? n.trim().replace(/:\d+(?=@)/, '') : `${n.replace(/\D/g, '')}@s.whatsapp.net`)
export const mesmoNumero = (a, b) => endereco(a) === endereco(b)

export const nomeDoNumero = (n) => (endereco(n).endsWith('@g.us') ? 'grupo sem nome conhecido' : formatarConta(endereco(n)))

/** O que foi digitado é um número? `{ numero }`, `{ erro }` (é, mas falta algo) ou `{}` (é um nome para procurar). */
export function lerNumero(digitado) {
  const texto = digitado.trim()
  if (!/\d/.test(texto) || /[^\d\s()+.-]/.test(texto)) return {}
  const digitos = texto.replace(/\D/g, '')
  if (digitos.length < 8 || digitos.length > 15) return { erro: 'Este número está incompleto ou comprido demais. Use o código do país, o DDD e o número.' }
  // 10 ou 11 dígitos sem o "+" é quase sempre um número do Brasil sem o 55: iria para outro país.
  if (!texto.startsWith('+') && digitos.length < 12) return { erro: 'Falta o código do país. Para o Brasil, comece por +55. Para outro país, comece por + e o código dele.' }
  return { numero: digitos }
}

/** O endereço de um contato da agenda para pôr na lista: o número, se houver; senão, o que ele tiver. */
export function numeroDoContato({ jids }) {
  const comNumero = jids.find((j) => j.endsWith('@s.whatsapp.net'))
  return comNumero ? comNumero.split('@')[0] : jids[0]
}

/** O que ajuda a reconhecer um grupo entre homônimos. `criadoEm` em segundos. */
export function descreverGrupo({ participantes, criadoEm, criadoPorMim, soAdminsEscrevem }) {
  const data = criadoEm && new Date(criadoEm * 1000).toLocaleDateString('pt-BR')
  const quem = criadoPorMim ? 'criado por você' : criadoPorMim === false ? 'criado por outra pessoa' : data ? 'criado' : 'criador desconhecido'
  const criado = data ? `${quem} em ${data}` : quem
  return [plural(participantes, 'participante', 'participantes'), criado, soAdminsEscrevem && 'só administradores escrevem'].filter(Boolean).join(', ')
}

/** O aparelho de uma sessão, pelo que o navegador disse de si (o servidor corta o texto, e o nome do navegador às vezes não cabe). */
export function nomeDoAparelho(rotulo) {
  const casos = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Celular ou tablet Android'], [/Windows/, 'Computador com Windows'], [/Macintosh|Mac OS/, 'Mac'], [/CrOS/, 'Chromebook'], [/Linux|X11/, 'Computador com Linux']]
  return casos.find(([marca]) => marca.test(rotulo ?? ''))?.[1] ?? (rotulo || 'Aparelho sem nome')
}

/** O que só vale na subida. Aqui vai onde se muda, nunca o valor. */
export const NA_SUBIDA = [
  ['Pasta de dados', 'WHATSAPP_DATA_DIR'],
  ['Porta', 'WHATSAPP_PORT'],
  ['Interface de rede', 'HOST'],
  ['Token do MCP', 'WHATSAPP_MCP_TOKEN'],
  ['Nível do log', 'LOG_LEVEL'],
  ['Comando do Claude Code', 'WHATSAPP_CLAUDE_BIN'],
  ['Comando da transcrição', 'WHATSAPP_WHISPER_BIN'],
  ['Comando do VoiceStudio', 'WHATSAPP_TTS_START'],
  ['Servidores MCP dos agentes', 'WHATSAPP_AGENT_MCP_CONFIG'],
  ['Pasta de imagens para envio', 'WHATSAPP_MEDIA_DIR'],
]
