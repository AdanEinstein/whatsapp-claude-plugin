// O único lugar que chama o servidor. Toda tela usa `api`; ninguém chama `fetch` direto.

export const SEM_CONTATO = 'Sem contato com o servidor. Confira a sua internet e se o servidor está ligado.'

/** Falha com frase pronta para mostrar. `status` 0: não houve resposta. */
export class ErroDaApi extends Error {
  constructor(status, mensagem) {
    super(mensagem)
    this.status = status
  }
}

let aoPerderSessao = () => {}
/** Só o app.js usa: o que fazer quando a sessão venceu (mostrar a entrada). */
export const quandoPerderSessao = (faz) => void (aoPerderSessao = faz)

/**
 * Chama `caminho` e devolve o JSON da resposta (ou um Blob, com `como: 'blob'`).
 * `corpo`: objeto vai como JSON; Blob ou ArrayBuffer vai cru. Com corpo, o método padrão é POST.
 * Lança `ErroDaApi` com a frase do servidor. Sessão vencida leva à entrada antes de lançar.
 */
export async function api(caminho, { metodo, corpo, como = 'json', prazoMs = 30_000 } = {}) {
  const cru = corpo instanceof Blob || corpo instanceof ArrayBuffer
  let resposta
  try {
    resposta = await fetch(caminho, {
      method: metodo ?? (corpo === undefined ? 'GET' : 'POST'),
      headers: { 'x-painel': '1', ...(corpo !== undefined && !cru && { 'Content-Type': 'application/json' }) },
      body: corpo === undefined || cru ? corpo : JSON.stringify(corpo),
      signal: AbortSignal.timeout(prazoMs),
    })
    if (resposta.ok) return como === 'blob' ? await resposta.blob() : await resposta.json()
  } catch (e) {
    throw new ErroDaApi(0, e?.name === 'TimeoutError' ? 'O servidor demorou demais para responder. Tente de novo.' : SEM_CONTATO)
  }
  const { erro } = await resposta.json().catch(() => ({}))
  if (resposta.status === 401) aoPerderSessao()
  if (resposta.status === 500) throw new ErroDaApi(500, 'O servidor teve um erro e não terminou o pedido. Tente de novo em instantes.')
  // Erro sem frase do servidor vem de quem está no caminho (túnel, proxy): o servidor não respondeu.
  throw new ErroDaApi(resposta.status, typeof erro === 'string' && erro ? erro : SEM_CONTATO)
}

/**
 * Muda ajustes: todo `PATCH /api/ajustes` do painel passa por aqui, para nenhuma trava se afrouxar sem o dono ler o risco.
 * Vai primeiro sem confirmação; se o servidor responde 409 (afrouxa uma trava), chama `perguntar(frase, repetir)`:
 * `repetir()` manda o mesmo corpo confirmado. Devolve o que `perguntar` devolver, ou a lista de ajustes. `chamar`: `api`,
 * ou quem a chama em fila.
 */
export async function mudarAjustes(chamar, corpo, perguntar) {
  const pedir = (busca = '') => chamar(`/api/ajustes${busca}`, { metodo: 'PATCH', corpo })
  try {
    return await pedir()
  } catch (e) {
    if (e?.status !== 409) throw e
    return perguntar(e.message, () => pedir('?confirma=1'))
  }
}
