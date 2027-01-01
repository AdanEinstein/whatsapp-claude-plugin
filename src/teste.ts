// O teste de um agente com as dependências de produção: o dono escreve como se fosse o contato e vê o que o agente
// responderia, sem nada sair. Um caminho só para o painel, o chat de configuração e a tool MCP, com o limite em comum.
import { claudeReply, guardPreview, preview, VOICE_MAX_CHARS, type TestTurn } from './agent.ts'
import { cliReply } from './claude-cli.ts'
import { config } from './config.ts'
import { avisos, avisosFor, avisosText, serverTargets } from './config-chat.ts'
import type { Agent } from './store.ts'
import { voiceOn } from './voice.ts'
import { store } from './whatsapp.ts'

/** Lança `PreviewRefused`, com frase para o dono, quando há teste demais ou a conversa não termina no contato. */
export const testAgent = guardPreview((agent: Agent, turns: TestTurn[]) =>
  preview(
    {
      // Sem o portão MCP: no teste as ferramentas não rodam.
      ask: (system, history, a, at) =>
        config.agentEngine === 'claude' ? cliReply(system, history, a, serverTargets(store), undefined, at) : claudeReply(system, history, a, at),
      // Os avisos que valem para o agente, sem os que são só de um contato: a conversa de teste não é de ninguém.
      notes: (a) => avisosText(avisosFor(avisos(store), a.nome, [])),
      images: { list: store.images },
      targets: () => serverTargets(store),
      voice: { on: voiceOn, maxChars: VOICE_MAX_CHARS },
    },
    agent,
    turns,
  ),
)
