import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent';
import { isMcpInputSchemaDeclarable } from '@earendil-works/pi-mcp';
import type { PiProxyToolDefinition } from '@phaneris/shared/agent/backend/pi/protocol';

export interface ProxyToolDefinitionLike {
  name: string;
  description: string;
  inputSchema: unknown;
}

/** Keep the original input schema for nested calls, including its exact property names. */
export function applyProxyDeclarationPolicy(tool: PiProxyToolDefinition): PiProxyToolDefinition {
  if (tool.exposure === 'hidden' || isMcpInputSchemaDeclarable(tool.inputSchema)) return tool;
  if (tool.exposure === 'model-only' || tool.availability?.status === 'unsupported') {
    return { ...tool, exposure: 'hidden' };
  }
  return { ...tool, exposure: 'codemode', availability: {
    status: 'codemode_only', reason: 'Call this tool through codemode. Its input property names cannot be declared directly to the model.',
  } };
}

/**
 * Tool definitions are generated deterministically by the session registry and
 * MCP pool. A structural comparison lets the subprocess ignore identical
 * per-message syncs while still detecting schema/description changes.
 */
export function proxyToolDefinitionsChanged(
  current: readonly ProxyToolDefinitionLike[],
  next: readonly ProxyToolDefinitionLike[],
): boolean {
  return JSON.stringify(current) !== JSON.stringify(next);
}

/** Pi refreshes the live session registry on registerTool. Hidden entries are also
 * unavailable to codemode, including calls from a previous tool_search result. */
export function liveSourceTools(pi: Pick<ExtensionAPI, 'registerTool'>, build: (def: PiProxyToolDefinition) => ToolDefinition<any, any>) {
  let installed = new Map<string, PiProxyToolDefinition>();
  return (definitions: PiProxyToolDefinition[]) => {
    const next = new Map(definitions.filter(def => def.sourceSlug).map(def => [def.name, def]));
    for (const [name, def] of installed) {
      if (!next.has(name)) pi.registerTool({ ...build(def), exposure: 'hidden', execute: async () => { throw new Error(`Source tool ${name} was withdrawn`); } });
    }
    for (const [name, def] of next) {
      const previous = installed.get(name);
      if (!previous || proxyToolDefinitionsChanged([previous], [def])) pi.registerTool(build(def));
    }
    installed = next;
  };
}
