// Cenários do catálogo de imagens. As imagens são retângulos de cor com o nome escrito, montados aqui.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import type { Cenarios, Mundo } from '../painel-dev.ts'

/** Letras de 3 por 5 pontos: cinco linhas de três bits, de cima para baixo. */
const LETRAS: Record<string, string> = {
  a: '25755', b: '65656', c: '34443', d: '65556', e: '74647', f: '74644', g: '34553', h: '55755', i: '72227', j: '11152', k: '55655', l: '44447', m: '57755', n: '65555', o: '25552', p: '65644',
  q: '25563', r: '65655', s: '34216', t: '72222', u: '55557', v: '55552', w: '55775', x: '55255', y: '55222', z: '71247', '-': '00700', 0: '75557', 1: '26227', 2: '61247', 3: '61216', 4: '55711', 5: '74616', 6: '34757', 7: '71222', 8: '75757', 9: '75716',
}

/** Um PNG de `largura` por `altura`, com o nome escrito no meio, uma palavra por linha. */
export function imagemDeExemplo(nome: string, largura: number, altura: number): Buffer {
  const tom = [...nome].reduce((soma, c) => (soma * 31 + c.charCodeAt(0)) % 997, 7)
  const fundo = [90 + (tom % 120), 80 + ((tom * 3) % 110), 70 + ((tom * 7) % 100)]
  const palavras = nome.split('-')
  const ponto = Math.max(1, Math.floor(Math.min(largura / (4 * Math.max(...palavras.map((p) => p.length)) + 2), altura / (7 * palavras.length + 2))))
  const linhas = Buffer.alloc((largura * 3 + 1) * altura)
  const topo = Math.floor((altura - 7 * ponto * palavras.length) / 2)
  for (let y = 0; y < altura; y++)
    for (let x = 0; x < largura; x++) {
      const linha = Math.floor((y - topo) / ponto)
      const palavra = palavras[Math.floor(linha / 7)] ?? ''
      const coluna = Math.floor((x - (largura - (4 * palavra.length - 1) * ponto) / 2) / ponto)
      const bits = linha >= 0 && coluna >= 0 && coluna % 4 < 3 ? Number(LETRAS[palavra[Math.floor(coluna / 4)] ?? '']?.[linha % 7] ?? 0) : 0
      const cor = bits & (4 >> coluna % 4) ? [250, 248, 240] : fundo
      linhas.set(cor, y * (largura * 3 + 1) + 1 + x * 3)
    }
  const pedaco = (tipo: string, dado: Buffer) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dado])
    const [tamanho, soma] = [Buffer.alloc(4), Buffer.alloc(4)]
    tamanho.writeUInt32BE(dado.length)
    soma.writeUInt32BE(crc32(corpo))
    return Buffer.concat([tamanho, corpo, soma])
  }
  const cabecalho = Buffer.alloc(13)
  cabecalho.writeUInt32BE(largura, 0)
  cabecalho.writeUInt32BE(altura, 4)
  cabecalho.set([8, 2], 8) // 8 bits por cor, sem transparência
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pedaco('IHDR', cabecalho), pedaco('IDAT', deflateSync(linhas)), pedaco('IEND', Buffer.alloc(0))])
}

function guardar(m: Mundo, nome: string, descricao: string, [largura, altura]: [number, number] = [320, 240]): void {
  // A pasta temporária do painel de desenvolvimento, nunca a do dono.
  const pasta = join(process.env.WHATSAPP_DATA_DIR!, 'media')
  mkdirSync(pasta, { recursive: true })
  const arquivo = join(pasta, `${nome}.png`)
  writeFileSync(arquivo, imagemDeExemplo(nome, largura, altura))
  m.store.setImage({ nome, descricao, arquivo })
}

const agente = (m: Mundo, nome: string, resto: { ativo?: number; imagens?: number; silencioso?: number } = {}): void =>
  m.store.setAgent({ nome, instrucoes: 'Agente de exemplo.', ativo: 1, contatos: '', horario: '', imagens: 0, ferramentas: '', destinos: '', modelo: '', esforco: '', silencioso: 0, ...resto } as Parameters<typeof m.store.setAgent>[0])

const SEIS: [string, string, [number, number]][] = [
  ['cardapio-almoco', 'Cardápio do almoço com pratos e preços. Enviar quando perguntarem o que tem hoje.', [360, 480]],
  ['como-chegar', 'Mapa da padaria com a entrada do estacionamento. Enviar quando pedirem o endereço.', [480, 270]],
  ['encomendas-natal', 'Lista de encomendas de Natal, com prazo e preço. Enviar só em dezembro.', [320, 320]],
  ['horario-feriados', 'Horários de abertura nos feriados.', [480, 200]],
  ['tabela-bolos', 'Bolos inteiros por tamanho, com preço. Enviar quando perguntarem de bolo para festa.', [300, 500]],
  ['tabela-salgados', 'Preço do cento de salgados, fritos e assados.', [400, 300]],
]

export const cenarios: Cenarios = {
  'catalogo-vazio': (m) => agente(m, 'padaria', { imagens: 1 }),
  'catalogo-alguns': (m) => {
    agente(m, 'padaria', { imagens: 1 })
    agente(m, 'encomendas', { imagens: 1, ativo: 0 })
    agente(m, 'suporte')
    for (const [nome, descricao, medida] of SEIS) guardar(m, nome, descricao, medida)
  },
  'catalogo-cheio': (m) => {
    agente(m, 'padaria', { imagens: 1 })
    const longa = 'Tabela completa de encomendas para festa, com bolos por tamanho, salgados por cento, doces finos, prazo de cada item e taxa de entrega por bairro. Enviar quando perguntarem de festa, aniversário ou evento, e só depois de saber a data e o número de convidados, porque o prazo muda. Vale até dezembro.'.slice(0, 300)
    for (let n = 1; n <= 50; n++) guardar(m, n === 1 ? 'a-tabela-com-o-nome-mais-longo-permitido'.slice(0, 40) : `prato-do-dia-${String(n).padStart(2, '0')}`, n === 1 ? longa : `Prato do dia ${n}, com preço. Enviar quando pedirem por ele.`, n % 3 ? [480, 360] : [300, 420])
  },
  'catalogo-sem-agente': (m) => {
    agente(m, 'suporte')
    for (const [nome, descricao, medida] of SEIS.slice(0, 3)) guardar(m, nome, descricao, medida)
  },
  // O arquivo sumiu do disco, e a descrição chegou sem espaço nem pontuação.
  'catalogo-quebrado': (m) => {
    cenarios['catalogo-alguns']!(m)
    m.store.setImage({ nome: 'como-chegar', descricao: SEIS[1]![1], arquivo: join(process.env.WHATSAPP_DATA_DIR!, 'media', 'nao-existe.png') })
    m.store.setImage({ nome: 'horario-feriados', descricao: 'semespaconenhum'.repeat(20), arquivo: join(process.env.WHATSAPP_DATA_DIR!, 'media', 'horario-feriados.png') })
  },
  'catalogo-erro': (m) => {
    cenarios['catalogo-alguns']!(m)
    m.falha = /^(POST|DELETE) \/api\/imagens/
  },
  'catalogo-nao-carrega': (m) => void (m.falha = /^GET \/api\/imagens$/),
}
