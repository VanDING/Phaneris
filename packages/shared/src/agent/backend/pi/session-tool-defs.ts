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
import { DOC_REFS } from '../../../docs/index.ts';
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
      // Describe only operations present in this particular declaration. The host
      // still validates the live grant for every invocation.
      const actions = (properties.action as { enum?: string[] } | undefined)?.enum ?? [];
      const description = [
        def.description,
        def.name === OBSERVE && `See ${DOC_REFS.computerUse} for scope and recovery. Only exposed actions are available.`,
        def.name === OBSERVE && 'For a text-only comparison pass targets (2–4 distinct listed aliases), optionally query, no other fields. Observe one target again before acting. For a repeat single-window read pass changesOnly:true with target alone for new or changed rows since the last complete observation. An empty diff is not proof of success. Omit changesOnly for all controls.',
        properties.screenshot && 'screenshot:true includes window geometry when available.',
        properties.selectedFiles && 'Use target with selectedFiles:true on Explorer for temporary file refs, or refs from list:true.',
        actions.includes('launch') && 'Use launch only for a listed application the user requested.',
        properties.point && 'click accepts point. For drag use from and to. Coordinates are fractional [x,y] in the window image.',
        actions.includes('drag_to') && 'For drag_to take the destination screenshot first, then the source. Use source observationId, ref e0 and from, plus destination alias, destinationObservationId and to. Both ends must be visible. Coordinates are [x,y] fractions of each window image.',
        actions.includes('drop_files') && 'For drop_files observe the destination screenshot, use e0, files (f refs), to and intent copy/move/import/upload. Verify transfers independently.',
        actions.includes('elevate') && 'For an explicitly selected administrator window use elevate once on e0 if requested. Only the user can answer Windows UAC. Never retry a denial.',
      ].filter(Boolean).join(' ');
      return { ...def, description, exposure: 'model-only' as const, namespace: undefined };
    });
}

export type SessionToolProxyDef = JsonSchemaToolDef;

export { SESSION_TOOL_NAMES };

export function getSessionToolProxyDefs(workspaceRootPath?: string, role?: string): SessionToolProxyDef[] {
  const guidance = role === 'resident_assistant' || role === 'mini' ? [] : getCapabilityPromptSections(workspaceRootPath);
  return getToolDefsAsJsonSchema({
    prefix: 'mcp__session__',
    includeDeveloperFeedback: FEATURE_FLAGS.developerFeedback,
    // Keep the proxy and session-scoped tool declarations aligned. Advertise `decide`
    // only while the decision layer is on.
    includeDecide: isDecisionFeatureActive('decideTool'),
  }).filter(def => !def.name.startsWith('mcp__session__computer_')).filter(def => role === 'resident_assistant'
    ? isResidentAssistantToolAllowed(role, def.name)
    : !def.name.startsWith('mcp__session__assistant_')).map(def => {
    const family = def.namespace?.name.replace('phaneris:', '');
    const ids = family === 'resources' ? ['resources', 'automations']
      : family === 'core' && !def.name.endsWith('__browser_tool') ? [] : [family];
    const instructions = guidance.filter(s => ids.includes(s.id)).map(s => s.content).join('');
    const residentAuth = role === 'resident_assistant'
      && /^mcp__session__source_(?:(?:\w+_)?oauth_trigger|credential_prompt)$/.test(def.name);
    const deferred = role === 'resident_assistant' && isDeferredResidentTaskTool(def.name);
    // Keep the complete catalog discoverable without publishing unrelated
    // workflows while the user is editing one configuration object.
    if (role === 'mini' && def.exposure !== 'hidden') {
      const direct = ['SubmitPlan', 'ask_user', 'config_validate', 'skill_validate', 'source_test', 'update_user_preferences'];
      return { ...def, exposure: direct.includes(def.name.slice('mcp__session__'.length)) ? 'direct' as const : 'deferred' as const };
    }
    return { ...def, ...(residentAuth ? { exposure: 'direct' as const } : deferred ? { exposure: 'deferred' as const } : {}),
      ...(def.namespace ? { namespace: { ...def.namespace, ...(instructions ? { instructions } : {}) } } : {}) };
  });
}
