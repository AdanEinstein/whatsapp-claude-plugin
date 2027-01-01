// Erros do motor em português, para o dono. Sem dependências do projeto: função pura.

/** O teste de um agente não foi feito por algo que o dono resolve: a frase é para ele. `limite`: foi teste demais, e não pedido errado. */
export class PreviewRefused extends Error {
  readonly limite: boolean
  constructor(message: string, limite = false) {
    super(message)
    this.limite = limite
  }
}

/**
 * O modelo parou sem dar uma resposta que se possa enviar, e não por falha: recusou-se, ou foi cortado antes do fim.
 * `reason` é o motivo que vai para o registro de atividade; a mensagem é para o dono.
 */
export class EngineStop extends Error {
  readonly reason: 'motor_recusou' | 'motor_cortou'
  constructor({ reason }: { reason: EngineStop['reason'] }) {
    super(reason === 'motor_recusou' ? 'o Claude se recusou a responder a esta mensagem' : 'a resposta do Claude foi cortada antes do fim')
    this.reason = reason
  }
}

/** O que deu errado ao falar com o modelo, em uma frase que o dono entende e sem pedir que ele leia o log. */
export function explainEngineError(e: unknown): string {
  const { message: raw, name, code, status } = (typeof e === 'object' && e ? e : {}) as { message?: unknown; name?: unknown; code?: unknown; status?: unknown }
  const message = typeof raw === 'string' ? raw : String(e)
  const says = (pattern: RegExp) => pattern.test(message)

  if (e instanceof EngineStop) return `${message[0]!.toUpperCase()}${message.slice(1)}.`

  if (code === 'ENOENT' || code === 'EPIPE' || says(/ENOENT/i))
    return 'Claude Code não encontrado neste servidor (comando "claude"). Instale-o ou defina a chave da Claude API.'
  if (status === 401 || status === 403 || says(/authentication|invalid api key|invalid x-api-key|\/login/i))
    return 'Chave da Claude API inválida, ou o login do Claude Code venceu.'
  if (status === 404 || (says(/model/i) && says(/not found|not_found|does not exist|invalid model/i)))
    return 'O modelo configurado não existe. Confira o nome do modelo.'
  if (says(/tempo esgotado/i) || name === 'TimeoutError' || name === 'AbortError')
    return 'O modelo demorou demais e a resposta foi cancelada.'
  if (status === 429 || status === 529 || says(/rate limit|overloaded|usage limit/i))
    return 'Limite de uso do Claude atingido, ou o serviço está sobrecarregado. Tente mais tarde.'
  return `Erro do motor: ${message.replace(/\s+/g, ' ').trim().slice(0, 120)}`
}
