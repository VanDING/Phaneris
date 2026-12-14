import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  readDurationPreference,
  readViewPreference,
  saveDurationPreference,
  saveViewPreference,
  RUN_VIEWS,
} from '@phaneris/ui'

import {
  SettingsCard,
  SettingsSection,
  SettingsMenuSelectRow,
  SettingsRow,
  SettingsSegmentedControl,
  SettingsToggle,
} from '@/components/settings'

import { useDiffViewerSettings } from '@/lib/use-diff-viewer-settings'

export default function DisplaySettingsPage() {
  const { t } = useTranslation()
  const [diff, updateDiff] = useDiffViewerSettings()
  const [runView, setRunView] = useState(readViewPreference)
  const [duration, setDuration] = useState(readDurationPreference)

  return (
    <div data-section="display" data-setting="settings.pages.display" className="space-y-8">
      <SettingsSection title={t('settings.display.diff')}>
        <SettingsCard>
          <SettingsRow label={t('settings.display.layout')}>
            <SettingsSegmentedControl
              aria-label={t('settings.display.layout')}
              value={diff.diffStyle}
              options={[
                { value: 'unified', label: t('settings.display.unified') },
                { value: 'split', label: t('settings.display.split') },
              ]}
              onValueChange={(value) => updateDiff({ ...diff, diffStyle: value === 'split' ? 'split' : 'unified' })}
            />
          </SettingsRow>
          <SettingsToggle
            label={t('diff.enableBackground')}
            checked={!diff.disableBackground}
            onCheckedChange={(enabled) => updateDiff({ ...diff, disableBackground: !enabled })}
          />
        </SettingsCard>
        <div
          aria-hidden="true"
          className={
            'grid rounded-lg border border-border overflow-hidden font-mono text-body ' +
            (diff.diffStyle === 'split' ? 'grid-cols-2' : '')
          }
        >
          <code className={'px-4 py-2 text-destructive-text ' + (diff.disableBackground ? '' : 'bg-destructive/10')}>
            − const limit = 8
          </code>
          <code className={'px-4 py-2 text-success ' + (diff.disableBackground ? '' : 'bg-success/10')}>
            + const limit = 12
          </code>
        </div>
      </SettingsSection>
      <SettingsSection title={t('trajectory.views.label')} description={t('settings.display.remember')}>
        <SettingsCard>
          <SettingsMenuSelectRow
            label={t('settings.display.nextView')}
            value={runView}
            options={RUN_VIEWS.map((value) => ({ value, label: t(`trajectory.views.${value}`) }))}
            onValueChange={(value) => {
              const view = RUN_VIEWS.find((item) => item === value)
              if (!view) return
              setRunView(view)
              saveViewPreference(view)
            }}
          />
          <SettingsToggle
            label={t('trajectory.toolbar.duration')}
            checked={duration}
            onCheckedChange={(enabled) => {
              setDuration(enabled)
              saveDurationPreference(enabled)
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </div>
  )
}
