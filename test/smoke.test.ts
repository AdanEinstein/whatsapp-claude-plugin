// Smoke test: sobe o servidor de verdade (stdio e HTTP) e pede um QR real ao WhatsApp.
// Precisa de internet. Usa pastas temporárias; não toca na sessão pareada. `npm run check`.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const SERVER = join(import.meta.dirname, '..', 'src', 'server.ts')
const TOOLS = [
  'add_aviso',
  'delete_agent',
  'delete_image',
  'delete_status',
  'find_contacts',
  'find_groups',
  'list_activity',
  'list_agent_replies',
  'list_agents',
  'list_avisos',
  'list_images',
  'list_status',
  'list_unread_chats',
  'post_status',
  'preview_agent_reply',
  'read_messages',
  'remove_aviso',
  'save_image',
  'send_image',
  'send_message',
  'set_agent',
  'set_agent_active',
  'set_assistant_name',
  'set_autonomous_mode',
  'set_chat_pause',
  'update_agent',
  'whatsapp_config',
  'whatsapp_login_qr',
  'whatsapp_status',
  'whatsapp_take_over',
]

type Content = { type: string; text?: string; data?: string; mimeType?: string }
type ToolResult = { isError?: boolean; content: Content[] }

const call = (client: Client, name: string, args: Record<string, unknown> = {}) =>
  client.callTool({ name, arguments: args }) as Promise<ToolResult>
const firstText = (r: ToolResult) => r.content[0]?.text ?? ''
const cleanEnv = (extra: Record<string, string>) =>
  ({ ...process.env, WHATSAPP_ALLOWLIST: '', PORT: '', ...extra }) as Record<string, string>

test('stdio: tools, validação de entrada, recusas e QR real', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-smoke-'))
  const client = new Client({ name: 'smoke', version: '0.0.0' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [SERVER, '--stdio'],
        env: cleanEnv({ WHATSAPP_DATA_DIR: dir, ANTHROPIC_API_KEY: 'sk-segredo-de-teste', WHATSAPP_ALLOWLIST: ' 5511900000001 ,' }),
      }),
    )
    const names = (await client.listTools()).tools.map((t) => t.name).sort()
    assert.deepEqual(names, TOOLS)

    // A configuração é mostrada sem segredo: a chave vira só "definida".
    const shown = firstText(await call(client, 'whatsapp_config'))
    assert.ok(!shown.includes('sk-segredo-de-teste'), 'a chave da API não pode aparecer')
    const cfg = JSON.parse(shown)
    // Sem WHATSAPP_AGENT=on, tool nenhuma liga o modo autônomo; desligar e renomear sempre podem.
    assert.ok((await call(client, 'set_autonomous_mode', { ligado: true })).isError, 'servidor não permite')
    assert.ok(!(await call(client, 'set_autonomous_mode', { ligado: false })).isError)
    assert.match(firstText(await call(client, 'set_chat_pause', { chat: '5511900000001', pausado: true, minutos: 45 })), /5511900000001@s\.whatsapp\.net por 45 min/)
    assert.ok((await call(client, 'set_chat_pause', { chat: '5511900000001', pausado: true, minutos: 0 })).isError, 'minutos fora da faixa')
    assert.ok((await call(client, 'set_assistant_name', { nome: 'duas palavras' })).isError, 'uma palavra só')
    await call(client, 'set_assistant_name', { nome: 'Jarvis' })
    const after = JSON.parse(firstText(await call(client, 'whatsapp_config'))).modoAutonomo
    assert.equal(after.minutosDePausaQuandoODonoResponde, 30)
    assert.deepEqual([after.ligado, after.permitidoNoServidor, after.palavraDeChamada], [false, false, 'Jarvis'])
    assert.deepEqual([cfg.destinatariosPermitidos, cfg.modoAutonomo.chaveDaClaudeApiDefinida, cfg.modoAutonomo.motor], [['5511900000001'], true, 'api'])

    assert.equal(JSON.parse(firstText(await call(client, 'whatsapp_status'))).status, 'desconectado')
    // Trava de sessão ativa: pid de um processo vivo que não é o servidor (este teste) conta; lixo não.
    const ativa = async () => JSON.parse(firstText(await call(client, 'whatsapp_status'))).outraSessaoAtiva
    assert.equal(await ativa(), false)
    writeFileSync(join(dir, 'owner.pid'), String(process.pid))
    assert.equal(await ativa(), true)
    writeFileSync(join(dir, 'owner.pid'), 'lixo')
    assert.equal(await ativa(), false)
    assert.ok((await call(client, 'whatsapp_take_over')).isError, 'sem conta pareada não há o que assumir')
    // Store vazio, e a resposta vem com o rótulo de dado não confiável.
    assert.match(firstText(await call(client, 'list_unread_chats')), /^ATENÇÃO: .*\n\[\]$/s)
    assert.ok((await call(client, 'read_messages', { chat: 'x', limit: 0 })).isError, 'limit fora da faixa')
    assert.ok((await call(client, 'send_message', { chat: '5511900000000', text: 'x' })).isError, 'sem sessão')
    assert.ok((await call(client, 'send_image', { chat: '5511900000000', base64: 'eA==' })).isError, 'sem sessão')

    const login = await call(client, 'whatsapp_login_qr')
    assert.ok(!login.isError, firstText(login))
    const image = login.content.find((c) => c.type === 'image')
    assert.equal(image?.mimeType, 'image/png')
    assert.equal(Buffer.from(image?.data ?? '', 'base64').subarray(1, 4).toString(), 'PNG')
    assert.equal(JSON.parse(firstText(await call(client, 'whatsapp_status'))).status, 'aguardando_qr')
  } finally {
    await client.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('http: /health aberto, /mcp só com o token certo', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-smoke-http-'))
  const token = 't'.repeat(32)
  const port = 18765 // ponytail: porta fixa; trocar se colidir
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, [SERVER], {
    env: cleanEnv({ PORT: String(port), WHATSAPP_MCP_TOKEN: token, WHATSAPP_DATA_DIR: dir }),
    stdio: 'ignore',
  })
  try {
    let up = false
    for (let i = 0; i < 50 && !up; i++) {
      up = await fetch(`${base}/health`).then((r) => r.ok, () => false)
      if (!up) await new Promise((r) => setTimeout(r, 100))
    }
    assert.ok(up, '/health não respondeu')

    const post = (authorization?: string) =>
      fetch(`${base}/mcp`, { method: 'POST', headers: authorization ? { authorization } : {}, body: '{}' })
    assert.equal((await post()).status, 401, 'sem token')
    assert.equal((await post('Bearer errado')).status, 401, 'token errado')
    assert.equal((await fetch(`${base}/outra`)).status, 404)

    const client = new Client({ name: 'smoke-http', version: '0.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    )
    // Um servidor só: não há outra sessão de quem tomar a conexão.
    assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), TOOLS.filter((t) => t !== 'whatsapp_take_over'))
    assert.equal(JSON.parse(firstText(await call(client, 'whatsapp_status'))).status, 'desconectado')
    await client.close()
  } finally {
    child.kill()
    await rm(dir, { recursive: true, force: true })
  }
})

test('http: sem token de 32+ caracteres o servidor não sobe', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wa-smoke-notoken-'))
  const child = spawn(process.execPath, [SERVER], {
    env: cleanEnv({ PORT: '18766', WHATSAPP_MCP_TOKEN: 'curto', WHATSAPP_DATA_DIR: dir }),
    stdio: 'ignore',
  })
  const code = await new Promise<number | null>((resolve) => child.on('exit', resolve))
  await rm(dir, { recursive: true, force: true })
  assert.notEqual(code, 0)
})
