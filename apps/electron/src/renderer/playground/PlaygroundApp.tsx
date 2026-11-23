import * as React from 'react'
import { PanelRight } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { PhanerisSymbol } from '@/components/icons/PhanerisSymbol'
import { cn } from '@/lib/utils'
import { useTheme } from '@/context/ThemeContext'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { ThemeSummary } from '@config/theme'
import { ThemeToggle } from './ThemeToggle'
import { MotionToggle, usePlaygroundMotionPreference, MOTION_CONFIG_BY_PREFERENCE } from './MotionToggle'
import { Sidebar } from './Sidebar'
import { ComponentPreview } from './ComponentPreview'
import { VariantsSidebar } from './VariantsSidebar'
import { getCategories, getComponentById, type ComponentVariant } from './registry'

const SELECTED_STORAGE_KEY = 'playground-selected-component'
const VARIANTS_SIDEBAR_KEY = 'playground-variants-sidebar-open'

const FALLBACK_THEME_OPTIONS = [
  { value: 'default', label: 'Twilight' },
] as const

export function PlaygroundApp() {
  const categories = React.useMemo(() => getCategories(), [])
  const {
    workspaceColorTheme,
    effectiveColorTheme,
    setColorTheme,
    setWorkspaceColorTheme,
    setPreviewColorTheme,
    activeWorkspaceId,
  } = useTheme()
  const [presetThemes, setPresetThemes] = React.useState<ThemeSummary[]>([])
  const [selectedId, setSelectedId] = React.useState<string | null>(() => {
    // Try to restore from localStorage
    try {
      const stored = localStorage.getItem(SELECTED_STORAGE_KEY)
      if (stored) {
        // Verify the component still exists
        const component = getComponentById(stored)
        if (component) {
          return stored
        }
      }
    } catch {
      // Ignore parse errors
    }
    return null
  })
  const [props, setProps] = React.useState<Record<string, unknown>>({})
  const [selectedVariant, setSelectedVariant] = React.useState<string | null>(null)
  const [variantsSidebarOpen, setVariantsSidebarOpen] = React.useState(() => {
    try {
      const stored = localStorage.getItem(VARIANTS_SIDEBAR_KEY)
      return stored !== 'false' // Default to open
    } catch {
      return true
    }
  })

  React.useEffect(() => {
    const loadThemes = async () => {
      if (!window.electronAPI?.loadPresetThemes) {
        console.warn('[Playground] electronAPI.loadPresetThemes is unavailable; using fallback theme options')
        setPresetThemes([])
        return
      }

      try {
        const themes = await window.electronAPI.loadPresetThemes()
        setPresetThemes(themes)
      } catch (error) {
        console.error('[Playground] Failed to load preset themes, using fallback options:', error)
        setPresetThemes([])
      }
    }

    void loadThemes()
    const cleanup = window.electronAPI?.onUserThemesChanged?.(() => {
      void loadThemes()
    })
    return cleanup
  }, [])

  const themeOptions = React.useMemo(() => {
    const loadedOptions = presetThemes.map(theme => ({
      value: theme.id,
      label: theme.name || theme.id,
    }))

    const merged = new Map<string, string>()

    for (const option of FALLBACK_THEME_OPTIONS) {
      merged.set(option.value, option.label)
    }

    for (const option of loadedOptions) {
      merged.set(option.value, option.label)
    }

    return Array.from(merged.entries()).map(([value, label]) => ({ value, label }))
  }, [presetThemes])

  React.useEffect(() => {
    return () => {
      setPreviewColorTheme(null)
    }
  }, [setPreviewColorTheme])

  // Persist selected component to localStorage
  React.useEffect(() => {
    try {
      if (selectedId) {
        localStorage.setItem(SELECTED_STORAGE_KEY, selectedId)
      } else {
        localStorage.removeItem(SELECTED_STORAGE_KEY)
      }
    } catch {
      // Ignore storage errors
    }
  }, [selectedId])

  // Persist variants sidebar state
  React.useEffect(() => {
    try {
      localStorage.setItem(VARIANTS_SIDEBAR_KEY, String(variantsSidebarOpen))
    } catch {
      // Ignore storage errors
    }
  }, [variantsSidebarOpen])

  const selectedComponent = selectedId ? (getComponentById(selectedId) ?? null) : null

  // Reset props when component changes
  React.useEffect(() => {
    if (selectedComponent) {
      const defaults: Record<string, unknown> = {}
      for (const prop of selectedComponent.props) {
        defaults[prop.name] = prop.defaultValue
      }
      setProps(defaults)
      setSelectedVariant(null)
    }
  }, [selectedComponent])

  const handleVariantSelect = (variant: ComponentVariant) => {
    if (selectedComponent) {
      // Start with defaults, then apply variant props
      const defaults: Record<string, unknown> = {}
      for (const prop of selectedComponent.props) {
        defaults[prop.name] = prop.defaultValue
      }
      setProps({ ...defaults, ...variant.props })
      setSelectedVariant(variant.name)
    }
  }

  const handlePropsChange = (newProps: Record<string, unknown>) => {
    setProps(newProps)
    // Clear variant selection when props are manually changed
    setSelectedVariant(null)
  }

  const handleThemeChange = (nextTheme: string) => {
    const normalized = nextTheme === 'default' ? null : nextTheme

    // Apply immediately regardless of persistence layer
    setPreviewColorTheme(normalized)

    // Respect current precedence: if a workspace override is active, update that;
    // otherwise update app default theme.
    if (workspaceColorTheme !== null && activeWorkspaceId) {
      setWorkspaceColorTheme(normalized)
      return
    }

    setColorTheme(nextTheme)
  }

  const [motionPreference, setMotionPreference] = usePlaygroundMotionPreference()

  return (
    // Parity with every production host (apps/electron, apps/webui, viewer):
    // the harness must exercise the same reduced-motion contract as the app,
    // including the ability to force either branch on a machine whose OS
    // preference is unset.
    <MotionConfig reducedMotion={MOTION_CONFIG_BY_PREFERENCE[motionPreference]}>
      <div className="h-screen flex flex-col bg-background text-foreground">
        {/* Header */}
        <header className="h-12 shrink-0 flex items-center justify-between px-4 border-b border-border bg-background">
          <div className="flex items-center gap-3">
            <PhanerisSymbol className="h-5 w-5" />
            <h1 className="font-semibold text-foreground font-sans">
              Design System Playground
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <MotionToggle preference={motionPreference} onPreferenceChange={setMotionPreference} />
            <ThemeToggle />
            <Select items={themeOptions} value={effectiveColorTheme ?? 'default'} onValueChange={handleThemeChange}>
              <SelectTrigger className="h-8 w-[170px] bg-foreground/5 border-border/50 text-xs">
                <SelectValue placeholder="Theme" />
              </SelectTrigger>
              <SelectContent>
                {themeOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              onClick={() => setVariantsSidebarOpen(!variantsSidebarOpen)}
              className={cn(
                'p-2 rounded-md transition-colors',
                variantsSidebarOpen
                  ? 'bg-foreground/10 text-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5'
              )}
              title={variantsSidebarOpen ? 'Hide variants' : 'Show variants'}
            >
              <PanelRight className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Main content */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Sidebar - Component list */}
          <Sidebar
            categories={categories}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />

          {/* Content area - full height preview */}
          {selectedComponent ? (
            <ComponentPreview
              component={selectedComponent}
              props={props}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              Select a component from the sidebar
            </div>
          )}

          {/* Right Sidebar - Variants & Props */}
          <VariantsSidebar
            component={selectedComponent}
            selectedVariant={selectedVariant}
            onVariantSelect={handleVariantSelect}
            props={props}
            onPropsChange={handlePropsChange}
            isOpen={variantsSidebarOpen}
          />
        </div>
      </div>
    </MotionConfig>
  )
}
