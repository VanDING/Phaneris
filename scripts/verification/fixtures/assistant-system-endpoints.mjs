import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

async function listen(handle) {
  const server = createServer((req, res) => {
    Promise.resolve(handle(req, res)).catch(error => {
      res.writeHead(500).end(String(error))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close() { server.close(); server.closeAllConnections() },
  }
}

async function body(req) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  return req.headers['content-type']?.startsWith('application/json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw))
}

function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
}

export async function oauthProvider() {
  const accessToken = randomUUID(), authCode = randomUUID()
  const marker = 'OAUTH-' + randomUUID().slice(0, 8)
  const events = []
  let authorization, exchanged = false
  const endpoint = await listen(async (req, res) => {
    const url = new URL(req.url, endpoint.origin)
    const resource = endpoint.origin + '/mcp'
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return json(res, { resource, authorization_servers: [endpoint.origin] })
    }
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) {
      return json(res, { issuer: endpoint.origin, authorization_endpoint: endpoint.origin + '/authorize', token_endpoint: endpoint.origin + '/token',
        registration_endpoint: endpoint.origin + '/register', response_types_supported: ['code'], code_challenge_methods_supported: ['S256'] })
    }
    if (url.pathname === '/register') {
      const registration = await body(req)
      assert(registration.redirect_uris.every(uri => /^http:\/\/(localhost|127\.0\.0\.1):\d+\/callback$/.test(uri)))
      events.push('client_registered')
      return json(res, { client_id: 'local-verification-client' }, 201)
    }
    if (url.pathname === '/authorize') {
      if (!url.searchParams.has('consent')) {
        authorization = url
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
        const indicator = url.searchParams.get('resource')
        if (indicator) assert.equal(indicator, resource)
        events.push('consent_page_opened')
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end('<!doctype html><title>Phaneris OAuth fixture</title><p>Local test consent page</p>')
        return
      }
      assert(authorization)
      const redirect = new URL(authorization.searchParams.get('redirect_uri'))
      redirect.searchParams.set('code', authCode)
      redirect.searchParams.set('state', authorization.searchParams.get('state'))
      events.push('test_consent_granted')
      res.writeHead(302, { Location: redirect.href }).end()
      return
    }
    if (url.pathname === '/token') {
      const values = await body(req)
      assert.equal(values.code, authCode)
      assert.equal(values.client_id, 'local-verification-client')
      assert.equal(values.redirect_uri, authorization.searchParams.get('redirect_uri'))
      assert.equal(createHash('sha256').update(values.code_verifier).digest('base64url'), authorization.searchParams.get('code_challenge'))
      assert(!exchanged, 'The authorization code must be exchanged once')
      exchanged = true
      events.push('code_exchanged_with_pkce')
      return json(res, { access_token: accessToken, refresh_token: 'fixture-refresh', token_type: 'Bearer', expires_in: 3600 })
    }
    if (url.pathname !== '/mcp') { res.writeHead(404).end(); return }
    if (req.headers.authorization !== 'Bearer ' + accessToken) {
      res.writeHead(401, { 'WWW-Authenticate': `Bearer resource_metadata="${endpoint.origin}/.well-known/oauth-protected-resource/mcp"` }).end()
      return
    }
    if (req.method !== 'POST') { res.writeHead(405).end(); return }
    const rpc = await body(req)
    if (rpc.id === undefined) { res.writeHead(202).end(); return }
    const uri = 'oauth-test://status'
    const result = rpc.method === 'initialize' ? { protocolVersion: '2025-03-26', capabilities: { resources: {}, tools: {} }, serverInfo: { name: 'Isolated OAuth', version: '1' } }
      : rpc.method === 'resources/list' ? { resources: [{ uri, name: '授权核验' }] }
      : rpc.method === 'resources/read' ? { contents: [{ uri, text: marker }] }
      : rpc.method === 'tools/list' ? { tools: [] } : { resourceTemplates: [] }
    if (rpc.method === 'resources/read') events.push('protected_resource_read')
    return json(res, { jsonrpc: '2.0', id: rpc.id, result })
  })
  return { ...endpoint, marker, events, async consent() {
    assert(authorization, 'The packaged app must open its authorization URL first')
    const approval = new URL(authorization)
    approval.searchParams.set('consent', '1')
    const callback = await fetch(approval, { redirect: 'manual' })
    assert.equal(callback.status, 302)
    const result = await fetch(callback.headers.get('location'))
    assert(result.ok, 'The native loopback callback did not respond successfully')
  } }
}

export async function telegramReceiver() {
  const token = '987654:phaneris-local-fixture'
  const user = { id: 9001, is_bot: false, first_name: 'Verification' }
  const chat = { id: user.id, type: 'private', first_name: user.first_name }
  const bot = { id: 987654, is_bot: true, username: 'PhanerisFixtureBot', first_name: 'Phaneris fixture', can_join_groups: true,
    can_read_all_group_messages: false, supports_inline_queries: false }
  const inbox = [], updates = []
  let messageId = 1000
  const endpoint = await listen(async (req, res) => {
    const path = new URL(req.url, endpoint.origin)
    if (!path.pathname.startsWith('/bot' + token + '/')) { res.writeHead(404).end(); return }
    const method = path.pathname.split('/').at(-1)
    const fields = req.method === 'POST' ? await body(req) : Object.fromEntries(path.searchParams)
    if (method === 'getMe') return json(res, { ok: true, result: bot })
    if (method === 'getChat') return json(res, { ok: true, result: chat })
    if (method === 'getUpdates') {
      if (!updates.length) await new Promise(resolve => setTimeout(resolve, 200))
      return json(res, { ok: true, result: updates.splice(0) })
    }
    if (method === 'sendMessage' || method === 'editMessageText') {
      assert.equal(Number(fields.chat_id), chat.id)
      const entry = { method, messageId: Number(fields.message_id) || ++messageId, chatId: chat.id, text: fields.text, receivedAt: Date.now() }
      inbox.push(entry)
      return json(res, { ok: true, result: { message_id: entry.messageId, chat, from: bot, date: Math.floor(Date.now() / 1000), text: entry.text } })
    }
    if (['sendChatAction', 'deleteWebhook', 'deleteMessage', 'answerCallbackQuery'].includes(method)) return json(res, { ok: true, result: true })
    return json(res, { ok: false, description: 'Unsupported fixture method: ' + method }, 404)
  })
  return { ...endpoint, token, chatId: chat.id, inbox, send(text) {
    const id = ++messageId
    updates.push({ update_id: id, message: { message_id: id, from: user, chat, date: Math.floor(Date.now() / 1000), text,
      ...(text.startsWith('/pair ') ? { entities: [{ offset: 0, length: 5, type: 'bot_command' }] } : {}) } })
    return id
  } }
}
