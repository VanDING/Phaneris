/**
 * AutomationSystem - Unified Facade for the Automations System
 *
 * Single entry point that:
 * - Creates EventBus instance (per workspace)
 * - Creates and registers all handlers
 * - Loads automations.json configuration
 * - Manages scheduler service
 * - Provides diffing for session metadata changes
 * - Provides dispose() for cleanup
 *
 * Benefits:
 * - No global state - each AutomationSystem instance is self-contained
 * - Easy to create for testing
 * - SessionManager uses ~30 lines instead of ~300
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { resolveAutomationsConfigPath, generateShortId } from './resolve-config-path.ts';
import { compactAutomationHistorySync, appendAutomationHistoryEntry } from './history-store.ts';
import { createLogger } from '../utils/debug.ts';
import { WorkspaceEventBus, type EventPayloadMap } from './event-bus.ts';
import { PromptHandler, EventLogHandler, WebhookHandler, ScriptHandler, type AutomationsConfigProvider } from './handlers/index.ts';
import type { ScheduleOccurrences, ScheduledEffect, OccurrenceActionReceipt, MessageAction } from './types.ts';
import { lookupWebhookDelivery } from './history-store.ts';
import { type AutomationsConfig, type AutomationEvent, type AutomationMatcher, type PendingPrompt, type WebhookActionResult, type ScriptActionResult, type AppEvent, type AgentEvent, type AgentAutomationInput } from './types.ts';
import { buildPageRefreshMatchers } from '../pages/refresh.ts';
import { loadAutomationsConfigLenient } from './validation.ts';
import { evaluateConditions } from './conditions.ts';
import { matcherMatchesAgentInput } from './utils.ts';
import { SchedulerService } from '../scheduler/scheduler-service.ts';

const log = createLogger('automation-system');

// Re-export SessionMetadataSnapshot from types (single source of truth)
export type { SessionMetadataSnapshot } from './types.ts';
import type { SessionMetadataSnapshot } from './types.ts';

// ============================================================================
// AutomationSystem Options
// ============================================================================

export interface AutomationSystemOptions {
  /** Workspace root path (where automations.json lives) */
  workspaceRootPath: string;
  /** Workspace ID for logging and events */
  workspaceId: string;
  /** Working directory for command execution */
  workingDir?: string;
  /** Active source slugs for permission rules */
  activeSourceSlugs?: string[];
  /** Whether to start the scheduler service (default: false) */
  enableScheduler?: boolean;
  occurrences?: ScheduleOccurrences;
  startScheduledPrompts?: (prompts: PendingPrompt[]) => Promise<OccurrenceActionReceipt[]>;
  deliverMessage?: (action: MessageAction, deliveryId: string, reconcile: boolean) => Promise<OccurrenceActionReceipt>;
  /** Called when prompts are ready to be executed */
  onPromptsReady?: (prompts: PendingPrompt[]) => void;
  /** Called when webhook results are available */
  onWebhookResults?: (results: WebhookActionResult[]) => void;
  /** Called when script results are available */
  onScriptResults?: (results: ScriptActionResult[]) => void;
  /** Called when an error occurs during automation execution */
  onError?: (event: AutomationEvent, error: Error) => void;
  /** Called when events are lost after retries */
  onEventLost?: (events: string[], error: Error) => void;
}

// ============================================================================
// AutomationSystem Implementation
// ============================================================================

export class AutomationSystem implements AutomationsConfigProvider {
  readonly eventBus: WorkspaceEventBus;

  private readonly options: AutomationSystemOptions;
  private config: AutomationsConfig | null = null;
  private promptHandler: PromptHandler | null = null;
  private webhookHandler: WebhookHandler | null = null;
  private scriptHandler: ScriptHandler | null = null;
  private eventLogHandler: EventLogHandler | null = null;
  private scheduler: SchedulerService | null = null;
  private disposed = false;
  /** Synthetic SchedulerTick matchers derived from page refresh specs */
  private pageRefreshMatchers: AutomationMatcher[] = [];

  // Session metadata tracking (moved from SessionManager)
  private readonly lastKnownMetadata: Map<string, SessionMetadataSnapshot> = new Map();

  constructor(options: AutomationSystemOptions) {
    this.options = options;
    this.eventBus = new WorkspaceEventBus(options.workspaceId);

    // Load configuration
    this.loadConfig();

    // Materialize page refresh specs as synthetic cron matchers
    this.reloadPageRefreshMatchers();

    // Create handlers
    this.createHandlers();

    this.syncScheduler();

    log.debug(`[AutomationSystem] Created for workspace: ${options.workspaceId}`);
  }

  // ============================================================================
  // Configuration
  // ============================================================================

  /**
   * Parse the file once and isolate invalid matchers using the runtime loader.
   * Returns the raw parsed JSON alongside validation results (avoids re-reading for backfillIds).
   */
  private readAndLoadConfig(configPath: string): { raw: unknown; load: ReturnType<typeof loadAutomationsConfigLenient> } {
    const raw = JSON.parse(readFileSync(configPath, 'utf-8'));
    return { raw, load: loadAutomationsConfigLenient(raw) };
  }

  /**
   * Load automations configuration from automations.json.
   */
  private loadConfig(): void {
    const configPath = resolveAutomationsConfigPath(this.options.workspaceRootPath);

    if (!existsSync(configPath)) {
      log.debug(`[AutomationSystem] No automations config found at ${configPath}`);
      this.config = { automations: {} };
      return;
    }

    try {
      const { raw, load } = this.readAndLoadConfig(configPath);
      if (load.errors.length) console.warn('[AutomationSystem] Some automations will not run:', load.errors);
      if (!load.config) {
        this.config = { automations: {} };
        return;
      }

      this.config = load.config;
      this.backfillIds(configPath, raw);
      this.rotateHistory();
      const actionCount = this.getActionCount();
      log.debug(`[AutomationSystem] Loaded ${actionCount} actions from ${configPath}`);
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Unknown error';
      console.warn('[AutomationSystem] Failed to load automations config:', error);
      this.config = { automations: {} };
    }
  }

  /**
   * Reload automations configuration.
   * Call this when automations.json changes.
   * Invalid matchers are reported while the valid subset is applied. `success`
   * keeps meaning error-free; invalid JSON/envelopes preserve the last config.
   */
  reloadConfig(): { success: boolean; automationCount: number; errors: string[] } {
    const configPath = resolveAutomationsConfigPath(this.options.workspaceRootPath);

    if (!existsSync(configPath)) {
      this.config = { automations: {} };
      this.syncScheduler();
      return { success: true, automationCount: 0, errors: [] };
    }

    try {
      const { raw, load } = this.readAndLoadConfig(configPath);
      if (!load.config) {
        return { success: false, automationCount: 0, errors: load.errors };
      }

      this.config = load.config;
      this.backfillIds(configPath, raw);
      this.syncScheduler();
      const actionCount = this.getActionCount();
      log.debug(`[AutomationSystem] Reloaded ${actionCount} actions`);
      if (load.errors.length) log.warn('[AutomationSystem] Some automations will not run:', load.errors);
      return { success: load.errors.length === 0, automationCount: actionCount, errors: load.errors };
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Unknown error';
      return { success: false, automationCount: 0, errors: [`Failed to parse JSON: ${error}`] };
    }
  }

  /**
   * Backfill missing IDs on matchers in the raw config.
   * Operates on the already-parsed raw JSON to avoid re-reading from disk.
   * Only writes if IDs were actually missing — no-op on subsequent loads.
   */
  private backfillIds(configPath: string, raw: unknown): void {
    try {
      const obj = raw as Record<string, unknown>;
      const eventMap = (obj.automations ?? obj.tasks ?? obj.hooks) as Record<string, unknown[]> | undefined;
      if (!eventMap) return;

      let changed = false;
      for (const matchers of Object.values(eventMap)) {
        if (!Array.isArray(matchers)) continue;
        for (const m of matchers as Record<string, unknown>[]) {
          if (!m.id) { m.id = generateShortId(); changed = true; }
        }
      }

      if (changed) {
        writeFileSync(configPath, JSON.stringify(raw, null, 2) + '\n', 'utf-8');
        this.config = loadAutomationsConfigLenient(raw).config ?? this.config;
        log.debug('[AutomationSystem] Backfilled missing matcher IDs');
      }
    } catch {
      // Non-critical — IDs will be backfilled on next mutation via IPC
    }
  }

  /**
   * Compact automations-history.jsonl on startup: two-tier retention.
   * 1) Keep only the last N entries per automation ID.
   * 2) If total still exceeds the global cap, drop oldest globally.
   * Runs synchronously during init — single-threaded, no race with concurrent appends.
   */
  private rotateHistory(): void {
    try {
      compactAutomationHistorySync(this.options.workspaceRootPath);
    } catch {
      // Non-critical — compaction failure doesn't affect functionality
    }
  }

  /**
   * Get total number of actions.
   */
  private getActionCount(): number {
    if (!this.config) return 0;
    return Object.values(this.config.automations).reduce(
      (sum, matchers) => sum + (matchers?.reduce((s, m) => s + m.actions.length, 0) ?? 0),
      0
    );
  }

  // ============================================================================
  // AutomationsConfigProvider Implementation
  // ============================================================================

  getConfig(): AutomationsConfig | null {
    return this.config;
  }

  getMatchersForEvent(event: AutomationEvent): AutomationMatcher[] {
    const configured = this.config?.automations[event] ?? [];
    // Page refreshes are cron-driven: synthetic matchers only join SchedulerTick
    if (event === 'SchedulerTick' && this.pageRefreshMatchers.length > 0) {
      return [...configured, ...this.pageRefreshMatchers];
    }
    return configured;
  }

  /**
   * Rebuild the synthetic page-refresh matchers from pages/{slug}/page.json.
   * Called at construction and whenever the config watcher reports a pages
   * change. Returns the number of scheduled page refreshes.
   */
  reloadPageRefreshMatchers(): number {
    try {
      this.pageRefreshMatchers = buildPageRefreshMatchers(this.options.workspaceRootPath);
    } catch (e) {
      // Non-critical — a broken page config must never break automations
      log.debug(`[AutomationSystem] Failed to build page refresh matchers: ${e}`);
      this.pageRefreshMatchers = [];
    }
    if (this.pageRefreshMatchers.length > 0) {
      log.debug(`[AutomationSystem] ${this.pageRefreshMatchers.length} page refresh matcher(s) active`);
    }
    this.syncScheduler();
    return this.pageRefreshMatchers.length;
  }

  // ============================================================================
  // Handlers
  // ============================================================================

  /**
   * Create and register all handlers.
   */
  private createHandlers(): void {
    // Durable clock occurrences own configured schedules; observers and synthetic page rules retain their event path.
    const provider: AutomationsConfigProvider = {
      getConfig: () => this.getConfig(),
      getMatchersForEvent: event => event === 'SchedulerTick' && this.options.occurrences
        ? [...(this.config?.automations.SchedulerTick ?? []).filter(rule => !rule.id || !rule.cron), ...this.pageRefreshMatchers] : this.getMatchersForEvent(event),
    };
    // Prompt handler
    this.promptHandler = new PromptHandler(
      {
        workspaceId: this.options.workspaceId,
        workspaceRootPath: this.options.workspaceRootPath,
        onPromptsReady: this.options.onPromptsReady,
        onError: this.options.onError,
      },
      provider
    );
    this.promptHandler.subscribe(this.eventBus);

    // Webhook handler
    this.webhookHandler = new WebhookHandler(
      {
        workspaceId: this.options.workspaceId,
        workspaceRootPath: this.options.workspaceRootPath,
        onWebhookResults: this.options.onWebhookResults,
        permitsScheduledRetry: id => this.options.occurrences?.permitsRetry(id) === true,
        onError: this.options.onError,
      },
      provider
    );
    this.webhookHandler.subscribe(this.eventBus);

    // Script handler
    this.scriptHandler = new ScriptHandler(
      {
        workspaceId: this.options.workspaceId,
        workspaceRootPath: this.options.workspaceRootPath,
        onScriptResults: this.options.onScriptResults,
        onError: this.options.onError,
      },
      provider
    );
    this.scriptHandler.subscribe(this.eventBus);

    // Event log handler
    this.eventLogHandler = new EventLogHandler({
      workspaceRootPath: this.options.workspaceRootPath,
      workspaceId: this.options.workspaceId,
      onEventLost: this.options.onEventLost,
    });
    this.eventLogHandler.subscribe(this.eventBus);

    log.debug(`[AutomationSystem] Handlers created and subscribed`);
  }

  // ============================================================================
  // Scheduler
  // ============================================================================

  /**
   * Start the scheduler service.
   */
  private syncScheduler(): void {
    this.options.occurrences?.synchronize(this.config?.automations.SchedulerTick ?? [], Date.now());
    const scheduled = this.getMatchersForEvent('SchedulerTick')
      .some(matcher => matcher.enabled !== false && !!matcher.cron && matcher.actions.length > 0);
    if (this.options.enableScheduler && scheduled) this.startScheduler();
    else this.stopScheduler();
  }

  /** An explicit user trigger selects the matcher. Its saved conditions and action policies still govern execution. */
  async runManual(event: AppEvent, matcher: AutomationMatcher, startPrompts: (prompts: PendingPrompt[]) => Promise<Array<{
    type: 'prompt'; sessionId?: string; skipped?: string; error?: string;
  }>>) {
    if (this.disposed || !this.promptHandler || !this.scriptHandler || !this.webhookHandler) throw new Error('Automation host is unavailable');
    const now = new Date();
    const payload = { workspaceId: this.options.workspaceId, timestamp: now.getTime(), trigger: 'manual',
      ...(event === 'SchedulerTick' ? { localTime: now.toTimeString().slice(0, 5), utcTime: now.toISOString() } : {}) };
    if (matcher.enabled === false) throw new Error('Automation is disabled');
    if (matcher.actions.some(action => action.type === 'message')) throw new Error('Managed messages require a scheduled occurrence');
    if (matcher.conditions?.length && !evaluateConditions(matcher.conditions, { payload, matcherTimezone: matcher.timezone })) throw new Error('Automation conditions are not satisfied');
    const selected = [matcher];
    const [prompts, scripts, webhooks] = await Promise.allSettled([
      startPrompts(this.promptHandler.collectMatches(event, payload, selected, 'manual')),
      this.scriptHandler.executeMatches(event, payload, selected),
      this.webhookHandler.executeMatches(event, payload, selected),
    ]);
    // Preserve successful siblings when another action handler fails after admission.
    return [
      ...(prompts.status === 'fulfilled' ? prompts.value : [{ type: 'prompt', error: String(prompts.reason) }]),
      ...(scripts.status === 'fulfilled' ? scripts.value.map(({ type, success, exitCode, stderr }) =>
        ({ type, success, exitCode, error: success ? undefined : stderr.slice(0, 500) })) : [{ type: 'script', error: String(scripts.reason) }]),
      ...(webhooks.status === 'fulfilled' ? webhooks.value.map(({ type, success, statusCode, deliveryId, outcome, error }) =>
        ({ type, success, statusCode, deliveryId, outcome, error })) : [{ type: 'webhook', error: String(webhooks.reason) }]),
    ];
  }

  private readonly performScheduled: ScheduledEffect = async (rule, due, position, effectId, reconcile, trigger = 'scheduled') => {
    const action = rule.actions[position]!;
    const at = new Date(due);
    const payload = { workspaceId: this.options.workspaceId, timestamp: due, trigger: 'schedule',
      localTime: at.toTimeString().slice(0,5), utcTime: at.toISOString() };
    if (reconcile) {
      if (action.type === 'message' && this.options.deliverMessage) return this.options.deliverMessage(action,effectId,true);
      if (action.type === 'webhook') {
        const receipt = lookupWebhookDelivery(this.options.workspaceRootPath, effectId);
        if (receipt) return receipt;
      }
      return { type: action.type, outcome: 'unknown', error: 'No verified receipt for this scheduled action.' };
    }
    if (this.disposed) return { type:action.type, outcome:'not_dispatched', error:'Automation host is stopping' };
    if (rule.enabled === false) return { type:action.type, skipped:'Schedule is inactive' };
    if (rule.conditions?.length && !evaluateConditions(rule.conditions,{payload,matcherTimezone:rule.timezone,now:at})) return {type:action.type,skipped:'Conditions not satisfied'};
    const selected = [{...rule,actions:[action]}];
    switch (action.type) {
      case 'message':
        return this.options.deliverMessage?.(action,effectId,false) ?? { type:'message', outcome:'not_dispatched', error:'Messaging host is unavailable' };
      case 'webhook': {
        const result = (await this.webhookHandler!.executeMatches('SchedulerTick',payload,selected,effectId))[0]!;
        return { type:action.type, success:result.success, statusCode:result.statusCode, outcome:result.outcome, error:result.error };
      }
      case 'script': {
        const result = (await this.scriptHandler!.executeMatches('SchedulerTick',payload,selected))[0]!;
        return { type:action.type,success:result.success,error:result.success ? undefined : result.stderr.slice(0,500) };
      }
      case 'prompt': {
        const rows = this.promptHandler!.collectMatches('SchedulerTick',payload,selected,trigger);
        if (!this.options.startScheduledPrompts) return {type:action.type,outcome:'not_dispatched',error:'Prompt host is unavailable'};
        return (await this.options.startScheduledPrompts(rows))[0] ?? {type:action.type,outcome:'unknown'};
      }
    }
  };

  inspectOccurrences(id: string) { return this.options.occurrences?.inspect(id) ?? []; }

  runOccurrence(rule: AutomationMatcher, due: number) {
    if (!this.options.occurrences) throw new Error('The durable scheduler is unavailable');
    return this.options.occurrences.run(rule, due, this.performScheduled, Date.now());
  }

  runAdditional(rule: AutomationMatcher, inputKey: string) {
    if (!this.options.occurrences) throw new Error('The durable scheduler is unavailable');
    return this.options.occurrences.runAdditional(rule,inputKey,this.performScheduled,Date.now());
  }

  private async clockTick(now: number): Promise<void> {
    await this.options.occurrences?.tick(this.config?.automations.SchedulerTick ?? [], now, this.performScheduled);
    const date = new Date(now);
    await this.eventBus.emit('SchedulerTick',{workspaceId:this.options.workspaceId,timestamp:now,localTime:date.toTimeString().slice(0,5),utcTime:date.toISOString()});
  }

  isSchedulerRunning(): boolean { return this.scheduler !== null; }

  private startScheduler(): void {
    if (this.scheduler) return;

    this.scheduler = new SchedulerService(payload => this.clockTick(Date.parse(payload.timestamp)));
    if (this.options.occurrences) void this.options.occurrences.tick(this.config?.automations.SchedulerTick ?? [],Date.now(),this.performScheduled)
      .catch(error => this.options.onError?.('SchedulerTick',error));

    this.scheduler.start();
    log.debug(`[AutomationSystem] Scheduler started`);
  }

  /**
   * Stop the scheduler service.
   */
  stopScheduler(): void {
    if (this.scheduler) {
      this.scheduler.stop();
      this.scheduler = null;
      log.debug(`[AutomationSystem] Scheduler stopped`);
    }
  }

  // ============================================================================
  // Session Metadata Diffing
  // ============================================================================

  /**
   * Update session metadata and emit events for changes.
   *
   * This replaces the diffing logic that was in SessionManager.
   * Call this whenever session metadata changes.
   *
   * @param sessionId - The session ID
   * @param next - The new metadata snapshot
   * @returns The events that were emitted
   */
  async updateSessionMetadata(
    sessionId: string,
    next: SessionMetadataSnapshot
  ): Promise<AppEvent[]> {
    const prev = this.lastKnownMetadata.get(sessionId) ?? {};
    const emittedEvents: AppEvent[] = [];
    const timestamp = Date.now();

    // Common fields for all events
    const sessionName = next.sessionName;
    const labels = next.labels ?? [];

    // Permission mode change
    if (prev.permissionMode !== next.permissionMode) {
      await this.eventBus.emit('PermissionModeChange', {
        sessionId,
        sessionName,
        workspaceId: this.options.workspaceId,
        timestamp,
        labels,
        oldMode: prev.permissionMode ?? '',
        newMode: next.permissionMode ?? '',
      });
      emittedEvents.push('PermissionModeChange');
    }

    // Labels (array diff)
    const prevLabels = new Set(prev.labels ?? []);
    const nextLabels = new Set(next.labels ?? []);

    for (const label of nextLabels) {
      if (!prevLabels.has(label)) {
        await this.eventBus.emit('LabelAdd', {
          sessionId,
          sessionName,
          workspaceId: this.options.workspaceId,
          timestamp,
          labels: [...nextLabels],
          label,
        });
        emittedEvents.push('LabelAdd');
      }
    }

    for (const label of prevLabels) {
      if (!nextLabels.has(label)) {
        await this.eventBus.emit('LabelRemove', {
          sessionId,
          sessionName,
          workspaceId: this.options.workspaceId,
          timestamp,
          labels: [...nextLabels],
          label,
        });
        emittedEvents.push('LabelRemove');
      }
    }

    // Flag change
    const wasFlagged = prev.isFlagged ?? false;
    const isFlagged = next.isFlagged ?? false;
    if (wasFlagged !== isFlagged) {
      await this.eventBus.emit('FlagChange', {
        sessionId,
        sessionName,
        workspaceId: this.options.workspaceId,
        timestamp,
        labels,
        isFlagged,
      });
      emittedEvents.push('FlagChange');
    }

    // Session status change
    if (prev.sessionStatus !== next.sessionStatus) {
      await this.eventBus.emit('SessionStatusChange', {
        sessionId,
        sessionName,
        workspaceId: this.options.workspaceId,
        timestamp,
        labels,
        oldState: prev.sessionStatus ?? '',
        newState: next.sessionStatus ?? '',
      });
      emittedEvents.push('SessionStatusChange');
    }

    // Update stored metadata
    this.lastKnownMetadata.set(sessionId, { ...next });

    if (emittedEvents.length > 0) {
      log.debug(`[AutomationSystem] Emitted ${emittedEvents.length} events for session ${sessionId}: ${emittedEvents.join(', ')}`);
    }

    return emittedEvents;
  }

  /**
   * Remove session metadata tracking.
   * Call this when a session is deleted.
   */
  removeSessionMetadata(sessionId: string): void {
    this.lastKnownMetadata.delete(sessionId);
    log.debug(`[AutomationSystem] Removed metadata for session ${sessionId}`);
  }

  /**
   * Get stored metadata for a session.
   */
  getSessionMetadata(sessionId: string): SessionMetadataSnapshot | undefined {
    return this.lastKnownMetadata.get(sessionId);
  }

  /**
   * Set initial metadata for a session (without emitting events).
   * Call this when loading existing sessions.
   */
  setInitialSessionMetadata(sessionId: string, metadata: SessionMetadataSnapshot): void {
    this.lastKnownMetadata.set(sessionId, { ...metadata });
  }

  // ============================================================================
  // Direct Event Emission
  // ============================================================================

  /**
   * Emit a LabelConfigChange event.
   * Call this when labels/config.json changes.
   */
  async emitLabelConfigChange(): Promise<void> {
    await this.eventBus.emit('LabelConfigChange', {
      workspaceId: this.options.workspaceId,
      timestamp: Date.now(),
    });
  }

  /**
   * Emit an event directly (for edge cases).
   */
  async emit<T extends AutomationEvent>(event: T, payload: EventPayloadMap[T]): Promise<void> {
    if (event === 'SchedulerTick' && this.options.occurrences) return this.clockTick(payload.timestamp);
    await this.eventBus.emit(event, payload);
  }

  // ============================================================================
  // Agent Event Execution (Backend-Agnostic)
  // ============================================================================

  /**
   * Execute agent event automations from the embedded backend.
   *
   * For each matching automation matcher, builds env vars and evaluates matching.
   * Agent-event actions have no executor. Matching is diagnostic, never a successful run.
   * Catches all errors — automations must never break the agent flow.
   *
   * @param signal - Optional AbortSignal for cancelling automation execution on abort
   * @returns Number of matched matchers (for diagnostics/testing)
   */
  async executeAgentEvent(event: AgentEvent, input: AgentAutomationInput, signal?: AbortSignal): Promise<number> {
    if (!this.config) return 0;

    const matchers = this.config.automations[event];
    if (!matchers?.length) return 0;

    let matchedCount = 0;

    for (const matcher of matchers) {
      if (!matcherMatchesAgentInput(matcher, event, input)) continue;

      matchedCount++;

      // Note: Command execution has been removed. Prompt-based execution for
      // agent events is not yet implemented. This method currently only
      // validates matching (including condition gating) — actual execution is a no-op.
      if (signal?.aborted) break;
      await appendAutomationHistoryEntry(this.options.workspaceRootPath, {
        id: matcher.id ?? generateShortId(), ts: Date.now(), type: 'agent_event', event,
        status: 'unsupported', ok: false, unsupported: true,
        error: 'Agent-event actions are not supported. Use tool-call-rules.json for deterministic blocking.',
      });
      log.debug(`[AutomationSystem] Matched ${event} automation: unsupported, no action executed`);
    }

    return matchedCount;
  }

  // ============================================================================
  // Lifecycle
  // ============================================================================

  /**
   * Check if the system has been disposed.
   */
  isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Dispose the automation system, cleaning up all resources.
   */
  async dispose(): Promise<void> {
    if (this.disposed) return;

    log.debug(`[AutomationSystem] Disposing for workspace: ${this.options.workspaceId}`);

    // Stop scheduler
    this.disposed = true;
    this.stopScheduler();
    await this.options.occurrences?.drain();
    this.options.occurrences?.close();

    // Dispose handlers
    this.promptHandler?.dispose();
    this.webhookHandler?.dispose();
    this.scriptHandler?.dispose();
    await this.eventLogHandler?.dispose();

    // Dispose event bus
    this.eventBus.dispose();

    // Clear metadata
    this.lastKnownMetadata.clear();

    this.disposed = true;
    log.debug(`[AutomationSystem] Disposed`);
  }
}
