// O registro dos ajustes que valem na hora: chave, variável de ambiente, padrão, validação e marcas.
// O valor em uso fica na tabela `settings` (`cfg:<chave>`), ao lado do último texto visto no ambiente
// (`env:<chave>`). Vale a última mudança, venha ela do ambiente, do comando ou do painel.
// Não importa config.ts nem logger.ts: config.ts é que lê daqui, e o logger lê config.ts.
import { toJid } from './guard.ts'
import type { openStore } from './store.ts'

type Store = ReturnType<typeof openStore>
type Leitor = Pick<Store, 'setting'>
type Gravador = Pick<Store, 'setting' | 'setSetting' | 'deleteSetting'>
type Ambiente = Record<string, string | undefined>

export type Setting<T> = {
  /** Variável de ambiente que serve de valor inicial. */
  env?: string
  padrao: T
  /** Texto (do ambiente, do painel, do comando) para valor; vazio é o padrão. Lança com frase para o dono se for inválido. */
  ler: (raw: string) => T
  /** Segredo: nunca é devolvido por API, tool, log nem comando; só "definido" ou não. */
  segredo?: boolean
  /** Trava: nenhuma tool MCP muda. Só painel, ambiente, comando e o chat do dono com confirmação. */
  trava?: boolean
  /** Este valor é um caminho de arquivo? Caminho não muda nem aparece pelo painel: só ambiente e comando. */
  caminho?: (valor: string) => boolean
  /** Só em trava: a mudança de `antes` para `depois` (valores já lidos) afrouxa a proteção? Ausente = toda mudança afrouxa. */
  afrouxa?: (antes: unknown, depois: unknown) => boolean
  /** Só em trava: o que fica exposto ao afrouxar, em uma frase para o dono. */
  risco?: string
  rotulo: string
}

/** Voz que é um arquivo exportado do VoiceStudio (`.ovsvoice`, ou o antigo `.omnivoice`), e não um nome. */
export const ehArquivoDeVoz = (valor: string): boolean => /\.(ovsvoice|omnivoice)$/i.test(valor)

type Marcas = Pick<Setting<unknown>, 'segredo' | 'trava' | 'afrouxa' | 'risco'>

const aumentou = (antes: unknown, depois: unknown): boolean => Number(depois) > Number(antes)
/** Entrou número ou JID novo? O mesmo número escrito de outro jeito não conta. */
function entrouNovo(antes: unknown, depois: unknown): boolean {
  const tinha = new Set((antes as string[]).map(toJid))
  return (depois as string[]).some((d) => !tinha.has(toJid(d)))
}
const limite: Marcas = { trava: true, afrouxa: aumentou, risco: 'Mais mensagens automáticas por período: sobe o custo e o risco de banimento.' }

const texto = (env: string, padrao: string, rotulo: string): Setting<string> => ({ env, padrao, ler: (raw) => raw || padrao, rotulo })

const inteiro = (env: string, padrao: number, rotulo: string, marcas: Marcas = {}): Setting<number> => ({
  env,
  padrao,
  ler(raw) {
    if (raw === '') return padrao
    const n = Number(raw)
    // NaN ou 0 desligariam limites em silêncio.
    if (!Number.isInteger(n) || n < 1) throw new Error(`${rotulo}: precisa ser um número inteiro maior que zero.`)
    return n
  },
  rotulo,
  ...marcas,
})

const lista = (env: string, rotulo: string, marcas: Marcas = {}): Setting<string[]> => ({ env, padrao: [], ler: (raw) => raw.split(',').map((s) => s.trim()).filter(Boolean), rotulo, ...marcas })

/** Só identificador de grupo: um nome digitado no chat ou no comando seria gravado e nunca casaria com nada. */
const grupos = (env: string, rotulo: string): Setting<string[]> => {
  const base = lista(env, rotulo)
  return {
    ...base,
    ler(raw) {
      const jids = [...new Set(base.ler(raw))]
      if (!jids.every((jid) => /^[\d-]+@g\.us$/.test(jid))) throw new Error(`${rotulo}: use o identificador do grupo, que termina em @g.us. No painel dá para procurar pelo nome.`)
      return jids
    },
  }
}

const segredo = (env: string, rotulo: string): Setting<string> => ({
  env,
  padrao: '',
  ler(raw) {
    const chave = raw.trim()
    // Vai num cabeçalho HTTP: com um caractere proibido, o erro do fetch repetiria a chave inteira no log.
    if (!/^[\x21-\x7e]*$/.test(chave)) throw new Error(`${rotulo}: tem espaço, acento ou quebra de linha no meio.`)
    return chave
  },
  segredo: true,
  rotulo,
})

const PAINEL_URL = 'Endereço público do painel'
/** Os nomes desta própria máquina: por eles o painel já abre, e nenhum aparelho de fora chega a ela. */
const LOOPBACK = /^(localhost|.*\.localhost|127\.[\d.]+|0\.0\.0\.0|\[::1?\])\.?$/

/** Só a origem, sem barra no fim. O erro nunca repete o texto: ele pode trazer usuário e senha. */
function enderecoPublico(raw: string): string {
  const digitado = raw.trim()
  if (!digitado) return ''
  const url = URL.parse(digitado)
  if (url?.protocol === 'http:')
    throw new Error('O endereço público do painel precisa ser https. A VPN ou o túnel entrega o HTTPS; o servidor continua em 127.0.0.1.')
  if (url?.protocol !== 'https:' || url.pathname !== '/' || /[?#@\\]/.test(digitado))
    throw new Error(`${PAINEL_URL}: use só https:// e o nome, como https://maquina.rede.ts.net, sem caminho, usuário nem senha.`)
  if (LOOPBACK.test(url.hostname)) throw new Error(`${PAINEL_URL}: esse endereço só existe dentro desta máquina. Deixe vazio para o painel ficar só local.`)
  return url.origin
}

const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Esforco = (typeof ESFORCOS)[number]
const esforco = (env: string, padrao: Esforco, rotulo: string): Setting<Esforco> => ({
  env,
  padrao,
  ler(raw) {
    if (raw === '') return padrao
    if (!(ESFORCOS as readonly string[]).includes(raw)) throw new Error(`${rotulo}: use low, medium, high, xhigh ou max.`)
    return raw as Esforco
  },
  rotulo,
})

/** Os ajustes que valem na hora. O que é caminho de programa ou só faz sentido na subida fica em config.ts. */
export const SETTINGS = {
  /** Números com DDI ou JIDs, separados por vírgula. Vazia = nenhum envio pelas tools; o agente autônomo só é limitado quando ela está preenchida. */
  allowlist: lista('WHATSAPP_ALLOWLIST', 'Destinatários permitidos', {
    trava: true,
    afrouxa: (antes, depois) => entrouNovo(antes, depois) || !(depois as string[]).length,
    risco: 'O Claude passa a poder enviar a esses números. Com a lista vazia, os agentes respondem a qualquer contato do escopo deles.',
  }),
  maxPerMinute: inteiro('WHATSAPP_MAX_PER_MINUTE', 5, 'Envios por minuto', limite),
  /**
   * Modo autônomo: só liga com `on`. Qualquer outro texto desliga, e nunca é "inválido": recusado, um `off` ou
   * um `false` no ambiente deixaria valendo o `on` anterior.
   */
  agentEnabled: {
    env: 'WHATSAPP_AGENT',
    padrao: false as boolean,
    ler: (raw: string) => raw === 'on',
    trava: true,
    afrouxa: (_antes: unknown, depois: unknown) => depois === true,
    risco: 'Os agentes ativos respondem sozinhos, sem aprovação. Resposta automática a desconhecidos é o uso que o WhatsApp pune com banimento.',
    rotulo: 'Modo autônomo permitido',
  },
  /** Quem gera as respostas: 'api' (Claude API, com chave) ou 'claude' (`claude -p`, login do Claude Code). Vazio = config.ts escolhe. */
  agentEngine: {
    env: 'WHATSAPP_AGENT_ENGINE',
    padrao: '',
    ler(raw: string): string {
      if (raw !== '' && raw !== 'api' && raw !== 'claude') throw new Error('Motor dos agentes: use "api" ou "claude".')
      return raw
    },
    rotulo: 'Motor dos agentes',
  },
  agentModel: texto('WHATSAPP_AGENT_MODEL', 'claude-opus-5-5', 'Modelo dos agentes'),
  /** Modelo do chat de configuração. Vazio = o dos agentes. */
  assistantModel: texto('WHATSAPP_ASSISTANT_MODEL', '', 'Modelo do assistente de configuração'),
  /** Quanto o modelo pensa no chat de configuração. */
  assistantEffort: esforco('WHATSAPP_ASSISTANT_EFFORT', 'low', 'Esforço do assistente de configuração'),
  anthropicApiKey: segredo('ANTHROPIC_API_KEY', 'Chave da Claude API'),
  /** Teto do servidor para o campo `destinos` dos agentes: números ou JIDs, separados por vírgula. Vazia = nenhum. */
  agentTargets: lista('WHATSAPP_AGENT_DESTINOS', 'Destinos dos agentes', {
    trava: true,
    afrouxa: entrouNovo,
    risco: 'Um agente pode passar a escrever nesse número ou grupo sem aprovação.',
  }),
  agentPerChatHour: inteiro('WHATSAPP_AGENT_MAX_PER_CHAT_HOUR', 10, 'Respostas por conversa, por hora', limite),
  agentPerDay: inteiro('WHATSAPP_AGENT_MAX_PER_DAY', 200, 'Respostas por dia', limite),
  /** Minutos em silêncio num chat depois que o dono responde nele. */
  agentPauseMinutes: inteiro('WHATSAPP_AGENT_PAUSE_MINUTES', 30, 'Minutos de pausa quando o dono responde'),
  /** Quanto o agente espera o cliente parar de escrever antes de responder. */
  agentDebounceSeconds: inteiro('WHATSAPP_AGENT_DEBOUNCE_SECONDS', 8, 'Segundos de espera antes de responder'),
  /** Primeira palavra que acorda o chat de configuração (o chat do dono consigo mesmo). */
  agentWakeWord: texto('WHATSAPP_AGENT_WAKE_WORD', 'agente', 'Palavra que chama o assistente'),
  /** Caminho do modelo ggml do whisper.cpp. Vazio = áudios não são transcritos. */
  whisperModel: { ...texto('WHATSAPP_WHISPER_MODEL', '', 'Modelo de transcrição'), caminho: () => true },
  whisperLang: texto('WHATSAPP_WHISPER_LANG', 'pt', 'Idioma da transcrição'),
  /** Áudio mais longo que isto não é transcrito. */
  audioMaxSeconds: inteiro('WHATSAPP_AUDIO_MAX_SECONDS', 120, 'Maior áudio transcrito, em segundos'),
  /** Grupos cujos áudios são transcritos. Vazia = só conversa individual. Não é trava: o áudio não sai da máquina, e agente não responde em grupo. */
  audioGroups: grupos('WHATSAPP_AUDIO_GRUPOS', 'Grupos com áudio transcrito'),
  /** Mensagens mais velhas que isto saem do banco na faxina diária. */
  retentionDays: inteiro('WHATSAPP_RETENTION_DAYS', 30, 'Dias de mensagens guardadas'),
  /** Teto do catálogo de imagens: cada uma é uma cópia em disco. */
  maxImages: inteiro('WHATSAPP_MAX_IMAGES', 50, 'Imagens no catálogo'),
  /** Servidor de fala compatível com OpenAI. Padrão: o VoiceStudio desta máquina. Só é usado com uma voz definida. */
  ttsUrl: {
    ...texto('WHATSAPP_TTS_URL', 'http://127.0.0.1:3900', 'Servidor de voz'),
    trava: true,
    // Sem `afrouxa`: toda mudança pede confirmação.
    risco: 'Os textos que o agente fala passam a ir para esse servidor.',
  },
  /**
   * A voz das respostas em áudio: nome ou id de uma voz salva nesse servidor, ou o caminho de um arquivo
   * `.ovsvoice` exportado do VoiceStudio, que é importado lá no primeiro uso. Vazio = só texto.
   */
  ttsVoice: { env: 'WHATSAPP_TTS_VOICE', padrao: '', ler: (raw: string) => raw.trim(), caminho: ehArquivoDeVoz, rotulo: 'Voz das respostas' },
  ttsApiKey: segredo('WHATSAPP_TTS_API_KEY', 'Chave do servidor de voz'),
  ttsModel: texto('WHATSAPP_TTS_MODEL', '', 'Modelo de voz'),
  ttsLang: texto('WHATSAPP_TTS_LANG', 'pt', 'Idioma da voz'),
  /** Passou disso, a resposta vai em texto. Folgado de propósito: sem placa de vídeo a fala leva minutos. */
  ttsTimeoutSeconds: inteiro('WHATSAPP_TTS_TIMEOUT_SECONDS', 300, 'Segundos de espera pela voz'),
  /** Endereço pelo qual o painel é aberto de fora desta máquina, com `https://`. Vazio = só local. Entra na lista de endereços aceitos. */
  painelUrl: {
    env: 'WHATSAPP_PAINEL_URL',
    padrao: '',
    ler: enderecoPublico,
    trava: true,
    // Sem `afrouxa`: toda mudança pede confirmação, até apagar. A frase serve aos dois casos.
    risco: 'Com um endereço aqui, o painel passa a aceitar acesso por ele; vazio, só abre nesta máquina.',
    rotulo: PAINEL_URL,
  },
} satisfies Record<string, Setting<unknown>>

export type SettingKey = keyof typeof SETTINGS
export type SettingValue<K extends SettingKey> = ReturnType<(typeof SETTINGS)[K]['ler']>
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[]

const entrada = (chave: string): Setting<unknown> => {
  if (!Object.hasOwn(SETTINGS, chave)) throw new Error(`Não existe o ajuste "${chave}".`)
  return SETTINGS[chave as SettingKey]
}

/** O valor de um texto gravado. Sem texto, ou com um texto estragado à mão no banco, vale o padrão. */
export function settingValue<K extends SettingKey>(chave: K, raw: string | undefined): SettingValue<K> {
  const s = entrada(chave)
  if (raw === undefined) return s.padrao as SettingValue<K>
  try {
    return s.ler(raw) as SettingValue<K>
  } catch {
    return s.padrao as SettingValue<K>
  }
}

/** O texto deste ajuste no ambiente e a variável de onde ele veio. Texto ausente = variável não definida. */
export function settingFromEnv(env: Ambiente, chave: SettingKey): { variavel: string; raw?: string } {
  const variavel = entrada(chave).env ?? ''
  // WHATSAPP_AGENT_PAUSE_HOURS é o nome antigo, em horas: ainda vale para quem já o tem no .env.
  const horas = env.WHATSAPP_AGENT_PAUSE_HOURS
  if (chave === 'agentPauseMinutes' && !env[variavel] && horas) {
    const n = Number(horas)
    return { variavel: 'WHATSAPP_AGENT_PAUSE_HOURS', raw: Number.isInteger(n) ? String(n * 60) : horas }
  }
  return { variavel, raw: env[variavel] }
}

/**
 * Traz para o banco o que mudou no ambiente desde a última subida. Devolve o nome das variáveis com valor
 * inválido, sem o valor (pode ser segredo): elas não são gravadas, e o ajuste segue com o valor anterior.
 */
export function seedFromEnv(store: Gravador, env: Ambiente): string[] {
  const invalidas: string[] = []
  for (const chave of SETTING_KEYS) {
    const { variavel, raw } = settingFromEnv(env, chave)
    // Campo do plugin não preenchido chega como texto vazio: nunca visto, é o mesmo que nada ter mudado.
    if (raw === undefined || raw === (store.setting(`env:${chave}`) ?? '')) continue
    if (raw === '') store.deleteSetting(`cfg:${chave}`) // o dono apagou o campo: volta ao padrão
    else {
      try {
        SETTINGS[chave].ler(raw)
      } catch {
        invalidas.push(variavel)
        continue
      }
      store.setSetting(`cfg:${chave}`, raw)
    }
    store.setSetting(`env:${chave}`, raw)
  }
  return invalidas
}

export const readSetting = <K extends SettingKey>(store: Leitor, chave: K): SettingValue<K> => settingValue(chave, store.setting(`cfg:${chave}`))

/** Muda um ajuste, valendo na hora. Lança com frase para o dono se a chave não existir ou o valor for inválido. */
export function writeSetting(store: Gravador, chave: string, raw: string): void {
  entrada(chave).ler(raw)
  store.setSetting(`cfg:${chave}`, raw)
}

/**
 * A chave do servidor de voz e o arquivo de voz em uso são enviados a `ttsUrl`: trocar só o endereço os entregaria a
 * outro servidor. Devolve o motivo da recusa, ou `undefined` se pode. Em `mudancas`, o texto novo de cada ajuste do
 * mesmo pedido: `null` = volta ao padrão; ausente = não muda. Quem muda `ttsUrl` a pedido de alguém passa por aqui.
 */
export function voiceServerRefusal(store: Leitor, mudancas: { ttsUrl?: string | null; ttsApiKey?: string | null; ttsVoice?: string | null }): string | undefined {
  if (mudancas.ttsUrl === undefined) return undefined
  const origem = (endereco: string) => {
    const u = URL.parse(endereco)
    return u ? `${u.protocol}//${u.host}` : undefined // `origin` seria "null" fora de http e https
  }
  const nova = origem(settingValue('ttsUrl', mudancas.ttsUrl ?? undefined))
  if (nova !== undefined && nova === origem(readSetting(store, 'ttsUrl'))) return undefined
  const voz = mudancas.ttsVoice === undefined ? readSetting(store, 'ttsVoice') : settingValue('ttsVoice', mudancas.ttsVoice ?? undefined)
  if (ehArquivoDeVoz(voz))
    return 'Este é outro servidor de voz, e o arquivo de voz em uso seria enviado a ele. Desligue a voz ou escolha uma voz da lista, troque o endereço e envie o arquivo de novo.'
  if (mudancas.ttsApiKey === undefined && readSetting(store, 'ttsApiKey'))
    return 'Este é outro servidor de voz, e a chave guardada seria enviada a ele. Informe a chave de novo, ou apague-a, junto com o endereço.'
  return undefined
}

/**
 * Confere um valor pedido pelo dono no painel ou no chat de configuração. Devolve o texto a gravar, ou `null` se é
 * voltar ao padrão (texto vazio). Lança com frase para o dono, que nunca repete o valor.
 */
export function checkSetting(chave: SettingKey, texto: string): string | null {
  const { ler, caminho, rotulo } = entrada(chave)
  const lido = ler(texto)
  // Vazio é o padrão: apagar a linha faz a origem dizer isso.
  if (texto.trim() === '') return null
  if (caminho?.(String(lido))) throw new Error(`${rotulo}: ${E_CAMINHO}`)
  return texto
}
export const E_CAMINHO = 'isto é um caminho de arquivo: muda no ambiente ou pelo comando `ajuste`.'

/** Grava as mudanças já conferidas por `checkSetting`. Devolve o motivo se o servidor de voz não pode mudar assim: nada é gravado. */
export function saveSettings(store: Gravador, mudancas: ReadonlyMap<SettingKey, string | null>): string | undefined {
  const recusa = voiceServerRefusal(store, { ttsUrl: mudancas.get('ttsUrl'), ttsApiKey: mudancas.get('ttsApiKey'), ttsVoice: mudancas.get('ttsVoice') })
  if (recusa) return recusa
  // O endereço por último: se a gravação parar no meio, a chave e a voz antigas não ficam valendo com o servidor novo.
  for (const [chave, texto] of [...mudancas].sort(([a], [b]) => +(a === 'ttsUrl') - +(b === 'ttsUrl')))
    if (texto === null) resetSetting(store, chave)
    else writeSetting(store, chave, texto)
  return undefined
}

/** Volta um ajuste ao padrão. */
export function resetSetting(store: Gravador, chave: string): void {
  entrada(chave)
  store.deleteSetting(`cfg:${chave}`)
}

export type SettingInfo = { rotulo: string; valor: unknown; origem: 'padrão' | 'ambiente' | 'alterado'; trava: boolean; segredo: boolean }

/** Todos os ajustes, para mostrar. Segredo aparece só como definido (`true`) ou não (`false`). */
export function describeSettings(store: Leitor): Record<SettingKey, SettingInfo> {
  const info = (chave: SettingKey): SettingInfo => {
    const s = entrada(chave)
    const raw = store.setting(`cfg:${chave}`)
    const valor = settingValue(chave, raw)
    return {
      rotulo: s.rotulo,
      valor: s.segredo ? !!valor : valor,
      origem: raw === undefined ? 'padrão' : raw === store.setting(`env:${chave}`) ? 'ambiente' : 'alterado',
      trava: !!s.trava,
      segredo: !!s.segredo,
    }
  }
  return Object.fromEntries(SETTING_KEYS.map((chave) => [chave, info(chave)])) as Record<SettingKey, SettingInfo>
}

// Segredos que não são ajuste do registro (o cabeçalho de um servidor MCP, por exemplo). Nenhuma listagem os devolve.
export const setSecret = (store: Gravador, nome: string, valor: string): void => store.setSetting(`seg:${nome}`, valor)
export const getSecret = (store: Leitor, nome: string): string | undefined => store.setting(`seg:${nome}`)
export const hasSecret = (store: Leitor, nome: string): boolean => !!getSecret(store, nome)
