/**
 * Small pieces of the composer that are not the composer.
 *
 * Shared helpers and toolbar icons for FreeFormInput.
 */
import { useTranslation } from 'react-i18next'
import { Icon_Home } from '@phaneris/ui'
import type { LoadedSource } from '../../../../shared/types'
import { SourceAvatar } from '@/components/ui/source-avatar'
import { isMac } from '@/lib/platform'
import { FreeFormInputContextBadge, type ComposerPickerControl } from './FreeFormInputContextBadge'
import { WorkingDirectorySelector } from './WorkingDirectorySelector'

/** Collapse whitespace and elide a follow-up chip label to `maxLength`. */
export function formatFollowUpChipText(text: string, fallback: string, maxLength = 50): string {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (!normalized) return fallback
  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength - 1).trimEnd()}…`
    : normalized
}

/** Platform-specific modifier key for keyboard shortcuts */
export const cmdKey = isMac ? '⌘' : 'Ctrl'

/** Fisher-Yates shuffle — returns a new array in random order */
export function shuffleArray<T>(array: T[]): T[] {
  const shuffled = [...array]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
  }
  return shuffled
}

/** Keep selected sources identifiable without repeating their names in the toolbar. */
export function SourceBadgeIcon({ sources }: { sources: LoadedSource[] }) {
  const visible = sources.slice(0, 3)
  return (
    <span className="flex items-center -space-x-1">
      {visible.map(source => (
        <span key={source.config.slug} className="flex size-5 items-center justify-center rounded-shape-sm bg-background shadow-minimal">
          <SourceAvatar source={source} size="xs" />
        </span>
      ))}
      {sources.length > visible.length && (
        <span className="flex size-5 items-center justify-center rounded-shape-sm bg-background text-micro font-medium text-muted-foreground shadow-minimal">
          +{sources.length - visible.length}
        </span>
      )}
    </span>
  )
}

/**
 * WorkingDirectoryBadge - chat-input trigger for the shared WorkingDirectorySelector.
 *
 * Renders the context-badge trigger; the picker popover + folder state machine
 * live in {@link WorkingDirectorySelector} so the Tasks editor reuses the same
 * picker (and can supply its own trigger).
 */
export function WorkingDirectoryBadge({
  workingDirectory,
  onWorkingDirectoryChange,
  sessionFolderPath,
  workspaceId,
  menuControl,
}: {
  workingDirectory?: string
  onWorkingDirectoryChange: (path: string) => void
  sessionFolderPath?: string
  workspaceId?: string
  menuControl?: ComposerPickerControl
}) {
  const { t } = useTranslation()
  return (
    <WorkingDirectorySelector
      workingDirectory={workingDirectory}
      onWorkingDirectoryChange={onWorkingDirectoryChange}
      sessionFolderPath={sessionFolderPath}
      workspaceId={workspaceId}
      menuControl={menuControl}
      renderTrigger={({ open, hasFolder, folderName, workingDirectory: wd, gitBranch }) => (
        <FreeFormInputContextBadge
          icon={<Icon_Home className="h-4 w-4" />}
          label={hasFolder ? `${t('chat.workingDirectory')}: ${folderName ?? wd}` : t('chat.workInFolder')}
          hasSelection={hasFolder}
          isOpen={open}
          tooltip={
            hasFolder ? (
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{t("chat.workingDirectory")}</span>
                <span className="text-meta break-all">{wd}</span>
                {gitBranch && <span className="text-meta opacity-70">{t("chat.onBranch", { branch: gitBranch })}</span>}
              </span>
            ) : t("chat.chooseWorkingDirectory")
          }
        />
      )}
    />
  )
}

