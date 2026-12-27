// Travas de envio: allowlist de destinatários, limite por minuto e validação de imagens.
import { mkdir, readFile, realpath, stat } from 'node:fs/promises'
import { sep } from 'node:path'

/** Aceita JID completo ou número de telefone (qualquer formatação) e devolve o JID. */
export const toJid = (chat: string): string =>
  chat.includes('@') ? chat.trim() : `${chat.replace(/\D/g, '')}@s.whatsapp.net`

/** Teto como função: valor inválido não vale, fica o último válido; sem nenhum válido, 0, que recusa tudo. */
function liveMax(max: number | (() => number)): () => number {
  const valid = (n: number) => Number.isInteger(n) && n >= 1
  if (typeof max === 'function') {
    let last = 0
    return () => {
      const n = max()
      return valid(n) ? (last = n) : last
    }
  }
  // NaN ou 0 desligariam o limite em silêncio; falha alto na subida.
  if (!valid(max)) throw new Error(`Limite de envio inválido: ${max}`)
  return () => max
}

/** Janela deslizante por chave: devolve true (e conta o uso) enquanto houver saldo; `left` consulta o saldo. `max` como função é lido a cada uso. */
export function makeRateLimit(max: number | (() => number), windowMs: number, now: () => number = Date.now) {
  const limit = liveMax(max)
  // ponytail: janela em memória, zera no restart; persistir se o limite precisar valer entre reinícios.
  const used = new Map<string, number[]>()
  const recent = (key: string) => (used.get(key) ?? []).filter((t) => now() - t < windowMs)
  const take = (key = ''): boolean => {
    const list = recent(key)
    const ok = list.length < limit()
    if (ok) list.push(now())
    if (list.length) used.set(key, list)
    else used.delete(key) // chat que parou de escrever não ocupa memória para sempre
    return ok
  }
  /** `left`: quantos usos ainda cabem na janela, sem gastar nenhum. Nunca negativo, mesmo se o teto baixou no meio da janela. */
  return Object.assign(take, { left: (key = ''): number => Math.max(0, limit() - recent(key).length) })
}

/** Allowlist vazia recusa tudo: enviar exige opt-in explícito por destinatário. Lista e teto como função são lidos a cada envio. */
export function makeSendGuard(allowlist: string[] | (() => string[]), maxPerMinute: number | (() => number), now: () => number = Date.now) {
  const max = liveMax(maxPerMinute)
  const underLimit = makeRateLimit(max, 60_000, now)
  return (chat: string): { jid: string } | { error: string } => {
    const jid = toJid(chat)
    const allowed = new Set((typeof allowlist === 'function' ? allowlist() : allowlist).map((s) => s.trim()).filter(Boolean).map(toJid))
    if (!allowed.has(jid))
      return { error: `Destinatário ${jid} fora da allowlist (WHATSAPP_ALLOWLIST). Envio recusado.` }
    if (!underLimit())
      return { error: `Limite de ${max()} envios por minuto atingido. Tente de novo em instantes.` }
    return { jid }
  }
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** Tipo pela assinatura do conteúdo, nunca pela extensão: é o que impede mandar outro arquivo como "imagem". */
export function imageMime(b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | undefined {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg'
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return undefined
}

/**
 * Carrega a imagem a enviar, de um arquivo ou de base64. Com `dir`, o arquivo tem de estar dentro
 * dela (links simbólicos resolvidos). Devolve erro em texto, pronto para mostrar ao Claude.
 */
export async function loadImage(
  src: { path?: string; base64?: string },
  dir?: string,
): Promise<{ image: Buffer; mime: string } | { error: string }> {
  if (!src.path === !src.base64) return { error: 'Informe exatamente um: path ou base64.' }
  let image: Buffer
  if (src.path) {
    try {
      if (dir) await mkdir(dir, { recursive: true }) // pasta ainda não criada não pode virar "arquivo ilegível"
      const real = await realpath(src.path)
      if (dir && !real.startsWith((await realpath(dir)) + sep))
        return { error: `Só arquivos dentro de ${dir} podem ser usados (WHATSAPP_MEDIA_DIR).` }
      if ((await stat(real)).size > MAX_IMAGE_BYTES) return { error: 'Imagem maior que 5 MB.' }
      image = await readFile(real)
    } catch {
      return { error: `Não consegui ler o arquivo ${src.path}.` }
    }
  } else image = Buffer.from(src.base64!, 'base64')
  if (image.length > MAX_IMAGE_BYTES) return { error: 'Imagem maior que 5 MB.' }
  const mime = imageMime(image)
  return mime ? { image, mime } : { error: 'O conteúdo não é uma imagem JPEG, PNG ou WebP.' }
}
