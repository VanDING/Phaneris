/** Provider ids change independently of API ids and persisted connection/Vault keys. */
export function normalizePiProvider(provider: string): string {
  return provider === 'azure-openai-responses' ? 'azure' : provider;
}

export const OPENAI_REGIONAL_ENDPOINTS: Readonly<Partial<Record<string, string>>> = {
  'openai-eu': 'https://eu.api.openai.com/v1',
  'openai-us': 'https://us.api.openai.com/v1',
};

export function openAiRegionPreset(baseUrl?: string): string | undefined {
  const endpoint = baseUrl?.trim().replace(/\/+$/, '');
  return Object.keys(OPENAI_REGIONAL_ENDPOINTS).find(preset => OPENAI_REGIONAL_ENDPOINTS[preset] === endpoint);
}
