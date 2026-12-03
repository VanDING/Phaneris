import { createModels, InMemoryCredentialStore, type ClassifierContext } from '@earendil-works/pi-ai';
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go';
import { opencodeProvider } from '@earendil-works/pi-ai/providers/opencode';
import { basetenProvider } from '@earendil-works/pi-ai/providers/baseten';
import { DecisionError, type DecisionQuestion, type DecisionState } from './types.ts';

const registry = createModels({ credentials: new InMemoryCredentialStore() });
for (const provider of [opencodeGoProvider(), opencodeProvider(), basetenProvider()]) registry.setProvider(provider);

export function getPiClassifierModels(provider: string) {
  return registry.getModelsOfType('classifier', provider);
}

/** Select the adapter before sending. The direct contract also accepts score distributions,
 * structured instructions, and non-object state, which Pi cannot represent losslessly. */
export function piClassifierContext(state: DecisionState, questions: Record<string, DecisionQuestion>): ClassifierContext | undefined {
  if (typeof state !== 'object' || Array.isArray(state) || state === null) return undefined;
  const entries: [string, ClassifierContext['questions'][string]][] = [];
  for (const [key, q] of Object.entries(questions)) {
    if (typeof q.instructions !== 'string' || q.type === 'score') return undefined;
    if (q.type === 'noul') {
      entries.push([key, { type: 'bool', instructions: q.instructions,
        criteria: { true: q.criteria?.true ?? 'Yes', false: q.criteria?.false ?? 'No' } }]);
    } else {
      const criteria: [string, string][] = [];
      for (const [name, value] of Object.entries(q.criteria)) {
        if (typeof value !== 'string') return undefined;
        criteria.push([name, value]);
      }
      entries.push([key, { type: 'choice', instructions: q.instructions, criteria: Object.fromEntries(criteria) }]);
    }
  }
  return { state: state as ClassifierContext['state'], questions: Object.fromEntries(entries) };
}

interface PiClassifierRequest {
  endpoint: string;
  headers: Record<string, string>;
  signal: AbortSignal;
  fetch: typeof globalThis.fetch;
}

interface ProviderBilling {
  model?: string;
  usage?: { cost?: unknown; cost_usd?: unknown };
}

// Pi reports the requested model and catalog pricing. Keep the actual served model and
// any billed amount (including zero) from the same response for durable accounting.
function providerBilling(body: unknown): ProviderBilling {
  if (!body || typeof body !== 'object') return {};
  const model = 'model' in body && typeof body.model === 'string' ? body.model : undefined;
  const usage = 'usage' in body && body.usage && typeof body.usage === 'object' ? body.usage : undefined;
  return { model, usage: {
    ...(usage && 'cost' in usage ? { cost: usage.cost } : {}),
    ...(usage && 'cost_usd' in usage ? { cost_usd: usage.cost_usd } : {}),
  } };
}

export function selectPiClassifier(
  provider: 'opencode-go' | 'opencode' | 'baseten',
  modelId: string,
  state: DecisionState,
  questions: Record<string, DecisionQuestion>,
  apiKey?: string,
) {
  if (!apiKey) throw new DecisionError('unconfigured', `No API key configured for ${provider}`);
  const model = registry.getModelOfType('classifier', provider, modelId);
  if (!model) throw new DecisionError('invalid_request', `Unknown ${provider} decision model: ${modelId}`);
  const context = piClassifierContext(state, questions);
  if (!context) return;

  return async ({ endpoint, headers, signal, fetch }: PiClassifierRequest) => {
    let billing: Promise<ProviderBilling> | undefined;
    let transportFailure: unknown;
    const result = await registry.classify({ ...model, baseUrl: endpoint.slice(0, -'/systemone'.length) }, context, {
      apiKey, headers, signal, maxRetries: 0,
      fetch: Object.assign(async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        try {
          const response = await fetch(url, init);
          billing = response.clone().json().then(providerBilling, () => ({}));
          return response;
        } catch (error) {
          // The SDK converts fetch failures into classifier results. Preserve the host's typed HTTP error.
          transportFailure = error;
          throw error;
        }
      }, fetch),
    });
    signal.throwIfAborted();
    if (transportFailure) throw transportFailure;
    if (result.stopReason !== 'stop') {
      const error = new DecisionError('unavailable', 'Decision model returned an invalid classifier response', {
        detail: result.errorMessage?.slice(0, 80),
      });
      error.responseId = result.responseId;
      throw error;
    }
    const reported = await billing;
    const usage = result.usage;
    return {
      id: result.responseId, model: reported?.model,
      answers: Object.fromEntries(Object.entries(result.answers).map(([id, answer]) =>
        [id, answer.type === 'bool' ? { noul: answer.probability } : answer])),
      usage: {
        ...reported?.usage,
        input_tokens: usage ? usage.input + usage.cacheRead + usage.cacheWrite : 0,
        output_tokens: usage?.output ?? 0,
      },
    };
  };
}
