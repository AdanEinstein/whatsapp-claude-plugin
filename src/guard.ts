// Travas de envio: allowlist de destinatários e limite por minuto.

/** Aceita JID completo ou número de telefone (qualquer formatação) e devolve o JID. */
export const toJid = (chat: string): string =>
  chat.includes('@') ? chat.trim() : `${chat.replace(/\D/g, '')}@s.whatsapp.net`

/** Allowlist vazia recusa tudo: enviar exige opt-in explícito por destinatário. */
export function makeSendGuard(allowlist: string[], maxPerMinute: number, now: () => number = Date.now) {
  // NaN ou 0 desligariam o limite em silêncio; falha alto na subida.
  if (!Number.isInteger(maxPerMinute) || maxPerMinute < 1)
    throw new Error(`WHATSAPP_MAX_PER_MINUTE inválido: ${maxPerMinute}`)
  const allowed = new Set(allowlist.map((s) => s.trim()).filter(Boolean).map(toJid))
  // ponytail: janela em memória, zera no restart; persistir se o limite precisar valer entre reinícios.
  let sent: number[] = []
  return (chat: string): { jid: string } | { error: string } => {
    const jid = toJid(chat)
    if (!allowed.has(jid))
      return { error: `Destinatário ${jid} fora da allowlist (WHATSAPP_ALLOWLIST). Envio recusado.` }
    sent = sent.filter((t) => now() - t < 60_000)
    if (sent.length >= maxPerMinute)
      return { error: `Limite de ${maxPerMinute} envios por minuto atingido. Tente de novo em instantes.` }
    sent.push(now())
    return { jid }
  }
}
