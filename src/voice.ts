// Texto para mensagem de voz: um servidor de fala compatível com a API da OpenAI
// (POST /v1/audio/speech; o VoiceStudio, nesta máquina ou em outra, com GPU ou só CPU) gera o
// áudio com a voz configurada e o ffmpeg converte para ogg/opus, o formato das mensagens de voz
// do WhatsApp. A voz é o nome de uma já salva no servidor ou um arquivo `.ovsvoice` exportado do
// VoiceStudio, que este servidor importa lá sozinho. Desligado enquanto WHATSAPP_TTS_VOICE estiver vazio.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { config } from './config.ts'
import { logger } from './logger.ts'
import { ehArquivoDeVoz } from './settings.ts'

/** Há voz configurada? Sem ela, tudo segue em texto. */
export const voiceOn = (): boolean => !!config.ttsVoice
/** A voz configurada é um arquivo de voz do VoiceStudio (`.ovsvoice`, ou o antigo `.omnivoice`), e não um nome? */
export const isVoiceFile = (voice: string = config.ttsVoice): boolean => ehArquivoDeVoz(voice)
/** O caminho do arquivo de voz, com `~/` resolvido: é assim que se costuma escrever na configuração do plugin. */
export const voiceFilePath = (voice: string = config.ttsVoice): string => (/^~[\\/]/.test(voice) ? join(homedir(), voice.slice(2)) : voice)

/** O endereço do servidor de voz para mostrar, sem usuário nem senha que alguém tenha posto nele. */
export function shownTtsUrl(address: string = config.ttsUrl): string {
  const url = URL.parse(address)
  if (!url || !/^https?:$/.test(url.protocol)) return address.replace(/[^/]*@/, '') // não funciona como endereço, mas pode levar a senha
  if (!url.username && !url.password) return address
  url.username = url.password = ''
  return url.href
}

const auth = (): Record<string, string> => (config.ttsApiKey ? { authorization: `Bearer ${config.ttsApiKey}` } : {})
// Listar vozes e importar o arquivo são rápidos; quem demora é a fala.
const ADMIN_TIMEOUT_MS = 60_000
// O trecho vai para o dono, o banco e o log: um servidor que repita a chave na recusa não a leva junto.
const body = async (res: Response): Promise<string> => {
  const text = await res.text()
  return (config.ttsApiKey ? text.replaceAll(config.ttsApiKey, '***') : text).slice(0, 200)
}

/** Qualquer áudio que o ffmpeg leia vira ogg/opus mono 48 kHz. */
export function toVoiceNote(audio: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'ffmpeg',
      ['-v', 'error', '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', '-f', 'ogg', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024, timeout: 60_000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
    child.stdin?.on('error', reject) // ffmpeg ausente ou morreu antes de ler
    child.stdin?.end(audio)
  })
}

// O comando de terminal do VoiceStudio sobe o app sem janela e só volta com o servidor pronto.
const START_TIMEOUT_MS = 180_000
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])$/
const runCli = (command: string): Promise<void> =>
  new Promise((resolve, reject) =>
    execFile(command, ['voices', 'list', '--json'], { timeout: START_TIMEOUT_MS }, (error, _out, stderr) =>
      error ? reject(new Error(`Não consegui ligar o VoiceStudio (${command}): ${(String(stderr) || error.message).trim().slice(0, 200)}`)) : resolve(),
    ),
  )

/** O servidor de voz responde? Só olha, em até 3 s: não liga nada. Qualquer resposta conta, até recusa por chave. */
export async function speechServerUp(): Promise<boolean> {
  try {
    await fetch(new URL('/v1/audio/voices', config.ttsUrl), { headers: auth(), signal: AbortSignal.timeout(3000) })
    return true
  } catch {
    return false
  }
}

let starting: Promise<void> | undefined
let turningOn = false
/** O VoiceStudio está sendo ligado agora? */
export const speechServerStarting = (): boolean => turningOn
/**
 * Liga o VoiceStudio desta máquina quando ele está fechado, para o dono não ter de abri-lo: qualquer comando
 * do `voicestudio` que mexe em vozes sobe o app em segundo plano, sem janela, e o app se desliga sozinho depois
 * de 10 minutos parado. Só vale para servidor nesta máquina; em outra, ou com WHATSAPP_TTS_START=0, não faz nada.
 * Não ligou: rejeita com o motivo, e a resposta vai em texto.
 */
export function ensureSpeechServer(run: (command: string) => Promise<void> = runCli): Promise<void> {
  return (starting ??= (async () => {
    if (!config.ttsStart || !LOCAL.test(new URL(config.ttsUrl).hostname)) return
    // Sem resposta: fechado (ou ocupado demais para responder: aí o comando abaixo só lista as vozes e volta).
    if (await speechServerUp()) return
    logger.warn('servidor de voz fechado: ligando o VoiceStudio em segundo plano')
    turningOn = true
    await run(config.ttsStart).finally(() => (turningOn = false))
  })().finally(() => (starting = undefined)))
}

/** Onde fica guardado o id que o servidor de fala deu à voz importada (o store, em produção). */
export type VoiceMemory = { get: () => string | undefined; set: (value: string) => void }

/** As vozes que o servidor de fala tem agora (`GET /v1/audio/voices`, extensão do VoiceStudio). Sem nome, vale o id. */
export async function listVoices(): Promise<{ id: string; nome: string }[]> {
  const res = await fetch(new URL('/v1/audio/voices', config.ttsUrl), { headers: auth(), signal: AbortSignal.timeout(ADMIN_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Servidor de voz respondeu ${res.status} ao listar as vozes: ${await body(res)}`)
  const list = ((await res.json()) as { voices?: { voice_id?: unknown; id?: unknown; name?: unknown }[] }).voices ?? []
  return list.flatMap((v) => {
    const id = v.voice_id ?? v.id
    if (typeof id !== 'string') return []
    // O nome vem de fora: é só dado, e cortado. O id não é cortado, senão deixaria de ser o da voz.
    return [{ id, nome: (typeof v.name === 'string' && v.name.trim().slice(0, 100)) || id }]
  })
}

const serverVoices = async (): Promise<Set<string>> => new Set((await listVoices()).map((v) => v.id))

/** O id já guardado da voz do arquivo em uso, sem falar com o servidor nem ler o arquivo; vazio se ainda não há. */
export function savedVoiceId(memory: VoiceMemory): string {
  try {
    const saved = JSON.parse(memory.get() || '{}') as { key?: unknown; id?: unknown; arquivo?: unknown }
    if (saved.arquivo !== undefined && saved.arquivo !== voiceFilePath()) return ''
    return typeof saved.key === 'string' && saved.key.endsWith(`@${config.ttsUrl}`) && typeof saved.id === 'string' ? saved.id : ''
  } catch {
    return ''
  }
}

/**
 * O id, no servidor de fala, da voz do arquivo `.ovsvoice`. Importa o arquivo (`POST /personas/import`, do
 * VoiceStudio) na primeira vez e guarda o id; depois só confere que a voz ainda está lá. A conferência é a cada
 * uso de propósito: pedida uma voz que não existe, o servidor fala com a voz padrão dele em vez de recusar, e o
 * contato ouviria a voz errada. Arquivo trocado ou outro servidor: importa de novo.
 */
async function importedVoice(memory: VoiceMemory): Promise<string> {
  const path = voiceFilePath()
  const file = await readFile(path)
  const key = `${createHash('sha256').update(file).digest('hex')}@${config.ttsUrl}`
  let saved: { key?: unknown; id?: unknown } = {}
  try {
    saved = JSON.parse(memory.get() || '{}') ?? {}
  } catch {
    // lembrança estragada: importa de novo
  }
  if (saved.key === key && typeof saved.id === 'string' && (await serverVoices()).has(saved.id)) return saved.id
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(file)]), basename(path)) // o servidor confere a extensão pelo nome
  const res = await fetch(new URL('/personas/import', config.ttsUrl), { method: 'POST', headers: auth(), body: form, signal: AbortSignal.timeout(ADMIN_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Servidor de voz recusou o arquivo de voz (${res.status}): ${await body(res)}`)
  const id = ((await res.json()) as { profile_id?: unknown }).profile_id
  if (typeof id !== 'string' || !id) throw new Error('Servidor de voz não devolveu o id da voz importada')
  memory.set(JSON.stringify({ key, id, arquivo: path }))
  logger.warn({ arquivo: basename(path), id }, 'voz importada no servidor de fala')
  return id
}

/**
 * Devolve a função que diz qual voz pedir ao servidor de fala: o nome configurado, ou o id da voz importada
 * do arquivo. Duas respostas ao mesmo tempo esperam a mesma importação, para a voz não entrar duas vezes.
 */
export function makeVoiceId(memory: VoiceMemory): () => Promise<string> {
  // Por voz e servidor: trocado um deles no meio de uma importação, quem chega não recebe o id da voz antiga.
  const running = new Map<string, Promise<string>>()
  return () => {
    if (!isVoiceFile()) return Promise.resolve(config.ttsVoice)
    const key = `${config.ttsVoice}\n${config.ttsUrl}`
    let importing = running.get(key)
    if (!importing) running.set(key, (importing = importedVoice(memory).finally(() => running.delete(key))))
    return importing
  }
}

/** Pede a fala de `text` ao servidor, com a voz dada (padrão: a configurada), e devolve o WAV. */
export async function speak(text: string, voice: string = config.ttsVoice): Promise<Buffer> {
  const res = await fetch(new URL('/v1/audio/speech', config.ttsUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...auth() },
    body: JSON.stringify({
      input: text,
      voice,
      response_format: 'wav',
      language: config.ttsLang, // extensão do VoiceStudio; outros servidores ignoram
      ...(config.ttsModel && { model: config.ttsModel }),
    }),
    signal: AbortSignal.timeout(config.ttsTimeoutSeconds * 1000),
  }).catch((e: unknown) => {
    // O motivo vai ao dono: "operation was aborted" não diz nada a ele.
    if (e instanceof Error && e.name === 'TimeoutError') throw new Error(`O servidor de voz não terminou a gravação em ${config.ttsTimeoutSeconds} s`)
    throw e
  })
  if (!res.ok) throw new Error(`Servidor de voz respondeu ${res.status}: ${await body(res)}`)
  return Buffer.from(await res.arrayBuffer())
}

/** Sintetiza `text` e devolve a mensagem de voz pronta para enviar. */
export async function synthesize(text: string, voice: string = config.ttsVoice): Promise<Buffer> {
  return toVoiceNote(await speak(text, voice))
}

/** Traduz uma falha de voz para uma frase que diz o que fazer. A primeira linha que casar vale. */
export function voiceHint(erro: string, ctx: { url: string; arquivo?: string; segundos: number }): string {
  const has = (...parts: string[]) => parts.some((part) => erro.includes(part))
  if (has('clone_ref_too_long'))
    return 'O trecho de referência da voz passou de 20 s. No VoiceStudio, corte para 3 a 10 s e exporte o arquivo de novo.'
  if (has('não terminou a gravação'))
    return `A gravação passou de ${ctx.segundos} s. Sem placa de vídeo a fala leva minutos: aumente o tempo de espera da voz ou use respostas mais curtas.`
  if (has('Não consegui ligar o VoiceStudio')) return 'Não consegui ligar o VoiceStudio nesta máquina. Abra o VoiceStudio, ou confira o comando dele.'
  if (has('ECONNREFUSED', 'fetch failed', 'ENOTFOUND')) return `O servidor de voz não respondeu em ${ctx.url}. Abra o VoiceStudio ou confira o endereço.`
  if (has('respondeu 401', 'respondeu 403', '(401)', '(403)')) return 'O servidor de voz recusou a chave. Confira a chave do servidor de voz.'
  if (has('recusou o arquivo de voz')) return 'O VoiceStudio não aceitou o arquivo de voz. Exporte de novo, com "Include voice clip" marcado.'
  if (has('ENOENT') && has('ffmpeg')) return 'Falta o `ffmpeg` nesta máquina: sem ele o áudio não vira mensagem de voz.'
  if (has('ENOENT') && ctx.arquivo) return `O arquivo de voz não está mais em ${ctx.arquivo}. Envie o arquivo de novo.`
  return `A voz falhou: ${erro}.`
}

export const MAX_VOICE_BYTES = 50 * 1024 * 1024

/**
 * Guarda um arquivo de voz em `dir` e devolve o caminho. Do nome só sobra a última parte, sem caractere estranho;
 * um arquivo que já existe não é sobrescrito. O conteúdo é a gravação da voz do dono: nunca vai para log.
 */
export async function storeVoiceFile(dir: string, nome: string, bytes: Buffer): Promise<string> {
  const clean = basename(nome.replaceAll('\\', '/')).normalize('NFC').replace(/[^\p{L}\p{N} ._-]/gu, '')
  const extension = clean.slice(clean.lastIndexOf('.'))
  if (!isVoiceFile(clean)) throw new Error('Envie um arquivo .ovsvoice (ou .omnivoice) exportado do VoiceStudio.')
  if (!bytes.length) throw new Error('O arquivo de voz está vazio.')
  if (bytes.length > MAX_VOICE_BYTES) throw new Error('Arquivo de voz maior que 50 MB.')
  const path = join(dir, (clean.slice(0, -extension.length).slice(0, 60) || 'voz') + extension)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(path, bytes, { mode: 0o600, flag: 'wx' })
  return path
}

/** Onde fica guardada a última falha de voz, para o dono ver em `whatsapp_config`. */
export type VoiceFailure = { quando: string; erro: string }
const RETRY_MS = 10 * 60_000

/**
 * Envolve o envio em voz: depois de uma falha, a voz fica em pausa por 10 minutos e as chamadas rejeitam
 * na hora, para a resposta ir em texto sem esperar o tempo limite de novo. `remember` guarda a falha.
 */
export function guardVoice<A extends unknown[], R>(send: (...args: A) => Promise<R>, remember: (failure: VoiceFailure) => void, now: () => number = Date.now) {
  let downUntil = 0
  let last = ''
  const guarded = async (...args: A): Promise<R> => {
    if (now() < downUntil) throw new Error(`voz em pausa por 10 minutos depois de falhar (${last})`)
    try {
      return await send(...args)
    } catch (e) {
      last = (e instanceof Error ? e.message : String(e)).slice(0, 300)
      downUntil = now() + RETRY_MS
      remember({ quando: new Date(now()).toISOString(), erro: last })
      throw e
    }
  }
  return Object.assign(guarded, {
    /** `pausadaAte` 0 ou já vencido = sem pausa. */
    state: () => ({ pausadaAte: downUntil, ultimoErro: last }),
    /** Tira da pausa; a última falha guardada fica. */
    reset: () => void (downUntil = 0),
  })
}
