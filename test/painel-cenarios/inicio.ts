// Cenários da casca, do Início, da conexão e do modo autônomo. Tudo inventado.
import { CONTA, MINUTO, mostrarQr, qrDeExemplo, type Cenarios, type Mundo } from '../painel-dev.ts'

/** Agentes de exemplo: dois ligados e um desligado. */
function comAgentes(m: Mundo): void {
  for (const [nome, ativo] of [['padaria', 1], ['suporte', 1], ['aluguel', 0]] as const)
    m.store.setAgent({ nome, instrucoes: 'Agente de exemplo.', ativo, contatos: '', horario: '', imagens: 0, ferramentas: '', destinos: '', modelo: '', esforco: '', silencioso: 0 } as Parameters<typeof m.store.setAgent>[0])
}

export const cenarios: Cenarios = {
  'primeiro-uso': (m) => {
    m.estado = { status: 'desconectado', paired: false }
    m.store.setSetting('autonomousOff', '1')
  },
  'aguardando-qr': (m) => mostrarQr(m, 0),
  'qr-que-nao-chega': (m) => void (m.estado = { status: 'conectando', paired: false }),
  // O servidor desiste depois de alguns QR sem leitura; a tela pede de novo.
  'qr-que-vence': (m) => {
    m.parear = async () => {
      m.estado = { status: 'conectando', paired: false }
      m.depois(500, () => (m.estado = { status: 'aguardando_qr', paired: false, qr: qrDeExemplo(Date.now()) }))
      m.depois(4_000, () => (m.estado = { status: 'desconectado', paired: false, cause: 'queda', lastError: 'A conexão caiu ou demorou demais (código 408). Pode ser a internet desta máquina.', downSince: Date.now() }))
    }
    void m.parear()
  },
  conectando: (m) => void (m.estado = { status: 'conectando', paired: true }),
  conectado: (m) => {
    comAgentes(m)
    m.pedemODono = 2
  },
  'conectado-calmo': comAgentes,
  'autonomo-desligado': (m) => {
    comAgentes(m)
    m.store.setSetting('autonomousOff', '1')
  },
  'autonomo-erro': (m) => {
    cenarios['autonomo-desligado']!(m)
    m.falha = /^PUT \/api\/autonomo/
  },
  desconectado: (m) => {
    comAgentes(m)
    m.estado = { status: 'desconectado', paired: true, cause: 'queda', lastError: 'conexão fechada (código 428)', downSince: Date.now() - 12 * MINUTO, retryAt: Date.now() + 4 * MINUTO }
    m.pedemODono = 2
  },
  tomada: (m) => void (m.estado = { status: 'desconectado', paired: true, cause: 'tomada', lastError: 'Outro programa conectou nesta conta de WhatsApp e ficou com a conexão.', downSince: Date.now() - 3 * MINUTO }),
  'tomada-erro': (m) => {
    cenarios.tomada!(m)
    m.retomar = async () => false
  },
  revogada: (m) => void (m.estado = { status: 'desconectado', paired: false, cause: 'revogada', lastError: 'A sessão foi encerrada no celular. Leia o QR code de novo para conectar.', halted: 'A sessão foi encerrada no celular. Leia o QR code de novo para conectar.', downSince: Date.now() - 40 * MINUTO }),
  recusada: (m) => {
    const motivo = 'O WhatsApp recusou a conexão desta conta (código 403). Abra o WhatsApp no celular e veja se há aviso de bloqueio antes de tentar de novo.'
    m.estado = { status: 'desconectado', paired: true, cause: 'recusada', lastError: motivo, halted: motivo, downSince: Date.now() - 5 * MINUTO }
  },
  desatualizado: (m) => {
    const motivo = 'O WhatsApp pede uma versão mais nova do aparelho vinculado (código 411). Atualize o plugin e conecte de novo.'
    m.estado = { status: 'desconectado', paired: true, cause: 'desatualizado', lastError: motivo, halted: motivo, downSince: Date.now() - 5 * MINUTO }
  },
  // Conta e motivo fora do comum: nada disso pode quebrar a tela.
  'textos-longos': (m) => {
    m.estado = { status: 'desconectado', paired: true, account: `${CONTA.replace(':7', '').repeat(4)}`, cause: 'queda', lastError: `Motivo que o painel não conhece: ${'semespaconenhum'.repeat(12)}`, downSince: Date.now() - 3 * 24 * 60 * MINUTO }
    m.pedemODono = 1_284
  },
  'conta-longa': (m) => void (m.estado = { status: 'conectado', paired: true, account: `${'conta-sem-numero-'.repeat(6)}@lid`, connectedSince: Date.now() - 40 * 24 * 60 * MINUTO }),
  'servidor-fora': (m) => void (m.fora = true),
}
