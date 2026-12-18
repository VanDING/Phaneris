/** Shared status, provider credentials and connectivity for the decide model selector. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@phaneris/ui/ui/toast'
import type {
  DecideModelSettingsPatch,
  DecideModelStatus,
  DecisionProviderId,
  DecisionServerProbe,
  DecisionTestResult,
} from '../../../shared/types'

export interface DecideModelSettings {
  decisionLoadError: string | null
  savingDecisions: boolean
  decisionStatus: DecideModelStatus | null
  decisionKeyDraft: string
  setDecisionKeyDraft: (value: string) => void
  decisionModelDraft: string
  setDecisionModelDraft: (value: string) => void
  decisionBaseUrlDraft: string
  setDecisionBaseUrlDraft: (value: string) => void
  decisionTesting: boolean
  decisionTestResult: DecisionTestResult | null
  decisionProbe: DecisionServerProbe | null
  decisionProbing: boolean
  refreshDecisionStatus: (seedDrafts: boolean) => Promise<void>
  updateDecisionSettings: (patch: DecideModelSettingsPatch) => Promise<boolean>
  probeDecisionServer: (baseUrl?: string) => Promise<void>
  handleDecisionKeySourceChange: (value: string) => void
  commitDecisionField: (field: 'model' | 'baseUrl', value: string) => void
  handleSaveDecisionKey: () => Promise<void>
  handleRemoveDecisionKey: () => Promise<void>
  handleTestDecision: () => Promise<void>
}

/**
 * `refreshToken` exists because the decision status carries the reusable
 * connection list: a background model fetch re-emits `llmConnections`, and the
 * status has to follow it. Only the first load seeds the drafts.
 */
export function useDecideModelSettings(refreshToken: unknown): DecideModelSettings {
  const { t } = useTranslation()

  const [decisionLoadError, setDecisionLoadError] = useState<string | null>(null)
  const [savingDecisions, setSavingDecisions] = useState(false)
  const [decisionStatus, setDecisionStatus] = useState<DecideModelStatus | null>(null)
  const [decisionKeyDraft, setDecisionKeyDraft] = useState('')
  const [decisionModelDraft, setDecisionModelDraft] = useState('')
  const [decisionBaseUrlDraft, setDecisionBaseUrlDraft] = useState('')
  const [decisionTesting, setDecisionTesting] = useState(false)
  const [decisionTestResult, setDecisionTestResult] = useState<DecisionTestResult | null>(null)
  const [decisionProbe, setDecisionProbe] = useState<DecisionServerProbe | null>(null)
  const [decisionProbing, setDecisionProbing] = useState(false)
  const decisionDraftsSeededRef = useRef(false)
  const probeVersion = useRef(0)
  const testVersion = useRef(0)

  useEffect(() => {
    probeVersion.current++
    setDecisionProbe(null)
    setDecisionProbing(false)
  }, [decisionStatus?.settings.provider, decisionStatus?.settings.connectionSlug, decisionBaseUrlDraft])

  useEffect(() => {
    testVersion.current++
    setDecisionTestResult(null)
    setDecisionTesting(false)
  }, [
    decisionStatus?.settings.provider,
    decisionStatus?.settings.connectionSlug,
    decisionBaseUrlDraft,
    decisionModelDraft,
    decisionKeyDraft,
  ])

  const refreshDecisionStatus = useCallback(async (seedDrafts: boolean) => {
    if (typeof window.electronAPI?.getDecideModelStatus !== 'function') return
    try {
      const status = await window.electronAPI.getDecideModelStatus()
      setDecisionStatus(status)
      setDecisionLoadError(null)
      if (seedDrafts) {
        setDecisionModelDraft(status.settings.model ?? '')
        setDecisionBaseUrlDraft(status.settings.baseUrl ?? '')
        decisionDraftsSeededRef.current = true
      }
    } catch (error) {
      setDecisionLoadError(error instanceof Error ? error.message : String(error))
      console.error('Failed to load decision model settings:', error)
    }
  }, [])

  // Reusable connections come from the LLM connection list, so refresh with it
  // (background model fetches re-emit that list; only the first load seeds drafts).
  useEffect(() => {
    void refreshDecisionStatus(!decisionDraftsSeededRef.current)
  }, [refreshDecisionStatus, refreshToken])

  const updateDecisionSettings = useCallback(
    async (patch: DecideModelSettingsPatch) => {
      setSavingDecisions(true)
      try {
        const next = await window.electronAPI.setDecideModelSettings(patch)
        setDecisionStatus((prev) => (prev ? { ...prev, settings: next } : prev))
        setDecisionTestResult(null)
        await refreshDecisionStatus(false)
        // A provider/connection switch drops the model + base URL overrides server-side
        // (they belonged to the previous provider) — mirror that in the inputs.
        const providerChanged = 'provider' in patch || 'connectionSlug' in patch
        if (providerChanged || 'model' in patch) setDecisionModelDraft(next.model ?? '')
        if (providerChanged) setDecisionBaseUrlDraft(next.baseUrl ?? '')
        return true
      } catch (error) {
        console.error('Failed to update decision model settings:', error)
        toast.error(t('settings.ai.decisions.saveFailed'))
        return false
      } finally {
        setSavingDecisions(false)
      }
    },
    [t, refreshDecisionStatus],
  )

  const probeDecisionServer = useCallback(async (baseUrl?: string) => {
    if (typeof window.electronAPI?.probeDecisionServer !== 'function') return
    const version = ++probeVersion.current
    setDecisionProbing(true)
    try {
      const result = await window.electronAPI.probeDecisionServer(baseUrl ? { baseUrl } : undefined)
      if (version === probeVersion.current) setDecisionProbe(result)
    } catch (error) {
      console.error('Failed to probe decision server:', error)
      if (version === probeVersion.current) setDecisionProbe(null)
    } finally {
      if (version === probeVersion.current) setDecisionProbing(false)
    }
  }, [])

  const handleDecisionKeySourceChange = useCallback(
    (value: string) => {
      setDecisionKeyDraft('')
      if (value.startsWith('connection:')) {
        const slug = value.slice('connection:'.length)
        const provider = decisionStatus?.reusableConnections.find((c) => c.slug === slug)?.provider
        void updateDecisionSettings({ connectionSlug: slug, ...(provider ? { provider } : {}) })
      } else if (value.startsWith('provider:')) {
        void updateDecisionSettings({
          connectionSlug: null,
          provider: value.slice('provider:'.length) as DecisionProviderId,
        })
      }
    },
    [decisionStatus, updateDecisionSettings],
  )

  const commitDecisionField = useCallback(
    (field: 'model' | 'baseUrl', value: string) => {
      const current = decisionStatus?.settings[field] ?? ''
      if (value.trim() === current) return
      void updateDecisionSettings({ [field]: value.trim() || null })
    },
    [decisionStatus, updateDecisionSettings],
  )

  const handleSaveDecisionKey = useCallback(async () => {
    if (savingDecisions || !decisionStatus || !decisionKeyDraft.trim()) return
    setSavingDecisions(true)
    try {
      await window.electronAPI.setDecisionApiKey(decisionStatus.settings.provider, decisionKeyDraft.trim())
      setDecisionKeyDraft('')
      toast.success(t('settings.ai.decisions.keySaved'))
      await refreshDecisionStatus(false)
    } catch (error) {
      console.error('Failed to save decision model key:', error)
      toast.error(t('settings.ai.decisions.saveFailed'))
    } finally {
      setSavingDecisions(false)
    }
  }, [savingDecisions, decisionStatus, decisionKeyDraft, refreshDecisionStatus, t])

  const handleRemoveDecisionKey = useCallback(async () => {
    if (!decisionStatus || savingDecisions) return
    setSavingDecisions(true)
    try {
      await window.electronAPI.deleteDecisionApiKey(decisionStatus.settings.provider)
      testVersion.current++
      setDecisionTesting(false)
      setDecisionTestResult(null)
      toast.success(t('settings.ai.decisions.keyRemoved'))
      await refreshDecisionStatus(false)
    } catch (error) {
      console.error('Failed to remove decision model key:', error)
      toast.error(t('settings.ai.decisions.saveFailed'))
    } finally {
      setSavingDecisions(false)
    }
  }, [savingDecisions, decisionStatus, refreshDecisionStatus, t])

  const handleTestDecision = useCallback(async () => {
    const version = ++testVersion.current
    setDecisionTesting(true)
    setDecisionTestResult(null)
    try {
      const result = await window.electronAPI.testDecisionConnection({
        settings: { model: decisionModelDraft.trim() || null, baseUrl: decisionBaseUrlDraft.trim() || null },
        apiKey: decisionKeyDraft.trim() || undefined,
      })
      if (version === testVersion.current) setDecisionTestResult(result)
    } catch (error) {
      if (version === testVersion.current)
        setDecisionTestResult({
          ok: false,
          failure: { kind: 'unavailable', message: error instanceof Error ? error.message : String(error) },
        })
    } finally {
      if (version === testVersion.current) setDecisionTesting(false)
    }
  }, [decisionModelDraft, decisionBaseUrlDraft, decisionKeyDraft])

  return {
    decisionLoadError,
    savingDecisions,
    decisionStatus,
    decisionKeyDraft,
    setDecisionKeyDraft,
    decisionModelDraft,
    setDecisionModelDraft,
    decisionBaseUrlDraft,
    setDecisionBaseUrlDraft,
    decisionTesting,
    decisionTestResult,
    decisionProbe,
    decisionProbing,
    refreshDecisionStatus,
    updateDecisionSettings,
    probeDecisionServer,
    handleDecisionKeySourceChange,
    commitDecisionField,
    handleSaveDecisionKey,
    handleRemoveDecisionKey,
    handleTestDecision,
  }
}
