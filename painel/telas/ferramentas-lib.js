// Lógica pura da tela de Ferramentas e do seletor na tela de agente: não toca no DOM nem na rede. É o que
// test/painel-ferramentas.test.js confere. `ferramenta` e `servidor`: como GET /api/ferramentas os devolve.

// ---- Texto de terceiros ----

/** Diz cada trecho que não aparece na tela: o modelo o lê, e o dono precisa saber que ele existe. */
export const semOcultos = (texto) =>
  String(texto)
    .replace(/\r\n?/g, '\n')
    // O juntador entre dois desenhos é de emoji composto; fora daí é invisível como os outros.
    .replace(/(?<!\p{Extended_Pictographic}\p{M}*)\u200D|(?:(?![\n\t\u200D])[\p{C}\u115F\u1160\u3164\uFFA0\uFE00-\uFE0E\u{E0100}-\u{E01EF}])+/gu, (x) => `[${[...x].length === 1 ? '1 caractere invisível' : `${[...x].length} caracteres invisíveis`}]`)

/** Um texto escrito por terceiros, para ler: muitos espaços ou linhas em branco seguidos empurrariam o resto para fora da vista. */
export const mostrarTexto = (texto) => semOcultos(texto).replace(/[^\S\n]{4,}/g, '   ').replace(/\n(?:[^\S\n]*\n){2,}/g, '\n\n').trim()

const listar = (itens, type = 'conjunction') => new Intl.ListFormat('pt-BR', { type }).format(itens)
export const entreAspas = (nomes, type) => listar(nomes.map((n) => `"${mostrarTexto(n)}"`), type)

// ---- Situação e pista ----

export const situacao = ({ liberada, mudou }) => (mudou ? 'mudou' : liberada ? 'liberada' : 'bloqueada')

/** Conta como leitura também a que não diz nada: a pista é do servidor, e na dúvida vale o pior caso. */
export const leDados = ({ dicas }) => dicas?.soLeitura !== false

/** O que o servidor declara, dito como declaração dele. `curta`: para a linha fechada. */
export function pista({ dicas = {} }, alcancavel = true, curta = false) {
  const { soLeitura, destrutiva } = dicas
  if (soLeitura === true) return curta ? 'O servidor diz que só lê' : 'O servidor diz que ela só lê, sem alterar nada. Quem afirma é ele.'
  // Pelo protocolo, quem altera e não diz se apaga pode apagar.
  if (soLeitura === false && destrutiva === undefined) return curta ? 'O servidor diz que altera, e não diz se apaga' : 'O servidor diz que ela altera dados, e não diz se apaga. Conte com isso.'
  if (soLeitura === false && destrutiva) return curta ? 'O servidor diz que altera e pode apagar' : 'O servidor diz que ela altera dados e pode apagar.'
  if (soLeitura === false) return curta ? 'O servidor diz que altera, sem apagar' : 'O servidor diz que ela altera dados, mas não apaga.'
  if (!alcancavel) return curta ? '' : 'Sem contato com o servidor, não dá para saber se ela só lê ou também altera dados.'
  return curta ? 'O servidor não diz se só lê' : 'O servidor não diz se ela só lê ou também altera dados. Conte com os dois.'
}

/** O que a ferramenta pode fazer num agente, no pior caso que a pista permite. */
export function alcance({ dicas = {} }) {
  const le = 'o que ele ler pode ir parar na resposta a quem escreveu'
  if (dicas.soLeitura === true) return `O agente passa a usá-la sozinho, e ${le}.`
  const altera = `ela pode criar${dicas.destrutiva === false ? ' ou mudar' : ', mudar ou apagar'} coisas suas sem perguntar a você`
  return dicas.soLeitura === false ? `O agente passa a usá-la sozinho: ${altera}.` : `O agente passa a usá-la sozinho. O servidor não diz o que ela faz, então conte com os dois: ${le}, e ${altera}.`
}

/**
 * O que é diferente entre a versão liberada e a de agora. O servidor do painel só guarda que mudou: sem a versão `antes`
 * (vista com esta tela aberta), não dá para dizer o quê.
 */
export function oQueMudou(antes, agora) {
  const mudou = antes && { descricao: antes.descricao !== agora.descricao, esquema: JSON.stringify(antes.esquema) !== JSON.stringify(agora.esquema) }
  if (mudou?.descricao && mudou.esquema) return 'A descrição e os parâmetros mudaram depois que você liberou.'
  if (mudou?.descricao) return 'A descrição mudou depois que você liberou.'
  if (mudou?.esquema) return 'Os parâmetros mudaram depois que você liberou.'
  return 'A descrição ou os parâmetros mudaram depois que você liberou.'
}

// ---- Risco: ler dados do dono num agente que atende qualquer pessoa ----

const aberto = (agente) => !agente.contatos

/** Agentes abertos a todos que têm esta ferramenta escolhida, se ela lê dados. `agentes`: os de GET /api/agentes. */
export const expostos = (ferramenta, agentes) => (leDados(ferramenta) ? agentes.filter((a) => aberto(a) && ferramenta.agentes.includes(a.nome)) : [])

const destinoDoVazamento = (agentes) => (agentes.every((a) => a.silencioso) ? 'mandá-los aos lugares em que ele avisa' : 'mandá-los na resposta')

/** O mesmo risco na linha fechada, em uma frase. */
export const riscoCurto = (agentes) => `${entreAspas(agentes.map((a) => a.nome))} ${agentes.length > 1 ? 'atendem' : 'atende'} qualquer pessoa, e esta ferramenta pode ler dados seus.`

/** O risco, visto da ferramenta. */
export function fraseDoRisco(agentes) {
  const varios = agentes.length > 1
  return `${entreAspas(agentes.map((a) => a.nome))} ${varios ? 'atendem' : 'atende'} qualquer pessoa. Quem escrever pode tentar fazer o agente ler dados seus com esta ferramenta e ${destinoDoVazamento(agentes)}.`
}

/** As ferramentas de leitura que valem neste agente. Sem o catálogo (`undefined`), todas contam. */
export function leituras(nomes, catalogo) {
  if (!catalogo) return [...nomes]
  const valem = new Map(catalogo.flatMap((s) => (s.ligado ? s.ferramentas : [])).filter((f) => f.liberada).map((f) => [f.nomeCompleto, f]))
  return nomes.filter((n) => valem.has(n) && leDados(valem.get(n)))
}

const lista = (texto) => String(texto ?? '').split(',').map((x) => x.trim()).filter(Boolean)

/** As leituras que põem o dono em risco neste agente; vazia se ele atende só uma lista. */
export const emRisco = (agente, catalogo) => (agente && aberto(agente) ? leituras(lista(agente.ferramentas), catalogo) : [])

/** Salvar `depois` no lugar de `antes` expõe mais do que já estava? Só com o agente ligado: ligar pergunta por conta própria. */
export function aumentaRisco(antes, depois, catalogo) {
  const agora = emRisco(depois, catalogo)
  if (!depois.ativo || !agora.length) return false
  const era = new Set(emRisco(antes, catalogo))
  const entregava = new Set(lista(antes.entregas))
  return agora.some((n) => !era.has(n)) || lista(depois.entregas).some((e) => !entregava.has(e)) || (!!antes.silencioso && !depois.silencioso)
}

/** O risco, visto do agente. `nomes`: os de `emRisco`. */
export const fraseDoRiscoNoAgente = (agente, nomes) =>
  `Este agente atende qualquer pessoa e tem ${nomes.length > 3 ? `${nomes.length} ferramentas que podem ler` : `${entreAspas(nomes.map((n) => partirNome(n).nome))}, que ${nomes.length === 1 ? 'pode' : 'podem'} ler`} dados seus. Quem escrever pode tentar fazê-lo ler e ${destinoDoVazamento([agente])}.`

// ---- O que um agente pode escolher ----

/** "mcp__servidor__ferramenta" para mostrar: com sublinhado dobrado no nome, a divisão pode errar. */
function partirNome(completo) {
  const [, servidor = '', nome = completo] = /^mcp__(.+?)__(.+)$/.exec(completo) ?? []
  return { servidor, nome }
}

/**
 * As opções do seletor: as liberadas em servidor ligado e, antes delas, as que o agente já tem sem estarem valendo, para
 * o dono ver e tirar. `falta`: por que não vale ("" = vale). Sem o catálogo, só as que ele já tem.
 */
export function opcoesDeFerramenta(gravadas, catalogo) {
  const todas = new Map()
  for (const s of catalogo ?? [])
    for (const f of s.ferramentas) {
      const falta = f.mudou ? 'mudou e foi bloqueada' : !f.liberada ? 'não está liberada no servidor' : !s.ligado ? 'o servidor está desligado' : ''
      const outra = todas.get(f.nomeCompleto) // dois servidores podem dar no mesmo nome: vale a que funciona
      if (!outra || (outra.falta && !falta)) todas.set(f.nomeCompleto, { valor: f.nomeCompleto, nome: f.nome, servidor: s.nome, pista: pista(f, s.alcancavel, true), falta })
    }
  const dele = gravadas.map((valor) => {
    return todas.get(valor) ?? { valor, ...partirNome(valor), pista: '', falta: catalogo ? 'não existe mais no servidor' : '' }
  })
  return [...dele.filter((o) => o.falta), ...[...todas.values()].filter((o) => !o.falta), ...dele.filter((o) => !o.falta && !todas.has(o.valor))]
}

// ---- Parâmetros e argumentos fixos ----

const TIPOS = { string: 'texto', integer: 'número inteiro', number: 'número', boolean: 'sim ou não', array: 'lista', object: 'grupo de campos' }
const tipoDe = (p) => {
  const tipos = [p?.type].flat().filter((t) => t && t !== 'null')
  return tipos.length === 1 && Object.hasOwn(TIPOS, tipos[0]) ? tipos[0] : ''
}

/** Os parâmetros, um por linha. `fixo`: tem valor imposto pelo dono, que está em `valor`. */
export function parametros({ esquema, fixos }) {
  const obrigatorios = new Set(Array.isArray(esquema.required) ? esquema.required : [])
  return Object.entries(esquema.properties ?? {}).map(([nome, p]) => ({
    nome,
    tipo: tipoDe(p),
    escrito: TIPOS[tipoDe(p)] ?? 'qualquer valor',
    obrigatorio: obrigatorios.has(nome),
    descricao: typeof p?.description === 'string' ? p.description : '',
    opcoes: Array.isArray(p?.enum) ? p.enum : undefined,
    padrao: p?.default,
    formato: typeof p?.format === 'string' ? p.format : '',
    fixo: Object.hasOwn(fixos, nome),
    valor: fixos[nome],
  }))
}

const SIMPLES = new Set(['type', 'description', 'enum', 'default', 'format'])
const NUMERICOS = new Set(['minimum', 'maximum', 'minLength', 'maxLength'])
const ESCALAR = new Set(['string', 'integer', 'number', 'boolean'])
/** A lista de parâmetros deixa algo de fora? Campo aninhado, título, limite que não é número: o agente recebe tudo. */
export function temMais({ properties = {}, $schema = '', type, required, additionalProperties = false, ...resto }) {
  if (Object.keys(resto).length || typeof additionalProperties !== 'boolean' || !/^(https?:\/\/json-schema\.org\/[\w/#.-]*)?$/.test($schema)) return true
  return Object.values(properties).some(
    (p) => typeof p !== 'object' || !p || !ESCALAR.has(p.type) || Object.entries(p).some(([k, v]) => !SIMPLES.has(k) && !(NUMERICOS.has(k) && typeof v === 'number')) || (p.format !== undefined && typeof p.format !== 'string'),
  )
}

/** Argumentos fixos que esta versão da ferramenta não tem mais: o limite que eles davam acabou. */
export const fixosPerdidos = ({ esquema, fixos }) => Object.keys(fixos).filter((nome) => !Object.hasOwn(esquema.properties ?? {}, nome))
export const semPerdidos = (f) => Object.fromEntries(Object.entries(f.fixos).filter(([nome]) => !fixosPerdidos(f).includes(nome)))

export const mostrarValor = (valor) => (typeof valor === 'string' ? `"${mostrarTexto(valor)}"` : typeof valor === 'boolean' ? (valor ? 'sim' : 'não') : JSON.stringify(valor))
export const mostrarFixos = (fixos, nomes = Object.keys(fixos)) => listar(nomes.map((n) => `${mostrarTexto(n)} em ${mostrarValor(fixos[n])}`))

/** O que o dono digitou, no tipo do parâmetro: `{ valor }` ou `{ erro }`. O servidor não confere o tipo. */
export function lerFixo({ tipo, opcoes }, digitado) {
  if (opcoes) return digitado === '' ? { erro: 'Escolha um valor.' } : { valor: opcoes[Number(digitado)] }
  if (tipo === 'boolean') return digitado === '' ? { erro: 'Escolha um valor.' } : { valor: digitado === 'true' }
  const texto = digitado.trim()
  if (!texto) return { erro: 'Escreva o valor.' }
  if (tipo === 'string') return { valor: digitado }
  if (tipo === 'integer' || tipo === 'number') {
    const n = Number(texto.replace(',', '.'))
    if (!Number.isFinite(n)) return { erro: 'Aqui vai um número.' }
    return tipo === 'integer' && !Number.isInteger(n) ? { erro: 'Aqui vai um número inteiro.' } : { valor: n }
  }
  try {
    const valor = JSON.parse(texto)
    if (tipo === 'array' && !Array.isArray(valor)) return { erro: 'Aqui vai uma lista em JSON, como ["a", "b"].' }
    if (tipo === 'object' && (typeof valor !== 'object' || valor === null || Array.isArray(valor))) return { erro: 'Aqui vai um objeto em JSON, como {"nome": "valor"}.' }
    return { valor }
  } catch {
    return { erro: tipo ? 'Não é um JSON válido.' : 'Não é um JSON válido. Texto vai entre aspas.' }
  }
}

// ---- Lista ----

const simples = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const filtrar = (ferramentas, busca) => {
  const palavras = simples(busca).split(/[\s_-]+/).filter(Boolean)
  return palavras.length ? ferramentas.filter((f) => palavras.every((p) => simples(f.nome).includes(p))) : ferramentas
}
const PESO = { mudou: 0, liberada: 1, bloqueada: 2 }
/** Primeiro as que mudaram, depois as liberadas; dentro de cada grupo, a ordem do servidor. */
export const emOrdem = (ferramentas) => ferramentas.toSorted((a, b) => PESO[situacao(a)] - PESO[situacao(b)])

// ---- Servidor novo ----

/** O que falta antes de enviar: `{ campo: frase }`. Quem decide é o servidor. */
export function validarServidor({ nome, url, valor, cabecalho }) {
  const erros = {}
  if (!/^[\w-]{1,60}$/.test(nome)) erros.nome = nome ? 'Só letras sem acento, números, "_" e "-", até 60.' : 'Falta o nome.'
  const lida = URL.canParse(url) ? new URL(url) : undefined
  if (!url) erros.url = 'Falta o endereço.'
  else if (!lida || !/^https?:$/.test(lida.protocol)) erros.url = 'O endereço precisa ser completo e começar por http ou https.'
  else if (lida.username || lida.password) erros.url = 'Tire o usuário e a senha do endereço: eles vão no cabeçalho.'
  if (valor && !/^[\w!#$%&'*+.^`|~-]+$/.test(cabecalho)) erros.cabecalho = 'O nome do cabeçalho não tem espaço nem acento. O mais comum é Authorization.'
  if (valor && !/^[\x20-\x7e]+$/.test(valor)) erros.valor = 'O valor não aceita acento nem quebra de linha.'
  return erros
}

/** A que campo a recusa do servidor se refere; "" = nenhum. */
export const campoDaRecusa = (frase) => (/^Cabeçalho/.test(frase) ? 'valor' : /endereço/i.test(frase) ? 'url' : /^Nome do servidor|^Já existe/.test(frase) ? 'nome' : '')
