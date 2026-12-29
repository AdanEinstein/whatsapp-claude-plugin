// Cenários da tela de Ajustes. Tudo inventado; os segredos são textos óbvios de exemplo.
import { SETTING_KEYS, SETTINGS, type SettingKey } from '../../src/settings.ts'
import { MINUTO, type Cenarios, type Mundo, type Partes } from '../painel-dev.ts'

const DIA = 24 * 60 * MINUTO
const seg = (ms: number) => Math.floor((Date.now() - ms) / 1000)

/** Grava como o ambiente gravaria (`env:` igual a `cfg:`) ou como o painel. */
function gravar(m: Mundo, valores: Partial<Record<SettingKey, string>>, doAmbiente = false): void {
  for (const [chave, valor] of Object.entries(valores)) {
    m.store.setSetting(`cfg:${chave}`, valor)
    if (doAmbiente) m.store.setSetting(`env:${chave}`, valor)
  }
}
function agenda(m: Mundo): void {
  for (const [id, name] of [['5511900000011', 'Ana Beatriz'], ['5511900000012', 'Bruno, entregas'], ['5521900000013', 'Carla'], ['5511900000015', 'Ana Paula do financeiro']] as const)
    m.store.saveContact({ id: `${id}@s.whatsapp.net`, name })
  m.store.saveContact({ id: '99887766554433@lid', notify: 'Ana sem número' })
}
const GRUPOS = [
  { jid: '120363000000000001@g.us', nome: 'Família Silva', participantes: 12, soAdminsEscrevem: false, criadoEm: seg(900 * DIA), criadoPorMim: true },
  { jid: '120363000000000002@g.us', nome: 'Família Silva', participantes: 3, soAdminsEscrevem: false, criadoEm: seg(2 * DIA), criadoPorMim: false },
  { jid: '120363000000000003@g.us', nome: 'Avisos da padaria', participantes: 4, soAdminsEscrevem: true, criadoEm: seg(60 * DIA), criadoPorMim: true },
  { jid: '120363000000000004@g.us', nome: 'Condomínio Jardim das Palmeiras, blocos A, B e C, avisos da administração e da portaria', participantes: 1_024, soAdminsEscrevem: true },
]

/** Um ajuste que a tela não conhece. Só no cenário dele: os outros o tiram do registro. */
const NOVO = 'ajusteDeExemplo' as SettingKey
const registro = SETTINGS as unknown as Record<string, unknown>
function comAjusteNovo(sim: boolean): void {
  const i = SETTING_KEYS.indexOf(NOVO)
  if (sim && i < 0) {
    registro[NOVO] = { env: 'WHATSAPP_EXEMPLO', padrao: 3, ler: (raw: string) => Number(raw) || 3, trava: true, risco: 'Frase de risco que só o servidor conhece.', rotulo: 'Ajuste que a tela não conhece' }
    SETTING_KEYS.push(NOVO)
  } else if (!sim && i >= 0) {
    SETTING_KEYS.splice(i, 1)
    delete registro[NOVO]
  }
}

type Sessao = { idHash: string; created: number; seen: number; label: string }
const aparelhos = new WeakMap<Mundo['store'], Sessao[]>()

/** As sessões do painel de desenvolvimento, mais as do cenário. */
export const partes: Partes = (m) => {
  const reais: Sessao[] = []
  const falsas = () => aparelhos.get(m.store) ?? []
  const tirar = (lista: Sessao[], id: string) => {
    const i = lista.findIndex((s) => s.idHash === id)
    if (i >= 0) lista.splice(i, 1)
    return i >= 0
  }
  return {
    sessions: {
      add: (idHash, label, now) => void reais.push({ idHash, label, created: now, seen: now }),
      touch(idHash, now) {
        const s = reais.find((r) => r.idHash === idHash)
        if (s) s.seen = now
        return !!s
      },
      list: () => [...reais, ...falsas()],
      drop: (id) => tirar(reais, id) || tirar(falsas(), id),
    },
  }
}

const cena = (faz: (m: Mundo) => void) => (m: Mundo) => {
  comAjusteNovo(false)
  // A casca do cenário liga o modo autônomo, o que marca um ajuste como mudado: aqui cada cena diz o que mudou.
  m.store.deleteSetting('cfg:agentEnabled')
  m.grupos = GRUPOS
  agenda(m)
  faz(m)
}

export const cenarios: Cenarios = {
  'ajustes-padrao': cena((m) => void (m.grupos = [])),
  'ajustes-ambiente': cena((m) =>
    gravar(m, { allowlist: '5511900000011', agentEnabled: 'on', agentEngine: 'api', anthropicApiKey: 'chave-de-exemplo', agentPerDay: '150', whisperModel: '/caminho/de/exemplo/ggml-small.bin', retentionDays: '60', painelUrl: 'https://maquina.exemplo.ts.net' }, true)),
  'ajustes-painel': cena((m) => {
    gravar(m, { agentPerDay: '150' }, true)
    gravar(m, { allowlist: '5511900000011,5511900000012,5521900000013,5511900000014', agentEnabled: 'on', agentPerDay: '80', maxPerMinute: '3', agentModel: 'claude-sonnet-5-5', assistantEffort: 'high', agentTargets: '5511900000012' })
    m.store.setSetting('assistantName', 'Bia')
    m.store.setSetting('approvedTargets', JSON.stringify(['5511900000001@s.whatsapp.net', GRUPOS[0]!.jid, GRUPOS[2]!.jid]))
  }),
  'ajustes-grupos': cena(() => {}),
  // Dois de mesmo nome, e um de que o dono já saiu: fica sem nome.
  'ajustes-audio': cena((m) => gravar(m, { whisperModel: '/caminho/de/exemplo/ggml-small.bin', audioGroups: [GRUPOS[0]!.jid, GRUPOS[1]!.jid, '120363000000009999@g.us'].join(',') })),
  'ajustes-aparelhos': cena((m) => {
    aparelhos.set(m.store, [
      { idHash: 'a'.repeat(64), created: Date.now() - 20 * DIA, seen: Date.now() - 40 * MINUTO, label: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHT' },
      { idHash: 'b'.repeat(64), created: Date.now() - 9 * DIA, seen: Date.now() - 8 * DIA, label: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)' },
    ])
  }),
  'ajustes-novo': cena(() => comAjusteNovo(true)),
  // Listas e textos no limite.
  'ajustes-cheio': cena((m) => {
    gravar(m, { allowlist: Array.from({ length: 30 }, (_, i) => `55119000001${String(i).padStart(2, '0')}`).join(','), agentModel: 'nome-de-modelo-comprido-'.repeat(4), painelUrl: `https://${'maquina-'.repeat(7)}x.exemplo.ts.net` })
    m.store.setSetting('approvedTargets', JSON.stringify(GRUPOS.map((g) => g.jid)))
  }),
  'ajustes-erro': cena((m) => void (m.falha = /^(PATCH \/api\/ajustes|PUT \/api\/assistente|POST \/api\/destinos|DELETE )/)),
  'ajustes-sem-carregar': cena((m) => void (m.falha = /^GET \/api\/(ajustes|destinos|acessos)/)),
  'ajustes-sem-whatsapp': cena((m) => {
    m.grupos = undefined
    m.estado = { status: 'desconectado', paired: true, cause: 'queda', downSince: Date.now() - 12 * MINUTO }
  }),
}
