/**
 * WebhookHandler - Processes webhook actions for App events
 *
 * Subscribes to App events and executes HTTP webhook requests.
 * Sends requests to configured HTTP/HTTPS endpoints with configurable
 * method, headers, and body format (JSON or raw).
 */

import { randomUUID } from 'node:crypto';
import { createLogger } from '../../utils/debug.ts';
import type { EventBus, BaseEventPayload } from '../event-bus.ts';
import type { AutomationHandler, AutomationsConfigProvider } from './types.ts';
import { APP_EVENTS, type AutomationMatcher, type AutomationEvent, type WebhookAction, type WebhookActionResult, type AppEvent } from '../types.ts';
import { matcherMatches, buildWebhookEnv, expandEnvVars } from '../utils.ts';
import { executeWithRetry, redactUrl, isTransientFailure, permitsWebhookRetry, createWebhookHistoryEntry, expandWebhookAction } from '../webhook-utils.ts';
import { RetryScheduler } from '../retry-scheduler.ts';
import { appendAutomationHistoryEntry } from '../history-store.ts';

const log = createLogger('webhook-handler');

// ============================================================================
// Types
// ============================================================================

export interface WebhookHandlerOptions {
  permitsScheduledRetry?: (id:string) => boolean;
  /** Workspace ID */
  workspaceId: string;
  /** Workspace root path */
  workspaceRootPath: string;
  /** Called when webhook results are available */
  onWebhookResults?: (results: WebhookActionResult[]) => void;
  /** Called when a webhook execution fails */
  onError?: (event: AutomationEvent, error: Error) => void;
}

/** A webhook action paired with the matcher that triggered it */
interface WebhookTask {
  action: WebhookAction;
  matcherId: string;
}

// ============================================================================
// Per-Endpoint Rate Limiter
// ============================================================================

/** Sliding-window rate limiter per URL origin. Prevents flooding a single server. */
class EndpointRateLimiter {
  private windows = new Map<string, number[]>();
  private readonly maxPerMinute: number;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(maxPerMinute = 30) {
    this.maxPerMinute = maxPerMinute;
    // Prune stale origins every 5 minutes
    this.cleanupTimer = setInterval(() => {
      const cutoff = Date.now() - 120_000;
      for (const [origin, timestamps] of this.windows) {
        if (timestamps.every(t => t < cutoff)) {
          this.windows.delete(origin);
        }
      }
    }, 300_000);
  }

  /** Returns true if the request is allowed */
  allow(url: string): boolean {
    const origin = this.getOrigin(url);
    const now = Date.now();
    const windowStart = now - 60_000;

    let timestamps = this.windows.get(origin);
    if (timestamps) {
      timestamps = timestamps.filter(t => t > windowStart);
    } else {
      timestamps = [];
    }

    if (timestamps.length >= this.maxPerMinute) {
      return false;
    }

    timestamps.push(now);
    this.windows.set(origin, timestamps);
    return true;
  }

  private getOrigin(url: string): string {
    try {
      return new URL(url).origin;
    } catch {
      return url;
    }
  }

  dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.windows.clear();
  }
}

// ============================================================================
// WebhookHandler Implementation
// ============================================================================

export class WebhookHandler implements AutomationHandler {
  private readonly options: WebhookHandlerOptions;
  private readonly configProvider: AutomationsConfigProvider;
  private readonly rateLimiter = new EndpointRateLimiter(30);
  private readonly retryScheduler: RetryScheduler;
  private bus: EventBus | null = null;
  private boundHandler: ((event: AutomationEvent, payload: BaseEventPayload) => Promise<void>) | null = null;

  constructor(options: WebhookHandlerOptions, configProvider: AutomationsConfigProvider) {
    this.options = options;
    this.configProvider = configProvider;
    this.retryScheduler = new RetryScheduler({
      workspaceRootPath: options.workspaceRootPath,
      permitsScheduledRetry: options.permitsScheduledRetry,
      permitsMatcherRetry: id => !Object.values(configProvider.getConfig()?.automations ?? {}).some(
        rules => rules?.some(rule => rule.id === id && rule.semanticCondition !== undefined),
      ),
    });
  }

  /**
   * Subscribe to App events on the bus.
   */
  subscribe(bus: EventBus): void {
    this.bus = bus;
    this.boundHandler = this.handleEvent.bind(this);
    bus.onAny(this.boundHandler);
    this.retryScheduler.start();
    log.debug(`[WebhookHandler] Subscribed to event bus`);
  }

  /**
   * Handle an event by processing matching webhook actions.
   */
  private async handleEvent(event: AutomationEvent, payload: BaseEventPayload): Promise<void> {
    // Only process App events for webhook actions
    if (!APP_EVENTS.includes(event as AppEvent)) {
      return;
    }

    const matchers = this.configProvider.getMatchersForEvent(event).filter(matcher => matcherMatches(matcher, event, payload as unknown as Record<string, unknown>));
    const results = await this.executeMatches(event, payload, matchers);
    if (results.length) this.options.onWebhookResults?.(results);
  }

  async executeMatches(event: AutomationEvent, payload: BaseEventPayload, matchers: AutomationMatcher[], effectId?: string): Promise<WebhookActionResult[]> {

    // Collect webhook actions from matching matchers, threading matcher IDs for history
    const webhookTasks: WebhookTask[] = [];

    for (const matcher of matchers) {

      for (const action of matcher.actions) {
        if (action.type === 'webhook') {
          webhookTasks.push({ action, matcherId: matcher.id ?? 'unknown' });
        }
      }
    }

    if (webhookTasks.length === 0) return [];

    log.debug(`[WebhookHandler] Processing ${webhookTasks.length} webhooks for ${event}`);

    // Build environment variables for URL/body expansion (webhook-safe: no process.env leak)
    const env = buildWebhookEnv(event, payload);

    // Apply per-endpoint rate limiting before execution.
    // Resolve URLs first (expand env vars) so rate limiting works on actual endpoints.
    const results: WebhookActionResult[] = new Array(webhookTasks.length);
    const toExecute: Array<{ index: number; task: WebhookTask }> = [];

    for (let i = 0; i < webhookTasks.length; i++) {
      const task = webhookTasks[i]!;
      const resolvedUrl = expandEnvVars(task.action.url, env);

      if (!this.rateLimiter.allow(resolvedUrl)) {
        log.debug(`[WebhookHandler] Rate-limited: ${redactUrl(resolvedUrl)}`);
        results[i] = {
          type: 'webhook',
          url: resolvedUrl,
          statusCode: 0,
          success: false,
          error: 'Rate-limited: too many requests to this endpoint',
          durationMs: 0,
          attempts: 0,
        };
      } else {
        toExecute.push({ index: i, task });
      }
    }

    const outcomes = await Promise.allSettled(toExecute.map(({ task }) => this.deliver(task, env, effectId)));
    for (const [slot, { index, task }] of toExecute.entries()) {
      const outcome = outcomes[slot]!;
      results[index] = outcome.status === 'fulfilled' ? outcome.value : {
        type: 'webhook', url: expandEnvVars(task.action.url, env), statusCode: 0, success: false,
        error: outcome.reason instanceof Error ? outcome.reason.message : 'Webhook delivery could not be recorded',
      };
    }

    for (const [index, result] of results.entries()) {
      if (result.deliveryId) continue;
      const task = webhookTasks[index]!;
      await appendAutomationHistoryEntry(this.options.workspaceRootPath, createWebhookHistoryEntry({
        matcherId: task.matcherId, ok: false, method: task.action.method, url: result.url,
        statusCode: result.statusCode, durationMs: 0, error: result.error,
      })).catch(error => log.debug(`[WebhookHandler] Failed to write history: ${error}`));
    }

    return results;
  }

  private async deliver(task: WebhookTask, env: Record<string, string>, effectId?: string): Promise<WebhookActionResult> {
    const deliveryId = effectId ?? randomUUID();
    const action = expandWebhookAction(task.action, env);
    const retryable = permitsWebhookRetry(action) && (!effectId || action.method === 'GET' || action.retryPolicy === 'idempotent');
    const root = this.options.workspaceRootPath;
    const baseline = { matcherId: task.matcherId, method: action.method, url: action.url, deliveryId };
    const staged = action.retryPolicy === 'idempotent';
    // The same key survives a stop between dispatch and receipt.
    if (staged) await this.retryScheduler.enqueue(task.matcherId, action, action.url, undefined, deliveryId, !!effectId);
    await appendAutomationHistoryEntry(root, createWebhookHistoryEntry({
      ...baseline, ok: false, statusCode: 0, durationMs: 0, outcome: staged ? 'retry_pending' : 'unknown',
      error: staged ? 'Delivery is pending.' : 'Delivery outcome is unknown. Check the receiver before sending again.',
    }));

    const result = await executeWithRetry(action, { deliveryId, retry: { maxAttempts: retryable && !effectId ? 2 : 0 } });
    const transient = isTransientFailure(result);
    if (retryable && transient && !staged) {
      await this.retryScheduler.enqueue(task.matcherId, action, action.url, result.error, deliveryId, !!effectId);
    }
    const outcome = retryable && transient ? 'retry_pending' : transient && action.method !== 'GET' ? 'unknown' : undefined;
    const error = outcome === 'unknown'
      ? `Delivery outcome is unknown. Check the receiver before sending again. ${result.error ?? ''}`.trim()
      : result.error;
    await appendAutomationHistoryEntry(root, createWebhookHistoryEntry({
      ...baseline, ok: result.success, statusCode: result.statusCode, durationMs: result.durationMs ?? 0,
      attempts: result.attempts, responseBody: result.responseBody, outcome, error,
    }));
    if (staged && !transient) await this.retryScheduler.remove(deliveryId)
      .catch(error => log.debug(`[WebhookHandler] Deferred queue cleanup failed: ${error}`));
    return { ...result, deliveryId, outcome, error };
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    if (this.bus && this.boundHandler) {
      this.bus.offAny(this.boundHandler);
      this.boundHandler = null;
    }
    this.bus = null;
    this.rateLimiter.dispose();
    this.retryScheduler.dispose();
    log.debug(`[WebhookHandler] Disposed`);
  }
}
