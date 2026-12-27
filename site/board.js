// Painel de palhetas: troca o texto por células fixas e vira as letras. Sem este script a página
// continua legível: o texto já está no HTML. A letra de cada palheta fica no atributo `data-c` e é
// desenhada pelo CSS: assim o texto da página, para buscador e leitor de tela, é só o texto de verdade.
(() => {
  const lang = document.documentElement.lang
  // `?still` mostra a página parada, como com movimento reduzido: serve para captura de tela.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches || location.search === '?still'
  const GLYPHS = 'ABCDEFGHIJKLMNOPRSTUVZ0123456789'
  const upper = (s) => s.toLocaleUpperCase(lang)

  // Guarda o texto para leitor de tela e desenha `len` células vazias no lugar.
  function build(el, text, len) {
    const sr = Object.assign(document.createElement('span'), { className: 'sr', textContent: text })
    const row = Object.assign(document.createElement('span'), { className: 'cells' })
    row.setAttribute('aria-hidden', 'true')
    const cells = Array.from({ length: len }, () => row.appendChild(Object.assign(document.createElement('span'), { className: 'cell' })))
    el.replaceChildren(sr, row)
    return cells
  }

  // Vira uma célula até a letra `ch`, passando por algumas letras no caminho.
  function flip(cell, ch, delay) {
    if ((cell.dataset.c ?? '') === ch) return
    if (still) return void (cell.dataset.c = ch)
    let hops = ch ? 2 + Math.floor(Math.random() * 3) : 0
    const tick = () => {
      cell.dataset.c = hops ? GLYPHS[Math.floor(Math.random() * GLYPHS.length)] : ch
      cell.animate([{ transform: 'rotateX(-88deg)', filter: 'brightness(0.5)' }, { transform: 'none', filter: 'none' }], { duration: 90, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
      if (hops--) setTimeout(tick, 70)
    }
    setTimeout(tick, delay)
  }
  const show = (cells, text, start = 0, step = 22) => cells.forEach((cell, i) => flip(cell, (upper(text)[i] ?? '').trim(), start + i * step))

  // Título: linhas inteiras de palhetas, de ponta a ponta do painel; as que sobram ficam vazias.
  for (const el of document.querySelectorAll('[data-headline]')) {
    const text = el.textContent.trim()
    const words = upper(text).split(/\s+/)
    let cols = 0
    const lay = () => {
      const width = el.clientWidth
      const want = width < 560 ? 14 : 22
      const gap = width < 560 ? 2 : 4
      el.style.setProperty('--gap', `${gap}px`)
      el.style.setProperty('--cw', `${(width - (want - 1) * gap) / want}px`)
      if (want === cols) return
      const first = !cols
      cols = want
      const lines = ['']
      for (const word of words) {
        const line = lines.at(-1)
        if (!line) lines[lines.length - 1] = word
        else if (line.length + 1 + word.length <= cols) lines[lines.length - 1] = `${line} ${word}`
        else lines.push(word)
      }
      el.replaceChildren(Object.assign(document.createElement('span'), { className: 'sr', textContent: text }))
      lines.forEach((line, r) => {
        const row = el.appendChild(document.createElement('span'))
        const cells = build(row, line, cols)
        row.firstChild.remove() // o texto inteiro já está no primeiro filho, para leitor de tela
        cells.forEach((cell, i) => {
          const ch = (line[i] ?? '').trim()
          if (first) flip(cell, ch, (r * cols + i) * 18)
          else cell.dataset.c = ch
        })
      })
    }
    lay()
    new ResizeObserver(lay).observe(el) // a tela mudou de largura: refaz as linhas, sem virar de novo
  }

  // Aviso: uma palavra por grupo, para quebrar linha entre palavras.
  for (const el of document.querySelectorAll('[data-flaps]')) {
    const text = el.textContent.trim()
    el.replaceChildren(Object.assign(document.createElement('span'), { className: 'sr', textContent: text }))
    let at = 0
    for (const word of text.split(/\s+/)) {
      const group = el.appendChild(document.createElement('span'))
      show(build(group, word, word.length), word, at * 26)
      group.firstChild.remove() // o texto inteiro já está no primeiro filho, para leitor de tela
      at += word.length
    }
  }

  // Painéis: cada célula da tabela vira palhetas; a coluna com `data-states` troca de situação.
  for (const table of document.querySelectorAll('.board table')) {
    const rows = [...table.tBodies[0].rows].map((tr, r) => {
      let col = 0
      for (const td of tr.cells) {
        const text = td.textContent.trim()
        const cells = build(td, text, Number(td.style.getPropertyValue('--n')))
        td.cells_ = cells
        show(cells, text, 500 + r * 130 + col * 16)
        col += cells.length
      }
      const status = tr.querySelector('[data-states]')
      return status && { status, tone: status.dataset.tone, states: status.dataset.states.split('|') }
    }).filter(Boolean)
    if (still || !rows.length) continue
    // A cada rodada uma conversa "chega de novo" e passa pelas situações até a final.
    let turn = 0
    setInterval(() => {
      const { status, tone, states } = rows[turn++ % rows.length]
      if (document.hidden || !status.offsetParent) return // aba em segundo plano, ou linha escondida nesta tela
      delete status.dataset.tone
      states.forEach((state, i) =>
        setTimeout(() => {
          if (i === states.length - 1 && tone) status.dataset.tone = tone
          show(status.cells_, state)
        }, i * 1200),
      )
    }, 5200)
  }

  // Copiar o comando: o botão responde no próprio rótulo.
  for (const button of document.querySelectorAll('[data-copy]')) {
    const label = button.textContent
    button.addEventListener('click', async () => {
      const source = document.querySelector(button.dataset.copy)
      const text = [...source.querySelectorAll('code')].map((line) => line.textContent).join('\n')
      try {
        await navigator.clipboard.writeText(text)
        button.textContent = button.dataset.done
      } catch {
        // Sem permissão de área de transferência: seleciona o comando para o Ctrl+C.
        getSelection().selectAllChildren(source)
        button.textContent = button.dataset.fail
      }
      button.classList.add('is-done')
      setTimeout(() => (button.classList.remove('is-done'), (button.textContent = label)), 1800)
    })
  }
})()
