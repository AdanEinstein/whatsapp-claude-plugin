#!/usr/bin/env node
// Comando do servidor: `iniciar` (o padrão), `ligar` (o que o hook do plugin chama), `parar`, `estado`, `ajuste` e `painel`.
// Não importa whatsapp.ts, tools.ts nem app.ts: quem abre a sessão do WhatsApp é o servidor, em outro processo
// (em `iniciar`, neste mesmo, pelo server.ts ou server.js ao lado). `ajuste` e `ligar` abrem só messages.db, para
// mudar ajustes que o servidor lê a cada uso.
// config.ts valida o ambiente ao ser importado e lança; por isso entra com import(), dentro do try de cada
// comando: o hook tem de sair com 0 mesmo com uma variável errada.
import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { serverInfo } from './brand.ts'
import { describeSettings, resetSetting, seedFromEnv, writeSetting, type SettingInfo } from './settings.ts'
import type { openStore } from './store.ts'

type Env = Record<string, string | undefined>

const SELF = fileURLToPath(import.meta.url)
const PROBE_MS = 2_000
const POLL_MS = 300
/** Tempo para um servidor que já abriu a porta terminar de subir, e para um que foi desligado soltá-la. */
const SETTLE_MS = 5_000
const START_MS = 15_000

/**
 * Campo de `userConfig` do plugin (como o Claude Code o entrega ao hook) → variável que o servidor lê.
 * Campo novo no plugin.json pede uma linha aqui; o teste cobra.
 */
export const PLUGIN_OPTIONS: Record<string, string> = {
  CLAUDE_PLUGIN_OPTION_ALLOWLIST: 'WHATSAPP_ALLOWLIST',
  CLAUDE_PLUGIN_OPTION_AGENTE: 'WHATSAPP_AGENT',
  CLAUDE_PLUGIN_OPTION_ANTHROPIC_API_KEY: 'ANTHROPIC_API_KEY',
  CLAUDE_PLUGIN_OPTION_DESTINOS_AGENTES: 'WHATSAPP_AGENT_DESTINOS',
  CLAUDE_PLUGIN_OPTION_MCP_AGENTES: 'WHATSAPP_AGENT_MCP_CONFIG',
  CLAUDE_PLUGIN_OPTION_PAUSA_MINUTOS: 'WHATSAPP_AGENT_PAUSE_MINUTES',
  CLAUDE_PLUGIN_OPTION_VOZ: 'WHATSAPP_TTS_VOICE',
  CLAUDE_PLUGIN_OPTION_VOZ_SERVIDOR: 'WHATSAPP_TTS_URL',
  CLAUDE_PLUGIN_OPTION_VOZ_CHAVE: 'WHATSAPP_TTS_API_KEY',
}

/** Ambiente do servidor: o deste processo, a pasta e a porta, e as opções do plugin que existirem (vazia conta). */
export function serverEnv(env: Env, dataDir: string, port: number): Env {
  const out: Env = { ...env, WHATSAPP_DATA_DIR: dataDir, WHATSAPP_PORT: String(port) }
  for (const [option, name] of Object.entries(PLUGIN_OPTIONS)) if (env[option] !== undefined) out[name] = env[option]
  return out
}

/** O servidor ao lado do comando, com a mesma extensão: server.ts no código-fonte, server.js no pacote. */
export function serverFile(self: string): string {
  return join(dirname(self), `server${extname(self)}`)
}

export function nodeSupported(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major > 23 || (major === 23 && minor >= 6)
}

/** O que `/health` disse. `subindo`: a porta está aberta e o servidor ainda carrega (503, ver `openPort`). */
export type Health = 'sem resposta' | 'subindo' | 'mesma versão' | 'outra versão' | 'sem cabeçalho'
export type Action = 'subir' | 'esperar' | 'nada' | 'trocar' | 'não é nosso'

export function decide(health: Health): Action {
  switch (health) {
    case 'sem resposta':
      return 'subir'
    case 'subindo':
      return 'esperar'
    case 'mesma versão':
      return 'nada'
    case 'outra versão':
      return 'trocar'
    case 'sem cabeçalho':
      return 'não é nosso'
  }
}

export function readHealth(response: { status: number; version: string | null } | undefined): Health {
  if (!response) return 'sem resposta'
  if (response.version) return response.version === serverInfo.version ? 'mesma versão' : 'outra versão'
  return response.status === 503 ? 'subindo' : 'sem cabeçalho'
}

type Probe = { health: Health; version: string | null }

async function probe(port: number): Promise<Probe> {
  const response = await fetch(`http://127.0.0.1:${port}/health`, { redirect: 'manual', signal: AbortSignal.timeout(PROBE_MS) }).then(
    async (r) => {
      await r.body?.cancel()
      return { status: r.status, version: r.headers.get('x-whatsapp-versao') }
    },
    () => undefined,
  )
  return { health: readHealth(response), version: response?.version ?? null }
}

/** Sonda até `done` aceitar ou o prazo acabar; devolve a última resposta. */
async function probeUntil(port: number, ms: number, done: (health: Health) => boolean): Promise<Probe> {
  const deadline = Date.now() + ms
  for (;;) {
    const last = await probe(port)
    if (done(last.health) || Date.now() >= deadline) return last
    await sleep(POLL_MS)
  }
}

async function target(): Promise<{ port: number; dataDir: string }> {
  const { resolveDataDir } = await import('./config.ts')
  const port = Number(process.env.WHATSAPP_PORT || 8377)
  const dataDir = resolveDataDir({ env: process.env, root: join(dirname(SELF), '..'), home: homedir(), has: existsSync })
  return { port, dataDir }
}

/** Pede ao servidor que saia. O token tem a mesma precedência que no servidor. */
async function shutdown(port: number, dataDir: string): Promise<'parou' | 'recusou' | 'não parou'> {
  const { config } = await import('./config.ts')
  const { readOrCreateToken } = await import('./token.ts')
  const status = await fetch(`http://127.0.0.1:${port}/desligar`, {
    method: 'POST',
    redirect: 'manual',
    headers: { Authorization: `Bearer ${config.httpToken || readOrCreateToken(dataDir)}` },
    signal: AbortSignal.timeout(SETTLE_MS),
  }).then(
    (r) => r.status,
    () => 0,
  )
  if (status === 401) return 'recusou'
  const { health } = await probeUntil(port, SETTLE_MS, (h) => h === 'sem resposta')
  return health === 'sem resposta' ? 'parou' : 'não parou'
}

/** Sobe o servidor destacado e espera por ele. Devolve o motivo quando não sobe. */
async function startServer(port: number, dataDir: string): Promise<string | undefined> {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const log = openSync(join(dataDir, 'servidor.log'), 'a', 0o600)
  let failure: string | undefined
  let portTaken = false
  const child = spawn(process.execPath, [serverFile(SELF)], {
    detached: true,
    stdio: ['ignore', log, log],
    env: serverEnv(process.env, dataDir, port),
  })
  closeSync(log)
  child.once('error', (e) => (failure = e.message))
  child.once('exit', (code, signal) => {
    // Código 0: outro processo ficou com a porta. Se for um servidor nosso, é ele quem vai responder.
    if (code === 0) portTaken = true
    else failure = `o processo saiu com ${code === null ? `o sinal ${signal}` : `código ${code}`}`
  })
  child.unref()
  const { health } = await probeUntil(port, START_MS, (h) => h === 'mesma versão' || failure !== undefined)
  if (health === 'mesma versão') return undefined
  return failure ?? (portTaken ? `a porta ${port} está em uso por outro programa` : `sem resposta em ${START_MS / 1000} s`)
}

/** Abre messages.db da pasta de dados, o mesmo arquivo do servidor, só durante `use`. */
async function withStore<T>(dataDir: string, use: (store: ReturnType<typeof openStore>) => T): Promise<T> {
  const { openStore } = await import('./store.ts')
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const store = openStore(join(dataDir, 'messages.db'))
  try {
    return use(store)
  } finally {
    store.close()
  }
}

/** Leva as opções do plugin a um servidor que já está no ar. Falha não derruba o hook: vira uma linha no stderr, sem valores. */
async function seedRunning(port: number, dataDir: string): Promise<void> {
  try {
    const invalid = await withStore(dataDir, (store) => seedFromEnv(store, serverEnv(process.env, dataDir, port)))
    if (invalid.length) console.error(`WhatsApp: valor inválido, ignorado, em ${invalid.join(', ')}`)
  } catch (e) {
    console.error(`WhatsApp: as opções do plugin não chegaram ao servidor (${(e as Error).message})`)
  }
}

/** Devolve o motivo da falha, ou nada quando o servidor desta versão está no ar. */
async function ensureServer(port: number, dataDir: string): Promise<string | undefined> {
  const { health } = await probeUntil(port, SETTLE_MS, (h) => decide(h) !== 'esperar')
  switch (decide(health)) {
    case 'nada':
      await seedRunning(port, dataDir) // quem sobe o servidor não precisa: ele mesmo lê o ambiente
      return undefined
    case 'esperar':
    case 'não é nosso':
      return `a porta ${port} está em uso por outro programa`
    case 'trocar': {
      const outcome = await shutdown(port, dataDir)
      if (outcome === 'recusou') return `a porta ${port} está com um servidor que usa outro token`
      if (outcome === 'não parou') return 'o servidor da versão anterior não parou'
      return startServer(port, dataDir)
    }
    case 'subir':
      return startServer(port, dataDir)
  }
}

/** Sobe o servidor em primeiro plano, neste processo. Ctrl+C encerra. */
async function iniciar(): Promise<void> {
  // Antes de qualquer import de config.ts, que lê o ambiente uma vez: PORT é nome comum no terminal de
  // quem programa e não pode mudar a porta do WhatsApp.
  process.env.WHATSAPP_PORT ||= '8377'
  try {
    const { port, dataDir } = await target()
    process.env.WHATSAPP_DATA_DIR = dataDir
    console.error(`WhatsApp: porta ${port}, pasta de dados ${dataDir}. Ctrl+C encerra.`)
    // Especificador calculado: com um literal, o esbuild empacotaria o servidor dentro do cli.js.
    await import(pathToFileURL(serverFile(SELF)).href)
  } catch (e) {
    // Sair na hora: uma falha depois de a porta abrir deixaria o processo vivo, respondendo 503 para sempre.
    console.error((e as Error).message)
    process.exit(1)
  }
}

/** Uma linha só no stdout: no hook ela vira contexto da sessão. Nunca leva token nem valor de opção. */
async function ligar(): Promise<void> {
  let log = 'servidor.log, na pasta de dados'
  let failure: string | undefined
  let port: number | undefined
  try {
    const found = await target()
    port = found.port
    log = join(found.dataDir, 'servidor.log')
    failure = await ensureServer(found.port, found.dataDir)
  } catch (e) {
    failure = (e as Error).message
  }
  console.log(
    failure === undefined
      ? `WhatsApp: servidor ligado (versão ${serverInfo.version}, porta ${port}).`
      : `WhatsApp: o servidor não ligou (${failure}). Veja ${log}; para tentar de novo, rode: node "${SELF}" ligar`,
  )
}

async function parar(): Promise<void> {
  const { port, dataDir } = await target()
  const { health } = await probe(port)
  if (health === 'sem resposta') return console.log(`Não há servidor do WhatsApp na porta ${port}.`)
  if (health === 'sem cabeçalho') {
    console.log(`A porta ${port} está em uso por outro programa; nada foi parado.`)
  } else {
    const outcome = await shutdown(port, dataDir)
    if (outcome === 'parou') return console.log(`Servidor do WhatsApp parado (porta ${port}).`)
    console.log(
      outcome === 'recusou'
        ? `O servidor da porta ${port} recusou o token de ${dataDir}: ele usa outra pasta de dados ou outro token.`
        : `O servidor da porta ${port} não parou.`,
    )
  }
  process.exitCode = 1
}

async function estado(): Promise<void> {
  const { port, dataDir } = await target()
  const { health, version } = await probe(port)
  const servidor: Record<Health, string> = {
    'sem resposta': 'parado',
    subindo: 'subindo',
    'mesma versão': `ligado, versão ${version}`,
    'outra versão': `ligado, versão ${version} (este comando é da ${serverInfo.version})`,
    'sem cabeçalho': 'a porta está em uso por outro programa',
  }
  console.log(`Porta: ${port}\nServidor: ${servidor[health]}\nPasta de dados: ${dataDir}`)
}

const settingLine = (chave: string, { valor, origem, segredo }: SettingInfo): string => {
  const shown = segredo ? (valor ? 'definido' : 'não definido') : Array.isArray(valor) ? valor.join(',') : String(valor)
  return `${chave}: ${shown || '(vazio)'} (${origem})`
}

/** Subcomando `ajuste`: sem argumento lista; com chave e valor (ou `--padrao`) muda. Lança com frase para o dono; nunca repete segredo. */
export function adjust(store: ReturnType<typeof openStore>, [chave, ...rest]: string[]): string {
  const lines = () => Object.entries(describeSettings(store)).map(([name, info]) => [name, settingLine(name, info)] as const)
  if (chave === undefined) return lines().map(([, line]) => line).join('\n')
  if (!rest.length) throw new Error('Falta o valor. Uso: ajuste <chave> <valor>, ou ajuste <chave> --padrao')
  if (rest.length === 1 && rest[0] === '--padrao') resetSetting(store, chave)
  else writeSetting(store, chave, rest.join(' ')) // nome de voz com espaço dispensa aspas
  return new Map(lines()).get(chave)!
}

async function ajuste(): Promise<void> {
  const { dataDir } = await target()
  console.log(await withStore(dataDir, (store) => adjust(store, process.argv.slice(3))))
}

/** O link sai do servidor no ar, por POST /acesso com o token: é ele quem guarda o código. */
async function painel(): Promise<void> {
  const { port, dataDir } = await target()
  const { health } = await probeUntil(port, SETTLE_MS, (h) => h !== 'subindo')
  if (health === 'sem resposta') throw new Error(`O servidor do WhatsApp está parado (porta ${port}). Ligue com: node "${SELF}" ligar`)
  // O token só vai para um servidor nosso, nunca para outro programa que esteja na porta.
  if (health === 'sem cabeçalho') throw new Error(`A porta ${port} está em uso por outro programa.`)
  if (health === 'subindo') throw new Error('O servidor do WhatsApp ainda está subindo. Tente de novo em instantes.')
  const { config } = await import('./config.ts')
  const { requestAccessLink } = await import('./painel.ts')
  const { readOrCreateToken } = await import('./token.ts')
  console.log(await requestAccessLink(`http://127.0.0.1:${port}`, config.httpToken || readOrCreateToken(dataDir)))
  console.log('Abra no navegador desta máquina. Vale por 10 minutos, uma vez só.')
}

function ajuda(): void {
  console.log(`Uso: node "${SELF}" [subcomando]

  iniciar  sobe o servidor do WhatsApp neste terminal (é o padrão, sem subcomando)
  ligar    liga o servidor do WhatsApp em segundo plano, se ele estiver parado
  parar    desliga o servidor
  estado   mostra a porta, a versão no ar e a pasta de dados
  ajuste   lista os ajustes; "ajuste <chave> <valor>" muda um, valendo na hora; "ajuste <chave> --padrao" volta ao padrão
  painel   mostra um link para entrar no painel web: vale por 10 minutos, uma vez só
  ajuda    mostra este texto`)
}

/** Pelo `npx`, argv[1] é o atalho `.bin/whatsapp-claude`: o nome que conta é o do arquivo para onde ele aponta. */
function isMain(): boolean {
  const program = process.argv[1]
  if (!program || !existsSync(program)) return false
  const real = realpathSync(program)
  return real === SELF && /^cli\.[jt]s$/.test(basename(real))
}

if (isMain()) {
  if (!nodeSupported(process.versions.node)) {
    // `ligar` é o que o hook chama: sai com 0 e diz o problema em uma linha no stdout.
    if (process.argv[2] === 'ligar') {
      console.log(`WhatsApp: o servidor não ligou (precisa do Node.js 23.6 ou mais novo; este é o ${process.versions.node}).`)
      process.exit(0)
    }
    console.error(`Este comando precisa do Node.js 23.6 ou mais novo (este é o ${process.versions.node}).`)
    process.exit(1)
  }
  const name = process.argv[2] ?? 'iniciar'
  const command = new Map<string, () => void | Promise<void>>([
    ['iniciar', iniciar],
    ['ligar', ligar],
    ['parar', parar],
    ['estado', estado],
    ['ajuste', ajuste],
    ['painel', painel],
    ['ajuda', ajuda],
  ]).get(name)
  try {
    if (command) await command()
    else {
      console.error(`Subcomando desconhecido: ${name}`)
      ajuda()
      process.exitCode = 1
    }
  } catch (e) {
    console.error((e as Error).message)
    process.exitCode = 1
  }
}
