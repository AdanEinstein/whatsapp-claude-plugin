// Travas de envio: allowlist de destinatários, limite por minuto, validação de imagens e dos anexos que vêm de ferramenta.
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'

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

/** Os jeitos de entregar ao contato um arquivo que uma ferramenta devolveu. */
export const COMO = ['texto', 'documento', 'imagem', 'audio'] as const
export type Como = (typeof COMO)[number]
export const MAX_ATTACH_BYTES = 10 * 1024 * 1024
/** Anexos entregues por resposta. */
export const MAX_ATTACHMENTS = 3
export type FileKind = { mime: string; ext: string; como: readonly Como[] }

/** Dentro de um Office: o arquivo que diz qual é, e o que cada um vira. */
const OFFICE = [
  ['word/document.xml', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xl/workbook.xml', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['ppt/presentation.xml', 'pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
] as const
const OFFICE_ENTRY = /^(\[Content_Types\]\.xml$|(_rels|docProps|docMetadata|customXml|word|xl|ppt)\/)/
const OFFICE_ACTIVE = /vba|activeX|oleObject|\.(exe|dll|com|scr|msi|jar|js|vbs|wsf|bat|cmd|ps1|sh|html?|zip)$/i

/** Os nomes do índice de um ZIP que é só um ZIP: índice colado no fim do arquivo e nada depois. */
function zipNames(b: Buffer): string[] | undefined {
  if (b.length < 22 || b.readUInt32LE(0) !== 0x04034b50) return undefined
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0 || end + 22 > b.length || end + 22 + b.readUInt16LE(end + 20) !== b.length) return undefined
  const names: string[] = []
  let at = b.readUInt32LE(end + 16)
  if (at + b.readUInt32LE(end + 12) !== end) return undefined
  while (at < end) {
    if (at + 46 > end || b.readUInt32LE(at) !== 0x02014b50) return undefined
    const name = b.readUInt16LE(at + 28)
    names.push(b.toString('utf8', at + 46, at + 46 + name))
    at += 46 + name + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32)
  }
  return names.length === b.readUInt16LE(end + 10) ? names : undefined
}

/** Office sem macro nem programa dentro. Qualquer outro ZIP não é aceito, tenha o nome que tiver. */
function officeKind(b: Buffer): FileKind | undefined {
  const names = zipNames(b)
  if (!names?.includes('[Content_Types].xml') || names.some((n) => !OFFICE_ENTRY.test(n) || OFFICE_ACTIVE.test(n))) return undefined
  const found = OFFICE.filter(([main]) => names.includes(main))
  return found.length === 1 ? { ext: found[0]![1], mime: found[0]![2], como: ['documento'] } : undefined
}

/** Cabeçalho de um quadro MP3 (camada III). Só o começo `FF Ex` casaria também com texto UTF-16. */
const mp3Frame = (b: Buffer, at: number): boolean =>
  at + 4 <= b.length && b[at] === 0xff && (b[at + 1]! & 0xe6) === 0xe2 && (b[at + 1]! & 0x18) !== 0x08 && b[at + 2]! >> 4 !== 0x0f && b[at + 2]! >> 4 !== 0 && (b[at + 2]! & 0x0c) !== 0x0c

function isMp3(b: Buffer): boolean {
  if (b.toString('latin1', 0, 3) !== 'ID3') return mp3Frame(b, 0)
  if (b.length < 10) return false
  // Depois da etiqueta ID3 tem de vir som: um programa que lê áudio a pula e leria como quiser o que viesse atrás dela.
  let at = 10 + ((b[6]! & 0x7f) << 21) + ((b[7]! & 0x7f) << 14) + ((b[8]! & 0x7f) << 7) + (b[9]! & 0x7f)
  while (at < b.length && b[at] === 0) at++
  return mp3Frame(b, at)
}

function audioKind(b: Buffer): FileKind | undefined {
  const at = (from: number, to: number) => b.toString('latin1', from, to)
  const como = ['audio'] as const
  if (at(0, 4) === 'OggS') {
    const body = 27 + (b[26] ?? 0)
    return at(body, body + 8) === 'OpusHead' || at(body, body + 7) === '\x01vorbis' ? { mime: 'audio/ogg', ext: 'ogg', como } : undefined
  }
  if (at(0, 4) === 'RIFF' && at(8, 12) === 'WAVE') return { mime: 'audio/wav', ext: 'wav', como }
  if (at(4, 8) === 'ftyp' && /^M4[AB] $/.test(at(8, 12))) return { mime: 'audio/mp4', ext: 'm4a', como }
  return isMp3(b) ? { mime: 'audio/mpeg', ext: 'mp3', como } : undefined
}

const TEXT_NAMES = new Set(['', 'txt', 'csv', 'md', 'log'])
/** Texto que algum programa executa ou desenha: página, imagem vetorial, script. */
const ACTIVE_TEXT = /^\s*(<|#!|%!|@echo\b|\{\\rtf)|^MZ|<(!doctype|html|svg|script|iframe|\?xml|\?php)\b/i
/** A extensão que o nome diz ter: serve para recusar, nunca para aceitar. */
const claimedExt = (nome: string): string => /\.([a-z][a-z0-9]{0,9})\s*$/i.exec(nome)?.[1]?.toLowerCase() ?? ''

/** Várias linhas com o mesmo número de separadores. */
function looksCsv(text: string): boolean {
  const lines = text.replace(/"[^"]*"/g, '').split(/\r?\n/).filter(Boolean)
  const count = (line: string, sep: string) => line.split(sep).length - 1
  return lines.length > 1 && [';', ',', '\t'].some((sep) => count(lines[0]!, sep) > 0 && lines.every((l) => count(l, sep) === count(lines[0]!, sep)))
}

function textKind(b: Buffer, nome: string): FileKind | undefined {
  const claimed = claimedExt(nome)
  if (!b.length || !TEXT_NAMES.has(claimed)) return undefined
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(b) // tira a marca de ordem de bytes, se houver
  } catch {
    return undefined
  }
  if (!text.trim() || /[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) || ACTIVE_TEXT.test(text)) return undefined
  return { ...(claimed === 'csv' && looksCsv(text) ? { mime: 'text/csv', ext: 'csv' } : { mime: 'text/plain', ext: 'txt' }), como: ['texto', 'documento'] }
}

/**
 * O que um arquivo vindo de ferramenta é, pelos bytes, e como pode ser entregue; `undefined` = não é entregue. O
 * `nome` é dado de terceiro: só serve para recusar (um `.js` que é texto válido) e, confirmado no conteúdo, para `.csv`.
 */
// ponytail: lista curta de propósito. Tipo novo entra aqui, com a assinatura dele; nunca programa, script, HTML, SVG nem
// arquivo compactado. Script em texto puro, sem marca nem extensão que o denuncie, passa como .txt, que nada executa.
export function fileKind(b: Buffer, nome = ''): FileKind | undefined {
  const image = imageMime(b)
  if (image) return { mime: image, ext: image === 'image/jpeg' ? 'jpg' : image.slice(6), como: ['imagem', 'documento'] }
  if (b.toString('latin1', 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf', como: ['documento'] }
  return audioKind(b) ?? officeKind(b) ?? textKind(b, nome)
}

/**
 * O nome de um anexo como o modelo e o contato o veem: letras sem acento, números, hífen e sublinhado, até 60
 * caracteres, com a extensão do tipo conferido e nenhum outro ponto ("foto.exe.png" não engana ninguém).
 */
export function cleanName(nome: string, ext: string): string {
  const base = (nome.split(/[\\/]/).pop() ?? '')
    .replace(/\.[a-z][a-z0-9]{0,9}\s*$/i, '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9-]+/g, '_')
    .slice(0, 60 - ext.length - 1)
    .replace(/^[_-]+|[_-]+$/g, '')
  return `${base || 'arquivo'}.${ext}`
}

/** `90 KB`, para etiqueta de anexo e registro. */
export const sizeText = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`

/** O leitor do ffmpeg para cada áudio aceito: dito por nós, para ele não adivinhar o formato de um arquivo de terceiro. */
const DEMUXER: Record<string, string> = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'mov' }

/**
 * Um áudio vindo de ferramenta vira ogg/opus, o formato das mensagens de voz. O arquivo é de terceiro: formato fixo, só
 * a trilha de som (a capa de um MP3 viraria vídeo) e nenhum endereço que ele cite é aberto.
 */
export async function attachedVoice(bytes: Buffer, mime: string): Promise<Buffer> {
  const format = DEMUXER[mime]
  if (!format) throw new Error('anexo: áudio de tipo não aceito')
  // M4A costuma ter o índice no fim, e pelo cano o ffmpeg não volta para lê-lo: só ele passa por um arquivo, em pasta
  // própria (0700) apagada no fim.
  const dir = format === 'mov' ? await mkdtemp(join(tmpdir(), 'wa-anexo-')) : undefined
  try {
    if (dir) await writeFile(join(dir, 'audio'), bytes, { mode: 0o600 })
    const out = await new Promise<Buffer>((resolve, reject) => {
      const child = execFile(
        'ffmpeg',
        ['-v', 'error', '-protocol_whitelist', dir ? 'file' : 'pipe', '-f', format, '-i', dir ? join(dir, 'audio') : 'pipe:0',
          '-map', '0:a:0', '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1', '-f', 'ogg', 'pipe:1'],
        { encoding: 'buffer', maxBuffer: 20 * 1024 * 1024, timeout: 60_000 },
        (error, stdout) => (error ? reject(error) : resolve(stdout)),
      )
      child.stdin?.on('error', reject)
      child.stdin?.end(dir ? undefined : bytes)
    })
    // Arquivo estragado pode dar saída 0 com quase nada dentro: 1 KB é menos de meio segundo de som.
    if (out.length < 1024) throw new Error('anexo: o áudio não pôde ser lido')
    return out
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true })
  }
}

/** Maior texto de arquivo mandado como mensagem; o resto é cortado. */
const MAX_TEXT_CHARS = 4000

/**
 * A mensagem do WhatsApp para um anexo, sem legenda. Miniatura, duração e onda vão sempre preenchidas (nulo = sem): o que
 * falta, o Baileys calcula de uma cópia que ele grava aberta na pasta temporária do sistema. Assim ela só recebe o
 * arquivo já cifrado para envio, com a chave só na memória. Texto vai sem prévia: ela abriria o endereço citado nele.
 */
export function attachmentContent(a: { como: Como; mime: string; nome: string; bytes: Buffer }, seconds?: number) {
  if (a.como === 'texto') return { text: a.bytes.toString('utf8').replace(/^\uFEFF/, '').slice(0, MAX_TEXT_CHARS), linkPreview: null }
  if (a.como === 'imagem') return { image: a.bytes, mimetype: a.mime, jpegThumbnail: null as unknown as string }
  if (a.como === 'audio') return { audio: a.bytes, mimetype: 'audio/ogg; codecs=opus', ptt: true, seconds: seconds ?? 0, waveform: null as unknown as Uint8Array }
  return { document: a.bytes, mimetype: a.mime, fileName: a.nome }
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
