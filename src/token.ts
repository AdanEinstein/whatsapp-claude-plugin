// Token do MCP por HTTP. Nasce na primeira subida e fica na pasta de dados; WHATSAPP_MCP_TOKEN, quando
// definida, ganha (é assim no Docker). Rodado como comando, imprime o cabeçalho para o Claude Code.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config, resolveDataDir } from './config.ts'

const hasCode = (e: unknown, code: string) => (e as NodeJS.ErrnoException).code === code

export function readOrCreateToken(dataDir: string): string {
  const file = join(dataDir, 'mcp-token')
  const read = () => readFileSync(file, 'utf8').trim()
  try {
    return read()
  } catch (e) {
    if (!hasCode(e, 'ENOENT')) throw e
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const token = randomBytes(32).toString('hex')
  try {
    writeFileSync(file, token, { flag: 'wx', mode: 0o600 })
    return token
  } catch (e) {
    if (hasCode(e, 'EEXIST')) return read() // outro processo criou no mesmo instante
    throw e
  }
}

/**
 * Este arquivo é o programa principal? O nome também conta: dentro do dist/server.js, `import.meta.url`
 * é o do pacote inteiro, e sem essa conferência o servidor imprimiria o token ao subir.
 */
function isMain(): boolean {
  const program = process.argv[1]
  if (!program || !/^token\.[jt]s$/.test(basename(program))) return false
  return realpathSync(program) === fileURLToPath(import.meta.url)
}

if (isMain()) {
  const dataDir = resolveDataDir({
    env: process.env,
    pluginData: process.argv[2],
    root: join(import.meta.dirname, '..'),
    home: homedir(),
    has: existsSync,
  })
  console.log(JSON.stringify({ Authorization: `Bearer ${config.httpToken || readOrCreateToken(dataDir)}` }))
}
