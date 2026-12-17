import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Check } from '@phaneris/ui/icons'
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerClose,
} from '@/components/ui/drawer'
import { cn } from '@/lib/utils'
import {
  PERMISSION_MODE_CONFIG,
  type PermissionMode,
} from '@phaneris/shared/agent/modes'
import { useAvailablePermissionModes } from '@/hooks/useAvailablePermissionModes'
import type { ComposerPickerControl } from './FreeFormInputContextBadge'

// ============================================================================
// Mode Icon (same SVG pattern as ActiveOptionBadges.PermissionModeIcon)
// ============================================================================

function ModeIcon({ mode, className }: { mode: PermissionMode; className?: string }) {
  const config = PERMISSION_MODE_CONFIG[mode] ?? PERMISSION_MODE_CONFIG.ask
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"

      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={config.svgPath} />
    </svg>
  )
}

// ============================================================================
// Trigger chip styling per mode (matches desktop PermissionModeDropdown)
// ============================================================================

const MODE_STYLES: Record<PermissionMode, { className: string; shadowVar: string }> = {
  safe: {
    className: 'bg-foreground/5 text-text-secondary',
    shadowVar: 'var(--foreground)',
  },
  ask: {
    className: 'bg-info/10 text-info-text',
    shadowVar: 'var(--info)',
  },
  guarded: { className: 'bg-success/10 text-success-text', shadowVar: 'var(--success)' },
  'allow-all': {
    className: 'bg-accent/5 text-accent-text',
    shadowVar: 'var(--accent)',
  },
}

// Localized labels for each mode (PERMISSION_MODE_CONFIG carries English-only
// displayName/shortName/description — render via these keys instead).
const MODE_LABEL_KEYS: Record<PermissionMode, { name: string; short: string }> = {
  'safe': { name: 'mode.explore', short: 'mode.exploreShort' },
  'ask': { name: 'mode.askToEdit', short: 'mode.askToEditShort' },
  'guarded': { name: 'mode.guarded', short: 'mode.guardedShort' },
  'allow-all': { name: 'mode.execute', short: 'mode.executeShort' },
}

// ============================================================================
// Component
// ============================================================================

interface CompactPermissionModeSelectorProps {
  permissionMode: PermissionMode
  onPermissionModeChange?: (mode: PermissionMode) => void
  menuControl?: ComposerPickerControl
}

export function PermissionMenuLabel({ mode }: { mode: PermissionMode }) {
  const { t } = useTranslation()
  return (
    <>
      <ModeIcon mode={mode} className="size-4" />
      {t('mode.permissionMode')}
      <span className="ml-auto text-label text-text-secondary">{t((MODE_LABEL_KEYS[mode] ?? MODE_LABEL_KEYS.ask).short)}</span>
    </>
  )
}

export function CompactPermissionModeSelector({
  permissionMode,
  onPermissionModeChange,
  menuControl,
}: CompactPermissionModeSelectorProps) {
  const { t } = useTranslation()
  const [localOpen, setLocalOpen] = React.useState(false)
  const open = menuControl?.open ?? localOpen
  const setOpen = menuControl?.onOpenChange ?? setLocalOpen
  // Optimistic local state — updates immediately, syncs with prop
  const [optimisticMode, setOptimisticMode] = React.useState(permissionMode)

  React.useEffect(() => {
    setOptimisticMode(permissionMode)
  }, [permissionMode])

  const handleSelect = React.useCallback((mode: PermissionMode) => {
    setOptimisticMode(mode)
    onPermissionModeChange?.(mode)
    setOpen(false)
  }, [onPermissionModeChange, setOpen])

  // A mode this build does not know (newer server) renders as Ask instead of crashing the input
  const shownMode: PermissionMode = optimisticMode in MODE_STYLES ? optimisticMode : 'ask'
  const style = MODE_STYLES[shownMode]
  // Guarded is listed only while its decision-model feature is on (or it is the current mode)
  const modes = useAvailablePermissionModes(optimisticMode)

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      {!menuControl && <DrawerTrigger asChild>
        <button
          type="button"
          aria-label={`${t('mode.permissionMode')}: ${t(MODE_LABEL_KEYS[shownMode].name)}`}
          className={cn(
            "h-7 pl-2 pr-2.5 text-meta font-medium rounded-shape-md flex items-center gap-1.5 shadow-tinted outline-none select-none shrink-0",
            style.className,
          )}
          style={{ '--shadow-color': style.shadowVar } as React.CSSProperties}
        >
          <ModeIcon mode={shownMode} className="h-3.5 w-3.5" />
          <span>{t(MODE_LABEL_KEYS[shownMode].short)}</span>
        </button>
      </DrawerTrigger>}

      <DrawerContent finalFocus={menuControl?.anchorRef}>
        <DrawerHeader>
          <DrawerTitle>{t('mode.permissionMode')}</DrawerTitle>
        </DrawerHeader>

        <div className="px-4 pb-6 flex flex-col gap-1">
          {modes.map((mode) => {
            const isSelected = mode === optimisticMode
            return (
              <DrawerClose asChild key={mode}>
                <button
                  type="button"
                  className={cn(
                    "craft-control flex items-center gap-3 w-full px-3 py-3 rounded-lg text-left transition-colors",
                    isSelected ? "bg-foreground/5" : "hover:bg-foreground/5",
                  )}
                  onClick={() => handleSelect(mode)}
                  aria-pressed={isSelected}
                >
                  <span className={cn("shrink-0", PERMISSION_MODE_CONFIG[mode].colorClass.text)}>
                    <ModeIcon mode={mode} className="h-5 w-5" />
                  </span>
                  <span className="flex-1 min-w-0 text-body font-medium">{t(MODE_LABEL_KEYS[mode].name)}</span>
                  {isSelected && (
                    <Check className="h-4 w-4 shrink-0 text-text-secondary" />
                  )}
                </button>
              </DrawerClose>
            )
          })}
        </div>
      </DrawerContent>
    </Drawer>
  )
}

