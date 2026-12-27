// Faxina: nada na pasta de dados cresce sem teto. Roda na subida e uma vez por dia.
import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { logger } from './logger.ts'

const DAY_MS = 86_400_000

/** Log JSONL acima de `maxBytes` fica só com a metade mais nova, cortado em quebra de linha. */
export async function trimLog(path: string, maxBytes: number): Promise<void> {
  const size = await stat(path).then((s) => s.size, () => 0)
  if (size <= maxBytes) return
  const tail = (await readFile(path)).subarray(size - Math.floor(maxBytes / 2))
  await writeFile(path, tail.subarray(tail.indexOf(10) + 1), { mode: 0o600 })
}

/**
 * Apaga de `dir` as entradas que `match` aceita e têm mais de `olderThanMs`. Devolve quantas.
 * Só mexe no que `match` nomeia: é isso que deixa usar numa pasta compartilhada como /tmp.
 */
export async function sweep(
  dir: string,
  match: (path: string, name: string) => boolean,
  olderThanMs: number,
  now = Date.now(),
): Promise<number> {
  let removed = 0
  for (const name of await readdir(dir).catch(() => [])) {
    const path = join(dir, name)
    if (!match(path, name)) continue
    const age = now - (await stat(path).then((s) => s.mtimeMs, () => now))
    if (age < olderThanMs) continue
    await rm(path, { recursive: true, force: true })
    removed++
  }
  return removed
}

type Deps = {
  dataDir: string
  /** Função = lida a cada faxina. */
  retentionDays: number | (() => number)
  /** Apaga mensagens anteriores a `beforeSeconds`; devolve quantas. */
  pruneMessages: (beforeSeconds: number) => number
  /** Arquivos que o catálogo de imagens usa. */
  catalogFiles: () => string[]
}

export async function cleanup(d: Deps): Promise<void> {
  const days = typeof d.retentionDays === 'function' ? d.retentionDays() : d.retentionDays
  const messages = d.pruneMessages(Math.floor((Date.now() - days * DAY_MS) / 1000))
  await trimLog(join(d.dataDir, 'sent.log'), 1024 * 1024)
  await trimLog(join(d.dataDir, 'servidor.log'), 1024 * 1024)
  // Imagem deixada em media/ e nunca posta no catálogo (ou tirada dele) sai depois de um dia.
  const inCatalog = new Set(d.catalogFiles())
  const orphans = await sweep(join(d.dataDir, 'media'), (path) => !inCatalog.has(path), DAY_MS)
  // Fotos recebidas: o agente só responde a mensagem recente, um dia de contexto basta.
  const photos = await sweep(join(d.dataDir, 'inbox'), () => true, DAY_MS)
  // Pastas de áudio que sobraram de um processo morto no meio da transcrição.
  const audio = await sweep(tmpdir(), (_path, name) => name.startsWith('wa-audio-'), 3_600_000)
  if (messages || orphans || photos || audio) logger.info({ messages, orphans, photos, audio }, 'faxina: itens antigos removidos')
}

/** Faxina agora e a cada 24 h; o timer não segura o processo aberto. */
export function startCleanup(d: Deps): void {
  const run = () => cleanup(d).catch((e) => logger.error(e))
  void run()
  setInterval(run, DAY_MS).unref()
}
