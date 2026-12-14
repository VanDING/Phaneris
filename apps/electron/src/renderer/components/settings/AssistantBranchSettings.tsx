import * as React from 'react'
import { useTranslation } from 'react-i18next'
import type { ResidentContextState } from '@phaneris/session-tools-core/resident-context-contracts'
import { Button } from '@/components/ui/button'
import { settingsEscape } from './settings-escape'
import { SettingsRow } from './index'

export function AssistantBranchSettings({ workspaceId }: { workspaceId: string }) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<string[]>([])
  const [page, setPage] = React.useState<ResidentContextState>()
  const [offset, setOffset] = React.useState(0)
  const [generation, refresh] = React.useReducer((value) => value + 1, 0)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string>()

  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setPage(undefined)
    setError(undefined)
    void window.electronAPI
      .residentAssistantContext(workspaceId, { action: 'manage_branches', offset, limit: 20 })
      .then(
        (result) => {
          if (!cancelled) setPage(result)
        },
        (failure) => {
          if (!cancelled) setError(String(failure))
        }
      )
    return () => {
      cancelled = true
    }
  }, [open, workspaceId, offset, generation])

  const remove = async () => {
    if (!selected.length || busy) return
    setBusy(true)
    setError(undefined)
    try {
      await window.electronAPI.residentAssistantContext(workspaceId, { action: 'delete_branches', branchIds: selected })
      setSelected([])
      setOffset(0)
      refresh()
      setOpen(false)
    } catch (failure) {
      setError(t('settings.assistant.branchesFailed', { error: String(failure) }))
    } finally {
      setBusy(false)
    }
  }

  function toggle(next: boolean) {
    if (busy) return
    if (next) {
      setOffset(0)
      setSelected([])
      setPage(undefined)
      setError(undefined)
    }
    setOpen(next)
  }

  return (
    <>
      <SettingsRow label={t('settings.assistant.branches')}>
        <Button size="sm" variant="outline" aria-expanded={open} onClick={() => toggle(!open)}>
          {t('settings.assistant.manageBranches')}
        </Button>
      </SettingsRow>
      {open && (
        <div className="space-y-4 py-4" {...settingsEscape(() => toggle(false))}>
          <p className="text-body text-text-secondary">{t('settings.assistant.branchesDescription')}</p>
          <div className="max-h-64 space-y-1 overflow-auto">
            {page?.branches?.items.map((branch) => {
              const blockers = page.branchHolders?.filter((item) => item.branchId === branch.id) ?? []
              return (
                <label key={branch.id} className="flex items-start gap-2 py-1 text-body">
                  <input
                    type="checkbox"
                    className="craft-control shrink-0"
                    checked={selected.includes(branch.id)}
                    disabled={busy || blockers.length > 0 || (selected.length >= 200 && !selected.includes(branch.id))}
                    onChange={(event) =>
                      setSelected((current) =>
                        event.target.checked ? [...current, branch.id] : current.filter((id) => id !== branch.id)
                      )
                    }
                  />
                  <span className="min-w-0 break-words">
                    {branch.label}
                    <time
                      className="block text-meta text-text-secondary"
                      dateTime={new Date(branch.updatedAt).toISOString()}
                    >
                      {new Date(branch.updatedAt).toLocaleDateString(i18n.resolvedLanguage)}
                    </time>
                    {blockers.length > 0 && (
                      <span className="block text-meta text-info-text">
                        {t('settings.assistant.branchInUse', { names: blockers.map((item) => item.title).join(', ') })}
                      </span>
                    )}
                  </span>
                </label>
              )
            })}
            {page?.branches?.total === 0 && (
              <p className="text-body text-text-secondary">{t('settings.assistant.noBranches')}</p>
            )}
            {!page && !error && <p role="status">{t('residentAssistant.loading')}</p>}
          </div>
          {((page?.branches?.nextOffset ?? null) !== null || offset > 0) && (
            <div className="flex justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || offset === 0}
                onClick={() => setOffset(Math.max(0, offset - 20))}
              >
                {t('settings.assistant.previousBranches')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || page?.branches?.nextOffset == null}
                onClick={() => setOffset(page!.branches!.nextOffset!)}
              >
                {t('settings.assistant.nextBranches')}
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="break-words text-label text-destructive-text">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => toggle(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!selected.length || busy || !page}
              onClick={() => void remove()}
            >
              {t('settings.assistant.deleteBranches', { count: selected.length })}
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
