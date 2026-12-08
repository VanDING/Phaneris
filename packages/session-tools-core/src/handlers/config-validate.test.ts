import { expect, it, mock } from 'bun:test';
import type { SessionToolContext } from '../context.ts';
import { handleConfigValidate } from './config-validate.ts';

it('uses the host configuration validator and forwards its diagnostics', async () => {
  const validateAutomations = mock(() => ({
    valid: false, errors: [{ path: 'cron', message: 'Invalid cron' }], warnings: [],
  }));
  const ctx = { workspacePath: 'fixture', validators: { validateAutomations } } as unknown as SessionToolContext;
  const result = await handleConfigValidate(ctx, { target: 'automations' });
  expect(validateAutomations).toHaveBeenCalledWith('fixture');
  expect(result.content[0]?.text).toContain('Invalid cron');
});

it('reports an unavailable validator when its host has not installed it', async () => {
  const result = await handleConfigValidate({} as SessionToolContext, { target: 'sources' });
  expect(result.isError).toBe(true);
});
