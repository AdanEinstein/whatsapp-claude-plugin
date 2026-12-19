// Texto para mensagem de voz: um servidor de fala compatível com a API da OpenAI
// (POST /v1/audio/speech, ex.: VoiceStudio numa máquina com GPU) gera o áudio com a voz
// configurada e o ffmpeg converte para ogg/opus, o formato das mensagens de voz do WhatsApp.
// Desligado enquanto WHATSAPP_TTS_URL e WHATSAPP_TTS_VOICE não estiverem definidos.
import { execFile } from 'node:child_process'
import { config } from './config.ts'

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

/** Sintetiza `text` com a voz configurada e devolve a mensagem de voz pronta para enviar. */
export async function synthesize(text: string): Promise<Buffer> {
  const res = await fetch(new URL('/v1/audio/speech', config.ttsUrl), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(config.ttsApiKey && { authorization: `Bearer ${config.ttsApiKey}` }),
    },
    body: JSON.stringify({
      input: text,
      voice: config.ttsVoice,
      response_format: 'wav',
      language: config.ttsLang, // extensão do VoiceStudio; outros servidores ignoram
      ...(config.ttsModel && { model: config.ttsModel }),
    }),
    signal: AbortSignal.timeout(config.ttsTimeoutSeconds * 1000),
  })
  if (!res.ok) throw new Error(`Servidor de voz respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return toVoiceNote(Buffer.from(await res.arrayBuffer()))
}
