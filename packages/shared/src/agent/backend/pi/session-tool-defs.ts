/**
 * Pi Session Tool Proxy Definitions
 *
 * Thin wrapper around the canonical tool definitions in @phaneris/session-tools-core.
 * Adds the `mcp__session__` prefix that the Pi SDK expects.
 */

import {
  getToolDefsAsJsonSchema,
  SESSION_TOOL_NAMES,
  type JsonSchemaToolDef,
} from '@phaneris/session-tools-core';
import { FEATURE_FLAGS } from '../../../feature-flags.ts';
import { ACT, OBSERVE, type ComputerGrant } from '../../computer-use.ts';
import type { PiProxyToolDefinition } from './protocol.ts';
import { isDecisionFeatureActive } from '../../../decisions/resolve.ts';
import { getCapabilityPromptSections } from '../../../prompts/system.ts';
import { isResidentAssistantToolAllowed, isDeferredResidentTaskTool } from '../../resident-role.ts';

export function computerToolDefs(grant?: ComputerGrant): PiProxyToolDefinition[] {
  if (!grant) return [];
  return getToolDefsAsJsonSchema({ prefix: 'mcp__session__' })
    .filter(def => def.name === OBSERVE || (grant.write && def.name === ACT))
    .map(def => {
      const properties = def.inputSchema.properties as Record<string,unknown>;
      if (!grant.vision && def.name === OBSERVE) delete properties.screenshot;
      if ((!grant.vision || !grant.write) && def.name === OBSERVE) delete properties.selectedFiles;
      if (def.name === ACT) {
        const action = properties.action as { enum: string[] };
        if (!grant.elevated) action.enum = action.enum.filter(name => name !== 'elevate');
        if (!grant.desktop) action.enum = action.enum.filter(name => name !== 'launch');
        if (!grant.desktop || !grant.vision) {
          action.enum = action.enum.filter(name => name !== 'drag');
          delete properties.point;
        }
        if (!grant.vision) {
          action.enum = action.enum.filter(name => !['drag_to', 'drop_files'].includes(name));
          for (const key of ['from','to','destination','destinationObservationId','files','intent']) delete properties[key];
        }
      }
      return { ...def, exposure: 'model-only' as const, namespace: undefined };
    });
}

export type SessionToolProxyDef = JsonSchemaToolDef;

export { SESSION_TOOL_NAMES };

export function getSessionToolProxyDefs(workspaceRootPath?: string, role?: string): SessionToolProxyDef[] {
  const guidance = role === 'resident_assistant' ? [] : getCapabilityPromptSections(workspaceRootPath);
  return getToolDefsAsJsonSchema({
    prefix: 'mcp__session__',
    includeDeveloperFeedback: FEATURE_FLAGS.developerFeedback,
    // Same gate as the Claude path (session-scoped-tools.ts): advertise `decide`
    // only while the decision layer is on.
    includeDecide: isDecisionFeatureActive('decideTool'),
  }).filter(def => !def.name.startsWith('mcp__session__computer_')).filter(def => role === 'resident_assistant'
    ? isResidentAssistantToolAllowed(role, def.name)
    : !def.name.startsWith('mcp__session__assistant_')).map(def => {
    const family = def.namespace?.name.replace('phaneris:', '');
    const ids = family === 'resources' ? ['resources', 'automations'] : family === 'data' ? ['deliverables'] : [family];
    const instructions = guidance.filter(s => ids.includes(s.id)).map(s => s.content).join('');
    const residentAuth = role === 'resident_assistant'
      && /^mcp__session__source_(?:(?:\w+_)?oauth_trigger|credential_prompt)$/.test(def.name);
    const deferred = role === 'resident_assistant' && isDeferredResidentTaskTool(def.name);
    return { ...def, ...(residentAuth ? { exposure: 'direct' as const } : deferred ? { exposure: 'deferred' as const } : {}),
      ...(def.namespace ? { namespace: { ...def.namespace, ...(instructions ? { instructions } : {}) } } : {}) };
  });
}
