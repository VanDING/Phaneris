import type { ModelRegistry as PiModelRegistry } from '@earendil-works/pi-coding-agent';
import { normalizePiProvider } from '@phaneris/shared/config/pi-provider-compat';

// Re-export from shared so the auth-aware mini-model denylist has a single
// source of truth (also used by `getMiniModel()` at selection time).
export { isDeniedMiniModelId } from '@phaneris/shared/config/llm-connections';

// Re-export the PiModel type used by callers
type PiModel<T = any> = ReturnType<PiModelRegistry['find']>;

/**
 * Resolve within the selected connection's model catalog.
 */
export function resolvePiModel(
  modelRegistry: PiModelRegistry,
  modelId: string,
  piAuthProvider?: string,
  preferCustomEndpoint?: boolean,
): PiModel | undefined {
  // Strip Phaneris's pi/ prefix — Pi SDK uses bare model IDs (e.g. "claude-sonnet-4-6")
  const bareId = modelId.startsWith('pi/') ? modelId.slice(3) : modelId;
  if (piAuthProvider) piAuthProvider = normalizePiProvider(piAuthProvider);

  // Custom-endpoint takes precedence when configured
  if (preferCustomEndpoint) {
    return modelRegistry.find('custom-endpoint', bareId) ?? undefined;
  }

  // If we know the auth provider, do an exact provider+model lookup first.
  // This avoids the getAll() ambiguity where the same model ID exists under
  // multiple providers (e.g., "gpt-5.2" under both "openai" and
  // "azure-openai-responses") and the wrong one matches first.
  if (piAuthProvider) {
    const exact = modelRegistry.find(piAuthProvider, bareId);
    if (exact) {
      // MiniMax CN API rejects model IDs with the 'MiniMax-' prefix (e.g. 500 for
      // 'MiniMax-M2.5-highspeed') but accepts bare names ('M2.5-highspeed').
      if (piAuthProvider === 'minimax-cn' && exact.id.startsWith('MiniMax-')) {
        return { ...exact, id: exact.id.slice('MiniMax-'.length) };
      }
      return exact;
    }
  }

  return modelRegistry.getAll().find(m =>
    (m.id === bareId || m.name === bareId) &&
    m.provider !== 'custom-endpoint' && (!piAuthProvider || m.provider === piAuthProvider),
  );
}

/**
 * Returns true when an error message indicates the requested model is unavailable and a
 * different model should be tried. Matches both the standard OpenAI "model not found"
 * shapes and the ChatGPT-account Codex "… is not supported" refusal.
 */
export function isModelNotFoundError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('model_not_found') ||
    normalized.includes('does not exist') ||
    normalized.includes('no such model') ||
    normalized.includes('is not supported') ||
    (normalized.includes('requested model') && normalized.includes('not') && normalized.includes('exist'))
  );
}

/**
 * Stricter variant of `isModelNotFoundError` for contexts where a 400 can also mean a
 * rejected *tool* or parameter — e.g. the ChatGPT Codex search path, where a hosted-tool
 * refusal ("Hosted tool 'web_search' is not supported") must not be mistaken for a model
 * rejection (that would skip the tool-type retry and burn every candidate model instead).
 * The ambiguous phrasings ("is not supported", "does not exist") only count when the
 * message names the requested model — the known Codex refusal quotes it verbatim
 * ("The 'gpt-5.3-codex' model is not supported when using Codex with a ChatGPT account.").
 */
export function isModelRejectionError(message: string, modelId: string): boolean {
  if (!isModelNotFoundError(message)) return false;
  const normalized = message.toLowerCase();
  if (
    normalized.includes('model_not_found') ||
    normalized.includes('no such model') ||
    normalized.includes('requested model')
  ) {
    return true;
  }
  return modelId.length > 0 && normalized.includes(modelId.toLowerCase());
}
