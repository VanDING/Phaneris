/**
 * useAutomations
 *
 * Encapsulates all automations state management:
 * - Loading automations from automations.json
 * - Subscribing to live updates
 * - Test, toggle, duplicate, delete handlers
 * - Delete confirmation state
 * - Syncing automations to Jotai atom for cross-component access
 */

import { useState, useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useSetAtom } from 'jotai'
import { toast } from '@phaneris/ui/ui/toast'
import { automationsAtom } from '@/atoms/automations'
import { formatAutomationSummary, type AutomationListItem, type TestResult, type ExecutionEntry } from '@/components/automations/types'

export interface UseAutomationsResult {
  automations: AutomationListItem[]
  diagnostics: string[]
  ready: boolean
  failed: boolean
  reload: () => Promise<void>
  automationTestResults: Record<string, TestResult>
  automationPendingDelete: string | null
  pendingDeleteAutomation: AutomationListItem | undefined
  setAutomationPendingDelete: (id: string | null) => void
  handleTestAutomation: (automationId: string) => void
  handleToggleAutomation: (automationId: string) => void
  handleDuplicateAutomation: (automationId: string) => void
  handleDeleteAutomation: (automationId: string) => void
  confirmDeleteAutomation: () => void
  getAutomationHistory: (automationId: string) => Promise<ExecutionEntry[]>
  handleReplayAutomation: (automationId: string) => void
}

export function useAutomations(
  activeWorkspaceId: string | null | undefined,
): UseAutomationsResult {
  const { t } = useTranslation()
  const [loadedWorkspace, setLoadedWorkspace] = useState<string | null>(null)
  const [failedWorkspace, setFailedWorkspace] = useState<string | null>(null)
  const [automations, setAutomations] = useState<AutomationListItem[]>([])
  const [diagnostics, setDiagnostics] = useState<string[]>([])
  const [automationTestResults, setAutomationTestResults] = useState<Record<string, TestResult>>({})
  const [automationPendingDelete, setAutomationPendingDelete] = useState<string | null>(null)
  const requestVersion = useRef(0)

  // Sync automations to Jotai atom for cross-component access (MainContentPanel)
  const setAutomationsAtom = useSetAtom(automationsAtom)
  useEffect(() => {
    setAutomationsAtom(loadedWorkspace === activeWorkspaceId ? automations : [])
  }, [activeWorkspaceId, automations, loadedWorkspace, setAutomationsAtom])

  // Load automations from server and hydrate lastExecutedAt from history in one step.
  // This avoids the race where a config reload wipes timestamps before the
  // history effect can re-merge them.
  const loadAndHydrate = useCallback(async () => {
    const version = ++requestVersion.current
    if (!activeWorkspaceId) {
      setAutomations([])
      setDiagnostics([])
      setLoadedWorkspace(null)
      return
    }
    setFailedWorkspace(null)
    try {
      const { rules, diagnostics, schedulerTimezone } = await window.electronAPI.getAutomations(activeWorkspaceId)
      const items: AutomationListItem[] = rules.map(rule => ({
        ...rule, schedulerTimezone, summary: formatAutomationSummary(rule, schedulerTimezone),
      }))
      if (version !== requestVersion.current) return
      try {
        const map = await window.electronAPI.getAutomationLastExecuted(activeWorkspaceId)
        for (const item of items) {
          item.lastExecutedAt = map[item.id] ?? item.lastExecutedAt
        }
      } catch { /* history unavailable — timestamps stay undefined */ }
      if (version === requestVersion.current) {
        setAutomations(items)
        setDiagnostics(diagnostics)
        setLoadedWorkspace(activeWorkspaceId)
      }
    } catch {
      if (version === requestVersion.current) {
        setLoadedWorkspace(null)
        setFailedWorkspace(activeWorkspaceId)
      }
    }
  }, [activeWorkspaceId])

  // Initial load
  useEffect(() => {
    void loadAndHydrate()
    return () => { requestVersion.current += 1 }
  }, [loadAndHydrate])

  // Subscribe to live automations updates (when automations.json changes on disk)
  useEffect(() => {
    if (!activeWorkspaceId) return
    const cleanup = window.electronAPI.onAutomationsChanged(() => { loadAndHydrate() })
    return () => { cleanup() }
  }, [activeWorkspaceId, loadAndHydrate])

  // Shared lookup — avoids repeating automations.find() in every callback
  const findAutomation = useCallback((id: string) => automations.find(h => h.id === id), [automations])

  // Test automation — aggregate all action results
  const handleTestAutomation = useCallback((automationId: string) => {
    const automation = findAutomation(automationId)
    if (!automation || !activeWorkspaceId) return

    setAutomationTestResults(prev => ({ ...prev, [automationId]: { state: 'running' } }))

    window.electronAPI.testAutomation({
      workspaceId: activeWorkspaceId,
      automationId: automation.id,
      automationName: automation.name,
      actions: automation.actions,
      permissionMode: automation.permissionMode,
      labels: automation.labels,
      telegramTopic: automation.telegramTopic,
    }).then((result) => {
      const actions = result.actions
      if (!actions || actions.length === 0) {
        setAutomationTestResults(prev => ({ ...prev, [automationId]: { state: 'error', stderr: 'No actions to execute' } }))
        return
      }
      const hasError = actions.some(a => !a.success)
      const state = hasError ? 'error' : 'success'
      const stderr = actions.map(a => ('stderr' in a ? a.stderr : 'error' in a ? a.error : undefined)).filter(Boolean).join('\n')
      const duration = actions.reduce((sum, a) => sum + (a.duration ?? 0), 0)
      setAutomationTestResults(prev => ({
        ...prev,
        [automationId]: {
          state,
          stderr: stderr || undefined,
          preview: actions.filter(a => a.type === 'message' && a.preview).map(a => a.type === 'message' ? a.channelId : '').join(', ') || undefined,
          duration: duration || undefined,
        },
      }))
    }).catch((err: Error) => {
      setAutomationTestResults(prev => ({ ...prev, [automationId]: { state: 'error', stderr: err.message } }))
    })
  }, [findAutomation, activeWorkspaceId])

  const handleToggleAutomation = useCallback((automationId: string) => {
    const automation = findAutomation(automationId)
    if (!automation || !activeWorkspaceId) return
    window.electronAPI.changeAutomationRules(activeWorkspaceId, {
      type: 'setEnabled', ids: [automation.id], enabled: !automation.enabled,
    }).catch(() => {
      toast.error(t('toast.failedToToggleAutomation'))
    })
  }, [findAutomation, activeWorkspaceId, t])

  const handleDuplicateAutomation = useCallback((automationId: string) => {
    const automation = findAutomation(automationId)
    if (!automation || !activeWorkspaceId) return
    window.electronAPI.changeAutomationRules(activeWorkspaceId, { type: 'duplicate', id: automation.id })
      .catch(() => toast.error(t('toast.failedToDuplicateAutomation')))
  }, [findAutomation, activeWorkspaceId, t])

  // Delete: show confirmation dialog
  const handleDeleteAutomation = useCallback((automationId: string) => {
    setAutomationPendingDelete(automationId)
  }, [])

  const pendingDeleteAutomation = automationPendingDelete ? findAutomation(automationPendingDelete) : undefined

  const confirmDeleteAutomation = useCallback(() => {
    if (!pendingDeleteAutomation || !activeWorkspaceId) return
    window.electronAPI.changeAutomationRules(activeWorkspaceId, { type: 'delete', ids: [pendingDeleteAutomation.id] })
      .catch(() => toast.error(t('toast.failedToDeleteAutomation')))
    setAutomationPendingDelete(null)
  }, [pendingDeleteAutomation, activeWorkspaceId, t])

  // Fetch execution history for a specific automation
  const getAutomationHistory = useCallback(async (automationId: string): Promise<ExecutionEntry[]> => {
    if (!activeWorkspaceId) return []
    try {
      const entries = await window.electronAPI.getAutomationHistory(activeWorkspaceId, automationId, 20)
      const automation = findAutomation(automationId)
      return entries.map(e => ({
        id: e.webhook?.deliveryId ?? `${e.id}-${e.ts}`,
        automationId: e.id,
        event: automation?.event ?? 'LabelAdd',
        status: e.webhook?.outcome ?? (e.unsupported ? 'unsupported' as const : e.skipped ? 'skipped' as const : e.ok ? 'success' as const : 'error' as const),
        duration: e.webhook?.durationMs ?? 0,
        timestamp: e.ts,
        sessionId: e.sessionId,
        actionSummary: e.unsupported ? t('automations.unsupportedSummary') : e.skipped
          ? t('automations.skippedSummary', { reason: e.skipped })
          : e.webhook
          ? `Webhook ${e.webhook.method} ${e.webhook.url}${e.webhook.attempts && e.webhook.attempts > 1 ? ` (${e.webhook.attempts} attempts)` : ''}`
          : e.prompt,
        error: e.webhook?.error ?? e.error,
        webhookDetails: e.webhook ? {
          deliveryId: e.webhook.deliveryId,
          outcome: e.webhook.outcome,
          method: e.webhook.method,
          url: e.webhook.url,
          statusCode: e.webhook.statusCode,
          durationMs: e.webhook.durationMs,
          attempts: e.webhook.attempts,
          error: e.webhook.error,
          responseBody: e.webhook.responseBody,
        } : undefined,
      }))
    } catch {
      return []
    }
  }, [activeWorkspaceId, findAutomation, t])

  // Replay failed webhook actions for a specific automation
  const handleReplayAutomation = useCallback((automationId: string) => {
    if (!activeWorkspaceId) return
    window.electronAPI.replayAutomation(activeWorkspaceId, automationId)
      .then(() => {
        toast.success(t('toast.webhookReplayCompleted'))
      })
      .catch((err: Error) => {
        toast.error(t("toast.replayFailed", { error: err.message }))
      })
  }, [activeWorkspaceId, t])

  return {
    ready: !!activeWorkspaceId && loadedWorkspace === activeWorkspaceId,
    failed: !!activeWorkspaceId && failedWorkspace === activeWorkspaceId,
    reload: loadAndHydrate,
    automations: loadedWorkspace === activeWorkspaceId ? automations : [],
    diagnostics: loadedWorkspace === activeWorkspaceId ? diagnostics : [],
    automationTestResults,
    automationPendingDelete,
    pendingDeleteAutomation,
    setAutomationPendingDelete,
    handleTestAutomation,
    handleToggleAutomation,
    handleDuplicateAutomation,
    handleDeleteAutomation,
    confirmDeleteAutomation,
    getAutomationHistory,
    handleReplayAutomation,
  }
}
