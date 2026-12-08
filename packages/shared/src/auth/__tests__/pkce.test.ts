import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { generateState } from '../pkce.ts';
import { prepareGoogleOAuth } from '../google-oauth.ts';
import { prepareChatGptOAuth } from '../chatgpt-oauth.ts';
import { clearOAuthState, getCurrentOAuthState, prepareClaudeOAuth } from '../claude-oauth.ts';

function expectMatchingChallenge(authUrl: string, verifier: string, state: string) {
  const params = new URL(authUrl).searchParams;
  expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(params.get('code_challenge_method')).toBe('S256');
  expect(params.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'));
  expect(params.get('state')).toBe(state);
}

describe('OAuth PKCE and state generation', () => {
  it('keeps the default generic state URL-safe', () => {
    const first = generateState();
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(generateState()).not.toBe(first);
  });

  it('sends a matching Google challenge and the existing short hex state', () => {
    const flow = prepareGoogleOAuth({ callbackPort: 6477, clientId: 'test-client', clientSecret: 'test-secret' });
    expect(flow.state).toMatch(/^[0-9a-f]{32}$/);
    expectMatchingChallenge(flow.authUrl, flow.codeVerifier, flow.state);
  });

  it('sends a matching ChatGPT challenge and the existing long hex state', () => {
    const flow = prepareChatGptOAuth();
    expect(flow.state).toMatch(/^[0-9a-f]{64}$/);
    expectMatchingChallenge(flow.authUrl, flow.codeVerifier, flow.state);
  });

  it('retains the challenge verifier and long hex state for the Claude callback', () => {
    try {
      const authUrl = prepareClaudeOAuth();
      const flow = getCurrentOAuthState();
      expect(flow?.state).toMatch(/^[0-9a-f]{64}$/);
      expectMatchingChallenge(authUrl, flow!.codeVerifier, flow!.state);
    } finally {
      clearOAuthState();
    }
  });
});
