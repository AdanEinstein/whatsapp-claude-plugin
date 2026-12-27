// A lógica pura da tela de avisos: hora, escopo e lista. Não toca no DOM nem na rede; test/painel-avisos.test.js confere.
import { formatarConta, plural } from '../lib.js'

// Os mesmos tetos de src/config-chat.ts.
export const MAX_AVISOS = 30
export const MAX_TEXTO = 500
export const MAX_AGENTES = 10
/** Endereços, não pessoas: um contato pode ocupar dois (número e LID). */
export const MAX_ENDERECOS = 20

// ---- Hora de parede ----
// `AAAA-MM-DDTHH:MM` é a hora do relógio do servidor. A conta é feita em UTC só para o fuso do navegador não entrar nela.

const emUtc = (parede) => new Date(`${parede}:00Z`)
const paraParede = (data) => data.toISOString().slice(0, 16)
const VALE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

/** A hora de parede tantos minutos depois. */
export const somarMinutos = (parede, minutos) => paraParede(new Date(emUtc(parede).getTime() + minutos * 60_000))

/** O valor de cada atalho da validade, a partir do relógio do servidor. */
export const ATALHOS = {
  hora: (agora) => somarMinutos(agora, 60),
  // Às 23:59 o fim de hoje já passou: vale o de amanhã.
  dia: (agora) => `${somarMinutos(agora, 1).slice(0, 10)}T23:59`,
  nunca: () => '',
}

/** Ainda vale? É a conta do servidor: na hora marcada, já não vale. */
export const aindaVale = (expira, agora) => !expira || expira > agora

/** "até hoje, às 18:00", "até sábado, 20/12, às 18:00"; vazio = "sem prazo". `agora`: hora de parede do servidor. */
export function validadePorExtenso(expira, agora) {
  if (!expira) return 'sem prazo'
  const [dia, hora] = expira.split('T')
  const [ano, mes, numero] = dia.split('-')
  const curta = `${numero}/${mes}`
  const hoje = agora.slice(0, 10)
  if (dia === hoje) return `até hoje, às ${hora}`
  if (dia === somarMinutos(agora, 24 * 60).slice(0, 10)) return `até amanhã, ${curta}, às ${hora}`
  const semana = emUtc(expira).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' })
  return `até ${semana}, ${curta}${ano === hoje.slice(0, 4) ? '' : `/${ano}`}, às ${hora}`
}

/** O relógio do navegador marca a mesma hora do servidor? Compara a hora, não o nome: fusos de nomes diferentes podem coincidir. */
export function mesmoRelogio(agora, aqui = new Date()) {
  const local = Date.UTC(aqui.getFullYear(), aqui.getMonth(), aqui.getDate(), aqui.getHours(), aqui.getMinutes())
  return Math.abs(local - emUtc(agora).getTime()) < 10 * 60_000
}

// ---- Escopo ----

/** "Ana", "Ana e Bia", "Ana, Bia e mais 3". */
export function enumerar(nomes, teto = 3) {
  if (nomes.length < 2) return nomes[0] ?? ''
  const cabe = nomes.length <= teto
  const vistos = cabe ? nomes.slice(0, -1) : nomes.slice(0, teto - 1)
  return `${vistos.join(', ')} e ${cabe ? nomes.at(-1) : `mais ${nomes.length - vistos.length}`}`
}

/**
 * Para quem o aviso serve. `agentes`: nomes; `pessoas`: nomes já resolvidos. Os dois filtros se somam.
 * `deAgora`: os agentes que existem, `{ nome, ativo }`. Se nenhum dos escolhidos atende, a frase diz por quê.
 */
export function escopoPorExtenso(agentes, pessoas, deAgora) {
  if (!agentes.length && !pessoas.length) return 'Todos os agentes e contatos'
  const achados = deAgora?.filter((a) => agentes.includes(a.nome))
  const parado = !achados || achados.some((a) => a.ativo) ? '' : achados.length ? (agentes.length === 1 ? ', que está desligado' : ', que estão desligados') : agentes.length === 1 ? ', que não existe mais' : ', que não existem mais'
  const quem = agentes.length && `Só ${agentes.length === 1 ? 'o agente' : 'os agentes'} ${enumerar(agentes)}${parado}`
  const onde = pessoas.length && `nas conversas com ${enumerar(pessoas)}`
  return quem && onde ? `${quem}, e só ${onde}` : quem || `Só ${onde}`
}

/** O endereço como o servidor o compara: número solto vira JID. */
export const endereco = (dito) => (dito.includes('@') ? dito.trim() : `${dito.replace(/\D/g, '')}@s.whatsapp.net`)

const ehNumero = (jid) => jid.endsWith('@s.whatsapp.net')

/** Um contato para mostrar: o nome da agenda; sem ele, o número. LID não é telefone e nunca aparece como um. */
export function pessoa({ nome, apelido, jids }) {
  const numero = jids.find(ehNumero)
  const telefone = numero ? formatarConta(numero) : ''
  // O apelido é escrito pelo próprio contato: nunca passa por nome da agenda.
  const detalhe = [nome && telefone, !nome && apelido && `diz se chamar ${apelido}`, !telefone && 'número não informado pelo WhatsApp'].filter(Boolean)
  return { titulo: nome || telefone || 'Contato sem nome na agenda', nomeNaFrase: nome || telefone || 'um contato sem nome na agenda', detalhe: detalhe.join(', '), jids }
}

/** Junta os endereços de um aviso em pessoas. `conhecidos`: endereço → contato da agenda. */
export function pessoasDe(contatos, conhecidos) {
  const lista = []
  for (const dito of contatos) {
    const contato = conhecidos.get(endereco(dito))
    const mesma = contato && lista.find((p) => p.contato === contato)
    if (mesma) mesma.jids.push(dito)
    else lista.push({ contato, jids: [dito] })
  }
  // `jids` volta como está gravado; para mostrar, valem também os endereços que a agenda conhece.
  return lista.map(({ contato, jids }) => ({ ...pessoa(contato ?? { jids: jids.map(endereco) }), jids }))
}

// ---- Formulário e lista ----

/**
 * O que falta corrigir, por campo; vazio = pode gravar. `r`: o rascunho
 * `{ texto, expira, incompleta, soAgentes, agentes, soContatos, contatos }`, com `texto` já sem espaço nas pontas.
 * `existentes`: nomes dos agentes de agora; `undefined` = não deu para saber, e o servidor confere.
 */
export function validar(r, agora, existentes) {
  const erros = {}
  const passou = r.texto.length - MAX_TEXTO
  if (!r.texto) erros.texto = 'Escreva o que os agentes devem saber.'
  else if (passou > 0) erros.texto = `O texto passou ${plural(passou, 'caractere', 'caracteres')} do limite de ${MAX_TEXTO}. Encurte ou divida em dois avisos.`

  if (r.incompleta) erros.expira = 'Falta completar o dia ou a hora. Para não ter prazo, toque em “Sem prazo”.'
  else if (r.expira && !VALE.test(r.expira)) erros.expira = 'Confira o ano: ele tem quatro números.'
  else if (!aindaVale(r.expira, agora)) erros.expira = `Esse horário já passou: agora são ${agora.slice(11)}. Escolha outro.`

  const sumidos = r.soAgentes && existentes ? r.agentes.filter((nome) => !existentes.includes(nome)) : []
  if (r.soAgentes && !r.agentes.length) erros.agentes = 'Marque pelo menos um agente, ou volte para “Todos os agentes”.'
  else if (sumidos.length) erros.agentes = `${sumidos.length === 1 ? 'O agente' : 'Os agentes'} ${enumerar(sumidos)} não ${sumidos.length === 1 ? 'existe' : 'existem'} mais. Desmarque para salvar.`
  else if (r.soAgentes && r.agentes.length > MAX_AGENTES) erros.agentes = `Cabem ${MAX_AGENTES} agentes num aviso. Desmarque ${r.agentes.length - MAX_AGENTES}, ou guarde outro aviso para os demais.`

  if (r.soContatos && !r.contatos.length) erros.contatos = 'Escolha pelo menos um contato, ou volte para “Todas as conversas”.'
  else if (r.soContatos && r.contatos.length > MAX_ENDERECOS) erros.contatos = 'São contatos demais para um aviso só. Tire alguns, ou guarde outro aviso para os demais.'
  return erros
}

/** O aviso na forma que o servidor guarda. */
export const montar = (r, id) => ({ texto: r.texto, expira: r.expira, para: { agentes: r.soAgentes ? r.agentes : [], contatos: r.soContatos ? r.contatos : [] }, id })

/** Mesmo conteúdo, sem olhar o `id`? */
export const igual = (a, b) => {
  const essencia = ({ texto, expira, para }) => JSON.stringify([texto, expira, para.agentes, para.contatos])
  return essencia(a) === essencia(b)
}

/**
 * O que gravar quando o servidor tem uma versão diferente da que está na tela, campo por campo. Um aviso não pode valer para
 * mais gente do que o dono viu, então o que veio de fora só perde para o que ele mudou de propósito.
 * `versoes`: as que saíram desta tela, a aberta e as enviadas. Um pedido sem resposta pode ter valido ou não, e por isso
 * todas contam: o servidor estar numa delas não é mudança de fora.
 * `conflito`: os dois mexeram no mesmo campo, de jeitos diferentes; o item leva o do dono, e quem chama pergunta antes.
 */
export function mesclar(versoes, meu, atual) {
  let conflito = false
  const escolher = (ler) => {
    const [m, a, ...bases] = [meu, atual, ...versoes].map((v) => JSON.stringify(ler(v)))
    if (m === a || bases.includes(a)) return ler(meu)
    if (bases.length && bases.every((b) => b === m)) return ler(atual)
    conflito = true
    return ler(meu)
  }
  const item = { ...meu, texto: escolher((v) => v.texto), expira: escolher((v) => v.expira), para: { agentes: escolher((v) => v.para.agentes), contatos: escolher((v) => v.para.contatos) } }
  return { item, conflito }
}

/** Quando os agentes passam a usar o que foi guardado, e até quando. `validade`: já por extenso; vazia = sem prazo. */
export function recadoDeGuardado(feito, validade, { modoAutonomo, agentes }) {
  const ate = validade || 'até você tirar'
  if (agentes?.length === 0) return `${feito}. Vale ${ate}, e os agentes usam quando você criar um.`
  if (!modoAutonomo) return `${feito}. Vale ${ate}, mas o modo autônomo está desligado: os agentes só usam quando você ligar.`
  return `${feito}. Vale desde já, ${ate}.`
}

/** A ordem da tela: o que vence antes vem antes; depois os sem prazo, do mais novo para o mais antigo. */
export const emOrdem = (avisos) => [
  ...avisos.filter((a) => a.expira).sort((a, b) => (a.expira < b.expira ? -1 : a.expira > b.expira ? 1 : 0)),
  ...avisos.filter((a) => !a.expira).reverse(),
]

/** `id` de um aviso novo. Nasce aqui, e não no servidor, para repetir um pedido sem resposta não guardar duas vezes. */
export const novoId = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('')
