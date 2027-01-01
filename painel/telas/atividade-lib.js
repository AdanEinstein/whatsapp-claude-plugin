// Lógica pura da tela de Atividade: não toca no DOM nem na rede. É o que test/painel-atividade.test.js confere.
import { formatarConta, plural } from '../lib.js'

/**
 * As situações do registro, na ordem do filtro. `palheta`: até 14 letras.
 * `tom`: âmbar é o que pede o dono; apagado, o que o agente deixou passar por regra.
 */
export const SITUACOES = {
  sem_resposta: { palheta: 'Sem resposta', tom: 'ambar' },
  passou_ao_dono: { palheta: 'Passou ao dono', tom: 'ambar' },
  em_pausa: { palheta: 'Em pausa', tom: 'apagado' },
  fora_do_escopo: { palheta: 'Fora do escopo', tom: 'apagado' },
  calado: { palheta: 'Calado', tom: 'apagado' },
  avisou_o_dono: { palheta: 'Avisou o dono' },
  respondida: { palheta: 'Respondida' },
  dono_assumiu: { palheta: 'Dono assumiu' },
}

/** O letreiro de uma linha. O âmbar só vale enquanto a conversa `espera` o dono; situação nova no servidor cai num texto neutro. */
export function letreiroDa({ situacao }, espera = true) {
  const s = Object.hasOwn(SITUACOES, situacao) ? SITUACOES[situacao] : { palheta: 'Outra situação' }
  return { texto: s.palheta, tom: s.tom === 'ambar' && !espera ? undefined : s.tom }
}

/** `sem-resposta`, como no endereço, vira `sem_resposta`; o que não é situação vira '' (todas). */
export function lerFiltro(texto) {
  const situacao = String(texto ?? '').replaceAll('-', '_')
  return Object.hasOwn(SITUACOES, situacao) ? situacao : ''
}
export const enderecoDoFiltro = (situacao) => (situacao ? `#/atividade?situacao=${situacao.replaceAll('_', '-')}` : '#/atividade')

/** Começa com maiúscula e termina com ponto; vazio continua vazio. */
const frase = (texto) => {
  const limpo = String(texto ?? '').trim()
  return limpo && limpo[0].toLocaleUpperCase('pt-BR') + limpo.slice(1) + (/[.!?…]$/.test(limpo) ? '' : '.')
}

const MOTIVOS = {
  // fora do escopo
  modo_desligado: 'O modo autônomo estava desligado.',
  fora_dos_permitidos: 'Este contato não está entre os destinatários permitidos.',
  sem_agente: 'Nenhum agente atende este contato.',
  agente_desligado: 'O agente que atende este contato estava desligado.',
  fora_do_horario: 'Chegou fora do horário do agente.',
  // em pausa
  pausa: (detalhe) => `Você assumiu esta conversa, e o agente ficou fora ${/^até \d/.test(detalhe) ? detalhe : 'por um tempo'}.`,
  // sem resposta
  limite_conversa: 'O agente já tinha chegado ao limite de respostas por hora nesta conversa.',
  limite_dia: 'Os agentes já tinham chegado ao limite de respostas do dia.',
  anexo_nao_entregue: 'A resposta era um arquivo, e ele não pôde ser entregue.',
  motor_vazio: 'O Claude terminou sem escrever uma resposta.',
  motor_recusou: 'O Claude se recusou a responder a esta mensagem.',
  motor_cortou: 'A resposta do Claude foi cortada antes do fim, e nada foi enviado.',
  erro_motor: (detalhe) => frase(String(detalhe).replace(/\s*Tente mais tarde\.$/, '')) || 'O Claude deu erro antes de responder.',
  erro_envio: 'A resposta ficou pronta, mas o envio pelo WhatsApp falhou.',
  midia_sem_texto: 'Chegou só uma mídia, sem texto que o agente consiga ler.',
  mensagem_antiga: 'A mensagem chegou com muito atraso, e o agente não responde mensagem antiga.',
  // calado
  observador: 'Este agente só observa: ele nunca escreve ao contato.',
  instrucoes: 'Pelas suas instruções, esta mensagem não pedia resposta.',
  // respondida
  sem_voz: (detalhe) => `Foi em texto porque a voz falhou. ${frase(detalhe)}`.trim(),
  pedido_do_dono: (detalhe) => `Escreveu porque você pediu. ${frase(detalhe)}`.trim(),
}

/** O motivo de uma linha, em uma frase que o dono entende. Resposta comum não tem motivo: devolve ''. */
export function motivoDa({ situacao, motivo, detalhe = '' }, espera = true) {
  const dito = Object.hasOwn(MOTIVOS, motivo) ? MOTIVOS[motivo] : undefined
  let texto
  if (dito) texto = typeof dito === 'string' ? dito : dito(detalhe)
  else if (situacao === 'avisou_o_dono') texto = `Mandou o aviso${/^\d+ destinos$/.test(detalhe) ? ` para ${detalhe}` : ''} e não escreveu ao contato.`
  else if (situacao === 'dono_assumiu') texto = `Você escreveu nesta conversa ${detalhe || 'logo'} depois de o agente responder.`
  else if (situacao === 'passou_ao_dono' && !motivo) texto = `O agente passou esta conversa a você. ${frase(detalhe)}`.trim()
  else if (situacao === 'respondida' && !motivo) texto = frase(detalhe)
  else texto = 'O servidor não explicou o motivo.'
  if ((situacao === 'sem_resposta' || situacao === 'passou_ao_dono') && !espera) return `${texto} Já não espera você.`
  return motivo.startsWith('limite_') ? `${texto} Você muda esse limite no chat com você mesmo.` : texto
}

/** Quem é o contato: o nome da agenda; sem nome, o número; sem número, um texto neutro (o identificador do WhatsApp não é telefone). */
export function quemE(nome, enderecos) {
  if (nome) return nome
  const numero = enderecos.find((e) => e.endsWith('@s.whatsapp.net'))
  if (numero) return formatarConta(numero)
  const id = String(enderecos[0] ?? '')
  return `${id.endsWith('@g.us') ? 'Grupo' : 'Contato'} sem nome (final ${id.split('@')[0].slice(-4)})`
}

/** Até quando a conversa desta linha está em pausa, em ms; 0 se não está. A pausa pode estar em qualquer endereço do contato. */
export const pausadaAte = (enderecos, pausas, agora = Date.now()) => Math.max(0, ...pausas.filter((p) => p.ate > agora && enderecos.includes(p.chat)).map((p) => p.ate))

/**
 * O número que o dono digitou. `undefined`: não é um número inteiro. `busca`: o final, que acha o contato na agenda com ou
 * sem DDI e com ou sem o nono dígito. `jid`: o endereço, já com DDI; `undefined` quando não dá para saber o país, porque
 * pausar um endereço que não existe pareceria ter dado certo.
 * Com "+" (ou 00) vale o que veio; sem ele é do Brasil: DDD e número, com ou sem o 0 na frente, ou já com o 55.
 */
export function numeroDigitado(texto) {
  let digitos = String(texto).replace(/\D/g, '')
  if (!/^\s*\+?[\d\s().-]+$/.test(texto) || digitos.length < 10) return undefined
  const busca = digitos.slice(-8)
  const comPais = /^\s*(\+|00)/.test(texto)
  digitos = digitos.replace(comPais ? /^00/ : /^0/, '')
  if (!comPais && /^\d{10,11}$/.test(digitos)) digitos = `55${digitos}`
  const vale = comPais ? /^[1-9]\d{7,14}$/.test(digitos) : /^55\d{10,11}$/.test(digitos)
  return { jid: vale && !/^550/.test(digitos) ? `${digitos}@s.whatsapp.net` : undefined, busca }
}

/** A conversa desta linha espera o dono porque um agente a passou a ele? `esperam`: a lista do servidor. */
export const passadaAoDono = (enderecos, esperam) => esperam.some((e) => e.passada && enderecos.includes(e.chat))

/** Por que uma conversa em que nenhum agente decidiu nada espera o dono. */
export const esperaSemDecisao = (enderecos) => (enderecos[0]?.endsWith('@g.us') ? 'Os agentes não atendem grupos.' : 'O servidor não registrou nenhuma decisão de agente nesta conversa.')

/**
 * Em quais endereços gravar o tempo de uma pausa. O agente obedece à maior pausa entre o número e o LID do contato: mudar
 * só uma deixaria a outra valendo. Sem pausa nenhuma, basta o primeiro endereço.
 */
export function ondePausar(enderecos, pausas, agora = Date.now()) {
  const emPausa = enderecos.filter((e) => pausas.some((p) => p.chat === e && p.ate > agora))
  return emPausa.length ? emPausa : enderecos.slice(0, 1)
}

/**
 * As conversas em pausa, uma por contato, da que volta antes para a que volta depois. O mesmo contato pode estar em pausa
 * pelo número e pelo LID: vale a volta mais tardia, que é a que o agente obedece. `linhas`: as decisões na tela, de onde
 * sai o nome quando a agenda não o tem. `chave`: a mesma enquanto o contato estiver em pausa, qualquer que seja o endereço.
 */
export function conversasEmPausa(pausas, linhas = []) {
  const juntas = new Map()
  for (const { chat, ate, nome, enderecos } of pausas) {
    const chave = [...enderecos].sort()[0]
    const mesma = juntas.get(chave)
    if (mesma) mesma.ate = Math.max(mesma.ate, ate)
    else juntas.set(chave, { chave, ate, enderecos: [chat, ...enderecos.filter((e) => e !== chat)], nome: quemE(nome ?? linhas.find((l) => l.enderecos.includes(chat))?.nome, enderecos) })
  }
  return [...juntas.values()].sort((a, b) => a.ate - b.ate)
}

// Um formatador por fuso, guardado: criar um a cada linha de uma lista longa trava a página.
const formatos = new Map()
const formato = (idioma, fuso, partes) => {
  const chave = `${idioma} ${fuso} ${partes.hour ?? ''}`
  if (!formatos.has(chave)) formatos.set(chave, new Intl.DateTimeFormat(idioma, { timeZone: fuso, ...partes }))
  return formatos.get(chave)
}
const diaDe = (ms, fuso) => formato('sv-SE', fuso, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms)
export const horaDe = (ms, fuso) => formato('pt-BR', fuso, { hour: '2-digit', minute: '2-digit' }).format(ms)
/** O dia seguinte a "2026-12-31": conta no calendário, sem hora nem fuso no meio. */
const diaSeguinte = (dia) => new Date(Date.parse(`${dia}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Quando o agente volta: "hoje às 14:20", "amanhã às 08:00", "3 de jan. às 08:00"; já vencida, ''. */
export function voltaDaPausa(ate, fuso, agora = Date.now()) {
  if (!(ate > agora)) return ''
  const [dia, hoje] = [diaDe(ate, fuso), diaDe(agora, fuso)]
  const nome = dia === hoje ? 'hoje' : dia === diaSeguinte(hoje) ? 'amanhã' : new Date(ate).toLocaleDateString('pt-BR', { timeZone: fuso, day: 'numeric', month: 'short' })
  return `${nome} às ${horaDe(ate, fuso)}`
}

/** Minutos de agora até amanhã às 8h, no fuso do servidor. */
export function minutosAteAmanhaCedo(fuso, agora = Date.now()) {
  // ponytail: ignora virada de horário de verão nesta noite; o Brasil não tem.
  const [hora, minuto] = horaDe(agora, fuso).split(':').map(Number)
  return (24 + 8) * 60 - (hora * 60 + minuto)
}

export const MAX_MINUTOS = 43_200 // 30 dias, o teto do servidor
export const UNIDADES = { minutos: 1, horas: 60, dias: 24 * 60 }
/** O tempo que o dono digitou, em minutos; `undefined` se não vale. */
export function lerMinutos(texto, unidade = 'minutos') {
  const n = /^\s*\d{1,6}\s*$/.test(texto) ? Number(texto) * UNIDADES[unidade] : 0
  return n >= 1 && n <= MAX_MINUTOS ? n : undefined
}
/** 30 → "30 minutos", 120 → "2 horas", 90 → "1 hora e 30 minutos". */
export function duracao(minutos) {
  const [h, m] = [Math.floor(minutos / 60), minutos % 60]
  return [h && plural(h, 'hora', 'horas'), (m || !h) && plural(m, 'minuto', 'minutos')].filter(Boolean).join(' e ')
}

const maisNova = (a, b) => b.ts - a.ts || b.id - a.id

/**
 * Junta linhas à lista, da mais nova para a mais antiga. A mesma linha (mesmo id) substitui a que havia: situação ou
 * horário novos, nunca duas vezes. A lista recebida não muda.
 */
export const juntar = (linhas, ...novas) => [...new Map([...linhas, ...novas].map((l) => [l.id, l])).values()].sort(maisNova)

/** O dia curto ("27/12") de uma linha que não é de hoje; de hoje, ''. */
export const diaCurto = (ms, fuso, agora = Date.now()) => (diaDe(ms, fuso) === diaDe(agora, fuso) ? '' : diaDe(ms, fuso).split('-').slice(1).reverse().join('/'))

/** As linhas em grupos de um dia, na ordem em que vieram: `[{ chave, titulo, linhas }]`. */
export function porDia(linhas, fuso, agora = Date.now()) {
  const hoje = diaDe(agora, fuso)
  const grupos = []
  for (const linha of linhas) {
    const chave = diaDe(linha.ts, fuso)
    if (grupos.at(-1)?.chave !== chave) grupos.push({ chave, titulo: tituloDoDia(chave, hoje), linhas: [] })
    grupos.at(-1).linhas.push(linha)
  }
  return grupos
}
function tituloDoDia(dia, hoje) {
  if (dia === hoje) return 'Hoje'
  if (diaSeguinte(dia) === hoje) return 'Ontem'
  const outroAno = dia.slice(0, 4) !== hoje.slice(0, 4)
  return new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', ...(outroAno && { year: 'numeric' }) })
}
