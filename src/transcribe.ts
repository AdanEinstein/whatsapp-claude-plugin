// Transcrição local de áudio: ffmpeg converte para WAV 16 kHz e o whisper.cpp transcreve.
// O áudio não sai da máquina. Desligado enquanto WHATSAPP_WHISPER_MODEL não apontar um modelo.
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { WAMessage } from 'baileys'
import { config } from './config.ts'
import { logger } from './logger.ts'
import { innerContent, timestampSeconds } from './store.ts'

const run = promisify(execFile)
// Só áudio recente: histórico e reentregas antigas não valem a CPU.
const MAX_AGE_MS = 10 * 60_000

/** Tira marcações que não são fala: tempos `[00:00 --> 00:05]`, `[BLANK_AUDIO]`, `[Música]`. */
export const cleanTranscript = (out: string): string => out.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()

/** Transcreve um áudio em qualquer formato que o ffmpeg leia (o WhatsApp manda ogg/opus). */
export async function whisperTranscribe(audio: Buffer): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wa-audio-')) // 0700: só este usuário lê
  try {
    const src = join(dir, 'in')
    const wav = join(dir, 'out.wav')
    await writeFile(src, audio, { mode: 0o600 })
    // O whisper-cli só aceita WAV PCM 16 bits, 16 kHz, mono.
    await run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], {
      timeout: 60_000,
    })
    const { stdout } = await run(
      config.whisperBin,
      ['-m', config.whisperModel, '-f', wav, '-l', config.whisperLang, '-nt', '-np'],
      { timeout: 5 * 60_000, maxBuffer: 1024 * 1024 },
    )
    const text = cleanTranscript(stdout)
    // Só tamanhos, nunca o conteúdo: dá para ver onde um áudio "sumiu" sem expor a conversa.
    logger.info({ bytes: audio.length, rawChars: stdout.length, chars: text.length }, 'áudio transcrito')
    return text
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export type AudioDeps = {
  download: (m: WAMessage) => Promise<Buffer>
  transcribe: (audio: Buffer) => Promise<string>
  maxSeconds: number
  /** Grupos escolhidos pelo dono; os outros ficam de fora. */
  groups: readonly string[]
  now?: () => number
}

/**
 * Devolve uma função que troca um áudio pela sua transcrição, como mensagem de texto comum.
 * Tudo que não for áudio recente e curto de conversa individual ou de grupo escolhido volta intocado; falha também.
 */
export function makeAudioTranscriber(d: AudioDeps) {
  const now = d.now ?? Date.now
  // ponytail: uma transcrição por vez, o whisper já usa todos os núcleos; trocar por um pool
  // se a fila de áudios crescer.
  let queue: Promise<unknown> = Promise.resolve()
  // ponytail: ids dos áudios transcritos, em memória; zera no restart e a resposta volta a ser texto.
  const audioIds = new Set<string>()

  const withTranscript = async (m: WAMessage): Promise<WAMessage> => {
    const audio = innerContent(m)?.audioMessage
    const chat = m.key?.remoteJid
    if (!audio || !chat || !(/@(s\.whatsapp\.net|lid)$/.test(chat) || d.groups.includes(chat))) return m
    const ageMs = now() - timestampSeconds(m.messageTimestamp) * 1000
    if (ageMs > MAX_AGE_MS || (audio.seconds ?? 0) > d.maxSeconds) {
      logger.info({ ageMs, seconds: audio.seconds }, 'áudio antigo ou longo demais: não transcrito')
      return m // segue como `[audio]`
    }
    const job = queue.then(async () => d.transcribe(await d.download(m)))
    queue = job.catch(() => {})
    try {
      const text = await job
      // Vira texto comum: agente, chat de configuração e read_messages não precisam saber de áudio.
      if (!text) return m
      if (audioIds.size > 1000) audioIds.clear()
      if (m.key.id) audioIds.add(m.key.id)
      // A mensagem que o áudio cita segue junto: é contexto da conversa, como em qualquer resposta.
      const quoted = audio.contextInfo?.quotedMessage
      return { ...m, message: quoted ? { extendedTextMessage: { text, contextInfo: { quotedMessage: quoted } } } : { conversation: text } }
    } catch (e) {
      logger.error(e) // sem whisper/ffmpeg, download falhou: a mensagem segue como `[audio]`
      return m
    }
  }
  /** A mensagem com este id chegou como áudio? Serve para responder áudio com áudio. */
  return Object.assign(withTranscript, { wasAudio: (id: string): boolean => audioIds.has(id) })
}
