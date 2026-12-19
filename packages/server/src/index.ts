#!/usr/bin/env bun
/**
 * @phaneris/server — standalone headless Phaneris server.
 *
 * Usage:
 *   PHANERIS_SERVER_TOKEN=<secret> bun run packages/server/src/index.ts
 *
 * Environment:
 *   PHANERIS_SERVER_TOKEN         — required bearer token for client auth
 *   PHANERIS_RPC_HOST             — bind address (default: 127.0.0.1)
 *   PHANERIS_RPC_PORT             — bind port (default: 9100)
 *   PHANERIS_RPC_TLS_CERT         — path to PEM certificate file (enables TLS/wss)
 *   PHANERIS_RPC_TLS_KEY          — path to PEM private key file (required with cert)
 *   PHANERIS_RPC_TLS_CA           — path to PEM CA chain file (optional)
 *   PHANERIS_APP_ROOT             — app root path (default: cwd)
 *   PHANERIS_RESOURCES_PATH       — resources path (default: cwd/resources)
 *   PHANERIS_IS_PACKAGED          — 'true' for production (default: false)
 *   PHANERIS_VERSION              — app version (default: 0.0.0-dev)
 *   PHANERIS_DEBUG                — 'true' for debug logging
 *   PHANERIS_WEBUI_DIR            — path to built web UI assets (enables web UI on RPC port)
 *   PHANERIS_WEBUI_PASSWORD       — optional shorter password for web login (falls back to PHANERIS_SERVER_TOKEN)
 *   PHANERIS_WEBUI_SECURE_COOKIE  — optional true/false override for the session cookie Secure flag
 *   PHANERIS_WEBUI_WS_URL         — optional browser-facing ws:// or wss:// URL returned by /api/config
 *   PHANERIS_WEBUI_ALLOWED_ORIGINS — comma-separated exact HTTP(S) page origins for cookie WS
 *   PHANERIS_TRUSTED_PROXIES      — comma-separated exact direct-peer proxy IPs (no CIDR)
 *   PHANERIS_MESSAGING_WA_WORKER  — absolute path to worker.cjs (default: packages/messaging-whatsapp-worker/dist/worker.cjs)
 *   PHANERIS_MESSAGING_NODE_BIN   — Node binary used to spawn the WhatsApp worker (default: node)
 */

import { join } from 'node:path'
import { assertProductionRuntimeResources } from './distribution-resources'

// Check the packaged assets before loading the server and its native dependencies.
if (process.env.PHANERIS_IS_PACKAGED === 'true') {
  const root = process.env.PHANERIS_BUNDLED_ASSETS_ROOT ?? join(import.meta.dir, '..', '..', '..')
  assertProductionRuntimeResources(process.env.PHANERIS_RESOURCES_PATH ?? join(root, 'resources'),
    root, process.env.PHANERIS_MESSAGING_WA_WORKER)
}

await import('./host.js')
