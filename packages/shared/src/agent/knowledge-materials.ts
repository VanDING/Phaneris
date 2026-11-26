import { createHash } from 'node:crypto'
import { loadSource, isSourceUsable } from '../sources/index'
import { loadSourcePermissionsConfig } from './permissions-config'
import { canonicalJson } from '../durable-runtime/identity'
import type { KnowledgeMaterialReference } from '@phaneris/core/types'
import { SOURCE_RESOURCE_READ_TOOL, verifiedReadEnvelope } from '../durable-runtime/source-resource-read.ts'

/** Called only with committed T2 outcomes and their Host-attributed operation/arguments. */
export function knowledgeFromToolOutcome(name: string, args: Record<string, unknown>, result: unknown): KnowledgeMaterialReference[] {
  const slug = name === SOURCE_RESOURCE_READ_TOOL && typeof args.sourceSlug === 'string' ? args.sourceSlug : name.match(/^mcp__([a-z0-9-]+)__/i)?.[1]
  if (!slug || slug === 'session') return []
  const reference = verifiedReadEnvelope(slug, result)
  return reference ? [{ sourceSlug: slug, version: reference.sourceVersion }] : []
}

/** Connection/policy identity only. Never exposes credentials or invents a remote document revision. */
export function knowledgeSourceVersion(root: string, slug: string): string {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error('Invalid knowledge source identity')
  const source = loadSource(root, slug)
  if (!source || !isSourceUsable(source)) throw new Error('Knowledge source is unavailable, disabled or unauthenticated; this is not a no-match result')
  const { id, type, provider, enabled, isAuthenticated, mcp, api, local, pluginRoot } = source.config
  return createHash('sha256').update(canonicalJson({ id, type, provider, enabled, isAuthenticated, mcp, api, local, pluginRoot,
    permissions: loadSourcePermissionsConfig(root, slug) })).digest('hex')
}

export function knowledgeReadReference(input: { sourceSlug: string; sourceVersion: string; content: string; title: string; uri?: string }) {
  return { sourceSlug: input.sourceSlug, sourceVersion: input.sourceVersion, title: input.title, uri: input.uri ?? null, readAt: Date.now(),
    resultHash: createHash('sha256').update(input.content).digest('hex'), freshness: 'observed_snapshot' as const,
    versionScope: 'Returned representation only; re-read the original source to verify remote updates.',
    coverage: 'This result only; linked documents and omitted content have not been read.' }
}
