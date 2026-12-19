/**
 * Normalize canonical browser tool names (`browser_tool`) with optional namespaces.
 */
export function normalizeCanonicalBrowserToolName(toolName: string): 'browser_tool' | null {
  const normalized = toolName.trim();
  if (!normalized) return null;

  // Accept direct and namespaced canonical forms, e.g.:
  // - browser_tool
  // - mcp__session__browser_tool
  // - mcp__workspace__browser_tool
  return /(?:^|__)browser_tool$/i.test(normalized) ? 'browser_tool' : null;
}
/**
 * True when a tool name is the canonical browser tool (with optional namespace prefix).
 */
export function isCanonicalBrowserToolName(toolName: string): boolean {
  return normalizeCanonicalBrowserToolName(toolName) === 'browser_tool';
}
