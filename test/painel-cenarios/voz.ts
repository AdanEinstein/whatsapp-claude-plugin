// Cenários da tela de Voz. O servidor de voz é de mentira e só existe aqui dentro: nenhuma chamada de rede, nenhum
// VoiceStudio, nenhuma gravação de pessoa. A amostra é um tom montado em código.
import { resetSetting, readSetting, writeSetting } from '../../src/settings.ts'
import { isVoiceFile, shownTtsUrl, voiceHint } from '../../src/voice.ts'
import { MINUTO, type Cenarios, type Mundo, type Partes } from '../painel-dev.ts'

type Voz = { id: string; nome: string }
type Falso = {
  alcancavel: boolean
  ligando: boolean
  vozes: Voz[]
  /** Listar as vozes falha com este erro. */
  erroAoListar?: string
  pausadaAte: number
  ultimaFalha: { quando: string; erro: string } | null
  /** Id da voz do arquivo em uso; vazio, ainda não importado. */
  idDoArquivo: string
  amostraMs: number
  erroNaAmostra?: string
  envioMs: number
  erroNoEnvio?: string
  /** Quanto o servidor de voz leva para ligar quando alguém pede. */
  ligarMs: number
}

const VOZES: Voz[] = [
  { id: 'a1f0c2', nome: 'Minha voz' },
  { id: 'b7d913', nome: 'Minha voz, mais calma' },
  { id: 'c40e88', nome: 'Atendente da padaria' },
  { id: 'd2295b', nome: 'Narrador' },
]
const CLONE_LONGO = 'Servidor de voz recusou o arquivo de voz (400): {"detail":{"code":"clone_ref_too_long","message":"reference clip is 34.2s, max 20s"}}'

const porBanco = new WeakMap<Mundo['store'], Falso>() // o banco é novo a cada troca de cenário
const falso = (m: Mundo): Falso => {
  let f = porBanco.get(m.store)
  if (!f) porBanco.set(m.store, (f = { alcancavel: true, ligando: false, vozes: [...VOZES], pausadaAte: 0, ultimaFalha: null, idDoArquivo: '', amostraMs: 1_200, envioMs: 1_500, ligarMs: 4_000 }))
  return f
}
const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const ha = (minutos: number) => new Date(Date.now() - minutos * MINUTO).toISOString()

/** Um WAV de dois tons curtos, 16 bits mono. */
function tom(segundos = 1.6, taxa = 16_000): Buffer {
  const n = Math.round(segundos * taxa)
  const wav = Buffer.alloc(44 + n * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + n * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(taxa, 24)
  wav.writeUInt32LE(taxa * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(4_000 * Math.sin((2 * Math.PI * (i < n / 2 ? 440 : 554) * i) / taxa) * Math.min(1, i / 400, (n - i) / 400)), 44 + i * 2)
  return wav
}

export const partes: Partes = (m) => {
  const servidor = () => shownTtsUrl(readSetting(m.store, 'ttsUrl'))
  const voz = () => readSetting(m.store, 'ttsVoice')
  const ligar = async (f: Falso) => {
    if (f.alcancavel) return
    f.ligando = true
    await espera(f.ligarMs)
    f.ligando = false
    f.alcancavel = true
  }
  return {
    voz: {
      config: () => ({ ligada: !!voz(), servidor: servidor(), voz: isVoiceFile(voz()) ? falso(m).idDoArquivo : voz(), arquivo: isVoiceFile(voz()) ? voz() : null, segundos: 300 }),
      up: async () => falso(m).alcancavel,
      ligando: () => falso(m).ligando,
      voices: async () => {
        const { erroAoListar, vozes } = falso(m)
        if (erroAoListar) throw new Error(erroAoListar)
        return vozes
      },
      choose: (nova) => writeSetting(m.store, 'ttsVoice', nova),
      upload: async (nome) => {
        const f = falso(m)
        await ligar(f)
        await espera(f.envioMs)
        if (f.erroNoEnvio) throw new Error(f.erroNoEnvio)
        f.idDoArquivo = `e${Date.now()}`
        f.vozes = [...f.vozes, { id: f.idDoArquivo, nome: nome.replace(/\.[^.]+$/, '') }]
        writeSetting(m.store, 'ttsVoice', `${f.idDoArquivo}.ovsvoice`)
        return f.idDoArquivo
      },
      sample: async () => {
        const f = falso(m)
        await ligar(f)
        // Trocar de cenário no meio solta a trava de uma amostra por vez.
        for (let passou = 0; passou < f.amostraMs && porBanco.get(m.store) === f; passou += 200) await espera(200)
        if (f.erroNaAmostra) throw new Error(f.erroNaAmostra)
        return tom()
      },
      guard: { state: () => ({ pausadaAte: falso(m).pausadaAte, ultimoErro: falso(m).ultimaFalha?.erro ?? '' }), reset: () => void (falso(m).pausadaAte = 0) },
      lastFailure: () => falso(m).ultimaFalha,
      hint: (erro) => voiceHint(erro, { url: servidor(), segundos: 300 }),
    },
  }
}

const usar = (m: Mundo, voz = 'a1f0c2') => writeSetting(m.store, 'ttsVoice', voz)
const remoto = (m: Mundo) => {
  writeSetting(m.store, 'ttsUrl', 'http://192.0.2.15:3900')
  writeSetting(m.store, 'ttsApiKey', 'chave-inventada-do-painel-dev')
}

export const cenarios: Cenarios = {
  'voz-desligada': (m) => resetSetting(m.store, 'ttsVoice'),
  'voz-primeiro-uso': (m) => void Object.assign(falso(m), { alcancavel: false, vozes: [] }),
  'voz-sem-vozes': (m) => void Object.assign(falso(m), { vozes: [] }),
  'voz-pronta': (m) => usar(m),
  'voz-fora': (m) => {
    usar(m)
    falso(m).alcancavel = false
  },
  'voz-ligando': (m) => {
    usar(m)
    Object.assign(falso(m), { alcancavel: false, ligando: true })
    const f = falso(m)
    m.depois(20_000, () => void Object.assign(f, { alcancavel: true, ligando: false }))
  },
  'voz-pausa': (m) => {
    usar(m)
    Object.assign(falso(m), { pausadaAte: Date.now() + 8 * MINUTO, ultimaFalha: { quando: ha(2), erro: CLONE_LONGO } })
  },
  'voz-falha-tempo': (m) => {
    usar(m)
    falso(m).ultimaFalha = { quando: ha(26 * 60), erro: 'O servidor de voz não terminou a gravação em 300 s' }
  },
  'voz-falha-desconhecida': (m) => {
    usar(m)
    falso(m).ultimaFalha = { quando: ha(40), erro: `Servidor de voz respondeu 500: {"detail":"${'erro-sem-espaco-nenhum-'.repeat(8)}"}` }
  },
  'voz-amostra-lenta': (m) => {
    usar(m)
    falso(m).amostraMs = 40_000
  },
  'voz-amostra-falha': (m) => {
    usar(m)
    falso(m).erroNaAmostra = 'Não consegui ligar o VoiceStudio (voicestudio): spawn voicestudio ENOENT'
  },
  'voz-remota': (m) => {
    remoto(m)
    usar(m)
  },
  'voz-remota-fora': (m) => {
    remoto(m)
    usar(m)
    falso(m).alcancavel = false
  },
  'voz-chave-recusada': (m) => {
    remoto(m)
    usar(m)
    falso(m).erroAoListar = 'Servidor de voz respondeu 401 ao listar as vozes: {"detail":"unauthorized"}'
  },
  'voz-sumida': (m) => usar(m, 'Voz antiga'),
  'voz-arquivo': (m) => {
    usar(m, 'voz-de-exemplo.ovsvoice')
    falso(m).alcancavel = false
  },
  // A voz do arquivo em uso foi apagada no servidor de voz.
  'voz-arquivo-sumido': (m) => {
    usar(m, 'voz-de-exemplo.ovsvoice')
    falso(m).idDoArquivo = 'f00'
  },
  'voz-envio-recusado': (m) => {
    usar(m)
    falso(m).erroNoEnvio = CLONE_LONGO
  },
  'voz-muitas': (m) => {
    usar(m, 'v41')
    falso(m).vozes = Array.from({ length: 60 }, (_, i) => ({ id: `v${i}`, nome: i % 9 === 0 ? 'Minha voz' : i % 7 === 0 ? `Voz de nome comprido, gravada na loja do centro numa tarde de chuva, tomada ${i}` : i === 5 ? 'semespaconenhum'.repeat(6) : `Voz ${i}` }))
  },
  'voz-erro': (m) => {
    usar(m)
    m.falha = /^GET \/api\/voz/
  },
  'voz-ajustes-erro': (m) => {
    usar(m)
    m.falha = /\/api\/ajustes/
  },
}
