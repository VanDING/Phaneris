import { createModels, InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { createHash } from 'node:crypto';
import { githubCopilotProvider } from '@earendil-works/pi-ai/providers/github-copilot';

const provider = githubCopilotProvider();
const oauth = provider.auth.oauth!;
type CopilotAccount = Awaited<ReturnType<typeof oauth.refresh>>;
const accounts = new Map<string, { key: string; pending: Promise<CopilotAccount>; validUntil: number; loading: boolean }>();

/** One native account discovery shared by model selection and classification. */
export function getCopilotAccount(slug: string, refresh: string, timeoutMs: number, force = false): Promise<CopilotAccount> {
  const key = createHash('sha256').update(refresh).digest('hex');
  const cached = accounts.get(slug);
  if (cached?.key === key && (cached.loading || (!force && cached.validUntil > Date.now()))) return cached.pending;
  const pending = oauth.refresh({ type: 'oauth', refresh, access: '', expires: 0 }, AbortSignal.timeout(timeoutMs));
  const entry = { key, pending, validUntil: 0, loading: true };
  accounts.set(slug, entry);
  void pending.then(account => {
    entry.loading = false;
    entry.validUntil = Math.min(account.expires - 60_000, Date.now() + 5 * 60_000);
  }, () => { if (accounts.get(slug) === entry) accounts.delete(slug); });
  return pending;
}

export async function copilotClassifiers(slug: string, refresh: string) {
  const account = await getCopilotAccount(slug, refresh, 10_000);
  const credentials = new InMemoryCredentialStore();
  await credentials.modify('github-copilot', async () => account);
  const registry = createModels({ credentials });
  registry.setProvider(provider);
  const available = Array.isArray(account.availableClassifierModelIds) && account.availableClassifierModelIds.every(id => typeof id === 'string')
    ? await registry.getAvailableOfType('classifier', 'github-copilot') : [];
  return { models: available, auth: await copilotAccountAuth(account) };
}

export async function copilotAccountAuth(account: CopilotAccount) {
  const auth = await oauth.toAuth(account);
  return { ...auth, headers: { ...provider.headers, ...auth.headers } };
}
