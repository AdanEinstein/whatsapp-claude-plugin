// Toda a configuração vem de variáveis de ambiente e é lida e validada aqui, uma vez, na subida.
import { join } from 'node:path'

const env = process.env

function positiveInt(name: string, fallback: number): number {
  const raw = env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  // NaN ou 0 desligariam limites em silêncio; falha alto na subida.
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} inválido: ${raw}`)
  return n
}

export const config = {
  /** Pasta com a sessão (auth.db), mensagens (messages.db) e log de envios. Padrão: ./data na raiz. */
  dataDir: env.WHATSAPP_DATA_DIR || join(import.meta.dirname, '..', 'data'),
  logLevel: env.LOG_LEVEL || 'warn',
  /** Números com DDI ou JIDs, separados por vírgula. Vazia = nenhum envio. */
  allowlist: (env.WHATSAPP_ALLOWLIST ?? '').split(','),
  maxPerMinute: positiveInt('WHATSAPP_MAX_PER_MINUTE', 5),
  /** Definido = modo HTTP; ausente = stdio. */
  port: env.PORT ? positiveInt('PORT', 0) : undefined,
  host: env.HOST || '127.0.0.1',
  httpToken: env.WHATSAPP_MCP_TOKEN ?? '',
} as const
