// Quando tentar de novo depois que a conexão com o WhatsApp fecha. Função pura: whatsapp.ts só obedece.
/** Por que a conexão fechou, para quem decide o que oferecer ao dono sem ler a frase de `motivo`. */
export type Causa = 'revogada' | 'tomada' | 'recusada' | 'desatualizado' | 'queda'

export type Reconnect =
  | { em: number; causa: Causa; motivo: string } // tentar de novo em `em` ms
  | { parar: true; causa: Causa; motivo: string } // não tentar: só o dono resolve

const FIRST_MS = 3_000
const MAX_MS = 5 * 60_000

/** `tentativa`: quantas reconexões seguidas já falharam (0 na primeira queda). */
export function nextReconnect(code: number | undefined, tentativa: number): Reconnect {
  const em = Math.min(FIRST_MS * 2 ** tentativa, MAX_MS)
  // Os números são os do `DisconnectReason` do Baileys, sem importá-lo.
  switch (code) {
    case 515:
      return { em: 0, causa: 'queda', motivo: 'Reiniciando a conexão depois do pareamento.' }
    case 401:
      return { parar: true, causa: 'revogada', motivo: 'A sessão foi encerrada no celular. Leia o QR code de novo para conectar.' }
    case 440:
      return { parar: true, causa: 'tomada', motivo: 'Outro programa conectou nesta conta de WhatsApp e ficou com a conexão.' }
    case 403:
      return {
        parar: true,
        causa: 'recusada',
        motivo:
          'O WhatsApp recusou a conexão desta conta (código 403). Abra o WhatsApp no celular e veja se há aviso de bloqueio antes de tentar de novo.',
      }
    case 411:
      return {
        parar: true,
        causa: 'desatualizado',
        motivo: 'O WhatsApp pede uma versão mais nova do aparelho vinculado (código 411). Atualize o plugin e conecte de novo.',
      }
    case 503:
      return { em, causa: 'queda', motivo: 'O WhatsApp está indisponível agora (código 503).' }
    case 408:
      return { em, causa: 'queda', motivo: 'A conexão caiu ou demorou demais (código 408). Pode ser a internet desta máquina.' }
    case 428:
      return { em, causa: 'queda', motivo: 'A conexão foi fechada (código 428).' }
    default:
      return { em, causa: 'queda', motivo: `A conexão fechou (${code === undefined ? 'sem código' : `código ${code}`}).` }
  }
}

/** A espera em texto: "em 12 s" ou "em 5 min". */
export const describeWait = (ms: number): string => (ms < 60_000 ? `em ${Math.round(ms / 1000)} s` : `em ${Math.round(ms / 60_000)} min`)
