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
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { routes } from '@/lib/navigate'
import { isMac } from '@/lib/platform'
import { useInputPreferences } from '@/hooks/useInputPreferences'
import type { DetailsPageMeta } from '@/lib/navigation-registry'

import {
  SettingsSection,
  SettingsCard,
  SettingsToggle,
  SettingsMenuSelectRow,
} from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'input',
}

// ============================================
// Main Component
// ============================================

export default function InputSettingsPage() {
  const { t } = useTranslation()

  const [{ autoCapitalisation, spellCheck, sendMessageKey }, setPreferences] = useInputPreferences()

  const handleAutoCapitalisationChange = useCallback(async (enabled: boolean) => {
    setPreferences(current => ({ ...current, autoCapitalisation: enabled }))
    await window.electronAPI.setAutoCapitalisation(enabled)
  }, [setPreferences])

  const handleSpellCheckChange = useCallback(async (enabled: boolean) => {
    setPreferences(current => ({ ...current, spellCheck: enabled }))
    await window.electronAPI.setSpellCheck(enabled)
  }, [setPreferences])

  const handleSendMessageKeyChange = useCallback((value: string) => {
    const key = value as 'enter' | 'cmd-enter'
    setPreferences(current => ({ ...current, sendMessageKey: key }))
    window.electronAPI.setSendMessageKey(key)
  }, [setPreferences])

  return (
    <div className="h-full flex flex-col">
      <PanelHeader title={t("settings.input.title")} actions={<HeaderMenu route={routes.view.settings('input')} />} />
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="px-5 py-7 max-w-3xl mx-auto">
            <div className="space-y-8">
              {/* Typing Behavior */}
              <SettingsSection title={t("settings.input.typing")} description={t("settings.input.typingDesc")}>
                <SettingsCard>
                  <SettingsToggle
                    label={t("settings.input.autoCapitalisation")}
                    description={t("settings.input.autoCapitalisationDesc")}
                    checked={autoCapitalisation}
                    onCheckedChange={handleAutoCapitalisationChange}
                  />
                  <SettingsToggle
                    label={t("settings.input.spellCheck")}
                    description={t("settings.input.spellCheckDesc")}
                    checked={spellCheck}
                    onCheckedChange={handleSpellCheckChange}
                  />
                </SettingsCard>
              </SettingsSection>

              {/* Send Behavior */}
              <SettingsSection title={t("settings.input.sending")} description={t("settings.input.sendingDesc")}>
                <SettingsCard>
                  <SettingsMenuSelectRow
                    label={t("settings.input.sendMessageWith")}
                    description={t("settings.input.sendMessageWithDesc")}
                    value={sendMessageKey}
                    onValueChange={handleSendMessageKeyChange}
                    options={[
                      { value: 'enter', label: t("settings.input.enterKey"), description: t("settings.input.enterKeyDesc") },
                      { value: 'cmd-enter', label: isMac ? t("settings.input.cmdEnterKey") : t("settings.input.ctrlEnterKey"), description: t("settings.input.cmdEnterKeyDesc") },
                    ]}
                  />
                </SettingsCard>
              </SettingsSection>
            </div>
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
