import { buildAssistantContract } from './assistant-contract.ts';
import { buildInteractionGuidance, buildOperationalCapabilityGuidance } from './capability-guidance.ts';

/** Product facts are captured once by the host, outside pure prompt modules. */
export interface AssistantPromptFacts {
  workspacePath: string;
  backendName: string;
  platform: string;
  browserTools: boolean;
  managedConfiguration: boolean;
  developerFeedback: boolean;
  decideTool: boolean;
  docs: typeof import('../docs/index.ts').DOC_REFS;
  permissionModes: typeof import('../agent/mode-types.ts').PERMISSION_MODE_CONFIG;
  /** Diagnostic/export path only: retain the complete workflow corpus for comparison. */
  includeAllCapabilityGuidance?: boolean;
}

/** Exact content and provenance; headings inside injected text are never reparsed. */
export interface PromptSection {
  id: string;
  source: string;
  content: string;
}

export interface CompiledSystemPrompt {
  text: string;
  sections: PromptSection[];
}

/** Order is explicit and stable. No heuristic provider overlay or new default activation. */
export function buildAssistantPromptModules(facts: AssistantPromptFacts): PromptSection[] {
  return [
    ...buildAssistantContract(facts),
    ...buildInteractionGuidance(facts),
    { id: 'resource-contract', source: 'product-contract', content: '\nUse selected skills only (project > workspace > global). globs and alwaysAllow grant neither activation nor permission. Use live source and authentication state. Preparation and tool discovery do not grant authorization.\n' },
    { id: 'capability-discovery', source: 'product-contract', content: `\nUse ready tools directly. For other capabilities, tool_search accepts a name, namespace or purpose. Empty query lists without activation. For complex formats and configuration use the relevant guide in ${facts.docs.docsDir}. Repository changes follow project rules. User file deliverables use a managed Artifact draft, inspection and submission for user review.\n` },
    ...(facts.includeAllCapabilityGuidance ? buildOperationalCapabilityGuidance(facts) : []),
  ];
}
