// Cliente da Claude API com a chave em uso, para os agentes e para o chat de configuração.
import Anthropic from '@anthropic-ai/sdk'
import { config } from './config.ts'

let current: { key: string; client: Anthropic } | undefined

/** O cliente da chave em uso; refeito quando o dono a troca. */
export function anthropic(): Anthropic {
  const key = config.anthropicApiKey
  // `null`, e não `undefined`: com `undefined` o SDK leria ANTHROPIC_API_KEY do ambiente, e a chave que o dono apagou voltaria a valer.
  if (current?.key !== key) current = { key, client: new Anthropic({ apiKey: key || null }) }
  return current!.client
}
