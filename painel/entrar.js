// Página de prova: mostra a situação da conexão, ou como entrar. O plano 022 a substitui.
const show = (text) => {
  document.getElementById('situacao').textContent = text
}
const COMO_ENTRAR = 'No terminal desta máquina, rode o subcomando "painel"; ou escreva "agente, painel" no seu chat com você mesmo.'
const refused = new URLSearchParams(location.search).get('entrada') === 'invalida'

try {
  const response = await fetch('/api/estado')
  if (response.status === 401) show(`${refused ? 'Este link já foi usado ou venceu. ' : ''}Para entrar: ${COMO_ENTRAR}`)
  else if (!response.ok) show('O servidor não respondeu como esperado. Recarregue a página.')
  else {
    const { conexao } = await response.json()
    show(`Conexão: ${conexao.status}${conexao.ultimoErro ? `. ${conexao.ultimoErro}` : ''}`)
  }
} catch {
  show('Sem contato com o servidor. Confira se ele está ligado e recarregue a página.')
}
