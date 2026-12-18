import { readFile } from 'fs/promises'
import { z } from 'zod'
import { assertSupportedAutomationRule, changeAutomationRules, describeAutomationRules, findAutomationRule, readAutomationConfig } from '@phaneris/shared/automations/config-store'
import { join } from 'path'
import { RPC_CHANNELS } from '@phaneris/shared/protocol'
import { getWorkspaceByNameOrId } from '@phaneris/shared/config/workspace-selection';
import { appendAutomationHistoryEntry } from '@phaneris/shared/automations/history-store'
import { AUTOMATION_HISTORY_MAX_RUNS_PER_MATCHER } from '@phaneris/shared/automations/constants'
import type { RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

// History file name — matches AUTOMATIONS_HISTORY_FILE from @phaneris/shared/automations/constants
const HISTORY_FILE = 'automations-history.jsonl'
interface HistoryEntry { id: string; ts: number; ok: boolean; sessionId?: string; prompt?: string; error?: string; skipped?: string; webhook?: { method: string; url: string; statusCode: number; durationMs: number; attempts?: number; error?: string; responseBody?: string; deliveryId?: string; outcome?: 'unknown' | 'retry_pending' } }

const ruleId = z.string().min(1)
const ruleChange = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('duplicate'), id: ruleId }),
  z.strictObject({ type: z.literal('delete'), ids: z.array(ruleId).min(1) }),
  z.strictObject({ type: z.literal('setEnabled'), ids: z.array(ruleId).min(1), enabled: z.boolean() }),
])

export const HANDLED_CHANNELS = [
  RPC_CHANNELS.automations.GET,
  RPC_CHANNELS.automations.TEST,
  RPC_CHANNELS.automations.CHANGE,
  RPC_CHANNELS.automations.GET_HISTORY,
  RPC_CHANNELS.automations.GET_LAST_EXECUTED,
  RPC_CHANNELS.automations.REPLAY,
] as const

export function registerAutomationsHandlers(server: RpcServer, deps: HandlerDeps): void {
  const log = deps.platform.logger

  server.handle(RPC_CHANNELS.automations.GET, (_ctx, workspaceId: string) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error('Workspace not found')
    try {
      return describeAutomationRules(readAutomationConfig(workspace.rootPath))
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      return { rules: [], diagnostics: [error.message], schedulerTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    }
  })

  server.handle(RPC_CHANNELS.automations.CHANGE, (_ctx, workspaceId: string, change: unknown) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error('Workspace not found')
    return changeAutomationRules(workspace.rootPath, ruleChange.parse(change))
  })

  server.handle(RPC_CHANNELS.automations.TEST, async (_ctx, payload: import('@phaneris/shared/protocol').TestAutomationPayload) => {
    const workspace = getWorkspaceByNameOrId(payload.workspaceId)
    if (!workspace) throw new Error('Workspace not found')

    if (payload.automationId) {
      const { matcher } = findAutomationRule(readAutomationConfig(workspace.rootPath), payload.automationId)
      assertSupportedAutomationRule(matcher)
    }

    const results: import('@phaneris/shared/protocol').TestAutomationActionResult[] = []
    const { parsePromptReferences } = await import('@phaneris/shared/automations')
    const { executeWebhookRequest, createWebhookHistoryEntry, createPromptHistoryEntry } = await import('@phaneris/shared/automations/webhook-utils')

    for (const action of payload.actions) {
      const start = Date.now()

      if (action.type === 'message') {
        const { MessageActionSchema } = await import('@phaneris/shared/automations')
        try {
          const delivery = MessageActionSchema.parse(action)
          if (delivery.file) {
            const {getArtifact} = await import('@phaneris/shared/artifacts')
            getArtifact({workspaceRootPath:workspace.rootPath},delivery.file.artifactId,delivery.file.revision)
          }
          results.push({type:'message',success:true,preview:true,channelId:delivery.channelId,duration:Date.now()-start})
        } catch (error) {
          results.push({type:'message',success:false,preview:true,channelId:action.channelId,error:String(error),duration:Date.now()-start})
        }
        continue
      }

      if (action.type === 'webhook') {
        // Execute webhook action using shared utility (no env expansion for test — raw URLs)
        // Cast needed: protocol DTO uses loose `method?: string`, WebhookAction uses strict union
        const result = await executeWebhookRequest(action as import('@phaneris/shared/automations').WebhookAction)
        const method = action.method ?? 'POST'

        results.push({
          ...result,
          duration: Date.now() - start,
        })

        if (payload.automationId) {
          const entry = createWebhookHistoryEntry({
            matcherId: payload.automationId,
            ok: result.success,
            method,
            url: action.url as string,
            statusCode: result.statusCode,
            durationMs: result.durationMs ?? 0,
            error: result.error,
            responseBody: result.responseBody,
          })
          try {
            await appendAutomationHistoryEntry(workspace.rootPath, entry)
          } catch (e) {
            log.warn('[Automations] Failed to write history:', e)
          }
        }
        continue
      }

      if (action.type === 'script') {
        // Execute the script through the same executor the ScriptHandler uses,
        // with a synthesized SchedulerTick env (tests simulate the cron path).
        // Timeout is clamped below the 30s RPC timeout so a slow script fails
        // the test visibly instead of tripping the transport (see #943).
        const { executeScriptAction, createScriptHistoryEntry, buildScriptEnv } = await import('@phaneris/shared/automations')
        const env = buildScriptEnv(
          'SchedulerTick',
          { workspaceId: payload.workspaceId, timestamp: Date.now() },
          { workspaceRootPath: workspace.rootPath, page: action.page },
        )
        const result = await executeScriptAction(
          {
            type: 'script',
            script: action.script,
            args: action.args,
            runtime: action.runtime,
            timeoutMs: Math.min(action.timeoutMs ?? 25_000, 25_000),
            page: action.page,
          },
          { workspaceRootPath: workspace.rootPath, env },
        )

        results.push({
          type: 'script',
          success: result.success,
          script: result.script,
          exitCode: result.exitCode,
          ...(result.stdout ? { stdout: result.stdout.slice(0, 2000) } : {}),
          ...(result.success || !result.stderr ? {} : { error: result.stderr.slice(0, 2000) }),
          duration: Date.now() - start,
        })

        if (payload.automationId) {
          const entry = createScriptHistoryEntry({ matcherId: payload.automationId, result })
          try {
            await appendAutomationHistoryEntry(workspace.rootPath, entry)
          } catch (e) {
            log.warn('[Automations] Failed to write history:', e)
          }
        }
        continue
      }

      // Prompt action
      // Parse @mentions from the prompt to resolve source/skill references
      const references = parsePromptReferences(action.prompt)

      try {
        const { sessionId } = await deps.sessionManager.executePromptAutomation({
          workspaceId: payload.workspaceId,
          workspaceRootPath: workspace.rootPath,
          prompt: action.prompt,
          labels: payload.labels,
          permissionMode: payload.permissionMode,
          mentions: references.mentions,
          llmConnection: action.llmConnection,
          model: action.model,
          thinkingLevel: action.thinkingLevel,
          automationName: payload.automationName,
          automationId: payload.automationId,
          trigger: 'test',
          telegramTopic: payload.telegramTopic,
          // Test = "did it launch + start producing output", not "did the whole
          // turn finish". Return once the session is created so a long run doesn't
          // trip the 30s RPC timeout (craft-agents-oss#943).
          waitForCompletion: false,
        })
        results.push({
          type: 'prompt',
          success: true,
          sessionId,
          duration: Date.now() - start,
        })

        // Write history entry for test runs
        if (payload.automationId) {
          const entry = createPromptHistoryEntry({ matcherId: payload.automationId, ok: true, sessionId, prompt: action.prompt })
          try {
            await appendAutomationHistoryEntry(workspace.rootPath, entry)
          } catch (e) {
            log.warn('[Automations] Failed to write history:', e)
          }
        }
      } catch (err: unknown) {
        results.push({
          type: 'prompt',
          success: false,
          stderr: (err as Error).message,
          duration: Date.now() - start,
        })

        // Write failed history entry
        if (payload.automationId) {
          const entry = createPromptHistoryEntry({ matcherId: payload.automationId, ok: false, error: (err as Error).message, prompt: action.prompt })
          try {
            await appendAutomationHistoryEntry(workspace.rootPath, entry)
          } catch (e) {
            log.warn('[Automations] Failed to write history:', e)
          }
        }
      }
    }

    return { actions: results } satisfies import('@phaneris/shared/protocol').TestAutomationResult
  })

  // Read execution history for a specific automation
  server.handle(RPC_CHANNELS.automations.GET_HISTORY, async (_ctx, workspaceId: string, automationId: string, limit: number = AUTOMATION_HISTORY_MAX_RUNS_PER_MATCHER) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error('Workspace not found')

    const clampedLimit = Math.max(1, Math.min(limit, AUTOMATION_HISTORY_MAX_RUNS_PER_MATCHER))
    const historyPath = join(workspace.rootPath, HISTORY_FILE)
    try {
      const content = await readFile(historyPath, 'utf-8')
      const lines = content.trim().split('\n').filter(Boolean)

      const deliveries = new Set<string>()
      return lines.reverse()
        .map(line => { try { return JSON.parse(line) } catch { return null } })
        .filter((e): e is HistoryEntry => e?.id === automationId)
        .filter(entry => {
          const id = entry.webhook?.deliveryId
          if (!id) return true
          if (deliveries.has(id)) return false
          deliveries.add(id)
          return true
        })
        .slice(0, clampedLimit)
    } catch {
      return [] // File doesn't exist yet
    }
  })

  // Replay webhook actions for a specific automation matcher
  server.handle(RPC_CHANNELS.automations.REPLAY, async (_ctx, workspaceId: string, automationId: string) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error('Workspace not found')

    const matcher = describeAutomationRules(readAutomationConfig(workspace.rootPath)).rules.find(rule => rule.id === automationId)
    if (!matcher) throw new Error('Automation not found')
    assertSupportedAutomationRule(matcher)

    const webhookActions = (matcher.actions ?? []).filter(a => a.type === 'webhook')
    if (webhookActions.length === 0) {
      const hasScripts = (matcher.actions ?? []).some(a => a.type === 'script')
      throw new Error(hasScripts
        ? 'No webhook actions to replay — script actions re-run via "Run test"'
        : 'No webhook actions to replay')
    }

    const { executeWebhookRequest, createWebhookHistoryEntry } = await import('@phaneris/shared/automations/webhook-utils')
    const results = await Promise.all(
      webhookActions.map(a => executeWebhookRequest(a))
    )

    // Write history entries for replay — use index to correctly attribute method per action
    for (let i = 0; i < results.length; i++) {
      const result = results[i]!
      const action = webhookActions[i]!
      const entry = createWebhookHistoryEntry({
        matcherId: automationId,
        ok: result.success,
        method: (action as { method?: string }).method,
        url: result.url,
        statusCode: result.statusCode,
        durationMs: result.durationMs ?? 0,
        error: result.error,
      })
      try {
        await appendAutomationHistoryEntry(workspace.rootPath, entry)
      } catch (e) {
        log.warn('[Automations] Failed to write replay history:', e)
      }
    }

    return { results: results.map(r => ({ ...r, duration: r.durationMs ?? 0 })) }
  })

  // Return last execution timestamp for all automations
  server.handle(RPC_CHANNELS.automations.GET_LAST_EXECUTED, async (_ctx, workspaceId: string) => {
    const workspace = getWorkspaceByNameOrId(workspaceId)
    if (!workspace) throw new Error('Workspace not found')

    const historyPath = join(workspace.rootPath, HISTORY_FILE)
    try {
      const content = await readFile(historyPath, 'utf-8')
      const result: Record<string, number> = {}
      for (const line of content.trim().split('\n')) {
        try {
          const entry = JSON.parse(line)
          // Skipped runs do not advance the last execution time.
          if (entry.id && entry.ts && !entry.skipped) result[entry.id] = entry.ts
        } catch { /* skip malformed lines */ }
      }
      return result
    } catch {
      return {}
    }
  })
}
