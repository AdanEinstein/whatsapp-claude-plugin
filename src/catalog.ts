// O catálogo de imagens que os agentes podem enviar. Usado pela tool MCP e pelo painel, com o mesmo esquema.
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { loadImage } from './guard.ts'
import type { CatalogImage } from './store.ts'

/** Os campos de uma imagem. `nome` vira nome de arquivo: o esquema não deixa passar ponto nem barra. */
export const imageShape = {
  nome: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/).describe('Identificador curto, ex.: cardapio-almoco'),
  descricao: z.string().min(1).max(300).describe('O que a imagem mostra e quando enviar'),
  path: z.string().optional().describe('Caminho do arquivo na máquina onde o servidor roda'),
  base64: z.string().optional().describe('Conteúdo da imagem em base64, quando não há arquivo no servidor'),
}

export type CatalogDeps = {
  images: () => CatalogImage[]
  setImage: (i: CatalogImage) => void
  deleteImage: (nome: string) => boolean
  /** Pasta de dados: os arquivos ficam em `media`, dentro dela. */
  dataDir: string
  /** Teto do catálogo, lido a cada uso. */
  maxImages: () => number
  /** Pasta de onde `path` pode ler. Vazia = qualquer caminho. */
  mediaDir: string
}
type Done = { ok: string } | { erro: string }

/** Guarda a imagem, ou troca a de mesmo nome. */
export async function saveCatalogImage(d: CatalogDeps, { nome, descricao, path, base64 }: { nome: string; descricao: string; path?: string; base64?: string }): Promise<Done> {
  const loaded = await loadImage({ path, base64 }, d.mediaDir || undefined)
  if ('error' in loaded) return { erro: loaded.error }
  const dir = join(d.dataDir, 'media')
  await mkdir(dir, { recursive: true })
  const images = d.images()
  const old = images.find((i) => i.nome === nome)?.arquivo
  const max = d.maxImages()
  if (!old && images.length >= max) return { erro: `Catálogo cheio (${max} imagens, WHATSAPP_MAX_IMAGES). Apague alguma com delete_image.` }
  const arquivo = join(dir, `${nome}.${loaded.mime.split('/')[1]}`)
  await writeFile(arquivo, loaded.image, { mode: 0o600 })
  if (old && old !== arquivo) await rm(old, { force: true }) // mesma imagem, tipo novo
  d.setImage({ nome, descricao, arquivo })
  return { ok: `Imagem "${nome}" guardada no catálogo.` }
}

/** Tira a imagem do catálogo e apaga o arquivo dela. */
export async function deleteCatalogImage(d: CatalogDeps, nome: string): Promise<Done> {
  const image = d.images().find((i) => i.nome === nome)
  if (!image) return { erro: `Não existe imagem "${nome}" no catálogo.` }
  d.deleteImage(nome)
  await rm(image.arquivo, { force: true })
  return { ok: `Imagem "${nome}" removida.` }
}
