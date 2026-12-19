import { loadWorkspaceConfig } from './storage'
import type { AssistantMemoryPolicy } from './types'

export interface AssistantMemoryPolicyStatus extends AssistantMemoryPolicy {
  configured: boolean
  valid: boolean
  reason: 'configuration_unavailable' | 'workspace_mismatch' | 'invalid_policy' | 'unconfigured' | 'disabled' | 'enabled'
}

export function parseAssistantMemoryPolicy(value: unknown): AssistantMemoryPolicy {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid assistant memory policy configuration')
  const policy = value as Record<string, unknown>
  if (policy.version !== 1 || typeof policy.use !== 'boolean'
    || Object.keys(policy).some(key => !['version', 'use'].includes(key))) throw new Error('Invalid assistant memory policy configuration')
  return { version: 1, use: policy.use }
}

/** An invalid configuration cannot enable automatic project context. */
export function readAssistantMemoryPolicy(workspace: { id: string; rootPath: string }): AssistantMemoryPolicyStatus {
  const config = loadWorkspaceConfig(workspace.rootPath)
  if (!config) return { version: 1, use: false, configured: false, valid: false, reason: 'configuration_unavailable' }
  if (config.id !== workspace.id) return { version: 1, use: false, configured: false, valid: false, reason: 'workspace_mismatch' }
  if (config.assistantMemory === undefined) return { version: 1, use: true, configured: false, valid: true, reason: 'unconfigured' }
  try {
    const policy = parseAssistantMemoryPolicy(config.assistantMemory)
    return { ...policy, configured: true, valid: true, reason: policy.use ? 'enabled' : 'disabled' }
  } catch { return { version: 1, use: false, configured: true, valid: false, reason: 'invalid_policy' } }
}
