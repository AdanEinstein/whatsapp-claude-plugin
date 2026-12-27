// A configuração em uso. O que só faz sentido na subida (pasta, porta, token, caminhos de programa) vem das variáveis
// de ambiente, lidas aqui uma vez. O resto está no registro (settings.ts) e é lido do banco a cada uso.
// Não importa store.ts nem whatsapp.ts: quem liga o banco é app.ts, por `bindSettings`.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { SETTING_KEYS, settingFromEnv, settingValue, type SettingKey, type SettingValue } from './settings.ts'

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

let stored: ((chave: SettingKey) => string | undefined) | undefined
/** Liga a leitura dos ajustes ao banco: `read` devolve o texto gravado da chave. Antes disso, valem o ambiente e o padrão. */
export function bindSettings(read: ((chave: string) => string | undefined) | undefined): void {
  stored = read
}

// Só os testes escrevem em `config`: o valor fica em memória, vale para o processo inteiro e ganha de tudo.
const forced = new Map<SettingKey, unknown>()

const live = {} as { readonly [K in SettingKey]: SettingValue<K> }
for (const chave of SETTING_KEYS)
  Object.defineProperty(live, chave, {
    enumerable: true,
    get() {
      if (forced.has(chave)) return forced.get(chave)
      const value = settingValue(chave, stored ? stored(chave) : settingFromEnv(env, chave).raw)
      // Motor não escolhido: com chave, a Claude API; sem chave, o login do Claude Code.
      return chave === 'agentEngine' ? value || (live.anthropicApiKey ? 'api' : 'claude') : value
    },
    set: (value: unknown) => void forced.set(chave, value),
  })

/** Lido só na subida. Os quatro caminhos de programa ficam aqui de propósito: editáveis pelo painel, uma sessão roubada viraria execução de comando. */
const atStart = {
  /** Pasta com a sessão (auth.db), mensagens (messages.db) e log de envios. A ordem de procura está em `resolveDataDir`. */
  dataDir: resolveDataDir({ env, root: join(import.meta.dirname, '..'), home: homedir(), has: existsSync }),
  logLevel: env.LOG_LEVEL || 'warn',
  /** Modo antigo, um servidor por sessão do Claude: só com `--stdio` ou WHATSAPP_STDIO=1. */
  stdio: process.argv.includes('--stdio') || env.WHATSAPP_STDIO === '1',
  /** WHATSAPP_PORT ganha de PORT: PORT é nome comum no terminal de quem programa. */
  port: env.WHATSAPP_PORT ? positiveInt('WHATSAPP_PORT', 0) : env.PORT ? positiveInt('PORT', 0) : 8377,
  host: env.HOST || '127.0.0.1',
  httpToken: env.WHATSAPP_MCP_TOKEN ?? '',
  claudeBin: env.WHATSAPP_CLAUDE_BIN || 'claude',
  /** Arquivo JSON com os servidores MCP que os agentes podem usar (formato do `--mcp-config`). Vazio = nenhum. */
  agentMcpConfig: env.WHATSAPP_AGENT_MCP_CONFIG ?? '',
  whisperBin: env.WHATSAPP_WHISPER_BIN || 'whisper-cli',
  /** Pasta de onde `send_image` pode ler arquivos. Vazia = qualquer caminho (só faz sentido local). */
  mediaDir: env.WHATSAPP_MEDIA_DIR ?? (env.PORT ? join(env.WHATSAPP_DATA_DIR || 'data', 'media') : ''),
  /**
   * Comando de terminal do VoiceStudio, usado para ligá-lo sozinho quando o servidor de voz desta máquina está
   * fechado. `0` = nunca ligar.
   */
  ttsStart: env.WHATSAPP_TTS_START === '0' ? '' : env.WHATSAPP_TTS_START || 'voicestudio',
} as const

// `Object.assign` sobre `live`, e não o contrário: espalhar `live` num objeto novo leria os ajustes uma vez só.
export const config = Object.assign(live, atStart)
