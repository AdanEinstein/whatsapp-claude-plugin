// Fotos recebidas: ficam em <dados>/inbox/<id>.jpg para o agente autônomo enxergar o que o cliente
// mandou. Nada sai da máquina além da chamada ao modelo; a faxina apaga depois de um dia.
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WAMessage } from 'baileys'
import { config } from './config.ts'
import { logger } from './logger.ts'
import { innerContent, timestampSeconds, type StoredMessage } from './store.ts'

// Só foto recente: histórico e reentregas antigas não são respondidos pelo agente.
const MAX_AGE_MS = 10 * 60_000
// A Claude API aceita 5 MB por imagem, já em base64 (um terço maior que o arquivo).
const MAX_BYTES = 3.5 * 1024 * 1024
/** Fotos por resposta: cada uma custa tokens. */
const MAX_PHOTOS = 3

export const inboxDir = (dataDir: string = config.dataDir): string => join(dataDir, 'inbox')
// O id vem de quem mandou a mensagem: só letras, números, `_` e `-` chegam ao nome do arquivo.
export const photoPath = (id: string, dir = inboxDir()): string => join(dir, `${id.replace(/[^\w-]/g, '')}.jpg`)
export const hasPhoto = (id: string, dir = inboxDir()): boolean => existsSync(photoPath(id, dir))

/**
 * Guarda a foto de uma mensagem recebida em conversa individual. Nunca rejeita: sem o arquivo, a
 * mensagem segue só como `[imagem] legenda` e o agente não a enxerga.
 */
export async function keepPhoto(
  m: WAMessage,
  download: (m: WAMessage) => Promise<Buffer>,
  dir = inboxDir(),
  now = Date.now(),
): Promise<void> {
  const img = innerContent(m)?.imageMessage
  const chat = m.key?.remoteJid
  const id = m.key?.id
  if (!img || !id || m.key.fromMe || !chat || !/@(s\.whatsapp\.net|lid)$/.test(chat)) return
  // Visualização única não vai para o disco: quem mandou pediu que ela sumisse.
  if (img.viewOnce || m.message?.viewOnceMessage || m.message?.viewOnceMessageV2) return
  // ponytail: só JPEG, que é como o WhatsApp entrega toda foto; imagem mandada "como documento"
  // é outro tipo de mensagem e fica de fora. Guardar o mimetype se isso fizer falta.
  if (img.mimetype !== 'image/jpeg') return
  if (now - timestampSeconds(m.messageTimestamp) * 1000 > MAX_AGE_MS) return
  try {
    const data = await download(m)
    if (data.length > MAX_BYTES) return logger.warn({ bytes: data.length }, 'foto grande demais: o agente não vai vê-la')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await writeFile(photoPath(id, dir), data, { mode: 0o600 })
    logger.info({ bytes: data.length }, 'foto recebida guardada') // só o tamanho, nunca o conteúdo
  } catch (e) {
    logger.error(e) // download falhou ou disco cheio
  }
}

/** Fotos do cliente nesta conversa, por id de mensagem, da mais antiga para a mais nova. */
export function loadPhotos(history: StoredMessage[], dir = inboxDir()): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  for (const m of history.filter((m) => !m.deMim && m.texto.startsWith('[imagem]')).slice(-MAX_PHOTOS)) {
    try {
      out.set(m.id, readFileSync(photoPath(m.id, dir)))
    } catch {
      // nunca foi baixada, ou já saiu na faxina: a mensagem segue só como texto
    }
  }
  return out
}
