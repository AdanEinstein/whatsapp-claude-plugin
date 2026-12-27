// Texto para mensagem de voz: um servidor de fala compatível com a API da OpenAI
// (POST /v1/audio/speech; o VoiceStudio, nesta máquina ou em outra, com GPU ou só CPU) gera o
// áudio com a voz configurada e o ffmpeg converte para ogg/opus, o formato das mensagens de voz
// do WhatsApp. A voz é o nome de uma já salva no servidor ou um arquivo `.ovsvoice` exportado do
// VoiceStudio, que este servidor importa lá sozinho. Desligado enquanto WHATSAPP_TTS_VOICE estiver vazio.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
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

const auth = (): Record<string, string> => (config.ttsApiKey ? { authorization: `Bearer ${config.ttsApiKey}` } : {})
// Listar vozes e importar o arquivo são rápidos; quem demora é a fala.
const ADMIN_TIMEOUT_MS = 60_000
const body = async (res: Response): Promise<string> => (await res.text()).slice(0, 200)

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

let starting: Promise<void> | undefined
/**
 * Liga o VoiceStudio desta máquina quando ele está fechado, para o dono não ter de abri-lo: qualquer comando
 * do `voicestudio` que mexe em vozes sobe o app em segundo plano, sem janela, e o app se desliga sozinho depois
 * de 10 minutos parado. Só vale para servidor nesta máquina; em outra, ou com WHATSAPP_TTS_START=0, não faz nada.
 * Não ligou: rejeita com o motivo, e a resposta vai em texto.
 */
export function ensureSpeechServer(run: (command: string) => Promise<void> = runCli): Promise<void> {
  return (starting ??= (async () => {
    if (!config.ttsStart || !LOCAL.test(new URL(config.ttsUrl).hostname)) return
    try {
      // Qualquer resposta conta, até recusa por chave: o servidor está de pé.
      await fetch(new URL('/v1/audio/voices', config.ttsUrl), { headers: auth(), signal: AbortSignal.timeout(3000) })
      return
    } catch {
      // fechado (ou ocupado demais para responder: aí o comando abaixo só lista as vozes e volta)
    }
    logger.warn('servidor de voz fechado: ligando o VoiceStudio em segundo plano')
    await run(config.ttsStart)
  })().finally(() => (starting = undefined)))
}

/** Onde fica guardado o id que o servidor de fala deu à voz importada (o store, em produção). */
export type VoiceMemory = { get: () => string | undefined; set: (value: string) => void }

/** Os ids das vozes que o servidor de fala tem agora (`GET /v1/audio/voices`, extensão do VoiceStudio). */
async function serverVoices(): Promise<Set<string>> {
  const res = await fetch(new URL('/v1/audio/voices', config.ttsUrl), { headers: auth(), signal: AbortSignal.timeout(ADMIN_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Servidor de voz respondeu ${res.status} ao listar as vozes: ${await body(res)}`)
  const list = ((await res.json()) as { voices?: { voice_id?: unknown; id?: unknown }[] }).voices ?? []
  return new Set(list.map((v) => v.voice_id ?? v.id).filter((id): id is string => typeof id === 'string'))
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
  memory.set(JSON.stringify({ key, id }))
  logger.warn({ arquivo: basename(path), id }, 'voz importada no servidor de fala')
  return id
}

/**
 * Devolve a função que diz qual voz pedir ao servidor de fala: o nome configurado, ou o id da voz importada
 * do arquivo. Duas respostas ao mesmo tempo esperam a mesma importação, para a voz não entrar duas vezes.
 */
export function makeVoiceId(memory: VoiceMemory): () => Promise<string> {
  let running: Promise<string> | undefined
  return () => {
    if (!isVoiceFile()) return Promise.resolve(config.ttsVoice)
    return (running ??= importedVoice(memory).finally(() => (running = undefined)))
  }
}

/** Sintetiza `text` com a voz dada (padrão: a configurada) e devolve a mensagem de voz pronta para enviar. */
export async function synthesize(text: string, voice: string = config.ttsVoice): Promise<Buffer> {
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
  return toVoiceNote(Buffer.from(await res.arrayBuffer()))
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
  return async (...args: A): Promise<R> => {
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
}
