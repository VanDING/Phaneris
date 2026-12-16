import { ShortcutSections } from './ShortcutsPage'
/**
 * InputSettingsPage
 *
 * Input behavior settings that control how the chat input works.
 *
 * Settings:
 * - Auto Capitalisation (on/off)
 * - Spell Check (on/off)
 * - Send Message Key (Enter or ⌘+Enter)
 */

import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { isMac } from '@/lib/platform'
import { useEditableInputPreferences } from '@/hooks/useInputPreferences'

import {
  SettingsSection,
  SettingsCard,
  SettingsToggle,
  SettingsRow,
  SettingsSegmentedControl,
} from '@/components/settings'
export default function InputSettingsPage() {
  const { t } = useTranslation()

  const [{ autoCapitalisation, spellCheck, sendMessageKey }, setPreferences] = useEditableInputPreferences()

  const handleAutoCapitalisationChange = useCallback(
    async (enabled: boolean) => {
      setPreferences((current) => ({ ...current, autoCapitalisation: enabled }))
      await window.electronAPI.setAutoCapitalisation(enabled)
    },
    [setPreferences]
  )

  const handleSpellCheckChange = useCallback(
    async (enabled: boolean) => {
      setPreferences((current) => ({ ...current, spellCheck: enabled }))
      await window.electronAPI.setSpellCheck(enabled)
    },
    [setPreferences]
  )

  const handleSendMessageKeyChange = useCallback(
    (value: string) => {
      const key = value as 'enter' | 'cmd-enter'
      setPreferences((current) => ({ ...current, sendMessageKey: key }))
      window.electronAPI.setSendMessageKey(key)
    },
    [setPreferences]
  )

  return (
    <div data-section="input" data-setting="settings.input.title">
      <SettingsSection title={t('settings.input.typing')}>
        <SettingsCard>
          <SettingsRow label={t('settings.input.sendMessageWith')}>
            <SettingsSegmentedControl
              aria-label={t('settings.input.sendMessageWith')}
              value={sendMessageKey}
              onValueChange={handleSendMessageKeyChange}
              options={[
                { value: 'enter', label: t('settings.input.enterKey') },
                {
                  value: 'cmd-enter',
                  label: isMac ? t('settings.input.cmdEnterKey') : t('settings.input.ctrlEnterKey'),
                },
              ]}
            />
          </SettingsRow>
          <SettingsToggle
            label={t('settings.input.autoCapitalisation')}
            checked={autoCapitalisation}
            onCheckedChange={handleAutoCapitalisationChange}
          />
          <SettingsToggle
            label={t('settings.input.spellCheck')}
            checked={spellCheck}
            onCheckedChange={handleSpellCheckChange}
          />
        </SettingsCard>
        <details data-section="shortcuts" className="settings-fold">
          <summary>{t('settings.shortcuts.title')}</summary>
          <div className="space-y-6">
            <ShortcutSections />
          </div>
        </details>
      </SettingsSection>
    </div>
  )
}
