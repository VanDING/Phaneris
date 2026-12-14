/**
 * Guarded permission mode: the risk check seam (decision model, feature `guardedMode`).
 *
 * Guarded mode runs tool calls like Execute. When the host installs an active
 * check, a call that is not read-only (a Bash command outside the read-only
 * allowlist, an MCP mutation including session tools Explore blocks, a non-GET
 * API call) is described to it first; if the check reports a risk, the call
 * becomes an ordinary permission prompt. A file write outside the working
 * directory and the session's plans/data folders always prompts, without asking
 * the model. File writes inside the project run as in Execute.
 * Execute mode itself is never checked: it always runs without prompts.
 *
 * Tighten-only by construction: the check can turn an allow into a prompt,
 * never a block or prompt into an allow. Missing or failed risk checks require
 * confirmation; an unattended session blocks instead of waiting for a user. If the mode
 * changes while the check thinks, the call is re-decided under the new mode; if
 * the turn stops, it is blocked instead of raising a late prompt. Its prompts
 * carry no `remember` key, so "Always Allow" cannot whitelist them.
 */

import { COMPUTER_ACT } from '../backend/pi/constants.ts';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { getPermissionModeDiagnostics, resolveEffectivePermissionMode, isReadOnlyBashCommandWithConfig, shouldAllowToolInMode } from '../mode-manager.ts';
import { permissionsConfigCache, type PermissionsContext } from '../permissions-config.ts';
import { evaluateApiEndpointPolicy } from '../source-policy.ts';
import { runPreToolUseChecks, type PreToolUseCheckResult, type PreToolUseInput } from './pre-tool-use.ts';
import { browserEffectRequiresApproval, getBrowserToolEffect, isSessionBrowserTool } from '../browser-tool-effects.ts';

export type GuardedModeRisk = 'irreversible' | 'outside_workspace' | 'external';

/** A tool call described for the check. */
export interface GuardedModeCall {
  toolName: string;
  promptType: 'bash' | 'mcp_mutation' | 'api_mutation' | 'file_write';
  /** Prompt description if the call is escalated. */
  description: string;
  /** Bash command, or the tool name for MCP/API calls (what the prompt shows). */
  command: string;
  /** Tool arguments for MCP/API calls. */
  arguments?: Record<string, unknown>;
  workingDirectory?: string;
  /** Escalate without asking the model (a write outside the project is always worth a prompt). */
  alwaysAsk?: GuardedModeRisk;
}

/** Risks the check found. An empty list means no prompt. */
export interface GuardedModeVerdict {
  risks: GuardedModeRisk[];
}

/** Host check. `isActive` is synchronous so an off toggle costs the tool path nothing. */
export interface GuardedModeCheck {
  /** Observation only, after the host has selected the actual permission path. */
  applied?(call: GuardedModeCall, action: 'allow' | 'prompt' | 'discarded', unavailable: boolean): void;
  /** Feature on; checked on every call. */
  isActive(): boolean;
  /** An unattended session cannot authorize a guarded mutation. */
  canPrompt?(): boolean;
  /** Judge one call; `null` means no answer. `signal` aborts when the turn stops. */
  check(call: GuardedModeCall, signal?: AbortSignal): Promise<GuardedModeVerdict | null>;
}

export interface GuardedModeCheckOptions {
  /** The turn's abort signal: a stopped turn gets a block, never a late prompt. */
  signal?: AbortSignal;
}

const RISK_LABELS: Record<GuardedModeRisk, string> = {
  irreversible: 'hard to undo',
  outside_workspace: 'reaches outside the project',
  external: 'reaches other people or services',
};

const FILE_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

// Resolve existing ancestors too: a new file below a junction/symlink can still leave the project.
function physicalPath(path: string): string | null {
  let ancestor = resolve(path);
  const suffix: string[] = [];
  for (;;) {
    try { return join(realpathSync(ancestor), ...suffix); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return null;
      const parent = dirname(ancestor);
      if (parent === ancestor) return null;
      suffix.unshift(basename(ancestor));
      ancestor = parent;
    }
  }
}

function isInside(base: string | undefined, target: string): boolean {
  if (!base) return false;
  const physicalBase = physicalPath(base), physicalTarget = physicalPath(target);
  if (!physicalBase || !physicalTarget) return false;
  const rel = relative(physicalBase, physicalTarget);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Absolute target of a file write (`~` expanded, relative to the working directory). */
function writeTarget(input: Record<string, unknown>, workingDirectory: string): string | null {
  const raw = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : '';
  if (!raw.trim()) return null;
  const expanded = raw === '~' || raw.startsWith('~/') ? `${homedir()}${raw.slice(1)}` : raw;
  return resolve(workingDirectory, expanded);
}

/**
 * Describe a call for the check, or `null` when it is read-only (nothing to
 * check) or of a kind the check does not judge.
 */
export function getGuardedModeCall(
  toolName: string,
  input: Record<string, unknown>,
  ctx: Pick<PreToolUseInput, 'computer' | 'workspaceRootPath' | 'activeSourceSlugs' | 'plansFolderPath' | 'dataFolderPath' | 'workingDirectory'>,
): GuardedModeCall | null {
  const permissionsContext: PermissionsContext = { workspaceRootPath: ctx.workspaceRootPath, activeSourceSlugs: ctx.activeSourceSlugs };
  // Without a session working directory the agent runs in the workspace root.
  const workingDirectory = ctx.workingDirectory ?? ctx.workspaceRootPath;
  if (toolName === COMPUTER_ACT) {
    const {effect, role, foreground, description} = ctx.computer ?? {effect:'unknown', role:'unknown', foreground:false, description:'Computer Use'};
    return { toolName, promptType:'mcp_mutation', description, command: toolName, workingDirectory,
      arguments:{effect, role, foreground},
      alwaysAsk: ['external','clipboard','upload','import','drag'].includes(effect) ? 'external'
        : ['destructive','move'].includes(effect) ? 'irreversible'
        : ['admin','elevate','copy'].includes(effect) ? 'outside_workspace' : undefined };
  }
  const effect = getBrowserToolEffect(toolName, input);
  if (effect?.kind === 'invalid') return null;
  if (browserEffectRequiresApproval(effect)) return {
    toolName, promptType: 'mcp_mutation', description: effect!.description,
    command: `browser_tool ${effect!.command}`, workingDirectory,
    alwaysAsk: effect!.kind === 'clipboard_write' ? 'outside_workspace' : 'external',
  };

  if (FILE_WRITE_TOOLS.has(toolName)) {
    const target = writeTarget(input, workingDirectory);
    if (!target) return null;
    if (isInside(workingDirectory, target) || isInside(ctx.plansFolderPath, target) || isInside(ctx.dataFolderPath, target)) return null;
    return { toolName, promptType: 'file_write', description: `${toolName}: ${target}`, command: target, workingDirectory, alwaysAsk: 'outside_workspace' };
  }

  if (toolName === 'Bash') {
    const command = typeof input.command === 'string' ? input.command : '';
    if (!command.trim()) return null;
    if (isReadOnlyBashCommandWithConfig(command, permissionsConfigCache.getMergedConfig(permissionsContext))) return null;
    return { toolName, promptType: 'bash', description: `Execute: ${command}`, command, workingDirectory };
  }

  if (toolName.startsWith('mcp__')) {
    // Read-only by the same rules as Explore mode, including the workspace and source patterns
    // (built-in session tools too: pages, agent messages and the like are what Explore blocks).
    if (shouldAllowToolInMode(toolName, input, 'safe', { plansFolderPath: ctx.plansFolderPath, dataFolderPath: ctx.dataFolderPath, permissionsContext }).allowed) return null;
    const serverAndTool = toolName.replace('mcp__', '').replace(/__/g, '/');
    const automation = toolName === 'mcp__session__set_session_labels' ? ' (may trigger LabelAdd/LabelRemove automations)'
      : toolName === 'mcp__session__set_session_status' ? ' (may trigger SessionStatusChange automations)' : '';
    return { toolName, promptType: 'mcp_mutation', description: `MCP: ${serverAndTool}${automation}`, command: toolName, arguments: input, workingDirectory };
  }

  if (toolName.startsWith('api_')) {
    const method = ((input.method as string) || 'GET').toUpperCase();
    const path = input.path as string | undefined;
    const policy = evaluateApiEndpointPolicy(method, path, permissionsContext);
    if (policy.decision === 'allow') return null;
    return { toolName, promptType: 'api_mutation', description: `API: ${policy.description}`, command: policy.description, arguments: input, workingDirectory };
  }

  return null;
}

/** Tools the check can judge at all (cheap name check before anything else). */
function isGuardableTool(toolName: string): boolean {
  return toolName === 'Bash'
    || isSessionBrowserTool(toolName)
    || FILE_WRITE_TOOLS.has(toolName)
    || toolName.startsWith('mcp__')
    || toolName.startsWith('api_');
}

/**
 * Whether a pre-tool-use result goes to the check at all: an allow for a
 * guardable tool in Guarded mode. Missing checks also enter the fail-safe path. Synchronous, so call sites
 * skip `applyGuardedModeCheck` (and its await) entirely otherwise; Execute mode
 * never gets here.
 */
export function needsGuardedModeCheck(
  result: PreToolUseCheckResult,
  ctx: Pick<PreToolUseInput, 'sessionId' | 'toolName'>,
  _check: GuardedModeCheck | null | undefined,
): boolean {
  if ((result.type !== 'allow' && result.type !== 'modify') || !isGuardableTool(ctx.toolName)) return false;
  if (getPermissionModeDiagnostics(ctx.sessionId).permissionMode !== 'guarded') return false;
  return true;
}

/**
 * Consult the check for an allowed call in Guarded mode. Returns the original
 * result unless the check reports a risk, in which case the call becomes a
 * permission prompt. Never throws.
 */
export async function applyGuardedModeCheck(
  result: PreToolUseCheckResult,
  ctx: PreToolUseInput,
  check: GuardedModeCheck | null | undefined,
  options: GuardedModeCheckOptions = {},
): Promise<PreToolUseCheckResult> {
  if (!needsGuardedModeCheck(result, ctx, check)) return result;

  // Judge what the agent asked for: a rewrite (e.g. rtk) only changes how it runs.
  let call: GuardedModeCall | null;
  let classificationFailed = ctx.toolName === COMPUTER_ACT && (!ctx.computer || ctx.computer.effect === 'unknown');
  try {
    call = getGuardedModeCall(ctx.toolName, ctx.input, ctx);
  } catch {
    classificationFailed = true;
    call = { toolName: ctx.toolName, promptType: ctx.toolName === 'Bash' ? 'bash' : ctx.toolName.startsWith('api_') ? 'api_mutation' : FILE_WRITE_TOOLS.has(ctx.toolName) ? 'file_write' : 'mcp_mutation', description: ctx.toolName, command: ctx.toolName };
  }
  if (!call) return result;
  if (options.signal?.aborted) return { type: 'block', reason: 'The turn was stopped.' };
  if (resolveEffectivePermissionMode(getPermissionModeDiagnostics(ctx.sessionId).permissionMode) !== 'guarded') return runPreToolUseChecks(ctx);
  try {
    if (check?.canPrompt && !check.canPrompt()) return { type: 'block', reason: 'Guarded mode requires an attended session to authorize this action. Use Ask mode or review the action in an attended session.' };
  } catch {
    return { type: 'block', reason: 'Guarded mode could not determine whether confirmation is available.' };
  }

  let risks: GuardedModeRisk[] = [];
  let unavailable = classificationFailed;
  const noteApplied = (action: 'allow' | 'prompt' | 'discarded', failed: boolean) => {
    try { check?.applied?.(call, action, failed); } catch { /* Observation cannot change authority. */ }
  };
  if (call.alwaysAsk) {
    risks = [call.alwaysAsk];
  } else if (!classificationFailed) {
    try {
      const verdict = check?.isActive() ? await check.check(call, options.signal) : null;
      if (!Array.isArray(verdict?.risks) || verdict.risks.some(risk => typeof risk !== 'string' || !Object.hasOwn(RISK_LABELS, risk))) unavailable = true;
      else risks = verdict.risks;
    } catch {
      unavailable = true;
    }
  }

  // The turn stopped while the check thought: nothing should run, and a prompt now would be a ghost.
  if (options.signal?.aborted) { noteApplied('discarded', unavailable); return { type: 'block', reason: 'The turn was stopped.' }; }
  // The mode changed meanwhile: decide under the current mode instead of returning a Guarded-mode allow.
  if (resolveEffectivePermissionMode(getPermissionModeDiagnostics(ctx.sessionId).permissionMode) !== 'guarded') { noteApplied('discarded', unavailable); return runPreToolUseChecks(ctx); }
  if (risks.length === 0 && !unavailable) { noteApplied('allow', false); return result; }

  const reason = unavailable ? 'risk check unavailable; confirmation required' : risks.map(risk => RISK_LABELS[risk]).join(', ');
  ctx.onDebug?.(`Guarded mode: ${ctx.toolName} flagged (${reason})`);
  noteApplied('prompt', unavailable);
  return {
    type: 'prompt',
    promptType: call.promptType,
    description: `Guarded mode (${reason}) · ${call.description}`,
    command: call.command,
    modifiedInput: result.type === 'modify' ? result.input : undefined,
  };
}
