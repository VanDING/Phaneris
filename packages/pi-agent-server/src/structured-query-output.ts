import { createMcpResultSchema } from '@earendil-works/pi-mcp';
import { compile } from '@earendil-works/pi-schema';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';

/** The utility session may return the terminal tool call or JSON text. Both use
 * the caller's schema, with no coercion and no follow-up model request. */
export function createStructuredQueryOutput(schema: Record<string, unknown>) {
  const validator = compile(schema);
  const wrapped = schema.type !== 'object';
  // Pi relocates local JSON pointers when embedding a schema under structuredContent.
  const parameters = wrapped ? {
    type: 'object', properties: { structuredContent: (createMcpResultSchema(schema).properties as Record<string, unknown>).structuredContent },
    required: ['structuredContent'], additionalProperties: false,
  } : schema;
  let captured: string | undefined;
  let invalid: Error | undefined;
  function checked(value: unknown): string {
    const parsed = validator.validate(value);
    if (!parsed.ok) {
      const issue = parsed.errors[0];
      throw new Error(`Structured response failed validation at ${issue?.path || '/'} (${issue?.keyword || 'schema'})`);
    }
    return JSON.stringify(value);
  }
  const tool: ToolDefinition<Record<string, unknown>> = {
    name: 'submit_result', label: 'Submit result', description: 'Return the requested structured result and complete this query.',
    parameters, constrainedSampling: { type: 'json_schema', strict: 'prefer' },
    prepareArguments: args => {
      // The agent's general tool validator can coerce scalars. Check original model arguments first.
      try { checked(wrapped ? (args as { structuredContent?: unknown })?.structuredContent : args); }
      catch (error) { invalid = error instanceof Error ? error : new Error('Invalid structured output'); throw invalid; }
      return args;
    },
    execute: async (_id, args) => {
      captured = checked(wrapped ? (args as { structuredContent: unknown }).structuredContent : args);
      return { content: [], details: undefined, terminate: true };
    },
  };
  return { tool, finish(text: string) {
    if (invalid) throw invalid;
    if (captured !== undefined) return captured;
    const json = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1');
    let value: unknown;
    try { value = JSON.parse(json); } catch { throw new Error('Structured response did not contain valid JSON'); }
    return checked(value);
  } };
}
