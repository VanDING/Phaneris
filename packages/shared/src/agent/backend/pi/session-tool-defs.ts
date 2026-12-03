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
import { isDecisionFeatureActive } from '../../../decisions/resolve.ts';
import { getCapabilityPromptSections } from '../../../prompts/system.ts';
import { isResidentAssistantToolAllowed, legacyDelegationTool, residentCoordinationMode } from '../../resident-role.ts';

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
  }).filter(def => role === 'resident_assistant'
    ? isResidentAssistantToolAllowed(role, def.name)
    : !def.name.startsWith('mcp__session__assistant_')).map(def => {
    const family = def.namespace?.name.replace('phaneris:', '');
    const ids = family === 'resources' ? ['resources', 'automations'] : family === 'data' ? ['deliverables'] : [family];
    const instructions = guidance.filter(s => ids.includes(s.id)).map(s => s.content).join('');
    const residentAuth = role === 'resident_assistant'
      && /^mcp__session__source_(?:(?:\w+_)?oauth_trigger|credential_prompt)$/.test(def.name);
    const compatibility = role === 'resident_assistant' && residentCoordinationMode() === 'active' && legacyDelegationTool(def.name);
    return { ...def, ...(residentAuth ? { exposure: 'direct' as const } : compatibility ? { exposure: 'deferred' as const } : {}),
      ...(def.namespace ? { namespace: { ...def.namespace, ...(instructions ? { instructions } : {}) } } : {}) };
  });
}
