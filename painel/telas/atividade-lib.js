// Lógica pura da tela de Atividade: não toca no DOM nem na rede. É o que test/painel-atividade.test.js confere.
import { formatarConta, plural } from '../lib.js'

/**
 * As situações do registro, na ordem do filtro. `palheta`: até 14 letras.
 * `tom`: âmbar é o que pede o dono; apagado, o que o agente deixou passar por regra.
 */
export const SITUACOES = {
  sem_resposta: { palheta: 'Sem resposta', tom: 'ambar' },
  em_pausa: { palheta: 'Em pausa', tom: 'apagado' },
  fora_do_escopo: { palheta: 'Fora do escopo', tom: 'apagado' },
  calado: { palheta: 'Calado', tom: 'apagado' },
  avisou_o_dono: { palheta: 'Avisou o dono' },
  respondida: { palheta: 'Respondida' },
}

/** O letreiro de uma linha. Só fica em âmbar a que ainda espera o dono; situação nova no servidor cai num texto neutro. */
export function letreiroDa({ situacao, respondidaDepois }) {
  const s = Object.hasOwn(SITUACOES, situacao) ? SITUACOES[situacao] : { palheta: 'Outra situação' }
  return { texto: s.palheta, tom: respondidaDepois ? undefined : s.tom }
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
  erro_motor: (detalhe) => frase(detalhe) || 'O Claude deu erro antes de responder.',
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
export function motivoDa({ situacao, motivo, detalhe = '', respondidaDepois }) {
  const dito = Object.hasOwn(MOTIVOS, motivo) ? MOTIVOS[motivo] : undefined
  let texto
  if (dito) texto = typeof dito === 'string' ? dito : dito(detalhe)
  else if (situacao === 'avisou_o_dono') texto = `Mandou um aviso${/^\d+ destinos?$/.test(detalhe) ? ` para ${detalhe}` : ''} e não escreveu ao contato.`
  else if (situacao === 'respondida' && !motivo) texto = frase(detalhe)
  else texto = 'O servidor não explicou o motivo.'
  return respondidaDepois ? `${texto} O agente respondeu nesta conversa depois disso.` : texto
}

/** Quem é o contato: o nome da agenda; sem nome, o número; sem número, um texto neutro (o identificador do WhatsApp não é telefone). */
export function quemE(nome, enderecos) {
  if (nome) return nome
  const numero = enderecos.find((e) => e.endsWith('@s.whatsapp.net'))
  return numero ? formatarConta(numero) : `Contato sem nome (final ${String(enderecos[0] ?? '').split('@')[0].slice(-4)})`
}

/** Até quando a conversa desta linha está em pausa, em ms; 0 se não está. A pausa pode estar em qualquer endereço do contato. */
export const pausadaAte = (enderecos, pausas, agora = Date.now()) => Math.max(0, ...pausas.filter((p) => p.ate > agora && enderecos.includes(p.chat)).map((p) => p.ate))

const diaDe = (ms, fuso) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: fuso })
export const horaDe = (ms, fuso) => new Date(ms).toLocaleTimeString('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit' })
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
/** O que o dono digitou em "quantos minutos"; `undefined` se não vale. */
export function lerMinutos(texto) {
  const n = /^\s*\d{1,6}\s*$/.test(texto) ? Number(texto) : 0
  return n >= 1 && n <= MAX_MINUTOS ? n : undefined
}
/** 30 → "30 minutos", 120 → "2 horas", 90 → "1 hora e 30 minutos". */
export function duracao(minutos) {
  const [h, m] = [Math.floor(minutos / 60), minutos % 60]
  return [h && plural(h, 'hora', 'horas'), (m || !h) && plural(m, 'minuto', 'minutos')].filter(Boolean).join(' e ')
}

const maisNova = (a, b) => b.ts - a.ts || b.id - a.id

/**
 * Junta uma linha à lista, da mais nova para a mais antiga. A mesma linha (mesmo id) substitui a que havia: situação ou
 * horário novos, nunca duas vezes. A lista recebida não muda.
 */
export const juntar = (linhas, nova) => [...linhas.filter((l) => l.id !== nova.id), nova].sort(maisNova)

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
