/**
 * RetryScheduler - Persistent retry queue for failed webhooks
 *
 * Idempotent actions are staged before dispatch. Other retryable actions are
 * added after immediate retries are exhausted. The scheduler checks the queue
 * every 60 seconds and retries at increasing intervals:
 *   - 1st deferred: 5 minutes
 *   - 2nd deferred: 30 minutes
 *   - 3rd deferred: 1 hour
 *
 * After all deferred attempts fail, the entry is removed and a final history
 * entry is written. Queue entries survive app restarts.
 */

import { randomUUID } from 'node:crypto';
import { readFile, writeFile, appendFile, rename } from 'fs/promises';
import { join } from 'path';
import { createLogger } from '../utils/debug.ts';
import { executeWebhookRequest, createWebhookHistoryEntry, isTransientFailure, permitsWebhookRetry } from './webhook-utils.ts';
import { AUTOMATIONS_HISTORY_FILE, AUTOMATIONS_RETRY_QUEUE_FILE } from './constants.ts';
import { appendAutomationHistoryEntry } from './history-store.ts';
import type { WebhookAction, WebhookActionResult } from './types.ts';

const log = createLogger('retry-scheduler');

// Deferred retry delays: 5m, 30m, 1h
const DEFERRED_DELAYS_MS = [
  5 * 60_000,    // 5 minutes
  30 * 60_000,   // 30 minutes
  60 * 60_000,   // 1 hour
];

const MAX_DEFERRED_ATTEMPTS = DEFERRED_DELAYS_MS.length;

/** Queue tick interval (how often we check the queue file) */
const TICK_INTERVAL_MS = 60_000; // 1 minute

// ============================================================================
// Queue Entry
// ============================================================================

export interface RetryQueueEntry {
  /** Unique entry ID */
  id: string;
  /** Matcher ID (for history correlation) */
  matcherId: string;
  /** The webhook action with expanded values (no env vars needed at retry time) */
  action: WebhookAction;
  /** Expanded URL (post-env-expansion) for safe logging */
  expandedUrl: string;
  /** Number of deferred attempts already made (0 = first deferred pending) */
  deferredAttempt: number;
  /** Timestamp when the next retry should happen */
  nextRetryAt: number;
  /** Timestamp when this entry was created */
  createdAt: number;
  /** Last error message */
  lastError?: string;
  scheduled?: boolean;
}

// ============================================================================
// RetryScheduler
// ============================================================================

export interface RetrySchedulerOptions {
  workspaceRootPath: string;
  permitsScheduledRetry?: (id:string) => boolean;
  /** Queued actions predate config reloads and do not pass through event matching again. */
  permitsMatcherRetry?: (matcherId: string) => boolean;
}

export class RetryScheduler {
  private readonly workspaceRootPath: string;
  private timer: ReturnType<typeof setInterval> | null = null;
  private processing = false;
  private fileOperations: Promise<unknown> = Promise.resolve();

  constructor(private readonly options: RetrySchedulerOptions) {
    this.workspaceRootPath = options.workspaceRootPath;
  }

  /**
   * Start the scheduler. Checks queue every minute.
   */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
    log.debug('[RetryScheduler] Started');
  }

  /**
   * Stop the scheduler and clean up.
   */
  dispose(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    log.debug('[RetryScheduler] Disposed');
  }

  /**
   * Stage a delivery or retain it after the immediate attempts are exhausted.
   */
  async enqueue(
    matcherId: string,
    action: WebhookAction,
    expandedUrl: string,
    lastError?: string,
    id: string = randomUUID(),
    scheduled = false,
  ): Promise<void> {
    const entry: RetryQueueEntry = {
      id,
      matcherId,
      action,
      expandedUrl,
      deferredAttempt: 0,
      nextRetryAt: Date.now() + DEFERRED_DELAYS_MS[0]!,
      createdAt: Date.now(),
      lastError,
      ...(scheduled ? {scheduled:true} : {}),
    };

    const queuePath = join(this.workspaceRootPath, AUTOMATIONS_RETRY_QUEUE_FILE);
    await this.serializeFileOperation(() => appendFile(queuePath, JSON.stringify(entry) + '\n', { encoding: 'utf-8', mode: 0o600 }));
    log.debug(`[RetryScheduler] Enqueued ${entry.id} — next retry in ${DEFERRED_DELAYS_MS[0]! / 60_000}m`);
  }

  private async tick(): Promise<void> {
    if (!this.timer || this.processing) return;
    this.processing = true;
    try {
      const entries = await this.serializeFileOperation(() => this.readQueue());
      const due = entries.filter(entry => entry.nextRetryAt <= Date.now());
      if (!due.length) return;

      // A terminal receipt may survive a crash before the queue is rewritten.
      const history = await readFile(join(this.workspaceRootPath, AUTOMATIONS_HISTORY_FILE), 'utf8').catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
        throw error;
      });
      const settled = new Set<string>();
      const immediateAttempts = new Map<string, number>();
      for (const line of history.split('\n').filter(Boolean)) {
        try {
          const webhook = JSON.parse(line).webhook;
          if (webhook?.deliveryId) {
            if (webhook.outcome === 'retry_pending') {
              settled.delete(webhook.deliveryId);
              if (Number.isInteger(webhook.attempts)) immediateAttempts.set(webhook.deliveryId, webhook.attempts);
            }
            else settled.add(webhook.deliveryId);
          }
        } catch { /* Incomplete rows do not settle a delivery. */ }
      }

      const changes = new Map<string, RetryQueueEntry | null>();
      for (const entry of due) {
        if (!this.timer) break;
        if (settled.has(entry.id)) { changes.set(entry.id, null); continue; }
        // A pre-upgrade queue may contain a write whose receiver already acted.
        const supported = this.options.permitsMatcherRetry?.(entry.matcherId) !== false;
        const retryable = supported && permitsWebhookRetry(entry.action)
          && (!entry.scheduled || this.options.permitsScheduledRetry?.(entry.id) === true);
        const result: WebhookActionResult = retryable
          ? await executeWebhookRequest(entry.action, { deliveryId: entry.id })
          : { type: 'webhook', url: entry.expandedUrl, success: false, statusCode: 0,
              error: supported ? undefined : 'Retry blocked because this automation has a retired condition.' };
        const deferredAttempt = entry.deferredAttempt + 1;
        if (retryable && isTransientFailure(result) && deferredAttempt < MAX_DEFERRED_ATTEMPTS) {
          changes.set(entry.id, { ...entry, deferredAttempt, nextRetryAt: Date.now() + DEFERRED_DELAYS_MS[deferredAttempt]!, lastError: result.error });
          continue;
        }
        const outcome = entry.action.method !== 'GET' && isTransientFailure(result) ? 'unknown' : undefined;
        await appendAutomationHistoryEntry(this.workspaceRootPath, createWebhookHistoryEntry({
          matcherId: entry.matcherId, ok: result.success, method: entry.action.method,
          url: result.url, statusCode: result.statusCode, durationMs: result.durationMs ?? 0,
          attempts: retryable ? (immediateAttempts.get(entry.id) ?? 0) + deferredAttempt : undefined, deliveryId: entry.id, outcome,
          error: outcome ? `Delivery outcome is unknown. Check the receiver before sending again. ${result.error ?? ''}`.trim() : result.error,
          responseBody: result.responseBody,
        }));
        changes.set(entry.id, null);
      }

      // Preserve enqueues made while the HTTP calls ran.
      if (changes.size) await this.serializeFileOperation(async () => {
        const next = (await this.readQueue()).flatMap(entry => {
          const replacement = changes.get(entry.id);
          return replacement === null ? [] : [replacement ?? entry];
        });
        await this.writeQueue(next);
      });
    } catch (error) {
      log.debug(`[RetryScheduler] Tick error: ${error}`);
    } finally {
      this.processing = false;
    }
  }

  async remove(id: string): Promise<void> {
    await this.serializeFileOperation(async () => this.writeQueue((await this.readQueue()).filter(entry => entry.id !== id)));
  }

  private async writeQueue(entries: RetryQueueEntry[]): Promise<void> {
    const path = join(this.workspaceRootPath, AUTOMATIONS_RETRY_QUEUE_FILE);
    await writeFile(path + '.tmp', entries.map(entry => JSON.stringify(entry) + '\n').join(''), { encoding: 'utf-8', mode: 0o600 });
    await rename(path + '.tmp', path);
  }

  private serializeFileOperation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.fileOperations.then(operation, operation);
    this.fileOperations = result.then(() => {}, () => {});
    return result;
  }

  private async readQueue(): Promise<RetryQueueEntry[]> {
    let raw: string;
    try {
      raw = await readFile(join(this.workspaceRootPath, AUTOMATIONS_RETRY_QUEUE_FILE), 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const entries: RetryQueueEntry[] = [];
    for (const line of raw.split('\n').filter(Boolean)) {
      try { entries.push(JSON.parse(line) as RetryQueueEntry); } catch { /* Ignore malformed lines. */ }
    }
    return entries;
  }

}
