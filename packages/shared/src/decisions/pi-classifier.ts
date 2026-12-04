import { createModels, InMemoryCredentialStore, type ClassifierContext } from '@earendil-works/pi-ai';
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go';
import { opencodeProvider } from '@earendil-works/pi-ai/providers/opencode';
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter';
import { vercelAIGatewayProvider } from '@earendil-works/pi-ai/providers/vercel-ai-gateway';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot';
import { cloudflareWorkersAIProvider } from '@earendil-works/pi-ai/providers/cloudflare-workers-ai';
import type { PiDecisionProvider } from './providers.ts';
import { basetenProvider } from '@earendil-works/pi-ai/providers/baseten';
import { DecisionError, type DecisionQuestion, type DecisionState } from './types.ts';

const registry = createModels({ credentials: new InMemoryCredentialStore() });
for (const provider of [opencodeGoProvider(), opencodeProvider(), basetenProvider(), openrouterProvider(), vercelAIGatewayProvider(), openaiProvider(), githubCopilotProvider(), cloudflareWorkersAIProvider()]) registry.setProvider(provider);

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
  usage?: { cost?: unknown; cost_usd?: unknown; is_byok?: unknown; cost_details?: unknown };
}

// Preserve the served model and the gateway's billing fields from the same response.
function providerBilling(body: unknown): ProviderBilling {
  if (!body || typeof body !== 'object') return {};
  const model = 'model' in body && typeof body.model === 'string' ? body.model : undefined;
  const usage = 'usage' in body && body.usage && typeof body.usage === 'object' ? body.usage : undefined;
  return { model, usage: {
    ...(usage && 'cost' in usage ? { cost: usage.cost } : {}),
    ...(usage && 'is_byok' in usage ? { is_byok: usage.is_byok } : {}),
    ...(usage && 'cost_details' in usage ? { cost_details: usage.cost_details } : {}),
    ...(usage && 'cost_usd' in usage ? { cost_usd: usage.cost_usd } : {}),
  } };
}

export function selectPiClassifier(
  provider: PiDecisionProvider,
  modelId: string,
  state: DecisionState,
  questions: Record<string, DecisionQuestion>,
  apiKey?: string,
  images?: ClassifierContext['images'],
) {
  if (!apiKey) throw new DecisionError('unconfigured', `No API key configured for ${provider}`);
  const model = registry.getModelOfType('classifier', provider, modelId);
  // Older gateway settings can point to valid values outside the shipped catalog.
  if (!model && (provider === 'openrouter' || provider === 'vercel-ai-gateway')) return;
  if (!model) throw new DecisionError('invalid_request', `Unknown ${provider} decision model: ${modelId}`);
  const context = piClassifierContext(state, questions);
  if (!context) {
    if (images?.length || provider === 'openai' || provider === 'github-copilot' || provider === 'cloudflare-workers-ai') {
      throw new DecisionError('invalid_request', 'This classifier needs object state and boolean or string-choice questions.');
    }
    return;
  }
  if (images?.length) {
    if (!model.input.includes('image')) throw new DecisionError('invalid_request', 'The selected decision model does not accept images.');
    context.images = images;
  }

  return async ({ endpoint, headers, signal, fetch }: PiClassifierRequest) => {
    let responseBody: Promise<unknown> | undefined;
    let transportFailure: unknown;
    const base = endpoint.slice(0, endpoint.lastIndexOf('/'));
    const baseUrl = provider === 'github-copilot' ? base.replace(/\/v1$/, '') : base;
    const accountId = provider === 'cloudflare-workers-ai' ? /\/accounts\/([a-f0-9]{32})\/ai\/?$/i.exec(new URL(baseUrl).pathname)?.[1] : undefined;
    if (provider === 'cloudflare-workers-ai' && !accountId) throw new DecisionError('unconfigured', 'Workers AI requires an account-specific endpoint.');
    const result = await registry.classify({ ...model, baseUrl }, context, {
      apiKey, headers, signal, maxRetries: 0, ...(accountId ? { env: { CLOUDFLARE_ACCOUNT_ID: accountId } } : {}),
      fetch: Object.assign(async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        try {
          const response = await fetch(url, init);
          responseBody = response.clone().json().catch(() => undefined);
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
    const body = await responseBody;
    if (result.stopReason !== 'stop') {
      // Older gateway responses omit the answer discriminator. Validate that original
      // envelope through the same host parser without sending the paid request again.
      if ((provider === 'openrouter' || provider === 'vercel-ai-gateway') && body && typeof body === 'object'
        && 'answers' in body && body.answers && typeof body.answers === 'object'
        && Object.values(body.answers).some(answer => answer && typeof answer === 'object' && !('type' in answer))) return body;
      const error = new DecisionError('unavailable', 'Decision model returned an invalid classifier response', {
        detail: result.errorMessage?.slice(0, 80),
      });
      error.responseId = result.responseId;
      throw error;
    }
    const reported = providerBilling(body);
    const usage = result.usage;
    return {
      id: result.responseId, model: reported?.model,
      answers: Object.fromEntries(Object.entries(result.answers).map(([id, answer]) =>
        [id, answer.type === 'bool' ? { noul: answer.probability } : answer])),
      usage: {
        ...reported?.usage,
        ...(provider !== 'openrouter' && usage?.cost.totalFromProvider ? { cost: usage.cost.total } : {}),
        input_tokens: usage ? usage.input + usage.cacheRead + usage.cacheWrite : 0,
        output_tokens: usage?.output ?? 0,
      },
    };
  };
}
