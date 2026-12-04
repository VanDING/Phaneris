import { createMcpToolName } from '@earendil-works/pi-mcp'

/** Stable host key used by saved approval rules, Pages grants and durable events. */
export function proxyToolName(slug: string, toolName: string, collision = false): string {
  const legacy = `mcp__${slug}__${toolName}`.replace(/[^a-zA-Z0-9_-]/g, '_')
  return collision ? legacy + createMcpToolName(slug, toolName, () => true).slice(-9) : legacy
}
