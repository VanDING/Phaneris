import { mkdirSync } from 'node:fs';
import { DefaultResourceLoader, createCodemodeExtension, type ToolDefinition } from '@earendil-works/pi-coding-agent';
import { createPhanerisToolSearch } from './tool-discovery.ts';
import { registerNativeLifecycle, type ObserveLifecycle } from './native-lifecycle-observation.ts';
import { createPhanerisSettingsManager } from './session-settings.ts';
import type { SettingsManager, ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { getCurrentSystemMessage } from '@earendil-works/pi-ai';
import { completeToolResultContext } from './canonical-model-context.ts';

/**
 * Current Phaneris system prompt for the active session.
 * Updated per prompt message; read by the loader override and the
 * before_agent_start extension hook on every turn and rebuild.
 */
let currentPhanerisPrompt = '';
let currentTaskInstructions: string[] = [];
export function setPhanerisTaskInstructions(instructions: string | string[]): void { currentTaskInstructions = (Array.isArray(instructions) ? instructions : [instructions]).filter(Boolean); }

type ProductTool = { name: string; sourceSlug?: string; availability?: { status: string; reason?: string }; namespace?: { name: string; instructions?: string } };
const usedTools = new Set<string>();
let liveSections: Record<string, string | null> = {};
export function currentCapabilitySections() { return liveSections; }
let selectedFamilies = new Set<string>();

export function setPhanerisSystemPrompt(prompt: string, families: readonly string[] = []): void {
  currentPhanerisPrompt = prompt;
  selectedFamilies = new Set(families);
  usedTools.clear();
  liveSections = {};
}

/** Catalog visibility alone never opts a session into a complete workflow.
 * Null deltas explicitly retract prior guidance after a tool or scope change. */
export function capabilitySections(tools: readonly ProductTool[], declared: ReadonlySet<string>,
  selected: ReadonlySet<string>, used: ReadonlySet<string>, review = false,
  previous: Record<string, string | null> = {}): Record<string, string | null> {
  const sections: Record<string, string | null> = {};
  // A disabled family can disappear from the catalog altogether. Retract
  // just our own SDK sections, even across a transcript restore.
  for (const key of Object.keys(previous)) if (key.startsWith('phaneris-capability:')) sections[key] = null;
  for (const tool of tools) {
    if (tool.sourceSlug || !tool.name.startsWith('mcp__session__') || !tool.namespace?.instructions) continue;
    const key = `phaneris-capability:${tool.namespace.name}`;
    sections[key] ??= null;
    if (review || !declared.has(tool.name) || (tool.availability && tool.availability.status !== 'ready')) continue;
    if (selected.has(tool.namespace.name.replace(/^phaneris:/, '')) || used.has(tool.name)) {
      sections[key] = tool.namespace.instructions;
    }
  }
  sections['phaneris-orchestration'] = !review && declared.has('codemode')
    ? 'Use codemode to batch or filter results. Every nested call requires host permission. structuredContent preserves MCP data. Never replay a script after partial effects. The models global is disabled.'
    : null;
  return sections;
}

/**
 * Stable product prompt. Main requests additionally carry SDK cwd facts and
 * active capability sections; actual request diagnostics replay the transcript.
 */
export function getPhanerisSystemPrompt(): string {
  return currentPhanerisPrompt;
}

/**
 * Create the SDK resource loader for a Phaneris session.
 *
 * Replaces the private-field stamping in the deleted override module:
 * - `systemPromptOverride` survives `_rebuildSystemPrompt` (tool changes) —
 *   resource-loader.js applies it on every reload/build.
 * - The inline extension re-supplies public prompt options for each run.
 *   Main sessions use structured customPrompt, utility sessions force their
 *   independent captured prompt. No SDK private state is modified.
 *
 * Phaneris manages context files/skills/prompts/themes itself — disable SDK
 * discovery so nothing foreign leaks into the prompt.
 *
 * `getPrompt` scopes the prompt source to this loader (ephemeral sessions pass
 * a closure over their captured prompt so they can never overwrite or read the
 * main session's module-level prompt); default reads the module-level prompt.
 */
export async function createPhanerisResourceLoader(options: {
  cwd: string;
  agentDir: string;
  settingsManager?: SettingsManager;
  /** Prompt source for this loader; defaults to the module-level current Phaneris prompt. */
  getPrompt?: () => string;
  observeLifecycle?: ObserveLifecycle;
  installSourceTools?: (pi: ExtensionAPI) => void;
  installCompaction?: (pi: ExtensionAPI) => void;
  /** Main sessions only. Ephemeral utility queries never get orchestration tools. */
  wrapOrchestrationTool?: (tool: ToolDefinition<any, any>) => ToolDefinition<any, any>;
  gateToolCall?: (toolName: string, input: Record<string, unknown>, toolCallId: string) => Promise<void>;
  productTools?: () => readonly ProductTool[];
  privateReview?: () => boolean;
  isAssistant?: () => boolean;
}): Promise<DefaultResourceLoader> {
  mkdirSync(options.agentDir, { recursive: true });
  const getPrompt = options.getPrompt ?? (() => currentPhanerisPrompt);
  const loader = new DefaultResourceLoader({
    cwd: options.cwd,
    agentDir: options.agentDir,
    settingsManager: options.settingsManager ?? createPhanerisSettingsManager('ephemeral'),
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    systemPromptOverride: () => getPrompt() || undefined,
    appendSystemPromptOverride: () => [],
    extensionFactories: [
      ...(options.wrapOrchestrationTool ? [
        { name: 'phaneris-codemode', factory: (pi: Parameters<ReturnType<typeof createCodemodeExtension>>[0]) => {
          createCodemodeExtension({ models: false })({ ...pi, registerTool: tool => pi.registerTool(options.wrapOrchestrationTool!(tool)) });
        } },
        { name: 'phaneris-tool-search', factory: (pi: ExtensionAPI) => {
          type ProductTools = ReturnType<NonNullable<typeof options.productTools>>;
          let previous: ProductTools | undefined;
          const byName = new Map<string, ProductTools[number]>();
          pi.registerTool(options.wrapOrchestrationTool!(createPhanerisToolSearch(pi, name => {
            const definitions = options.productTools?.();
            if (previous !== definitions) {
              byName.clear();
              for (const tool of definitions ?? []) if (!byName.has(tool.name)) byName.set(tool.name, tool);
              previous = definitions;
            }
            return byName.get(name)?.availability;
          }, name => usedTools.add(name))));
        } },
      ] : []),
      {
        name: 'phaneris-system-prompt',
        factory: (pi) => {
          options.installSourceTools?.(pi);
          options.installCompaction?.(pi);
          if (options.observeLifecycle) registerNativeLifecycle(pi, options.observeLifecycle);
          pi.on('context_with_system', event => {
            const system = options.wrapOrchestrationTool ? getCurrentSystemMessage(event.messages) : undefined;
            const declared = new Set(system?.toolsAdded?.map(tool => tool.name) ?? []);
            const sections = options.wrapOrchestrationTool
              ? capabilitySections(options.productTools?.() ?? [], declared, selectedFamilies, usedTools,
                options.privateReview?.(), system?.sections)
              : {};
            const messages = [...event.messages];
            if (options.wrapOrchestrationTool) liveSections = sections;
            if (Object.keys(sections).length) messages.push({ role: 'system' as const, content: '', sections, timestamp: 0 });
            // Place metadata before the user's request. Never make an old receipt
            // or a quoted excerpt look like a new instruction after a tool result.
            let position = messages.length;
            if (options.isAssistant?.()) {
              for (let i = messages.length - 1; i >= 0; i--) {
                if (messages[i]?.role === 'user') { position = i; break; }
              }
            }
            if (options.wrapOrchestrationTool) for (const instruction of currentTaskInstructions) {
              if (!event.messages.some(message => 'content' in message && JSON.stringify(message.content).includes(JSON.stringify(instruction).slice(1, -1))))
                messages.splice(position++, 0, { role: 'user', content: instruction, timestamp: 0 });
            }
            return { messages: options.wrapOrchestrationTool ? completeToolResultContext(messages) : messages };
          });
          if (options.gateToolCall) pi.on('tool_call', async event => {
            try {
              await options.gateToolCall!(event.toolName, event.input, event.toolCallId);
              if (event.toolName.startsWith('mcp__session__')) usedTools.add(event.toolName);
            }
            catch (error) { return { block: true, reason: error instanceof Error ? error.message : String(error) }; }
          });
          pi.on('before_agent_start', event => {
            const prompt = getPrompt();
            if (!prompt) return {};
            if (!options.wrapOrchestrationTool) return { systemPrompt: prompt };
            // A forced opaque prompt discards request-time sections.
            // Public structured options preserve our custom identity and dynamic
            // capability guidance without inheriting Pi's default coding rules.
            event.systemPromptOptions.forceSystemPrompt = undefined;
            event.systemPromptOptions.customPrompt = prompt;
            event.systemPromptOptions.contextFiles = [];
            event.systemPromptOptions.skills = [];
            event.systemPromptOptions.appendSystemPrompt = '';
            return {};
          });
        },
      },
    ],
  });
  await loader.reload();
  return loader;
}
