/**
 * Pi Backend Constants
 *
 * Shared constants used by the Pi agent and its event adapter.
 * Extracted here to avoid circular imports between pi-agent.ts and event-adapter.ts.
 */

import type { ThinkingLevel as PiThinkingLevel } from '@earendil-works/pi-agent-core';
import type { ThinkingLevel } from '../../thinking-levels.ts';

// Only wire names belong in the subprocess. Grants and validators stay in the host.
export const COMPUTER_OBSERVE = 'mcp__session__computer_observe';
export const COMPUTER_ACT = 'mcp__session__computer_act';
export const isDesktopTool = (name: string) => name === COMPUTER_OBSERVE || name === COMPUTER_ACT;

/**
 * Map Craft's {@link ThinkingLevel} to Pi's `ThinkingLevel`.
 * All levels pass through 1:1 — Pi clamps per model internally
 * (`clampThinkingLevel` in pi-ai), so `max` degrades to the model's
 * ceiling on models without native max support (e.g. GPT-5.6 and GPT-6
 * accept it natively, older GPT-5.x fall back to xhigh).
 */
export const THINKING_TO_PI: Record<ThinkingLevel, PiThinkingLevel> = {
  off: 'off',
  minimal: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'max',
};

/**
 * Map Pi SDK lowercase tool names to PascalCase names used by our permission system.
 * Pi's built-in tools use lowercase names (e.g., 'read', 'bash') but
 * ALWAYS_ALLOWED_TOOLS and shouldAllowToolInMode expect PascalCase (e.g., 'Read', 'Bash').
 *
 * Used by PiAgent (permission enforcement) and PiEventAdapter (tool name normalization).
 */
export const PI_TOOL_NAME_MAP: Record<string, string> = {
  bash: 'Bash',
  // Use the existing terminal permission/UI pipeline for Pi's native Windows shell.
  powershell: 'Bash',
  read: 'Read',
  write: 'Write',
  edit: 'Edit',
  grep: 'Grep',
  find: 'Find',
  ls: 'Ls',
  // Additional mappings for possible tool names
  multi_edit: 'MultiEdit',
  web_fetch: 'WebFetch',
  web_search: 'WebSearch',
  mcp__session__web_search: 'WebSearch',
  mcp__session__web_fetch: 'WebFetch',
  notebook_edit: 'NotebookEdit',
  glob: 'Glob',
  task: 'Task',
};
