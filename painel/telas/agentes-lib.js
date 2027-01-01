// Lógica pura das telas de agentes: não toca no DOM nem na rede. É o que test/painel-agentes.test.js confere.
import { formatarConta, plural } from '../lib.js'

export const MAX_NOME = 60
export const MAX_INSTRUCOES = 8_000
/** Os jeitos de entregar ao contato um arquivo que uma ferramenta devolveu (`COMO`, em src/guard.ts). */
export const ENTREGAS = ['texto', 'documento', 'imagem', 'audio']

export const itens = (texto) => String(texto ?? '').split(',').map((x) => x.trim()).filter(Boolean)

/** O endereço de um contato ou grupo, como o servidor o entende (`toJid`, em src/guard.ts). */
export const paraJid = (contato) => (contato.includes('@') ? contato.trim() : `${contato.replace(/\D/g, '')}@s.whatsapp.net`)

/** Um endereço para ler: número formatado; grupo e contato sem número, só o final, que o resto não diz nada. */
export function mostrarEndereco(contato) {
  const jid = paraJid(contato)
  const final = jid.split('@')[0].slice(-4)
  if (jid.endsWith('@g.us')) return `grupo com final ${final}`
  if (jid.endsWith('@lid')) return `contato com final ${final}`
  return formatarConta(jid)
}

/**
 * Os contatos de uma lista, juntos por pessoa: o número e o LID do mesmo contato são dois endereços, não duas pessoas.
 * `gemeos(jid)`: os outros endereços dela, quando se sabe. Devolve um grupo por pessoa, na ordem da lista.
 */
export function porPessoa(contatos, gemeos = () => []) {
  const grupos = []
  for (const contato of contatos) {
    const jid = paraJid(contato)
    const dela = grupos.find((g) => g.jids.has(jid))
    if (dela) dela.contatos.push(contato)
    else grupos.push({ contatos: [contato], jids: new Set([jid, ...gemeos(jid)]) })
  }
  return grupos.map((g) => g.contatos)
}

// ---- Horário ----

/** "8-18" vira [8, 18]; vazio (sempre) vira undefined. */
export const lerHorario = (horario) => (horario ? horario.split('-').map(Number) : undefined)

/** As horas do dia em que ele atende. A mesma regra de `inHours`, em src/agent.ts: 22-6 vira a noite, 8-8 não é hora nenhuma. */
export function horasDe(horario) {
  const [das, ate] = lerHorario(horario) ?? [0, 24]
  return Array.from({ length: 24 }, (_, h) => h).filter((h) => (das <= ate ? h >= das && h < ate : h >= das || h < ate))
}

export const estaFora = (horario, hora) => horasDe(horario).length > 0 && !horasDe(horario).includes(hora)

export function horarioPorExtenso(horario) {
  if (!horario) return 'sempre'
  const [das, ate] = lerHorario(horario)
  return `${das}h às ${ate}h`
}

/** O que o dono pode não esperar deste horário; vazio = nada a dizer. */
export function notaDoHorario(horario) {
  if (!horario) return ''
  const [das, ate] = lerHorario(horario)
  if (!horasDe(horario).length) return 'Com o começo igual ao fim, ele não atende em hora nenhuma. Para o dia inteiro, marque "Sempre".'
  if (das > ate && ate > 0) return `Vira a noite: começa às ${das}h e vai até as ${ate}h do dia seguinte.`
  return ''
}

// ---- Uma linha da lista ----

/**
 * "Responde a todos, 8h às 18h", "Só observa 3 contatos, sempre". `nomes`: como chamar os contatos, quando são poucos e se
 * sabe. `hora`: a de agora no servidor; com ela, um agente ligado e fora do horário diz isso.
 */
export function resumo({ contatos, horario, silencioso, ativo }, { nomes = [], hora, pessoas } = {}) {
  const n = pessoas ?? itens(contatos).length // `pessoas`: quantas são, quando se sabe que dois endereços são da mesma
  const quem = contatos ? (n && nomes.length === n ? nomes.join(' e ') : n ? plural(n, 'contato', 'contatos') : 'nenhum contato') : silencioso ? 'todos' : 'a todos'
  const fora = ativo && hora !== undefined && estaFora(horario, hora)
  return `${silencioso ? 'Só observa' : contatos ? 'Atende' : 'Responde'} ${quem}, ${horarioPorExtenso(horario)}${fora ? ', fora do horário agora' : ''}`
}

// ---- Formulário ----

/** O agente como o formulário o guarda. Sem agente, os padrões seguros de um novo. */
export function paraFormulario(agente) {
  const [das, ate] = lerHorario(agente?.horario) ?? [8, 18]
  return {
    nome: agente?.nome ?? '',
    instrucoes: agente?.instrucoes ?? '',
    todos: !!agente && !agente.contatos,
    contatos: itens(agente?.contatos),
    sempre: !agente?.horario,
    das,
    ate,
    imagens: !!agente?.imagens,
    silencioso: !!agente?.silencioso,
    destinos: itens(agente?.destinos),
    ferramentas: itens(agente?.ferramentas),
    entregas: ENTREGAS.filter((e) => itens(agente?.entregas).includes(e)),
    modelo: agente?.modelo ?? '',
    esforco: agente?.esforco ?? '',
  }
}

/** O formulário nos campos do servidor. */
export const paraEnvio = (f) => ({
  instrucoes: f.instrucoes,
  contatos: f.todos ? '' : f.contatos.join(','),
  horario: f.sempre ? '' : `${f.das}-${f.ate}`,
  imagens: f.imagens,
  silencioso: f.silencioso,
  destinos: f.destinos.join(','),
  ferramentas: f.ferramentas.join(','),
  entregas: ENTREGAS.filter((e) => f.entregas.includes(e)).join(','),
  modelo: f.modelo.trim(),
  esforco: f.esforco,
})

/**
 * Um começo para as instruções de quem não sabe por onde começar: as seis partes que o assistente de configuração
 * também segue. O que está entre parênteses é para o dono trocar.
 */
export const ROTEIRO = `Quem você é para o contato:
(fala como eu mesmo, ou como alguém que atende por mim? como se apresenta?)

Como fala:
(o tom: simpático e direto, mais formal, do meu jeito...)

O que você sabe:
(preços, endereço, horários, regras)

O que você não pode prometer:
(desconto, prazo, o que não está na lista acima)

Quando não souber:
(o que dizer ao contato; a conversa passa para mim)

Quando ficar calado:
(em que situações não responder)`

export const MAX_FALAS_DE_TESTE = 20 // o teto do servidor
export const MAX_TEXTO_DE_TESTE = 2000

/**
 * O pedido de um teste: o agente como está na tela, salvo ou não, e a conversa que o dono digitou. Agente novo ainda
 * sem nome vai com um nome qualquer: o contato nunca o vê.
 */
export const pedidoDeTeste = (nome, f, falas) => ({ agente: { nome: nome || 'teste', ativo: false, ...paraEnvio(f) }, conversa: falas.slice(-MAX_FALAS_DE_TESTE) })

/** O que mais aconteceria num teste além do texto que iria ao contato, em frases. */
export function notasDoTeste(r) {
  return [
    !r.mensagens.length && (r.calado ? 'Ele ficaria calado: para ele, esta mensagem não pede resposta.' : r.passaria === undefined && 'Ele não escreveria nada ao contato.'),
    r.emAudio && 'Iria como mensagem de voz.',
    r.imagem && `Mandaria a imagem "${r.imagem}" do catálogo.`,
    r.passaria !== undefined && `Passaria a conversa a você${r.passaria ? `: ${r.passaria}` : ''}.`,
    r.avisos > 0 && `Mandaria ${plural(r.avisos, 'aviso', 'avisos')} aos lugares em que ele avisa.`,
    r.semFerramentas && 'As ferramentas dele não rodam no teste.',
  ].filter(Boolean)
}

/** Só o que mudou entre o agente carregado e o formulário. Os dois lados passam pela mesma volta: escrita diferente do mesmo valor não é mudança. */
export function mudancas(agente, formulario) {
  const antes = paraEnvio(paraFormulario(agente))
  return Object.fromEntries(Object.entries(paraEnvio(formulario)).filter(([campo, valor]) => valor !== antes[campo]))
}

const PARTES = { contatos: ['todos', 'contatos'], horario: ['sempre', 'das', 'ate'] } // o resto tem o mesmo nome nos dois lados

/** O formulário sobre a versão `novo` do agente: o que o dono mexeu fica, o que mudou por outro lugar entra. */
export function juntar(agente, formulario, novo) {
  const f = paraFormulario(novo)
  for (const campo of Object.keys(mudancas(agente, formulario))) for (const parte of PARTES[campo] ?? [campo]) f[parte] = formulario[parte]
  return f
}

/** O que falta antes de enviar: `{ campo: frase }`. Quem decide é o servidor; "Só estes" sem ninguém é daqui, porque para ele contatos vazio é "todos". */
export function validar(f, novo) {
  const erros = {}
  if (novo && !f.nome.trim()) erros.nome = 'Falta o nome.'
  if (novo && f.nome.trim().length > MAX_NOME) erros.nome = `O nome passa de ${MAX_NOME} caracteres.`
  if (novo && /^\.\.?$/.test(f.nome.trim())) erros.nome = 'Só pontos não dá: escolha outro nome.' // viraria outro endereço
  if (!f.instrucoes.trim()) erros.instrucoes = 'Faltam as instruções: é por elas que ele sabe o que responder.'
  else if (f.instrucoes.length > MAX_INSTRUCOES) erros.instrucoes = `Passou ${plural(f.instrucoes.length - MAX_INSTRUCOES, 'caractere', 'caracteres')} do máximo.`
  if (!f.todos && !f.contatos.length) erros.contatos = 'Escolha pelo menos um contato, ou marque "Todos".'
  return erros
}

/** Campos que o dono mexeu e que também mudaram no servidor entre `antes` e `novo`: salvar apagaria a mudança de lá. */
export function conflitos(antes, formulario, novo) {
  const [deAntes, deAgora] = [antes, novo].map((a) => paraEnvio(paraFormulario(a)))
  return Object.entries(mudancas(antes, formulario)).filter(([campo, meu]) => deAgora[campo] !== deAntes[campo] && deAgora[campo] !== meu).map(([campo]) => campo)
}

/** `Campo "modelo": está num formato...` vira `{ campo: 'modelo', texto: 'Está num formato...' }`. Sem campo na frase, `campo` fica vazio. */
export function erroDoServidor(frase) {
  const [, campo = '', texto = frase] = /^Campo "(\w+)[^"]*": (.*)$/s.exec(frase) ?? []
  return { campo, texto: texto[0].toLocaleUpperCase('pt-BR') + texto.slice(1) }
}

// ---- Exposição ----

const exposicao = (a) => (!a?.ativo || a.contatos ? 0 : a.silencioso ? 1 : 2)

/**
 * Passar de `antes` para `depois` expõe o dono a mais gente? "responde": passa a responder a qualquer pessoa;
 * "observa": passa a ler o que qualquer pessoa escreve; vazio: não precisa perguntar.
 */
export const pedeConfirmacao = (antes, depois) => (exposicao(depois) > exposicao(antes) ? ['', 'observa', 'responde'][exposicao(depois)] : '')

/**
 * Agentes ligados que disputam as mesmas pessoas na mesma hora: `[{ nome, vale, contatos }]`. `nome` perde para
 * `vale`, que é mais antigo (a lista do servidor vem por ordem de criação). `contatos` vazio: os dois atendem todos.
 * `gemeos(jid)`: os outros endereços da mesma pessoa, quando se sabe. `observa`: quem vale só observa.
 */
export function sobreposicoes(agentes, gemeos = () => []) {
  const ligados = agentes.filter((a) => a.ativo)
  const achadas = []
  ligados.forEach((novo, i) => {
    const resolvidos = new Set() // cada contato perde para um só: o mais antigo de todos
    for (const antigo of ligados.slice(0, i)) {
      if (!novo.contatos !== !antigo.contatos) continue
      const horas = new Set(horasDe(antigo.horario))
      if (!horasDe(novo.horario).some((h) => horas.has(h))) continue
      const dele = new Set(itens(antigo.contatos).map(paraJid))
      const contatos = itens(novo.contatos).filter((c) => !resolvidos.has(c) && [paraJid(c), ...gemeos(paraJid(c))].some((j) => dele.has(j)))
      if (novo.contatos && !contatos.length) continue
      for (const c of contatos) resolvidos.add(c)
      achadas.push({ nome: novo.nome, vale: antigo.nome, contatos, observa: !!antigo.silencioso })
      if (!novo.contatos) break
    }
  })
  return achadas
}

/**
 * Agente ligado que só observa uma lista tira essas pessoas dos agentes que atendem todos: cada conversa tem um agente
 * só (`pickAgent`, em src/agent.ts), e o que tem lista ganha. Devolve quem deixa de responder: `[{ nome, cala, contatos }]`.
 */
export function calados(agentes, gemeos) {
  const ligados = agentes.filter((a) => a.ativo)
  const perdidos = sobreposicoes(agentes, gemeos) // com estes contatos quem age é um agente mais antigo
  return ligados.filter((a) => a.silencioso && itens(a.contatos).length).flatMap((a) => {
    const horas = new Set(horasDe(a.horario))
    const geral = ligados.find((g) => !g.contatos && !g.silencioso && horasDe(g.horario).some((h) => horas.has(h)))
    const contatos = itens(a.contatos).filter((c) => !perdidos.some((p) => p.nome === a.nome && p.contatos.includes(c)))
    return geral && contatos.length ? [{ nome: a.nome, cala: geral.nome, contatos }] : []
  })
}

const chamar = (contatos, nomes) => (!contatos.length ? 'todos' : nomes.length > 2 ? `${nomes.length} contatos` : nomes.join(' e '))

/** A sobreposição em uma frase. `nomes`: como chamar cada contato, quando se sabe. `curta`: para a lista. */
export function fraseDaSobreposicao({ vale, contatos, observa }, nomes = contatos.map(mostrarEndereco), curta = false) {
  const quem = chamar(contatos, nomes)
  const nome = curta && vale.length > 24 ? `${vale.slice(0, 22).trim()}…` : vale
  if (curta) return observa ? `"${nome}" só observa ${quem} no mesmo horário, e ninguém responde.` : `"${nome}" já responde a ${quem} no mesmo horário.`
  const fim = observa ? 'ele só observa, e ninguém responde' : 'quem responde é ele'
  return `"${vale}" é mais antigo e também atende ${quem}. Quando os dois estão no horário, ${fim}.`
}

export const fraseDoCalado = ({ cala, contatos }, nomes = contatos.map(mostrarEndereco)) => `Enquanto ele observa, "${cala}" não responde a ${chamar(contatos, nomes)}.`
/** A mesma coisa, dita na tela de quem ficou calado. */
export const fraseDeQuemCala = ({ nome, contatos }, nomes = contatos.map(mostrarEndereco)) => `Enquanto "${nome}" observa, este agente não responde a ${chamar(contatos, nomes)}.`

// ---- Como o agente anda ----

/**
 * Quando vale o dono rever as instruções, em uma frase; '' = nada a dizer. `q`: os últimos 7 dias do agente, como o
 * servidor os conta. Assumir uma conversa não prova que a resposta foi ruim: por isso a frase sugere, e só com volume.
 */
export function fraseDaQualidade(q) {
  if (!q || q.respostas < 5) return ''
  if (q.assumidas / q.respostas >= 0.25) return `Nos últimos 7 dias você assumiu a conversa depois de ${q.assumidas} das ${q.respostas} respostas dele. Vale rever as instruções.`
  if (q.passadas / q.respostas >= 0.4) return `Nos últimos 7 dias ele passou a você ${q.passadas} das ${q.respostas} conversas que atendeu. Pode faltar informação nas instruções.`
  return ''
}

// ---- Avisos do servidor ----

/** O campo do formulário a que cada aviso de `agentWarnings` (src/config-chat.ts) se refere. */
export function campoDoAviso(aviso) {
  if (/silencioso/i.test(aviso)) return 'silencioso'
  if (/não vai escrever para|"destinos"/.test(aviso)) return 'destinos'
  if (/ferramenta|mcp__/.test(aviso)) return 'ferramentas'
  return ''
}

/** O aviso com endereços e ferramentas na forma de ler, e com as palavras desta tela no lugar dos nomes de campo e de variável. */
export const lerAviso = (aviso) =>
  aviso
    .replace(' (WHATSAPP_AGENT_DESTINOS)', '')
    .replace(' ou pelo comando `ajuste`', '')
    .replace('"destinos" e "ferramentas"', 'os lugares de aviso e as ferramentas')
    .replace('sem destino que funcione', 'sem lugar de aviso que funcione')
    .replace(/[\w.:-]+@(?:s\.whatsapp\.net|g\.us|lid)\b|\b\d{10,15}\b/g, mostrarEndereco)
    .replace(/\bmcp__(.+?)__([\w-]+)/g, '$2 ($1)')

/** Só a primeira frase, para a lista: o resto (como resolver) fica na tela do agente. */
export const avisoCurto = (aviso) => /^.*?\.(?=\s|$)/s.exec(lerAviso(aviso))?.[0] ?? lerAviso(aviso)

// ---- Busca de contato ----

/** Números que o texto digitado pode ser, com o país. Com 10 ou 11 dígitos, pode faltar o 55 ou já ser de outro país: as duas leituras. */
export function numerosDigitados(texto) {
  if (/[^\d\s()+.-]/.test(texto)) return []
  const n = texto.replace(/\D/g, '')
  if (n.length < 10 || n.length > 15) return []
  return n.length <= 11 && !texto.trim().startsWith('+') ? [`55${n}`, n] : [n]
}
