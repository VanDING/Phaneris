import { createHash } from 'node:crypto';
import type { SimpleStreamOptions } from '@earendil-works/pi-ai';
import type { NativeRequestObservation } from '@phaneris/shared/durable-runtime/types';
import { observeProviderMetering } from './model-metering.ts';

/** Extract only fingerprints of the skill text visible in the final provider payload.
 * Input text and paths never enter the observation. */
function observedMethods(payload: unknown): NonNullable<NativeRequestObservation['payloads'][number]['methods']> {
  const found: NonNullable<NativeRequestObservation['payloads'][number]['methods']> = [];
  function visit(value: unknown): void {
    if (found.length >= 16) return;
    if (typeof value === 'object' && value !== null) { for (const child of Object.values(value)) visit(child); return; }
    if (typeof value !== 'string' || !value.includes('<task_instructions>')) return;
    for (const block of value.matchAll(/<task_instructions>\n[^\n]*\n(\[[^\n]*\])\n<\/task_instructions>/g)) {
      let records: unknown;
      try { records = JSON.parse(block[1]!); } catch { continue; }
      if (!Array.isArray(records)) continue;
      for (const record of records) {
        if (record?.kind !== 'skill' || typeof record.name !== 'string' || !/^learned-[a-f0-9]{32}-r\d+$/.test(record.name)
          || !['full','partial'].includes(record.coverage) || typeof record.sha256 !== 'string' || typeof record.content !== 'string' || !record.content.length) continue;
        const prefixHash = createHash('sha256').update(record.content).digest('hex');
        if (record.coverage === 'full' && prefixHash !== record.sha256) continue;
        found.push({slug:record.name, hash:record.sha256, coverage:record.coverage, prefixHash, chars:record.content.length});
      }
    }
  }
  visit(payload);
  return found;
}

/** SDK callback observations, not a count of network attempts or wire bytes. */
export function observeNativeRequest(options: SimpleStreamOptions = {}, onDispatch?: () => void): {
  options: SimpleStreamOptions;
  observation: NativeRequestObservation;
} {
  const observation: NativeRequestObservation = {
    version: 1,
    source: 'pi_native_callbacks',
    sdkSessionId: options.sessionId,
    payloads: [],
    responses: [],
    payloadCallbackCount: 0,
    responseCallbackCount: 0,
    droppedObservations: 0,
    observationErrors: 0,
  };
  // Deliberately omit credentials, metadata, arbitrary sampling values and content.
  const configuration: Record<string, string | number | boolean> = {};
  for (const key of ['cacheRetention', 'transport', 'reasoning', 'temperature', 'maxTokens',
    'maxRetries', 'maxRetryDelayMs', 'timeoutMs', 'websocketConnectTimeoutMs'] as const) {
    const value = options[key];
    if (typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))) configuration[key] = value;
  }
  observation.requestedOptions = configuration;
  return {
    observation,
    options: {
      ...options,
      onProviderStreamEvent: async (data, model) => {
        await options.onProviderStreamEvent?.(data, model);
        try { observeProviderMetering(data, observation); }
        catch { observation.observationErrors++; }
      },
      onPayload: async (payload, model) => {
        // Observe AFTER existing SDK extensions have replaced/mutated the payload.
        const replacement = await options.onPayload?.(payload, model);
        const effectivePayload = replacement === undefined ? payload : replacement;
        observation.payloadCallbackCount++;
        try {
          if (observation.payloads.length < 32) {
            const serialized = JSON.stringify(effectivePayload);
            if (serialized === undefined) throw new Error('Non-JSON payload');
            const methods = serialized.includes('<task_instructions>') && serialized.includes('learned-') ? observedMethods(effectivePayload) : [];
            observation.payloads.push({
              ...(methods.length ? {methods} : {}),
              ordinal: observation.payloadCallbackCount,
              capturedAt: Date.now(),
              hash: createHash('sha256').update(serialized).digest('hex'),
              bytes: Buffer.byteLength(serialized),
            });
          } else observation.droppedObservations++;
        } catch { observation.observationErrors++; }
        onDispatch?.();
        return replacement;
      },
      onResponse: async (response, model) => {
        observation.responseCallbackCount++;
        try {
          if (observation.responses.length < 32) {
            const headers: Record<string, string> = {};
            for (const [name, value] of Object.entries(response.headers)) {
              const key = name.toLowerCase();
              // No cookies, authorization, arbitrary headers, or response bodies.
              if (['request-id', 'x-request-id', 'x-amzn-requestid', 'retry-after',
                'x-ratelimit-remaining-requests', 'x-ratelimit-remaining-tokens'].includes(key)) {
                headers[key] = String(value).slice(0, 256);
              }
            }
            observation.responses.push({
              ordinal: observation.responseCallbackCount, capturedAt: Date.now(),
              status: response.status, headers,
            });
          } else observation.droppedObservations++;
        } catch { observation.observationErrors++; }
        await options.onResponse?.(response, model);
      },
    },
  };
}
