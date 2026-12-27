// Toda a configuração vem de variáveis de ambiente e é lida e validada aqui, uma vez, na subida.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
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

/** Onde ficam sessão e mensagens. A mesma função serve ao servidor, ao token e ao comando: todos acham a mesma pasta. */
export function resolveDataDir(o: {
  env: Record<string, string | undefined>
  /** Pasta de dados do plugin, quando quem chama a recebeu por argumento (o `headersHelper`). */
  pluginData?: string
  root: string
  home: string
  has: (path: string) => boolean
}): string {
  if (o.env.WHATSAPP_DATA_DIR) return o.env.WHATSAPP_DATA_DIR
  const own = join(o.home, '.whatsapp-claude-plugin')
  // Primeiro a pasta pareada; sem nenhuma, aquela onde um servidor já rodou: comando e plugin leem o mesmo token.
  const inUse = (...dirs: string[]) => ['auth.db', 'mcp-token'].flatMap((file) => dirs.filter((dir) => o.has(join(dir, file))))[0]
  const plugin = o.pluginData || o.env.CLAUDE_PLUGIN_DATA
  if (plugin) return inUse(plugin, own) ?? plugin
  if (o.has(join(o.root, '.git'))) return join(o.root, 'data')
  return inUse(join(o.home, '.claude', 'plugins', 'data', 'whatsapp-whatsapp-claude-plugin'), own) ?? own
}

export const config = {
  /** Pasta com a sessão (auth.db), mensagens (messages.db) e log de envios. A ordem de procura está em `resolveDataDir`. */
  dataDir: resolveDataDir({ env, root: join(import.meta.dirname, '..'), home: homedir(), has: existsSync }),
  logLevel: env.LOG_LEVEL || 'warn',
  /** Números com DDI ou JIDs, separados por vírgula. Vazia = nenhum envio pelas tools; o agente autônomo só é limitado quando ela está preenchida. */
  allowlist: (env.WHATSAPP_ALLOWLIST ?? '').split(','),
  maxPerMinute: positiveInt('WHATSAPP_MAX_PER_MINUTE', 5),
  /** Modo antigo, um servidor por sessão do Claude: só com `--stdio` ou WHATSAPP_STDIO=1. */
  stdio: process.argv.includes('--stdio') || env.WHATSAPP_STDIO === '1',
  /** WHATSAPP_PORT ganha de PORT: PORT é nome comum no terminal de quem programa. */
  port: env.WHATSAPP_PORT ? positiveInt('WHATSAPP_PORT', 0) : env.PORT ? positiveInt('PORT', 0) : 8377,
  host: env.HOST || '127.0.0.1',
  httpToken: env.WHATSAPP_MCP_TOKEN ?? '',
  /** Modo autônomo: só liga com WHATSAPP_AGENT=on. Qualquer outro valor = desligado. */
  agentEnabled: env.WHATSAPP_AGENT === 'on',
  agentModel: env.WHATSAPP_AGENT_MODEL || 'claude-opus-5-5',
  /** Quem gera as respostas: 'api' (Claude API, com chave) ou 'claude' (`claude -p`, login do Claude Code). */
  agentEngine: env.WHATSAPP_AGENT_ENGINE || (env.ANTHROPIC_API_KEY ? 'api' : 'claude'),
  claudeBin: env.WHATSAPP_CLAUDE_BIN || 'claude',
  /** Arquivo JSON com os servidores MCP que os agentes podem usar (formato do `--mcp-config`). Vazio = nenhum. */
  agentMcpConfig: env.WHATSAPP_AGENT_MCP_CONFIG ?? '',
  /** Teto do servidor para o campo `destinos` dos agentes: números ou JIDs, separados por vírgula. Vazia = nenhum. */
  agentTargets: (env.WHATSAPP_AGENT_DESTINOS ?? '').split(','),
  agentPerChatHour: positiveInt('WHATSAPP_AGENT_MAX_PER_CHAT_HOUR', 10),
  agentPerDay: positiveInt('WHATSAPP_AGENT_MAX_PER_DAY', 200),
  /** Minutos em silêncio num chat depois que o dono responde nele. */
  // WHATSAPP_AGENT_PAUSE_HOURS é o nome antigo, em horas: ainda vale para quem já o tem no .env.
  agentPauseMinutes: positiveInt('WHATSAPP_AGENT_PAUSE_MINUTES', env.WHATSAPP_AGENT_PAUSE_HOURS ? positiveInt('WHATSAPP_AGENT_PAUSE_HOURS', 2) * 60 : 30),
  /** Primeira palavra que acorda o chat de configuração (o chat do dono consigo mesmo). */
  agentWakeWord: env.WHATSAPP_AGENT_WAKE_WORD || 'agente',
  /** Caminho do modelo ggml do whisper.cpp. Vazio = áudios não são transcritos. */
  whisperModel: env.WHATSAPP_WHISPER_MODEL ?? '',
  whisperBin: env.WHATSAPP_WHISPER_BIN || 'whisper-cli',
  whisperLang: env.WHATSAPP_WHISPER_LANG || 'pt',
  /** Áudio mais longo que isto não é transcrito. */
  audioMaxSeconds: positiveInt('WHATSAPP_AUDIO_MAX_SECONDS', 120),
  /** Mensagens mais velhas que isto saem do banco na faxina diária. */
  retentionDays: positiveInt('WHATSAPP_RETENTION_DAYS', 30),
  /** Teto do catálogo de imagens: cada uma é uma cópia em disco. */
  maxImages: positiveInt('WHATSAPP_MAX_IMAGES', 50),
  /** Pasta de onde `send_image` pode ler arquivos. Vazia = qualquer caminho (só faz sentido local). */
  mediaDir: env.WHATSAPP_MEDIA_DIR ?? (env.PORT ? join(env.WHATSAPP_DATA_DIR || 'data', 'media') : ''),
  /** Servidor de fala compatível com OpenAI. Padrão: o VoiceStudio desta máquina. Só é usado com uma voz definida. */
  ttsUrl: env.WHATSAPP_TTS_URL || 'http://127.0.0.1:3900',
  /**
   * A voz das respostas em áudio: nome ou id de uma voz salva nesse servidor, ou o caminho de um arquivo
   * `.ovsvoice` exportado do VoiceStudio, que é importado lá no primeiro uso. Vazio = só texto.
   */
  ttsVoice: (env.WHATSAPP_TTS_VOICE ?? '').trim(),
  /**
   * Comando de terminal do VoiceStudio, usado para ligá-lo sozinho quando o servidor de voz desta máquina está
   * fechado. `0` = nunca ligar.
   */
  ttsStart: env.WHATSAPP_TTS_START === '0' ? '' : env.WHATSAPP_TTS_START || 'voicestudio',
  ttsApiKey: env.WHATSAPP_TTS_API_KEY ?? '',
  ttsModel: env.WHATSAPP_TTS_MODEL ?? '',
  ttsLang: env.WHATSAPP_TTS_LANG || 'pt',
  /** Passou disso, a resposta vai em texto. Folgado de propósito: sem placa de vídeo a fala leva minutos. */
  ttsTimeoutSeconds: positiveInt('WHATSAPP_TTS_TIMEOUT_SECONDS', 300),
} as const
