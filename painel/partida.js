// Carrega o painel. Se um arquivo não baixar (rede de celular), diz isso em vez de ficar em "Carregando".
import('./app.js').catch((e) => {
  console.error(e)
  const aviso = document.createElement('div')
  aviso.className = 'tela vazio'
  aviso.setAttribute('role', 'alert')
  const titulo = Object.assign(document.createElement('h1'), { textContent: 'O painel não carregou' })
  const texto = Object.assign(document.createElement('p'), { textContent: 'Uma parte da página não chegou. Confira a sua internet e recarregue.' })
  const botao = Object.assign(document.createElement('button'), { type: 'button', className: 'botao principal', textContent: 'Recarregar' })
  botao.addEventListener('click', () => location.reload())
  aviso.append(titulo, texto, botao)
  document.getElementById('conteudo').replaceChildren(aviso)
})
