// Lógica pura do catálogo de imagens. As regras são as do servidor (src/catalog.ts e src/guard.ts), que confere tudo de novo.

export const MAX_BYTES = 5 * 1024 * 1024
export const MAX_DESCRICAO = 300
const MAX_NOME = 40

/** Texto qualquer no formato de nome do catálogo: "Cardápio Almoço" vira "cardapio-almoco". */
export const ajustarNome = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '-')
    .replace(/^[-_]+/, '')
    .slice(0, MAX_NOME)
    .replace(/[-_]+$/, '')

// O que a câmera, a captura de tela e o próprio WhatsApp põem no arquivo: não diz nada ao agente.
const SEM_SENTIDO = /^(img|image|imagem|dscn?|pxl|foto|photo|screenshot|captura|print|whatsapp|unnamed|download|file|de|do|da|em|at|from|am|pm|tela|as)?\d*$/
const IDENTIFICADOR = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-/

/** Nome sugerido a partir do arquivo escolhido, ou vazio quando o do arquivo não diz nada. */
export function sugerirNome(arquivo) {
  const nome = ajustarNome(String(arquivo ?? '').replace(/\.[^.]*$/, ''))
  return IDENTIFICADOR.test(nome) || nome.split(/[-_]/).every((parte) => SEM_SENTIDO.test(parte)) ? '' : nome
}

/** O que há de errado com o nome, ou vazio. `usados`: os nomes que já estão no catálogo. */
export function erroDoNome(nome, usados = []) {
  if (!nome) return 'Dê um nome à imagem.'
  if (nome.length > MAX_NOME) return `O nome passa de ${MAX_NOME} caracteres. Encurte.`
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(nome)) return 'Use só letras minúsculas sem acento, números e hífen, começando por letra ou número.'
  if (usados.includes(nome)) return `Já existe uma imagem chamada ${nome}. Use outro nome, ou troque a imagem que já está lá.`
  return ''
}

/** A descrição em uma linha só: no que o agente lê, cada imagem ocupa uma linha. */
export const limparDescricao = (texto) => String(texto ?? '').replace(/\s+/g, ' ').trim()

export function erroDaDescricao(descricao) {
  if (!descricao) return 'Escreva o que a imagem mostra e quando enviar.'
  return descricao.length > MAX_DESCRICAO ? `A descrição tem ${descricao.length} caracteres, e o limite é ${MAX_DESCRICAO}. Encurte.` : ''
}

/** "3,2 MB", "840 KB". Arredonda para cima: 5 MB e um pouco não pode aparecer como "5 MB". O espaço não quebra a linha. */
export const tamanho = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.ceil(bytes / 1024))}\u00a0KB` : `${(Math.ceil((bytes / 1024 / 1024) * 10) / 10).toLocaleString('pt-BR')}\u00a0MB`

/** O tipo pelo conteúdo, como o servidor confere: a extensão não conta. */
export function tipoDaImagem(bytes) {
  const comeca = (assinatura, de = 0) => assinatura.every((b, i) => bytes[de + i] === b)
  if (comeca([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (comeca([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (comeca([0x52, 0x49, 0x46, 0x46]) && comeca([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  return ''
}

/** Por que o arquivo não serve, ou vazio. `inicio`: pelo menos os 12 primeiros bytes. */
export function erroDoArquivo(bytes, inicio) {
  if (!bytes) return 'Este arquivo está vazio. Escolha outro.'
  if (!tipoDaImagem(inicio)) return 'Este arquivo não é uma imagem JPEG, PNG ou WebP. Escolha outro ou salve a imagem em um desses formatos.'
  if (bytes > MAX_BYTES) return `Esta imagem tem ${tamanho(bytes)} e o limite é 5\u00a0MB. Uma captura de tela dela costuma caber.`
  return ''
}

const juntar = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

/** Quem manda imagem: agente silencioso nunca manda, mesmo com imagens ligadas, e o desligado não manda agora. */
export function quemUsa(agentes) {
  const podem = agentes.filter((a) => a.imagens && !a.silencioso)
  const nomes = (lista) => juntar.format(lista.map((a) => a.nome))
  const ligados = podem.filter((a) => a.ativo)
  const desligados = podem.filter((a) => !a.ativo)
  const texto = ligados.length ? `${ligados.length === 1 ? 'Pode enviar' : 'Podem enviar'}: ${nomes(ligados)}.` : 'Nenhum agente está enviando imagens.'
  const espera = desligados.length ? ` ${desligados.length === 1 ? 'Desligado' : 'Desligados'} por enquanto: ${nomes(desligados)}.` : ''
  return { alguem: ligados.length > 0, falta: ligados.length ? '' : desligados.length ? 'ligar o agente' : 'ligar as imagens no agente', texto: texto + espera }
}

/** A imagem tem a ver com o que foi digitado na busca? Sem diferença de acento nem de maiúscula. */
export const combina = ({ nome, descricao }, busca) => {
  const alvo = `${ajustar(nome)} ${ajustar(descricao)}`
  return ajustar(busca).split(' ').every((palavra) => alvo.includes(palavra))
}
const ajustar = (texto) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** "12 de 50 imagens". Sem saber o teto, só a conta. */
export function contagem(quantas, teto) {
  const cheio = !!teto && quantas >= teto
  const imagens = (n) => (n === 1 ? 'imagem' : 'imagens')
  return { cheio, texto: teto ? `${quantas} de ${teto} ${imagens(teto)}` : `${quantas} ${imagens(quantas)}` }
}
