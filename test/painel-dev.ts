// O painel de verdade (src/painel.ts) com dependências falsas e dados inventados, para olhar as telas.
// Nunca abre auth.db, nunca conecta no WhatsApp e nunca lê a pasta de dados do dono.
//
//   node test/painel-dev.ts [cenário]                                  porta 8378, ou PAINEL_DEV_PORT
//   curl -X POST http://127.0.0.1:8378/dev/cenario/<nome>               troca o cenário com a aba aberta
//   curl -X POST http://127.0.0.1:8378/dev/link                         outro link de entrada
//
// Cenário novo: um arquivo por tela em test/painel-cenarios/, que exporta `cenarios` (e, se a tela usa voz ou
// ferramentas, `partes`). Todo arquivo da pasta é lido sozinho: não há lista para editar.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PainelDeps, PainelState } from '../src/painel.ts'
import type { openStore as OpenStore } from '../src/store.ts'

type Store = ReturnType<typeof OpenStore>

export type Mundo = {
  /** O que `getState()` devolveria. */
  estado: PainelState
  pedemODono: number
  /** `true`: toda rota de /api responde 503 e os eventos abertos caem. */
  fora: boolean
  /** Rota (método e caminho) que responde 500, ex.: /^PUT \/api\/autonomo/. */
  falha?: RegExp
  /** Banco em memória, vazio a cada troca de cenário. */
  store: Store
  /** Grupos que `GET /api/grupos` mostra; `undefined` = sem conexão com o WhatsApp. */
  grupos?: Awaited<ReturnType<NonNullable<PainelDeps['dados']>['targets']['groups']>>
  parear: () => Promise<void>
  retomar: () => Promise<boolean>
  /** Relógios do cenário: param sozinhos na troca. */
  aCada: (ms: number, faz: () => void) => void
  depois: (ms: number, faz: () => void) => void
  /** Evento em /api/eventos, para todas as abas abertas. */
  publicar: (tipo: string, dado: unknown) => void
}
export type Cenarios = Record<string, (m: Mundo) => void>
/** Dependências a mais do painel (voz, bridge...). Montadas uma vez; leem `m` a cada chamada. */
export type Partes = (m: Mundo) => Partial<PainelDeps>

export const CONTA = '5511900000001:7@s.whatsapp.net'
export const MINUTO = 60_000
/** Texto do tamanho de um QR de pareamento de verdade, que não pareia nada. */
export const qrDeExemplo = (n: number): string => `EXEMPLO-NAO-PAREIA-${n}-`.padEnd(230, `abc${n}DEF`)

export const conectado = (): PainelState => ({ status: 'conectado', paired: true, account: CONTA, connectedSince: Date.now() - 95 * MINUTO })

/** O caminho do pareamento: conectando, e um QR novo a cada `troca` ms. */
export function mostrarQr(m: Mundo, espera = 1_200, troca = 20_000): void {
  let n = 0
  const novo = () => void (m.estado = { status: 'aguardando_qr', paired: false, qr: qrDeExemplo(++n) })
  m.estado = { status: 'conectando', paired: false }
  m.depois(espera, () => {
    novo()
    m.aCada(troca, novo)
  })
}

// Sem `await`: os cenários importam este arquivo, e esperariam por ele para sempre.
if (import.meta.main) void subir()

async function subir(): Promise<void> {
  // Antes de importar src/: config.ts lê o ambiente na carga. Nada do ambiente do dono entra aqui.
  for (const nome of Object.keys(process.env)) if (/^(WHATSAPP_|CLAUDE_|ANTHROPIC_)/.test(nome)) delete process.env[nome]
  const dir = mkdtempSync(join(tmpdir(), 'painel-dev-'))
  process.env.WHATSAPP_DATA_DIR = dir
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  for (const sinal of ['SIGINT', 'SIGTERM'] as const) process.on(sinal, () => process.exit(0))

  const { bindSettings } = await import('../src/config.ts')
  const { autonomousOn, setAutonomous } = await import('../src/config-chat.ts')
  const { openPort, serve } = await import('../src/http.ts')
  const { makePainel } = await import('../src/painel.ts')
  const { openStore } = await import('../src/store.ts')

  const port = Number(process.env.PAINEL_DEV_PORT || 8378)
  const relogios = new Set<NodeJS.Timeout>()
  const abertos = new Set<ServerResponse>()
  const sessoes = openStore(':memory:') // à parte: trocar de cenário não derruba a sessão
  const m = {} as Mundo

  const padrao: Omit<Mundo, 'store'> = {
    estado: conectado(),
    pedemODono: 0,
    fora: false,
    falha: undefined,
    grupos: [],
    parear: async () => mostrarQr(m),
    retomar: async () => {
      const antes = m.store
      m.estado = { status: 'conectando', paired: true }
      await new Promise((r) => setTimeout(r, 1_500))
      if (m.store !== antes) return false // o cenário mudou no meio
      m.estado = { ...conectado(), connectedSince: Date.now() }
      return true
    },
    aCada: (ms, faz) => void relogios.add(setInterval(faz, ms)),
    depois: (ms, faz) => void relogios.add(setTimeout(faz, ms)),
    publicar: (tipo, dado) => painel.publish(tipo, dado),
  }
  const zerar = () => {
    for (const r of relogios) clearInterval(r)
    relogios.clear()
    m.store?.close()
    Object.assign(m, padrao, { estado: conectado(), store: openStore(':memory:') })
    setAutonomous(m.store, true, true)
  }
  bindSettings((chave) => m.store.setting(`cfg:${chave}`))
  zerar()

  // O painel guarda uma referência só ao banco; esta aponta sempre para o do cenário atual.
  const store = new Proxy(m.store, { get: (_, nome) => m.store[nome as keyof Store] })
  const cenarios: Cenarios = {}
  const partes: Partes[] = []
  const pasta = join(import.meta.dirname, 'painel-cenarios')
  for (const arquivo of readdirSync(pasta).filter((f) => f.endsWith('.ts')).sort()) {
    const lido = (await import(join(pasta, arquivo))) as { cenarios?: Cenarios; partes?: Partes }
    Object.assign(cenarios, lido.cenarios)
    if (lido.partes) partes.push(lido.partes)
  }

  const painel = makePainel({
    dir: join(import.meta.dirname, '..', 'painel'),
    port: () => port,
    publicUrl: () => '',
    bearerOk: () => false,
    sessions: { add: sessoes.addPanelSession, touch: sessoes.touchPanelSession, list: sessoes.panelSessions, drop: sessoes.dropPanelSession },
    state: () => m.estado,
    summary: () => ({ modoAutonomo: autonomousOn(m.store), pedemODono: m.pedemODono }),
    autonomo: (ligado) => setAutonomous(m.store, ligado, true),
    pair: () => m.parear(),
    resume: () => m.retomar(),
    version: '0.0.0-dev',
    dados: {
      store,
      targets: { self: () => CONTA, groups: async () => m.grupos ?? Promise.reject(new Error('sem conexão')), send: async () => undefined },
      catalog: { images: () => m.store.images(), setImage: (i) => m.store.setImage(i), deleteImage: (n) => m.store.deleteImage(n), dataDir: dir, maxImages: () => 50, mediaDir: '' },
    },
    ...Object.assign({}, ...partes.map((p) => p(m))),
  })
  const link = () => `http://127.0.0.1:${port}/entrar?c=${painel.mint()}`

  function trocar(nome: string): boolean {
    if (!Object.hasOwn(cenarios, nome)) return false
    zerar()
    cenarios[nome]!(m)
    if (m.fora) for (const res of abertos) res.destroy()
    return true
  }
  const inicial = process.argv[2] ?? 'conectado'
  if (!trocar(inicial)) {
    console.error(`Não existe o cenário "${inicial}". Há: ${Object.keys(cenarios).join(', ')}`)
    process.exit(1)
  }

  const server = await openPort(port, '127.0.0.1')
  serve(server, {
    token: 'so-do-painel-de-desenvolvimento-x'.repeat(2),
    buildServer: () => {
      throw new Error('sem MCP no painel de desenvolvimento')
    },
    async painel(req, res) {
      const [path = ''] = (req.url ?? '').split('?')
      if (path.startsWith('/dev/')) {
        const nome = path.slice('/dev/cenario/'.length)
        if (req.method !== 'POST') res.writeHead(405).end()
        else if (path === '/dev/link') res.end(`${link()}\n`)
        else if (path.startsWith('/dev/cenario/') && trocar(nome)) res.end(`${nome}\n`)
        else res.writeHead(404).end(`Cenários: ${Object.keys(cenarios).join(', ')}\n`)
        return true
      }
      if (path.startsWith('/api/')) {
        const erro = (status: number, texto: string) => void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ erro: texto }))
        if (m.fora) return erro(503, 'Servidor de exemplo fora do ar.'), true
        if (m.falha?.test(`${req.method} ${path}`)) return erro(500, 'Erro interno do painel.'), true
        abertos.add(res)
        res.once('close', () => abertos.delete(res))
      }
      return painel.handle(req, res)
    },
  })
  console.log(`Painel de desenvolvimento, cenário "${inicial}". Entre por este link (vale uma vez):\n${link()}\nCenários: ${Object.keys(cenarios).join(', ')}`)
}
