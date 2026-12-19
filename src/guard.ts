// Travas de envio: allowlist de destinatários e limite por minuto.

/** Aceita JID completo ou número de telefone (qualquer formatação) e devolve o JID. */
export const toJid = (chat: string): string =>
  chat.includes('@') ? chat.trim() : `${chat.replace(/\D/g, '')}@s.whatsapp.net`

/** Janela deslizante por chave: devolve true (e conta o uso) enquanto houver saldo. */
export function makeRateLimit(max: number, windowMs: number, now: () => number = Date.now) {
  // NaN ou 0 desligariam o limite em silêncio; falha alto na subida.
  if (!Number.isInteger(max) || max < 1) throw new Error(`Limite de envio inválido: ${max}`)
  // ponytail: janela em memória, zera no restart e guarda uma entrada por chave para sempre;
  // persistir/limpar se o limite precisar valer entre reinícios ou houver milhões de chats.
  const used = new Map<string, number[]>()
  return (key = ''): boolean => {
    const recent = (used.get(key) ?? []).filter((t) => now() - t < windowMs)
    const ok = recent.length < max
    if (ok) recent.push(now())
    used.set(key, recent)
    return ok
  }
}

/** Allowlist vazia recusa tudo: enviar exige opt-in explícito por destinatário. */
export function makeSendGuard(allowlist: string[], maxPerMinute: number, now: () => number = Date.now) {
  const allowed = new Set(allowlist.map((s) => s.trim()).filter(Boolean).map(toJid))
  const underLimit = makeRateLimit(maxPerMinute, 60_000, now)
  return (chat: string): { jid: string } | { error: string } => {
    const jid = toJid(chat)
    if (!allowed.has(jid))
      return { error: `Destinatário ${jid} fora da allowlist (WHATSAPP_ALLOWLIST). Envio recusado.` }
    if (!underLimit())
      return { error: `Limite de ${maxPerMinute} envios por minuto atingido. Tente de novo em instantes.` }
    return { jid }
  }
}
