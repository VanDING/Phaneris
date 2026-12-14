import { useState, useEffect } from 'react'
import type { PersonalUsageReport } from '@phaneris/shared/protocol'

const REPORT_REFRESH_AGE = 30 * 60_000

export function usePersonalUsage() {
  const [report, setReport] = useState<PersonalUsageReport>()
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'unsupported'>('loading')
  const [revision, reload] = useState(0)
  useEffect(() => {
    const api = window.electronAPI
    if (!api.getPersonalUsage) {
      setState('unsupported')
      return
    }
    let active = true
    const getUsage = api.getPersonalUsage
    setState('loading')
    void (async () => {
      const snapshot = await getUsage(revision > 0)
      if (!active) return
      if (!snapshot) {
        setState('unsupported')
        return
      }
      setReport(snapshot.report)
      // Only a stale snapshot needs a second read. A manual refresh already fetched new data.
      if (revision === 0 && Date.now() - snapshot.computedAt >= REPORT_REFRESH_AGE) {
        const updated = await getUsage(true)
        if (!active) return
        if (updated) setReport(updated.report)
      }
      setState('ready')
    })().catch(() => {
      if (active) setState('error')
    })
    return () => {
      active = false
    }
  }, [revision])
  return { report, state, refresh: () => reload((n) => n + 1) }
}
