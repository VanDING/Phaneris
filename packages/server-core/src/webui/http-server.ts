/**
 * Web UI HTTP handler and standalone server.
 *
 * The core logic lives in `createWebuiHandler()` which returns a web-standard
 * fetch handler `(Request) => Promise<Response>`. This handler can be:
 *
 * 1. **Embedded** — attached to the WsRpcServer's HTTPS server via the
 *    node-adapter so that HTTP and WSS share a single port.
 * 2. **Standalone** — wrapped in `Bun.serve()` via `startWebuiHttpServer()`
 *    for separate-port deployments or development.
 */

import { join, extname } from 'node:path'
import type { IncomingMessage } from 'node:http'
import { CONFIG_DIR } from '@phaneris/shared/config/paths'
import { SessionRevocations, AuthStorageFailure } from './session-revocations'
import { cookieOriginAllowed, isTrustedProxy, parseWebuiOrigin } from './request-origin'
import {
  RateLimiter,
  createSessionToken,
  buildSessionCookie,
  buildLogoutCookie,
  extractSessionCookie,
  verifyJwt,
} from './auth'
import { generateCallbackPage } from '@phaneris/shared/auth'
import type { PlatformServices } from '../runtime/platform'

// ---------------------------------------------------------------------------
// MIME types for static file serving
// ---------------------------------------------------------------------------

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.map': 'application/json',
}

function getMimeType(path: string): string {
  return MIME_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'
}

function acceptsGzip(req: Request): boolean {
  for (const entry of req.headers.get('accept-encoding')?.split(',') ?? []) {
    const match = /^gzip(?:\s*;\s*q\s*=\s*([01](?:\.\d{0,3})?))?$/i.exec(entry.trim())
    if (match) {
      const quality = Number(match[1] ?? 1)
      return quality > 0 && quality <= 1
    }
  }
  return false
}

// Only Vite's content-addressed assets are immutable. Keep SPA fallback,
// unversioned files and API data out of the long-lived cache.
async function staticAsset(req: Request, dir: string, path: string): Promise<Response | null> {
  const name = join(dir, path)
  const file = Bun.file(name)
  if (!await file.exists()) return null
  const headers = new Headers({ 'Content-Type': getMimeType(path) })
  if (/^\/(?:assets|login-assets)\/[^/]+-[\w-]{8}\.(?:css|js|woff2?)$/.test(path)) {
    headers.set('Cache-Control', 'private, max-age=31536000, immutable')
    headers.set('Vary', path.startsWith('/assets/') ? 'Cookie, Accept-Encoding' : 'Accept-Encoding')
    // Use the browser's explicit gzip opt-in and leave byte ranges unchanged.
    if (req.method === 'GET' && !req.headers.has('range') && /\.(?:css|js)$/.test(path) && acceptsGzip(req)) {
      const packed = Bun.file(name + '.gz')
      if (await packed.exists()) {
        headers.set('Content-Encoding', 'gzip')
        return new Response(packed, { headers })
      }
    }
  }
  return new Response(file, { headers })
}

function getForwardedValue(req: Request, key: 'proto' | 'host'): string | null {
  const forwarded = req.headers.get('forwarded')
  if (!forwarded) return null

  const match = forwarded.match(new RegExp(`${key}="?([^;,"]+)"?`, 'i'))
  return match?.[1]?.trim() || null
}

function getRequestProto(req: Request): string {
  return req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
    || getForwardedValue(req, 'proto')
    || new URL(req.url).protocol.replace(/:$/, '')
}

function getRequestHost(req: Request): string | null {
  return req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
    || getForwardedValue(req, 'host')
    || req.headers.get('host')
}

function formatHostWithPort(host: string, port: number): string {
  try {
    const parsed = new URL(`http://${host}`)
    const hostname = parsed.hostname.includes(':') ? `[${parsed.hostname}]` : parsed.hostname
    return `${hostname}:${port}`
  } catch {
    const withoutPort = host.replace(/:\d+$/, '')
    return `${withoutPort}:${port}`
  }
}

export function shouldUseSecureCookies(req: Request, secureCookies?: boolean): boolean {
  if (secureCookies != null) return secureCookies
  return getRequestProto(req) === 'https'
}

export interface ResolveWebSocketUrlOptions {
  publicWsUrl?: string
  wsProtocol: 'ws' | 'wss'
  wsPort: number
}

export function resolveWebSocketUrl(
  req: Request,
  { publicWsUrl, wsProtocol, wsPort }: ResolveWebSocketUrlOptions,
): string {
  if (publicWsUrl) return publicWsUrl

  const host = getRequestHost(req)
  if (host) {
    return `${wsProtocol}://${formatHostWithPort(host, wsPort)}`
  }

  return `${wsProtocol}://127.0.0.1:${wsPort}`
}

// ---------------------------------------------------------------------------
// Handler options (shared between embedded and standalone modes)
// ---------------------------------------------------------------------------

/** Dependencies for the /api/oauth/callback HTTP route (server-side OAuth completion). */
export interface OAuthCallbackDeps {
  flowStore: { getByState: (state: string) => any; remove: (state: string, result?: { success: boolean; error?: string; email?: string }) => unknown }
  credManager: { exchangeAndStore: (...args: any[]) => Promise<any> }
  sessionManager: { completeAuthRequest: (...args: any[]) => Promise<void>; completeAuthRequestsForSource?: import('../handlers/session-manager-interface').ISessionManager['completeAuthRequestsForSource'] }
  pushSourcesChanged: (workspaceId: string) => void
}

export interface WebuiHandlerOptions {
  /** Path to built web UI dist/ directory. */
  webuiDir: string
  /** Secret used to sign JWTs — typically PHANERIS_SERVER_TOKEN. */
  secret: string
  /** Optional separate web UI password. Falls back to `secret` for verification. */
  password?: string
  /** Explicit Secure-cookie override. When unset, infer from the request / proxy headers. */
  secureCookies?: boolean
  /** Optional browser-facing WebSocket URL override for reverse-proxy deployments. */
  publicWsUrl?: string
  /** RPC WebSocket protocol used when building a browser-facing fallback URL. */
  wsProtocol: 'ws' | 'wss'
  /** RPC WebSocket port used when building a browser-facing fallback URL. */
  wsPort: number | (() => number)
  /** Health check function (injected from existing server handler). */
  getHealthCheck: () => { status: string }
  /** Logger. */
  logger: PlatformServices['logger']
  /** OAuth callback deps — when provided, enables /api/oauth/callback route. */
  oauthCallbackDeps?: OAuthCallbackDeps
  /**
   * Exact trusted proxy IPs. When set, proxy headers (x-forwarded-for, x-forwarded-proto)
   * are only trusted from these sources. When empty/unset, proxy headers are ignored and the
   * transport socket address (see setRequestClientIp) is used as the rate-limit key.
   */
  trustedProxies?: string[]
  /** Exact browser page origins allowed in addition to the request's own origin. */
  allowedOrigins?: string[]
  /** Isolated deployment/test storage; defaults to CONFIG_DIR/security/webui-auth.sqlite. */
  revocationStorePath?: string
}

// ---------------------------------------------------------------------------
// Handler factory — the core request handler
// ---------------------------------------------------------------------------

export interface WebuiHandler {
  /** Web-standard fetch handler. */
  fetch: (req: Request) => Promise<Response>
  /** Call on shutdown to release timers. */
  dispose: () => void
  /** Shared cookie authority, including the Origin of the WS upgrade. */
  validateSessionCookie: (cookie: string | null, request: IncomingMessage) => Promise<boolean>
  /** Inject OAuth callback deps after bootstrap (lazy wiring). */
  setOAuthCallbackDeps: (deps: OAuthCallbackDeps) => void
}

/**
 * Real transport socket address of a request, stamped by the HTTP adapter
 * (nodeHttpAdapter) or the standalone Bun.serve wrapper. Used as the rate-limit
 * key when no trusted proxies are configured, so brute-force attempts are
 * bucketed per actual client rather than collapsing into one global 'direct' key.
 */
const clientIpByRequest = new WeakMap<Request, string>()

export function setRequestClientIp(req: Request, ip: string): void {
  if (ip) clientIpByRequest.set(req, ip)
}

/**
 * Create a web-standard fetch handler for the WebUI.
 *
 * This handler can be used directly with `Bun.serve({ fetch })`,
 * or adapted for Node's HTTP server via `nodeHttpAdapter()`.
 */
export function createWebuiHandler(options: WebuiHandlerOptions): WebuiHandler {
  const {
    webuiDir,
    secret,
    password,
    secureCookies,
    publicWsUrl,
    wsProtocol,
    wsPort,
    getHealthCheck,
    logger,
    trustedProxies,
  } = options

  const allowedOrigins = (options.allowedOrigins ?? []).map(parseWebuiOrigin)
  const revocations = new SessionRevocations(options.revocationStorePath ?? join(CONFIG_DIR, 'security/webui-auth.sqlite'), secret)
  const rateLimiter = new RateLimiter(5, 60_000)
  const cleanupTimer = setInterval(() => rateLimiter.cleanup(), 120_000)

  const loginPassword = password || secret

  // Hash the login password at startup (async, but resolves before first auth attempt in practice)
  const passwordReady = Bun.password.hash(loginPassword, { algorithm: 'argon2id' })
  // Keep initialization owned even if no login arrives before shutdown.
  void passwordReady.catch(error => logger.error('[webui] Password initialization failed:', error))

  async function validateCookie(cookie: string | null) {
    revocations.checkAvailable()
    const token = extractSessionCookie(cookie)
    if (!token) return null
    const payload = await verifyJwt(token, secret)
    return payload && !revocations.isRevoked(token) ? payload : null
  }

  /**
   * Extract client IP.
   *
   * Forwarded headers are honoured only when the *direct peer* is itself in
   * `trustedProxies`. Trusting the header merely because the list is non-empty
   * let any client choose its own rate-limit key by sending `X-Forwarded-For`.
   */
  function getClientIp(req: Request): string {
    const socketIp = clientIpByRequest.get(req) ?? 'direct'
    if (!isTrustedProxy(socketIp, trustedProxies)) return socketIp
    return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      ?? req.headers.get('x-real-ip')
      ?? socketIp
  }

  /**
   * Reject oversized bodies before they are buffered. `node-adapter.ts` reads the
   * whole body into memory, so checking afterwards would already have paid the
   * cost this guards against.
   */
  const MAX_REQUEST_BODY_BYTES = 256 * 1024
  function bodyTooLarge(req: Request): boolean {
    const declared = req.headers.get('content-length')
    if (declared) {
      const length = Number(declared)
      return Number.isFinite(length) && length > MAX_REQUEST_BODY_BYTES
    }
    return false
  }

  async function fetch(req: Request): Promise<Response> {
    // Use a single peer decision for Secure cookies, public WS URL and IP budgets.
    if (!isTrustedProxy(clientIpByRequest.get(req) ?? '', trustedProxies)) {
      const headers = new Headers(req.headers)
      for (const name of ['forwarded', 'x-forwarded-proto', 'x-forwarded-host', 'x-forwarded-for', 'x-real-ip']) headers.delete(name)
      const peer = clientIpByRequest.get(req)
      req = new Request(req, { headers })
      if (peer) setRequestClientIp(req, peer)
    }
    const url = new URL(req.url)
    const path = url.pathname
    const useSecureCookies = shouldUseSecureCookies(req, secureCookies)

    // ── Health endpoint (no auth) ──
    if (path === '/health') {
      const health = getHealthCheck()
      return Response.json(health, {
        status: health.status === 'ok' ? 200 : 503,
      })
    }

    // ── Login page (no auth) ──
    if (path === '/login' || path === '/login/') {
      const loginFile = Bun.file(join(webuiDir, 'login.html'))
      if (await loginFile.exists()) {
        return new Response(loginFile, {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      return new Response('Login page not found', { status: 404 })
    }

    // ── Static assets that login page needs (no auth) ──
    if (path === '/favicon.ico' || path.startsWith('/login-assets/')) {
      return await staticAsset(req, webuiDir, path) ?? new Response('Not Found', { status: 404 })
    }

    // ── Auth endpoint ──
    if (path === '/api/auth' && req.method === 'POST') {
      revocations.checkAvailable()
      const passwordHash = await passwordReady
      const ip = getClientIp(req)

      if (bodyTooLarge(req)) {
        logger.warn(`[webui] Rejected oversized auth request from ${ip}`)
        return Response.json({ error: 'Request body too large' }, { status: 413 })
      }

      // Decide before hashing: a rejected attempt must not pay for argon2, and
      // must not consume budget either — only failures do that, below.
      if (!rateLimiter.canAttempt(ip)) {
        logger.warn(`[webui] Rate limited auth attempt from ${ip}`)
        return Response.json(
          { error: 'Too many attempts. Try again later.' },
          { status: 429 },
        )
      }

      let body: { password?: string }
      try {
        body = await req.json() as { password?: string }
      } catch {
        return Response.json({ error: 'Invalid request body' }, { status: 400 })
      }

      if (!body.password || typeof body.password !== 'string') {
        return Response.json({ error: 'Password is required' }, { status: 400 })
      }

      if (!await Bun.password.verify(body.password, passwordHash)) {
        rateLimiter.recordFailure(ip)
        logger.warn(`[webui] Failed auth attempt from ${ip}`)
        return Response.json({ error: 'Invalid credentials' }, { status: 401 })
      }

      // A correct password clears this client's failure record, so ordinary
      // reconnects can never accumulate toward the limit.
      rateLimiter.recordSuccess(ip)
      revocations.checkAvailable()
      const jwt = await createSessionToken(secret)
      logger.info(`[webui] Successful auth from ${ip}`)

      return Response.json({ ok: true }, {
        status: 200,
        headers: {
          'Set-Cookie': buildSessionCookie(jwt, useSecureCookies),
        },
      })
    }

    // ── Logout endpoint ──
    if (path === '/api/auth/logout' && req.method === 'POST') {
      // Revoke the session server-side so a replayed cookie cannot authenticate again
      // (the HttpOnly cookie clear alone would leave the JWT valid until expiry).
      const token = extractSessionCookie(req.headers.get('cookie'))
      if (token) {
        const payload = await verifyJwt(token, secret)
        if (payload) revocations.revoke(token, payload)
      }
      return new Response(null, {
        status: 204,
        headers: {
          'Set-Cookie': buildLogoutCookie(useSecureCookies),
        },
      })
    }

    // ── OAuth callback (no cookie auth — state param is CSRF protection) ──
    // Receives redirect from the relay (or directly from OAuth provider for MCP sources).
    // Completes the token exchange server-side and renders a success/error page.
    if (path === '/api/oauth/callback' && req.method === 'GET' && options.oauthCallbackDeps) {
      const code = url.searchParams.get('code')
      const state = url.searchParams.get('state')
      const error = url.searchParams.get('error')
      const errorDescription = url.searchParams.get('error_description')

      if (error) {
        const flow = state ? options.oauthCallbackDeps.flowStore.getByState(state) : null
        if (flow && state) options.oauthCallbackDeps.flowStore.remove(state)
        const errorMsg = errorDescription || error
        logger.warn(`[webui] OAuth callback error: ${errorMsg}`)
        return new Response(generateCallbackPage({ title: 'Authorization Failed', isSuccess: false, errorDetail: errorMsg }), {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }

      if (!code || !state) {
        return new Response(generateCallbackPage({ title: 'Authorization Failed', isSuccess: false, errorDetail: 'Missing code or state parameter' }), {
          status: 400,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }

      try {
        const { completeOAuthFlow } = await import('../handlers/rpc/oauth')
        const result = await completeOAuthFlow({
          code,
          state,
          flowStore: options.oauthCallbackDeps.flowStore,
          credManager: options.oauthCallbackDeps.credManager as any,
          sessionManager: options.oauthCallbackDeps.sessionManager,
          pushSourcesChanged: options.oauthCallbackDeps.pushSourcesChanged,
          logger,
          // No clientId/workspaceId — HTTP callback skips ownership checks (state is auth)
        })

        if (result.success) {
          return new Response(generateCallbackPage({ title: 'Authorization Successful', isSuccess: true }), {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        } else {
          return new Response(generateCallbackPage({ title: 'Authorization Failed', isSuccess: false, errorDetail: result.error }), {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          })
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Token exchange failed'
        logger.error(`[webui] OAuth callback failed: ${msg}`)
        return new Response(generateCallbackPage({ title: 'Authorization Failed', isSuccess: false, errorDetail: msg }), {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
    }

    // ── Config endpoint (requires session cookie) ──
    if (path === '/api/config' && req.method === 'GET') {
      const configSession = await validateCookie(req.headers.get('cookie'))
      if (!configSession) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }
      return Response.json({
        wsUrl: resolveWebSocketUrl(req, { publicWsUrl, wsProtocol, wsPort: typeof wsPort === 'function' ? wsPort() : wsPort }),
      })
    }

    // Return the default workspace ID so the webui can include it in the WS handshake
    if (path === '/api/config/workspaces' && req.method === 'GET') {
      const configSession = await validateCookie(req.headers.get('cookie'))
      if (!configSession) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
      }
      const { getActiveWorkspace, getWorkspaces } = await import('@phaneris/shared/config/storage')
      const linkedSlug = url.searchParams.get('ws')
      const linked = linkedSlug ? getWorkspaces().find(workspace => workspace.slug === linkedSlug) : undefined
      const active = linked ?? getActiveWorkspace()
      return Response.json({
        defaultWorkspaceId: active?.id ?? null,
      })
    }

    // ── Everything below requires a valid session cookie ──
    const cookieHeader = req.headers.get('cookie')
    const session = await validateCookie(cookieHeader)

    if (!session) {
      const accept = req.headers.get('accept') ?? ''
      if (accept.includes('text/html') || path === '/' || path === '') {
        return Response.redirect('/login', 302)
      }
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // ── Serve SPA static files ──
    if (path !== '/') {
      const response = await staticAsset(req, webuiDir, path)
      if (response) return response
    }

    // SPA fallback — serve index.html for all non-file routes
    const indexFile = Bun.file(join(webuiDir, 'index.html'))
    if (await indexFile.exists()) {
      return new Response(indexFile, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      })
    }

    return new Response('Not Found', { status: 404 })
  }

  return {
    fetch: async req => {
      try { return await fetch(req) } catch (error) {
        if (!(error instanceof AuthStorageFailure)) throw error
        logger.error('[webui] Cookie authentication unavailable:', error)
        return Response.json({ error: 'Authentication storage unavailable' }, { status: 503 })
      }
    },
    validateSessionCookie: async (cookie, request) => {
      if (!cookieOriginAllowed(request, allowedOrigins, trustedProxies ?? [])) return false
      try { return await validateCookie(cookie) !== null } catch (error) {
        logger.error('[webui] Cookie authentication unavailable:', error)
        return false
      }
    },
    dispose: () => { clearInterval(cleanupTimer); revocations.close() },
    setOAuthCallbackDeps: (deps: OAuthCallbackDeps) => {
      options.oauthCallbackDeps = deps
    },
  }
}

// ---------------------------------------------------------------------------
// Standalone server (backwards-compatible, uses Bun.serve)
// ---------------------------------------------------------------------------

export interface WebuiHttpServerOptions extends WebuiHandlerOptions {
  /** Port to bind on. Use 0 for an ephemeral port in tests. */
  port: number
}

export async function startWebuiHttpServer(
  options: WebuiHttpServerOptions,
): Promise<{ port: number, stop: () => void }> {
  const { port, logger, ...handlerOpts } = options
  const handler = createWebuiHandler({ ...handlerOpts, logger })

  const server = Bun.serve({
    port,
    fetch: (req, srv) => {
      // Stamp the real socket address so getClientIp can key the rate limiter per client
      // even when no proxy headers are trusted.
      const ip = srv.requestIP(req)
      if (ip) setRequestClientIp(req, ip.address)
      return handler.fetch(req)
    },
  })

  const boundPort = server.port ?? port
  logger.info(`[webui] Web UI server listening on http://0.0.0.0:${boundPort}`)

  return {
    port: boundPort,
    stop: () => {
      handler.dispose()
      server.stop()
    },
  }
}
