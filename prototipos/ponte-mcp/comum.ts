// Protótipo descartável (plano 030). Chama o `claude -p` com as mesmas opções de `claudeArgs`
// (src/claude-cli.ts), sem importar `src/`, que leria a configuração e a pasta de dados de verdade.
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const MODELO = 'claude-haiku-5-5'

export type Rodada = {
  ms: number
  inicio: number
  fim: number
  /** O que o `claude` diz ter carregado: servidores MCP, tools e plugins. */
  init: { mcp_servers?: { name: string; status: string }[]; tools?: string[]; plugins?: unknown[] }
  usos: { nome: string; entrada: Record<string, unknown> }[]
  resultados: string[]
  final: { is_error?: boolean; result?: string; structured_output?: any; permission_denials?: { tool_name?: string }[] }
  /** Linhas de `ps` do processo, colhidas enquanto rodava. */
  ps: string[]
}

export function claude(
  prompt: string,
  opcoes: { system?: string; config: string; tools: string[]; schema?: object; aoRodar?: (pid: number) => void },
): Promise<Rodada> {
  const args = [
    '-p',
    ...['--system-prompt', opcoes.system ?? 'Você executa o pedido usando as tools liberadas e responde em poucas palavras.'],
    ...['--tools', ''],
    '--strict-mcp-config',
    ...['--mcp-config', opcoes.config, '--allowedTools', opcoes.tools.join(','), '--permission-prompts', 'none'],
    ...['--setting-sources', ''],
    '--disable-slash-commands',
    '--no-session-persistence',
    ...['--output-format', 'stream-json', '--verbose'],
    ...['--model', MODELO],
    ...['--effort', 'low'],
    ...(opcoes.schema ? ['--json-schema', JSON.stringify(opcoes.schema)] : []),
  ]
  // Ambiente mínimo: sem chave de API (vale o login) e sem variáveis da sessão que roda o experimento.
  const env = { HOME: process.env.HOME, PATH: process.env.PATH, LANG: process.env.LANG }
  const cwd = mkdtempSync(join(tmpdir(), 'ponte-cwd-'))
  const inicio = Date.now()
  return new Promise((ok, falha) => {
    const ps: string[] = []
    const child = execFile('claude', args, { env, cwd, timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      clearInterval(relogio)
      rmSync(cwd, { recursive: true, force: true })
      const fim = Date.now()
      const linhas = stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l))
      const final = linhas.findLast((l) => l.type === 'result')
      if (!final) return falha(new Error(`claude sem resultado (${error?.code ?? 'saída vazia'}): ${stderr.slice(0, 300)}`))
      const blocos = linhas.flatMap((l) => (Array.isArray(l.message?.content) ? l.message.content : []))
      ok({
        ms: fim - inicio,
        inicio,
        fim,
        init: linhas.find((l) => l.type === 'system' && l.subtype === 'init') ?? {},
        usos: blocos.filter((b) => b.type === 'tool_use').map((b) => ({ nome: b.name, entrada: b.input })),
        resultados: blocos
          .filter((b) => b.type === 'tool_result')
          .map((b) => (typeof b.content === 'string' ? b.content : JSON.stringify(b.content))),
        final,
        ps,
      })
    })
    const relogio = setInterval(() => {
      try {
        ps.push(execFileSync('ps', ['-o', 'args=', '-p', String(child.pid)], { encoding: 'utf8' }))
        opcoes.aoRodar?.(child.pid!)
      } catch {
        // o processo já saiu
      }
    }, 500)
    child.stdin!.end(prompt)
  })
}

export const mediana = (v: number[]) => {
  const o = [...v].sort((a, b) => a - b)
  return o.length % 2 ? o[(o.length - 1) / 2]! : (o[o.length / 2 - 1]! + o[o.length / 2]!) / 2
}
