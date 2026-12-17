import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Icon_Home } from '@phaneris/ui'
import { DatabaseZap, Monitor, Paperclip, Plus } from '@phaneris/ui/icons'
import type { PermissionMode } from '@phaneris/shared/agent/modes'
import type { LoadedSource } from '../../../../shared/types'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { StyledDropdownMenuContent, StyledDropdownMenuItem, StyledDropdownMenuSeparator } from '@/components/ui/styled-dropdown'
import { SourceSelectorPopover } from '@/components/ui/SourceSelectorPopover'
import { CompactSourceSelector } from '@/components/ui/CompactSourceSelector'
import { CompactWorkingDirectorySelector } from '@/components/ui/CompactWorkingDirectorySelector'
import { CompactPermissionModeSelector, PermissionMenuLabel } from './CompactPermissionModeSelector'
import { FreeFormInputContextBadge } from './FreeFormInputContextBadge'
import { SourceBadgeIcon, WorkingDirectoryBadge } from './composer-badges'
import { deriveSelectionFlags } from './use-working-directory-state'

interface ComposerToolsProps {
  narrow: boolean
  compact: boolean
  disabled: boolean
  isProcessing: boolean
  fileCount: number
  onAttach: () => void
  onPickWindow?: () => void
  sources: LoadedSource[]
  selectedSlugs: string[]
  onToggleSource?: (slug: string) => void
  permissionMode: PermissionMode
  onPermissionModeChange?: (mode: PermissionMode) => void
  workingDirectory?: string
  sessionFolderPath?: string
  workspaceId?: string
  onWorkingDirectoryChange?: (path: string) => void
}

type Panel = 'menu' | 'sources' | 'folder' | 'permission'

/** Wide tool buttons and a single narrow menu share the same pickers and selection state. */
export function ComposerTools({
  narrow, compact, disabled, isProcessing, fileCount, onAttach, onPickWindow,
  sources, selectedSlugs, onToggleSource, permissionMode, onPermissionModeChange,
  workingDirectory, sessionFolderPath, workspaceId, onWorkingDirectoryChange,
}: ComposerToolsProps) {
  const { t } = useTranslation()
  const [panel, setPanel] = React.useState<Panel | null>(null)
  const anchorRef = React.useRef<HTMLButtonElement>(null)
  // Do not reopen a dismissed menu when a pane is resized back to its previous width.
  React.useEffect(() => setPanel(null), [narrow, compact])
  // A menu dismissal can arrive after the selected picker has already opened.
  const control = (key: Panel) => ({
    open: panel === key,
    onOpenChange: (open: boolean) => setPanel(current => open ? key : current === key ? null : current),
  })
  const menuControl = (key: Panel) => narrow ? { ...control(key), anchorRef } : undefined
  const showPermission = compact && !!onPermissionModeChange
  const files = fileCount ? t('chat.filesCount', { count: fileCount }) : null
  const enabled = React.useMemo(() => sources.filter(source => selectedSlugs.includes(source.config.slug)), [sources, selectedSlugs])
  const sourceLabel = enabled.length > 2
    ? t('chat.sourcesCount', { count: enabled.length })
    : enabled.map(source => source.config.name).join(', ')
  const { hasFolder, folderName } = deriveSelectionFlags(workingDirectory, sessionFolderPath)
  const DirectoryPicker = compact ? CompactWorkingDirectorySelector : WorkingDirectoryBadge
  const sourceProps = onToggleSource && { ...control('sources'), sources, selectedSlugs, onToggleSlug: onToggleSource }
  const more = t('common.moreActions')

  return (
    <div className="composer-toolbar flex shrink-0 items-center gap-1">
      {narrow ? (
        <DropdownMenu {...control('menu')}>
          <DropdownMenuTrigger asChild>
            <FreeFormInputContextBadge
              ref={anchorRef}
              icon={<Plus className="size-5" />}
              label={more}
              tooltip={more}
              isOpen={panel != null}
              disabled={disabled}
              hasSelection={!!files || !!selectedSlugs.length || hasFolder}
            />
          </DropdownMenuTrigger>
          <StyledDropdownMenuContent
            side="top" align="start" sideOffset={8} className="composer-tools-menu max-w-[min(18rem,var(--available-width))]"
            finalFocus={panel && panel !== 'menu' ? false : anchorRef}
          >
            <StyledDropdownMenuItem onSelect={onAttach}>
              <Paperclip />{t('chat.attachFiles')}
              {files && <span className="ml-auto text-label text-text-secondary">{files}</span>}
            </StyledDropdownMenuItem>
            {onPickWindow && (
              <StyledDropdownMenuItem disabled={isProcessing} onSelect={onPickWindow}>
                <Monitor />{t('computer.choose')}
              </StyledDropdownMenuItem>
            )}
            {onToggleSource && (
              <StyledDropdownMenuItem data-tutorial="source-selector-button" onSelect={() => setPanel('sources')}>
                <DatabaseZap />{t('chat.chooseSources')}
                {sourceLabel && <span className="ml-auto truncate text-label text-text-secondary">{sourceLabel}</span>}
              </StyledDropdownMenuItem>
            )}
            {onWorkingDirectoryChange && (
              <StyledDropdownMenuItem onSelect={() => setPanel('folder')}>
                <Icon_Home />{t('chat.workingDirectory')}
                {hasFolder && <span className="ml-auto truncate text-label text-text-secondary">{folderName ?? workingDirectory}</span>}
              </StyledDropdownMenuItem>
            )}
            {showPermission && (
              <>
                <StyledDropdownMenuSeparator />
                <StyledDropdownMenuItem onSelect={() => setPanel('permission')}>
                  <PermissionMenuLabel mode={permissionMode} />
                </StyledDropdownMenuItem>
              </>
            )}
          </StyledDropdownMenuContent>
        </DropdownMenu>
      ) : (
        <>
          <FreeFormInputContextBadge
            icon={<Paperclip className="size-4" />}
            label={compact ? t('chat.attach') : t('chat.attachFiles')}
            hasSelection={!!files}
            onClick={onAttach}
            tooltip={files ?? t('chat.attachFilesTooltip')}
            disabled={disabled}
          />
          {onPickWindow && (
            <FreeFormInputContextBadge
              icon={<Monitor className="size-4" />}
              label={t('computer.window')}
              tooltip={t('computer.choose')}
              onClick={onPickWindow}
              disabled={disabled || isProcessing}
            />
          )}
          {onToggleSource && (
            <FreeFormInputContextBadge
              ref={anchorRef}
              icon={enabled.length ? <SourceBadgeIcon sources={enabled} /> : <DatabaseZap className="size-4" />}
              label={sourceLabel ? `${t('chat.sourcesTooltip')}: ${sourceLabel}` : t('chat.chooseSources')}
              hasSelection={selectedSlugs.length > 0}
              aria-haspopup={compact ? 'dialog' : 'listbox'}
              aria-expanded={panel === 'sources'}
              isOpen={panel === 'sources'}
              disabled={disabled}
              data-tutorial="source-selector-button"
              onClick={() => setPanel(panel === 'sources' ? null : 'sources')}
              tooltip={sourceLabel || t('chat.sourcesTooltip')}
            />
          )}
        </>
      )}

      {sourceProps && (compact
        ? <CompactSourceSelector {...sourceProps} returnFocusRef={anchorRef} />
        : <SourceSelectorPopover {...sourceProps} anchorRef={anchorRef} />)}
      {onWorkingDirectoryChange && (
        <DirectoryPicker
          menuControl={menuControl('folder')}
          workingDirectory={workingDirectory}
          sessionFolderPath={sessionFolderPath}
          workspaceId={workspaceId}
          onWorkingDirectoryChange={onWorkingDirectoryChange}
        />
      )}
      {showPermission && (
        <CompactPermissionModeSelector
          menuControl={menuControl('permission')}
          permissionMode={permissionMode}
          onPermissionModeChange={onPermissionModeChange}
        />
      )}
    </div>
  )
}
